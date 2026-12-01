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

import { EASE } from "./rig";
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
  private pending: { anchor: string; since: number } | null = null;
  private lastActive = -Infinity;

  constructor(public def: HandDef) {
    const home = this.anchor(def.homeAnchorId) ?? def.anchors[0];
    this.target = home?.id ?? "";
    this.pose = home ? poseOf(home) : { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
    this.from = this.to = this.pose;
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
    if (this.override && this.anchor(this.override)) {
      desired = this.override;
    } else if (active.length) {
      const top = Math.max(...active.map((r) => r.priority));
      const tied = active.filter((r) => r.priority === top);
      const keep = this.def.tieBreak === "stay" ? tied.find((r) => r.anchorId === this.target) : undefined;
      // ties follow whichever device was used most recently (a click after typing brings the hand back, and vice versa)
      const best = keep ?? tied.reduce((a, b) => (this.lastInput(b, inp) > this.lastInput(a, inp) ? b : a));
      desired = best.anchorId;
      delay = best.delayMs;
      dur = best.durationMs;
      ease = best.easing;
    } else if (this.def.returnAfterMs > 0 && now - this.lastActive >= this.def.returnAfterMs) {
      desired = this.def.homeAnchorId;
    }

    if (desired !== this.target) {
      if (this.pending?.anchor !== desired) this.pending = { anchor: desired, since: now };
      if (now - this.pending.since >= delay) {
        this.moveTo(desired, now, dur, ease);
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

  private moveTo(anchorId: string, now: number, dur: number, ease: string) {
    const a = this.anchor(anchorId);
    if (!a) return;
    this.from = { ...this.pose }; // start from wherever the hand is right now
    this.to = poseOf(a);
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
      if (home) { this.pose = this.from = this.to = poseOf(home); this.target = home.id; this.dur = 0; }
    } else {
      this.moveTo(this.def.homeAnchorId, now, this.def.returnDurationMs, "ease-in-out");
    }
  }

  /** True while the hand is at (or heading to) its home anchor. */
  get atHome(): boolean {
    return this.target === this.def.homeAnchorId;
  }
}
