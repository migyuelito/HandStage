// The visual state engine: pure logic, no DOM.
//
// Inputs (key/mouse/wheel/position/manual triggers) update an InputState.
// Every mapping has a small runtime record; rising/falling edges of its
// trigger drive hold / one-shot / toggle behaviour. For each layer, the engine
// resolves which image to show:
//   * "replace" mappings compete — highest priority wins, ties go to the most
//     recently activated one. Releasing one key while another is still held
//     falls back to the remaining winner, never to idle.
//   * "overlay" mappings stack on top of the layer, all at once.
//   * Nothing active → the layer's idle image.
// Art sets swap asset ids at the very end, so one mapping works for every set.

import { anchorPoses, HandController, type HandPose } from "./hands";
import { computeWorlds, descendants, indexRig } from "./rig";
import { clipTime, sampleTrack, type ClipSample } from "./clips";
import type { Asset, Clip, ClipTrack, Component, Easing, InputEvent, Library, LiveSettings, Mapping, Preset, Trigger } from "./types";

/** Live pen state (x/y 0..1 across the tablet; kept after the pen leaves). */
export interface PenNow { near: boolean; contact: boolean; pressure: number; x: number; y: number; tiltX: number; tiltY: number; buttons: Set<string> }
const PEN_REST = (): PenNow => ({ near: false, contact: false, pressure: 0, x: 0.5, y: 0.5, tiltX: 0, tiltY: 0, buttons: new Set() });

export interface MappingRuntime {
  cond: boolean;      // trigger condition currently true
  since: number;      // last activation time (ms)
  until: number;      // active until (one-shots, minimum display, pulses)
  toggled: boolean;
  releaseUntil: number;
  /** When a held trigger was last released (for clip fade-out). */
  releasedAt: number;
}

export interface ResolvedSprite {
  key: string;            // stable identity ("base" or mapping id)
  assetId: string | null; // already art-set swapped
  start: number;          // animation start time
  loop: boolean;
  offsetX: number;
  offsetY: number;
  rotate: number;
  scale: number;
  transitionMs: number;
  easing: Easing;
  visible: boolean;
}

export interface ResolvedLayer {
  base: ResolvedSprite;
  overlays: ResolvedSprite[];
}

interface Play { elapsed: number; weight: number; priority: number; start: number }

/** One thing that can change a component: a direct mapping, or one part of a pose. */
interface Contribution {
  m: Mapping;
  fromPose: boolean;
  assetId: string | null;
  keepImage: boolean;
  offsetX: number;
  offsetY: number;
  rotate: number;
  scale: number;
}

/**
 * Part bindings as engine mappings (ids "bind:<componentId>:<bindingId>"). They
 * run through exactly the same rules as Input Mappings: replace → highest
 * priority wins (ties: the most recent activation), additive motion stacks,
 * overlays show independently.
 */
export function bindMappings(p: Preset): Mapping[] {
  const out: Mapping[] = [];
  for (const c of p.components) for (const b of c.bindings) out.push({ ...b, id: `bind:${c.id}:${b.id}`, componentId: c.id });
  return out;
}

/**
 * Enabled "replace" entries on this part (its bindings and the Input Mappings
 * aimed at it) that share a priority. Between those, the newest input wins,
 * which is predictable but easy to miss, so the panel points it out.
 */
export function priorityTies(c: Component, p: Preset): Mapping[][] {
  const own = [...c.bindings, ...p.mappings.filter((m) => m.componentId === c.id)].filter((m) => m.enabled && m.mode === "replace" && !m.poseId && !m.clipId);
  const by = new Map<number, Mapping[]>();
  for (const m of own) by.set(m.priority, [...(by.get(m.priority) ?? []), m]);
  return [...by.values()].filter((g) => g.length > 1);
}

export const DEFAULT_LIVE: LiveSettings = {
  overlayVisible: true, animationsEnabled: true, trackingPaused: false, keyboardEnabled: true,
  mouseButtonsEnabled: true, mouseMoveEnabled: true, scrollEnabled: true, privacyMode: false,
};

export class Engine {
  preset: Preset | null = null;
  assets = new Map<string, Asset>();
  live: LiveSettings = { ...DEFAULT_LIVE };

