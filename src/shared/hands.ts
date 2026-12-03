// Hand routing: one small state machine per hand (pure, no DOM).
//
// Each frame the controller asks "where should this hand be?":
//   1. a manual override wins;
//   2. otherwise the highest-priority ACTIVE rule wins (ties: most recent
//      input, or keep the current target — configurable);
//   3. with no active rule the hand stays put until `returnAfterMs` has
//      passed, then goes home.
// A new destination must stay wanted for the rule's `delayMs` before the hand
// moves (so a quick tap doesn't yank it off the mouse). Moves tween from the
// hand's CURRENT position, so interrupting a move never makes it jump.
// The hand only moves its own root part; the mouse/keyboard are separate parts.
//
// Anchors are stored relative to a target (the hand's Rig Editor position, a
// part, or the canvas); `anchorPoses` turns them into poses in the hand part's
// parent space using the rig at rest, so a bouncing keyboard never drags the
// hand and moving a device in the Rig Editor carries its anchors along.

import { EASE, localFromWorld, localToCanvas, type RigIndex, type World } from "./rig";
import type { Anchor, HandDef, RouteRule } from "./types";

export interface HandPose { x: number; y: number; rotation: number; scaleX: number; scaleY: number }

/** What the controller needs to know about input (provided by the Engine). */
export interface RouteInputs {
  keys: Set<string>;
  /** Last press/release time per key. */
  keyTimes: Map<string, number>;
  groupKeys: Map<string, Set<string>>;
  mouseButtonsDown: boolean;
  /** Last mouse click / scroll / movement time. */
  lastMouse: number;
  /** Pen near the tablet, and its last report time. */
  penNear: boolean;
  lastPen: number;
}

const poseOf = (a: Anchor): HandPose => ({ x: a.x, y: a.y, rotation: a.rotation, scaleX: a.scaleX, scaleY: a.scaleY });
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Canvas point where the hand part's origin sits at an anchor (rig at rest).
 * A missing part falls back to the hand's own Rig Editor position.
 */
export function anchorPoint(idx: RigIndex, worlds: Map<string, World>, hand: HandDef, a: Anchor): { x: number; y: number } {
  if (a.on === "canvas") return { x: a.x, y: a.y };
  const self = idx.byId.get(hand.componentId);
  const t = a.on === "part" ? idx.byId.get(a.partId ?? "") : undefined;
  if (t) {
    const pt = a.pointId ? t.attachPoints.find((p) => p.id === a.pointId) : undefined;
    return localToCanvas(worlds.get(t.id)!, (pt?.x ?? 0) + a.x, (pt?.y ?? 0) + a.y);
  }
  if (!self) return { x: a.x, y: a.y };
  if (a.on === "part") return { x: worlds.get(self.id)!.x, y: worlds.get(self.id)!.y };
  // "rest": offsets add to the hand part's own X/Y (its parent's axes)
  const parent = self.parentId ? idx.byId.get(self.parentId) : undefined;
  const pw = parent ? worlds.get(parent.id) : undefined;
  const at = self.attachTo && parent ? parent.attachPoints.find((p) => p.id === self.attachTo) : undefined;
  if (!pw || !self.inherit.position) return { x: self.x + a.x + (at?.x ?? 0), y: self.y + a.y + (at?.y ?? 0) };
  return localToCanvas(pw, self.x + a.x + (at?.x ?? 0), self.y + a.y + (at?.y ?? 0));
}