  keys = new Set<string>();
  buttons = new Set<string>();
  anyCount = 0;
  lastMove = -Infinity;
  pos: { x: number; y: number } | null = null;
  /** The preset's mappings plus those generated from bound parts. */
  mappings: Mapping[] = [];
  clips = new Map<string, Clip>();
  /** componentId -> tracks that animate it. */
  private clipTracks = new Map<string, { clip: Clip; track: ClipTrack }[]>();
  /** Clips playing this frame (idle, triggered, fading, preview). */
  private plays = new Map<string, Play[]>();
  private idleStart = 0;
  /** Editor preview: play a clip (optionally frozen at a time) in this engine only. */
  previewClip: { clipId: string; start: number; at: number | null } | null = null;
  /** Last press/release time per key and last mouse activity (used by hand routing). */
  keyTimes = new Map<string, number>();
  lastMouseActivity = -Infinity;
  pen: PenNow = PEN_REST();
  /** Last pen report time (hand routing tie-break). */
  lastPenActivity = -Infinity;
  /** One routing state machine per hand of the live view. */
  hands = new Map<string, HandController>();
  private handsKey = "";
  rt = new Map<string, MappingRuntime>();
  /** Preview-only: mappings forced on without any input (never set in the OBS overlay). */
  pinned = new Set<string>();
  private groupKeys = new Map<string, Set<string>>();
  /** mappingId -> the hands whose parts it animates (Animation Travel Lock); "hand" triggers are travel poses, never listed. */
  private lockHands = new Map<string, HandController[]>();
  /** Hands travelling with their interaction animations held this frame. */
  private lockedHands = new Set<HandController>();
  /**
   * componentId -> everything that can change it, built once per config and
   * sorted by priority: direct mappings, plus one entry per part of each pose
   * a mapping applies (so one key can move many parts at once).
   */
  private byTarget = new Map<string, Contribution[]>();

  setPreset(preset: Preset, library: Library, now = performance.now()) {
    const changedPreset = this.preset?.id !== preset.id;
    this.preset = preset;
    this.assets = new Map(library.assets.map((a) => [a.id, a]));
    this.groupKeys = new Map(preset.groups.map((g) => [g.id, new Set(g.keys)]));
    this.byTarget = new Map();
    const add = (id: string, c: Contribution) => { if (!this.byTarget.has(id)) this.byTarget.set(id, []); this.byTarget.get(id)!.push(c); };
    const poses = new Map((preset.poses ?? []).map((p) => [p.id, p]));
    // Parts bound to a key / mouse button / wheel behave like mappings of their own.
    const bound = bindMappings(preset);
    this.mappings = [...preset.mappings, ...bound];
    this.bindsByPart = new Map();
    for (const m of bound) { if (!this.bindsByPart.has(m.componentId)) this.bindsByPart.set(m.componentId, []); this.bindsByPart.get(m.componentId)!.push(m); }
    for (const m of [...this.mappings].sort((a, b) => a.priority - b.priority)) {
      if (m.clipId) continue; // clips are played by updatePlays/clipDelta
      if (m.poseId) {
        for (const e of poses.get(m.poseId)?.entries ?? []) {
          add(e.componentId, { m, fromPose: true, assetId: e.assetId, keepImage: e.keepImage, offsetX: e.dx, offsetY: e.dy, rotate: e.rotation, scale: e.scale });
        }
      } else {
        add(m.componentId, { m, fromPose: false, assetId: m.assetId, keepImage: m.keepImage, offsetX: m.offsetX, offsetY: m.offsetY, rotate: m.rotate, scale: m.scale });
      }
    }
    if (changedPreset) this.rt.clear();
    this.clips = new Map((preset.clips ?? []).map((c) => [c.id, c]));
    this.clipTracks = new Map();
    for (const c of preset.clips ?? []) for (const tr of c.tracks) {
      if (!this.clipTracks.has(tr.componentId)) this.clipTracks.set(tr.componentId, []);
      this.clipTracks.get(tr.componentId)!.push({ clip: c, track: tr });
    }
    // Hands: keep state across edits of the same view; a new view/preset starts at home.
    const handsKey = `${preset.id}/${preset.activeViewId}`;
    if (handsKey !== this.handsKey) this.idleStart = now; // idle animations restart with a new view/preset
    const old = handsKey === this.handsKey ? this.hands : new Map<string, HandController>();
    this.handsKey = handsKey;
    const rig = indexRig(preset.components);
    const rest = computeWorlds(rig);
    this.hands = new Map((preset.hands ?? []).map((h) => {
      const poses = anchorPoses(rig, rest, h);
      const c = old.get(h.id);
      if (c) { c.setPoses(h, poses); return [h.id, c]; }
      return [h.id, new HandController(h, poses)];
    }));
    // Which mappings are a hand's interaction animations (they touch the hand part or anything attached to it)
    const handOf = new Map<string, HandController>();
    for (const h of this.hands.values()) if (rig.byId.has(h.def.componentId)) for (const id of [h.def.componentId, ...descendants(rig, h.def.componentId)]) if (!handOf.has(id)) handOf.set(id, h);
    this.lockHands = new Map();
    for (const m of this.mappings) {
      if (m.trigger.type === "hand") continue;
      const parts = m.clipId ? this.clips.get(m.clipId)?.tracks.map((t) => t.componentId) ?? []
        : m.poseId ? poses.get(m.poseId)?.entries.map((e) => e.componentId) ?? [] : [m.componentId];
      const hs = [...new Set(parts.map((id) => handOf.get(id)).filter((h): h is HandController => !!h))];
      if (hs.length) this.lockHands.set(m.id, hs);
    }
    // Drop runtimes for deleted mappings; keep others so edits don't flicker.
    const ids = new Set(this.mappings.map((m) => m.id));
    for (const id of [...this.rt.keys()]) if (!ids.has(id)) this.rt.delete(id);
    this.evaluate(now);
  }

  private runtime(id: string): MappingRuntime {
    let r = this.rt.get(id);
    if (!r) {
      r = { cond: false, since: 0, until: 0, toggled: false, releaseUntil: 0, releasedAt: -Infinity };
      this.rt.set(id, r);
    }
    return r;
  }

  private artSetOk(m: Mapping) {
    return !m.artSetId || m.artSetId === this.preset?.activeArtSetId;
  }

  /** Feed one input event. Returns true if anything may have changed visually. */
  handle(ev: InputEvent, now = performance.now()): boolean {
    switch (ev.type) {
      case "key":
        if (ev.down) this.keys.add(ev.code); else this.keys.delete(ev.code);
        this.keyTimes.set(ev.code, now);
        break;
      case "any":
        this.anyCount = ev.count;
        break;
      case "mouse":
        if (ev.down) this.buttons.add(ev.button); else this.buttons.delete(ev.button);
        this.lastMouseActivity = now;
        break;
      case "wheel":
        this.lastMouseActivity = now;
        this.pulse((t) => t.type === "wheel" && (t.dir === ev.dir || t.dir === "any"), now, this.preset?.mouse.scrollMs ?? 250);
        return true;
      case "pos": {
        const moved = !this.pos || this.pos.x !== ev.x || this.pos.y !== ev.y;
        if (moved && this.pos) this.lastMouseActivity = now; // the first sample isn't movement
        this.pos = { x: ev.x, y: ev.y };
        if (moved) this.lastMove = now;
        break;
      }
      case "trigger":
        this.pulse(null, now, 0, ev.id);
        return true;
      case "hand": {
        const h = this.hands.get(ev.hand);
        if (h) h.override = ev.anchor && h.anchor(ev.anchor) ? ev.anchor : null;
        break;
      }
      case "pen":
        this.pen = {
          near: ev.near, contact: ev.contact, pressure: Math.max(0, Math.min(1, ev.pressure)),
          // privacy mode sends no position: keep the last one
          x: ev.x ?? this.pen.x, y: ev.y ?? this.pen.y, tiltX: ev.tiltX, tiltY: ev.tiltY, buttons: new Set(ev.buttons),
        };
        this.lastPenActivity = now;
        break;
      case "held":
        this.keys = new Set(ev.keys);
        this.buttons = new Set(ev.buttons);
        this.anyCount = ev.any;
        break;
      case "reset":
        this.keys.clear();
        this.buttons.clear();
        this.anyCount = 0;
        this.keyTimes.clear();
        this.lastMouseActivity = -Infinity;
        this.pen = PEN_REST();
        this.lastPenActivity = -Infinity;
        for (const r of this.rt.values()) {
          r.cond = false; r.until = 0; r.toggled = false; r.releaseUntil = 0;
        }
        for (const h of this.hands.values()) h.reset(now);
        return true;
    }
    this.evaluate(now);
    return true;
  }