/** The hand part's pose (in its parent's space) at every anchor, for the rig at rest. */
export function anchorPoses(idx: RigIndex, worlds: Map<string, World>, hand: HandDef): Map<string, HandPose> {
  const out = new Map<string, HandPose>();
  const c = idx.byId.get(hand.componentId);
  for (const a of hand.anchors) {
    if (!c) { out.set(a.id, poseOf(a)); continue; }
    const parent = c.parentId ? idx.byId.get(c.parentId) : undefined;
    const p = anchorPoint(idx, worlds, hand, a);
    const l = localFromWorld(c, parent, parent ? worlds.get(parent.id) : undefined, { x: p.x, y: p.y, rotation: 0, scaleX: 1, scaleY: 1 });
    out.set(a.id, { x: l.x, y: l.y, rotation: c.rotation + a.rotation, scaleX: c.scaleX * a.scaleX, scaleY: c.scaleY * a.scaleY });
  }
  return out;
}

export class HandController {
  pose: HandPose;
  target: string;
  override: string | null = null;
  private isMoving = false;
  /** True while travelling between anchors. */
  get moving(): boolean { return this.isMoving; }
  private from: HandPose;
  private to: HandPose;
  private t0 = 0;
  private dur = 0;
  private ease = "ease-in-out";
  private pending: { anchor: string; since: number; rule: RouteRule | null } | null = null;
  /** The rule that started the current move (null: manual override, return home, reset). */
  private moveRule: RouteRule | null = null;
  private lastActive = -Infinity;

  /** @param poses from `anchorPoses`; without it anchors are read as plain poses (tests). */
  constructor(public def: HandDef, private poses = new Map(def.anchors.map((a) => [a.id, poseOf(a)]))) {
    const home = this.anchor(def.homeAnchorId) ?? def.anchors[0];
    this.target = home?.id ?? "";
    this.pose = home ? this.poseAt(home.id) : { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
    this.from = this.to = this.pose;
  }

  private poseAt(anchorId: string): HandPose {
    return this.poses.get(anchorId) ?? { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
  }

  /** New config: an edited anchor applies at once, also mid-move (the tween re-aims). */
  setPoses(def: HandDef, poses: Map<string, HandPose>) {
    this.def = def;
    this.poses = poses;
    if (this.anchor(this.target)) this.to = this.poseAt(this.target);
  }

  get active(): boolean {
    return this.def.anchors.length > 0;
  }

  anchor(id: string): Anchor | undefined {
    return this.def.anchors.find((a) => a.id === id);
  }

  /** Time of the most recent input event that feeds a rule (used for "follow the newest input"). */
  private lastInput(r: RouteRule, inp: RouteInputs): number {
    switch (r.when.type) {
      case "mouse": return inp.lastMouse;
      case "pen": return inp.lastPen;
      case "key": return inp.keyTimes.get(r.when.key) ?? -Infinity;
      case "zone": {
        let t = -Infinity;
        for (const k of inp.groupKeys.get(r.when.groupId) ?? []) t = Math.max(t, inp.keyTimes.get(k) ?? -Infinity);
        return t;
      }
    }
  }

  private ruleActive(r: RouteRule, now: number, inp: RouteInputs): boolean {
    if (!r.enabled || !this.anchor(r.anchorId)) return false;
    const recent = (t: number | undefined) => t !== undefined && now - t < r.holdMs;
    switch (r.when.type) {
      case "mouse": return inp.mouseButtonsDown || now - inp.lastMouse < r.holdMs;
      case "pen": return inp.penNear || now - inp.lastPen < r.holdMs;
      case "key": return inp.keys.has(r.when.key) || recent(inp.keyTimes.get(r.when.key));
      case "zone": {
        const g = inp.groupKeys.get(r.when.groupId);
        if (!g) return false;
        for (const k of g) if (inp.keys.has(k) || recent(inp.keyTimes.get(k))) return true;
        return false;
      }
    }
  }

  /** Advances the state machine. Returns true while it still needs frames (moving or waiting on a timer). */
  update(now: number, inp: RouteInputs): boolean {
    if (!this.active) return false;
    if (!this.anchor(this.target)) this.target = this.def.homeAnchorId;

    // which rules want the hand right now?
    const active: RouteRule[] = [];
    for (const r of this.def.rules) if (this.ruleActive(r, now, inp)) active.push(r);
    if (active.length) this.lastActive = now;

    let desired = this.target, delay = 0, dur = this.def.returnDurationMs, ease = "ease-in-out";
    let rule: RouteRule | null = null;
    if (this.override && this.anchor(this.override)) {
      desired = this.override;
    } else if (active.length) {
      const top = Math.max(...active.map((r) => r.priority));
      const tied = active.filter((r) => r.priority === top);
      const keep = this.def.tieBreak === "stay" ? tied.find((r) => r.anchorId === this.target) : undefined;
      // ties follow whichever device was used most recently (a click after typing brings the hand back, and vice versa)
      const best = keep ?? tied.reduce((a, b) => (this.lastInput(b, inp) > this.lastInput(a, inp) ? b : a));
      desired = best.anchorId;
      rule = best;
      delay = best.delayMs;
      dur = best.durationMs;
      ease = best.easing;
    } else if (this.def.returnAfterMs > 0 && now - this.lastActive >= this.def.returnAfterMs) {
      desired = this.def.homeAnchorId;
    }

    if (desired !== this.target) {
      if (this.pending?.anchor !== desired) this.pending = { anchor: desired, since: now, rule };
      if (now - this.pending.since >= delay) {
        this.moveTo(desired, now, dur, ease, rule);
        this.pending = null;
      }
    } else this.pending = null;

    // interpolate
    // clamped both ways: a clock that goes backwards must never extrapolate the pose
    const t = this.dur > 0 ? Math.min(1, Math.max(0, (now - this.t0) / this.dur)) : 1;
    const e = (EASE[this.ease] ?? EASE["ease-in-out"])(t);
    this.pose = {
      x: lerp(this.from.x, this.to.x, e), y: lerp(this.from.y, this.to.y, e), rotation: lerp(this.from.rotation, this.to.rotation, e),
      scaleX: lerp(this.from.scaleX, this.to.scaleX, e), scaleY: lerp(this.from.scaleY, this.to.scaleY, e),
    };
    const moving = t < 1;
    this.isMoving = moving;
    const waitingReturn = !active.length && !this.override && this.def.returnAfterMs > 0 && this.target !== this.def.homeAnchorId;
    return moving || !!this.pending || waitingReturn || active.length > 0;
  }

  /**
   * True while the hand is on its way somewhere (moving, or about to leave
   * after a rule's delay) and its interaction animations should wait for it to
   * arrive. `lockByDefault`: the preset setting, which rules may override.
   */
  travelLocked(lockByDefault: boolean): boolean {
    const on = (r: RouteRule | null) => (r?.travelLock === "on" ? true : r?.travelLock === "off" ? false : lockByDefault);
    return (this.isMoving && on(this.moveRule)) || (!!this.pending && on(this.pending.rule));
  }

  private moveTo(anchorId: string, now: number, dur: number, ease: string, rule: RouteRule | null = null) {
    const a = this.anchor(anchorId);
    if (!a) return;
    this.moveRule = rule;
    this.from = { ...this.pose }; // start from wherever the hand is right now
    this.to = this.poseAt(a.id);
    this.t0 = now;
    this.dur = dur;
    this.ease = ease;
    this.target = anchorId;
  }

  /** Recovery: clears overrides and timers and sends the hand home. */
  reset(now: number, instant = false) {
    this.override = null;
    this.pending = null;
    this.lastActive = -Infinity;
    if (instant) {
      const home = this.anchor(this.def.homeAnchorId);
      if (home) { this.pose = this.from = this.to = this.poseAt(home.id); this.target = home.id; this.dur = 0; this.isMoving = false; }
    } else {
      this.moveTo(this.def.homeAnchorId, now, this.def.returnDurationMs, "ease-in-out");
    }
  }

  /** True while the hand is at (or heading to) its home anchor. */
  get atHome(): boolean {
    return this.target === this.def.homeAnchorId;
  }
}