  condition(t: Trigger, now: number): boolean {
    switch (t.type) {
      case "key": return this.keys.has(t.key);
      case "combo": return t.keys.length > 0 && t.keys.every((k) => this.keys.has(k));
      case "group": {
        const g = this.groupKeys.get(t.groupId);
        if (!g) return false;
        for (const k of this.keys) if (g.has(k)) return true;
        return false;
      }
      case "anyKey": return this.anyCount > 0 || this.keys.size > 0;
      case "mouse": return this.buttons.has(t.button);
      case "mouseAny": return this.buttons.size > 0;
      case "hand": {
        const h = this.hands.get(t.handId);
        return !!h && h.target === t.anchorId && (t.state === "moving" ? h.moving : !h.moving);
      }
      case "mouseMove": return now - this.lastMove < (this.preset?.mouse.idleMs ?? 300);
      case "pen":
        if (t.state === "near") return this.pen.near;
        if (t.state === "hover") return this.pen.near && !this.pen.contact;
        return this.pen.contact && this.pen.pressure >= t.minPressure;
      case "penButton": return this.pen.buttons.has(t.button);
      default: return false; // wheel + manual are impulses
    }
  }

  private minDisplay(m: Mapping): number {
    if (m.trigger.type === "mouse") return this.preset?.mouse.clickMs ?? 0;
    return 0;
  }

  private oneShotLength(m: Mapping): number {
    const clip = m.clipId ? this.clips.get(m.clipId) : undefined;
    if (clip) return (m.duration > 0 ? m.duration : clip.durationMs) / this.speed();
    if (m.duration > 0) return m.duration / this.speed();
    const a = m.assetId ? this.assets.get(m.assetId) : undefined;
    if (a && a.kind !== "image") return (a.frameCount / Math.max(0.1, a.fps)) * 1000 / this.speed();
    return 300;
  }

  speed() {
    return this.preset?.animation.speed ?? 1;
  }

  private rise(m: Mapping, r: MappingRuntime, now: number) {
    r.since = now;
    if (m.behavior === "oneshot") r.until = now + this.oneShotLength(m);
    else if (m.behavior === "toggle") r.toggled = !r.toggled;
  }

  private fall(m: Mapping, r: MappingRuntime, now: number) {
    r.releasedAt = now;
    if (m.behavior === "hold") {
      r.until = Math.max(r.until, r.since + this.minDisplay(m));
      if (m.releaseAssetId) r.releaseUntil = Math.max(now, r.until) + m.releaseMs / this.speed();
    }
  }

  /** Impulse triggers (wheel ticks, manual triggers) rise and fall instantly. */
  private pulse(match: ((t: Trigger) => boolean) | null, now: number, holdMs: number, id?: string) {
    if (!this.preset) return;
    for (const m of this.mappings) {
      if (!m.enabled || !this.artSetOk(m)) continue;
      const hit = id ? m.id === id : match!(m.trigger);
      if (!hit || this.travelLocked(m)) continue; // a tick during travel is over before the hand arrives
      const r = this.runtime(m.id);
      if (m.behavior === "hold" && id) {
        // A manual "hold" mapping acts as an on/off switch.
        r.toggled = !r.toggled;
        r.since = now;
        continue;
      }
      this.rise(m, r, now);
      if (m.behavior === "hold") {
        r.until = Math.max(r.until, now + Math.max(holdMs, m.duration) / this.speed());
        if (m.releaseAssetId) r.releaseUntil = r.until + m.releaseMs / this.speed();
      }
    }
  }

  /** Re-evaluates trigger conditions and fires edges. Call after input and on animation frames. */
  evaluate(now: number) {
    if (!this.preset) return;
    // Hands first: routing reads only the input, and mappings need to know where each hand is right now.
    this.handsBusy = false;
    const inp = { keys: this.keys, keyTimes: this.keyTimes, groupKeys: this.groupKeys, mouseButtonsDown: this.buttons.size > 0, lastMouse: this.lastMouseActivity, penNear: this.pen.near, lastPen: this.lastPenActivity };
    for (const h of this.hands.values()) if (h.update(now, inp)) this.handsBusy = true;
    this.lockedHands = new Set([...this.hands.values()].filter((h) => h.travelLocked(this.preset!.animation.travelLock)));
    for (const m of this.mappings) {
      if (!m.enabled) continue;
      const locked = this.travelLocked(m);
      if (locked) {
        // While the hand travels its interaction animations wait. An input still held when it
        // arrives starts fresh then (a new rising edge); one released on the way never plays.
        const r = this.runtime(m.id);
        r.until = Math.min(r.until, now);
        r.releaseUntil = 0;
      }
      if (m.trigger.type === "wheel" || m.trigger.type === "manual") continue;
      const r = this.runtime(m.id);
      const c = !locked && this.artSetOk(m) && this.condition(m.trigger, now);
      if (c && !r.cond) this.rise(m, r, now);
      else if (!c && r.cond) this.fall(m, r, now);
      r.cond = c;
    }
    this.updatePlays(now);
  }

  /** Animation Travel Lock: is this mapping held back because its hand is travelling? */
  travelLocked(m: Mapping): boolean {
    if (!this.lockedHands.size) return false;
    for (const h of this.lockHands.get(m.id) ?? []) if (this.lockedHands.has(h)) return true;
    return false;
  }

  /** Which clips are playing right now, from when, and how strongly (fade in/out). */
  private updatePlays(now: number) {
    const plays = new Map<string, Play[]>();
    const add = (clipId: string, p: Play) => { if (!plays.has(clipId)) plays.set(clipId, []); plays.get(clipId)!.push(p); };
    const speed = this.speed();
    for (const c of this.clips.values()) if (c.idle) add(c.id, { elapsed: (now - this.idleStart) * speed, weight: 1, priority: c.priority, start: this.idleStart });
    for (const m of this.mappings) {
      if (!m.clipId || !m.enabled || !this.clips.has(m.clipId)) continue;
      const r = this.rt.get(m.id);
      if (!r) continue;
      const fade = this.live.animationsEnabled ? m.transitionMs : 0;
      const clip = this.clips.get(m.clipId)!;
      if (this.isActive(m, now)) {
        add(m.clipId, { elapsed: (now - r.since) * speed, weight: fade > 0 ? Math.min(1, (now - r.since) / fade) : 1, priority: m.priority + clip.priority, start: r.since });
        continue;
      }
      // fading out: hold the frame at the moment it stopped
      const stopped = m.behavior === "oneshot" ? r.until : r.releasedAt;
      if (fade > 0 && Number.isFinite(stopped) && stopped > r.since && now < stopped + fade) {
        add(m.clipId, { elapsed: (stopped - r.since) * speed, weight: 1 - (now - stopped) / fade, priority: m.priority + clip.priority, start: r.since });
      }
    }
    const pv = this.previewClip;
    if (pv && this.clips.has(pv.clipId)) add(pv.clipId, { elapsed: pv.at ?? (now - pv.start) * speed, weight: 1, priority: 1e6, start: pv.start });
    this.plays = plays;
  }

  /**
   * Combined clip motion for one part. "add" clips are summed (weighted by
   * their fade); among "override" clips touching the part the highest
   * priority wins. The image comes from the strongest play that sets one.
   */
  clipDelta(componentId: string): ClipSample | null {
    const tracks = this.clipTracks.get(componentId);
    if (!tracks || !this.plays.size) return null;
    let dx = 0, dy = 0, rotation = 0, scale = 1, opacity = 1, any = false;
    let over: { s: ClipSample; w: number; prio: number; start: number } | null = null;
    let asset: { id: string | null; prio: number } | undefined;
    for (const { clip, track } of tracks) {
      for (const p of this.plays.get(clip.id) ?? []) {
        const smp = sampleTrack(track, clipTime(clip, p.elapsed));
        any = true;
        if (smp.assetId !== undefined && (!asset || p.priority >= asset.prio)) asset = { id: smp.assetId, prio: p.priority };
        if (clip.blend === "override") {
          if (!over || p.priority > over.prio || (p.priority === over.prio && p.start > over.start)) over = { s: smp, w: p.weight, prio: p.priority, start: p.start };
          continue;
        }
        dx += smp.dx * p.weight; dy += smp.dy * p.weight; rotation += smp.rotation * p.weight;
        scale *= 1 + (smp.scale - 1) * p.weight; opacity *= 1 + (smp.opacity - 1) * p.weight;
      }
    }
    if (!any) return null;
    if (over) {
      dx += over.s.dx * over.w; dy += over.s.dy * over.w; rotation += over.s.rotation * over.w;
      scale *= 1 + (over.s.scale - 1) * over.w; opacity *= 1 + (over.s.opacity - 1) * over.w;
    }
    return { dx, dy, rotation, scale, opacity, assetId: asset?.id };
  }

  private handsBusy = false;

  private bindsByPart = new Map<string, Mapping[]>();

  /** True while any of a part's own bindings is active (used to light up key labels). */
  bindActive(componentId: string, now: number): boolean {
    return (this.bindsByPart.get(componentId) ?? []).some((m) => this.isActive(m, now));
  }

  /**
   * Routed pose for a hand's root part (overrides its x/y/rotation/scale), if any.
   * `holdAtRest` (Rig Editor): only a hand sent somewhere by hand (an anchor
   * preview) moves; otherwise it stays at its Rig Editor pose so art and the
   * selection box line up.
   */
  handPose(componentId: string, holdAtRest = false): HandPose | undefined {
    for (const h of this.hands.values()) if (h.active && h.def.componentId === componentId) return holdAtRest && !h.override ? undefined : h.pose;
    return undefined;
  }

  /** Cursor-follow is suppressed for a routed hand that is away from home (e.g. on the keyboard). */
  handAway(componentId: string, holdAtRest = false): boolean {
    for (const h of this.hands.values()) if (h.active && h.def.componentId === componentId && !h.atHome && (!holdAtRest || h.override)) return true;
    return false;
  }

  isActive(m: Mapping, now: number): boolean {
    if (!m.enabled || !this.artSetOk(m)) return false;
    if (this.pinned.has(m.id)) return true;
    const r = this.rt.get(m.id);
    if (!r || this.travelLocked(m)) return false;
    switch (m.behavior) {
      case "hold": return r.cond || now < r.until || (m.trigger.type === "manual" && r.toggled);
      case "oneshot": return now < r.until;
      case "toggle": return r.toggled;
    }
  }

  private inRelease(m: Mapping, now: number) {
    const r = this.rt.get(m.id);
    return !!r && !!m.releaseAssetId && now < r.releaseUntil && !this.isActive(m, now) && this.artSetOk(m);
  }

  swap(assetId: string | null): string | null {
    if (!assetId || !this.preset) return assetId;
    const set = this.preset.artSets.find((s) => s.id === this.preset!.activeArtSetId);
    return set?.swaps[assetId] ?? assetId;
  }

  /** What a component shows right now: its base image + motion, and any overlays. */
  resolve(componentId: string, idleAsset: string | null, now: number): ResolvedLayer {
    let winner: Contribution | null = null;
    let winnerSince = -1;
    let winnerIsRelease = false;
    let add = { x: 0, y: 0, r: 0, s: 1, t: null as Mapping | null };
    const overlays: ResolvedSprite[] = [];
    for (const c of this.byTarget.get(componentId) ?? []) {
      const m = c.m;
      const active = this.isActive(m, now);
      if (m.mode === "overlay") {
        // Overlays are always listed (visible or not) so they can fade out.
        if (!m.enabled) continue;
        const r = this.rt.get(m.id);
        overlays.push({
          key: m.id, assetId: this.swap(c.assetId), start: r?.since ?? 0, loop: m.loop,
          offsetX: c.offsetX, offsetY: c.offsetY, rotate: c.rotate, scale: c.scale,
          transitionMs: m.transitionMs, easing: m.easing, visible: active,
        });
        continue;
      }
      if (m.mode === "additive") {
        // Additive motion stacks on top of whatever wins (or the idle pose).
        if (active) add = { x: add.x + c.offsetX, y: add.y + c.offsetY, r: add.r + c.rotate, s: add.s * c.scale, t: m };
        continue;
      }
      const release = !active && !c.fromPose && this.inRelease(m, now);
      if (!active && !release) continue;
      const since = this.rt.get(m.id)?.since ?? 0;
      if (!winner || m.priority > winner.m.priority || (m.priority === winner.m.priority && since > winnerSince)) {
        winner = c;
        winnerSince = since;
        winnerIsRelease = release;
      }
    }
    let base: ResolvedSprite;
    if (winner) {
      const m = winner.m;
      const asset = winnerIsRelease ? m.releaseAssetId : winner.keepImage ? idleAsset : winner.assetId;
      base = {
        key: "base", assetId: this.swap(asset), start: winnerSince, loop: m.loop,
        offsetX: winner.offsetX + add.x, offsetY: winner.offsetY + add.y, rotate: winner.rotate + add.r, scale: winner.scale * add.s,
        transitionMs: m.transitionMs, easing: m.easing, visible: asset !== null,
      };
    } else {
      const last = add.t ?? this.lastMotion(componentId);
      base = {
        key: "base", assetId: this.swap(idleAsset), start: 0, loop: true,
        offsetX: add.x, offsetY: add.y, rotate: add.r, scale: add.s,
        transitionMs: last?.transitionMs ?? 0, easing: last?.easing ?? "ease-out", visible: idleAsset !== null,
      };
    }
    return { base, overlays };
  }

  /** Returning to rest uses the transition of the state that just ended. */
  private lastMotion(componentId: string): Mapping | null {
    let best = 0, t: Mapping | null = null;
    for (const c of this.byTarget.get(componentId) ?? []) {
      if (c.m.mode !== "overlay") {
        const s = this.rt.get(c.m.id)?.since ?? 0;
        if (s >= best) { best = s; t = c.m; }
      }
    }
    return t;
  }

  /** True while something time-based is still running (needs more frames). */
  busy(now: number): boolean {
    if (!this.preset) return false;
    if (now - this.lastMove < (this.preset.mouse.idleMs ?? 300) + 50) return true;
    for (const r of this.rt.values()) if (r.until > now || r.releaseUntil > now) return true;
    if (this.handsBusy) return true;
    if (this.plays.size) return true;
    return false;
  }

  /** Cursor position mapped into [-1, 1] with dead zone and sensitivity applied. */
  cursorNormalized(screen: { x: number; y: number; w: number; h: number }): { x: number; y: number } {
    if (!this.pos || !this.preset) return { x: 0, y: 0 };
    const b = this.preset.mouse.bounds.auto ? screen : this.preset.mouse.bounds;
    const shape = (v: number) => {
      const dz = this.preset!.mouse.deadzone;
      const s = Math.sign(v) * Math.max(0, Math.abs(v) - dz) / (1 - dz || 1);
      return Math.max(-1, Math.min(1, s * this.preset!.mouse.sensitivity));
    };
    const nx = ((this.pos.x - b.x) / Math.max(1, b.w)) * 2 - 1;
    const ny = ((this.pos.y - b.y) / Math.max(1, b.h)) * 2 - 1;
    return { x: shape(Math.max(-1, Math.min(1, nx))), y: shape(Math.max(-1, Math.min(1, ny))) };
  }

  /** Pen position mapped into [-1, 1] across the tablet surface. */
  penNormalized(): { x: number; y: number } {
    return { x: this.pen.x * 2 - 1, y: this.pen.y * 2 - 1 };
  }

  /** Mappings currently active (for the editor's live highlighting). */
  activeMappingIds(now = performance.now()): Set<string> {
    const out = new Set<string>();
    for (const m of this.preset?.mappings ?? []) if (this.isActive(m, now)) out.add(m.id);
    return out;
  }
}
