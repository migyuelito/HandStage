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

import type { Asset, Easing, InputEvent, Library, LiveSettings, Mapping, Preset, Trigger } from "./types";

export interface MappingRuntime {
  cond: boolean;      // trigger condition currently true
  since: number;      // last activation time (ms)
  until: number;      // active until (one-shots, minimum display, pulses)
  toggled: boolean;
  releaseUntil: number;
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
  rt = new Map<string, MappingRuntime>();
  /** Preview-only: mappings forced on without any input (never set in the OBS overlay). */
  pinned = new Set<string>();
  private groupKeys = new Map<string, Set<string>>();
  /** componentId -> mappings targeting it (built once per config, overlays sorted by priority). */
  private byTarget = new Map<string, Mapping[]>();

  setPreset(preset: Preset, library: Library) {
    const changedPreset = this.preset?.id !== preset.id;
    this.preset = preset;
    this.assets = new Map(library.assets.map((a) => [a.id, a]));
    this.groupKeys = new Map(preset.groups.map((g) => [g.id, new Set(g.keys)]));
    this.byTarget = new Map();
    for (const m of [...preset.mappings].sort((a, b) => a.priority - b.priority)) {
      if (!this.byTarget.has(m.componentId)) this.byTarget.set(m.componentId, []);
      this.byTarget.get(m.componentId)!.push(m);
    }
    if (changedPreset) this.rt.clear();
    // Drop runtimes for deleted mappings; keep others so edits don't flicker.
    const ids = new Set(preset.mappings.map((m) => m.id));
    for (const id of [...this.rt.keys()]) if (!ids.has(id)) this.rt.delete(id);
    this.evaluate(performance.now());
  }

  private runtime(id: string): MappingRuntime {
    let r = this.rt.get(id);
    if (!r) {
      r = { cond: false, since: 0, until: 0, toggled: false, releaseUntil: 0 };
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
        break;
      case "any":
        this.anyCount = ev.count;
        break;
      case "mouse":
        if (ev.down) this.buttons.add(ev.button); else this.buttons.delete(ev.button);
        break;
      case "wheel":
        this.pulse((t) => t.type === "wheel" && t.dir === ev.dir, now, this.preset?.mouse.scrollMs ?? 250);
        return true;
      case "pos": {
        const moved = !this.pos || this.pos.x !== ev.x || this.pos.y !== ev.y;
        this.pos = { x: ev.x, y: ev.y };
        if (moved) this.lastMove = now;
        break;
      }
      case "trigger":
        this.pulse(null, now, 0, ev.id);
        return true;
      case "held":
        this.keys = new Set(ev.keys);
        this.buttons = new Set(ev.buttons);
        this.anyCount = ev.any;
        break;
      case "reset":
        this.keys.clear();
        this.buttons.clear();
        this.anyCount = 0;
        for (const r of this.rt.values()) {
          r.cond = false; r.until = 0; r.toggled = false; r.releaseUntil = 0;
        }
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
      case "mouseMove": return now - this.lastMove < (this.preset?.mouse.idleMs ?? 300);
      default: return false; // wheel + manual are impulses
    }
  }

  private minDisplay(m: Mapping): number {
    if (m.trigger.type === "mouse") return this.preset?.mouse.clickMs ?? 0;
    return 0;
  }

  private oneShotLength(m: Mapping): number {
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
    if (m.behavior === "hold") {
      r.until = Math.max(r.until, r.since + this.minDisplay(m));
      if (m.releaseAssetId) r.releaseUntil = Math.max(now, r.until) + m.releaseMs / this.speed();
    }
  }

  /** Impulse triggers (wheel ticks, manual triggers) rise and fall instantly. */
  private pulse(match: ((t: Trigger) => boolean) | null, now: number, holdMs: number, id?: string) {
    if (!this.preset) return;
    for (const m of this.preset.mappings) {
      if (!m.enabled || !this.artSetOk(m)) continue;
      const hit = id ? m.id === id : match!(m.trigger);
      if (!hit) continue;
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
    for (const m of this.preset.mappings) {
      if (!m.enabled) continue;
      if (m.trigger.type === "wheel" || m.trigger.type === "manual") continue;
      const r = this.runtime(m.id);
      const c = this.artSetOk(m) && this.condition(m.trigger, now);
      if (c && !r.cond) this.rise(m, r, now);
      else if (!c && r.cond) this.fall(m, r, now);
      r.cond = c;
    }
  }

  isActive(m: Mapping, now: number): boolean {
    if (!m.enabled || !this.artSetOk(m)) return false;
    if (this.pinned.has(m.id)) return true;
    const r = this.rt.get(m.id);
    if (!r) return false;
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
    let winner: Mapping | null = null;
    let winnerSince = -1;
    let winnerIsRelease = false;
    const overlays: ResolvedSprite[] = [];
    const p = this.preset;
    if (p) {
      for (const m of this.byTarget.get(componentId) ?? []) {
        const active = this.isActive(m, now);
        if (m.mode === "overlay") {
          // Overlays are always listed (visible or not) so they can fade out.
          if (!m.enabled) continue;
          const r = this.rt.get(m.id);
          overlays.push({
            key: m.id, assetId: this.swap(m.assetId), start: r?.since ?? 0, loop: m.loop,
            offsetX: m.offsetX, offsetY: m.offsetY, rotate: m.rotate, scale: m.scale,
            transitionMs: m.transitionMs, easing: m.easing, visible: active,
          });
          continue;
        }
        const release = !active && this.inRelease(m, now);
        if (!active && !release) continue;
        const since = this.rt.get(m.id)?.since ?? 0;
        if (!winner || m.priority > winner.priority || (m.priority === winner.priority && since > winnerSince)) {
          winner = m;
          winnerSince = since;
          winnerIsRelease = release;
        }
      }
    }
    let base: ResolvedSprite;
    if (winner) {
      const asset = winnerIsRelease
        ? winner.releaseAssetId
        : winner.keepImage ? idleAsset : winner.assetId;
      base = {
        key: "base", assetId: this.swap(asset), start: winnerSince, loop: winner.loop,
        offsetX: winner.offsetX, offsetY: winner.offsetY, rotate: winner.rotate, scale: winner.scale,
        transitionMs: winner.transitionMs, easing: winner.easing, visible: asset !== null,
      };
    } else {
      const last = this.lastReplace(componentId);
      base = {
        key: "base", assetId: this.swap(idleAsset), start: 0, loop: true,
        offsetX: 0, offsetY: 0, rotate: 0, scale: 1, transitionMs: last?.transitionMs ?? 0, easing: last?.easing ?? "ease-out", visible: idleAsset !== null,
      };
    }
    return { base, overlays };
  }

  /** Returning to idle uses the transition of the mapping that just ended. */
  private lastReplace(componentId: string): Mapping | null {
    let best = 0, t: Mapping | null = null;
    for (const m of this.byTarget.get(componentId) ?? []) {
      if (m.mode === "replace") {
        const s = this.rt.get(m.id)?.since ?? 0;
        if (s >= best) { best = s; t = m; }
      }
    }
    return t;
  }

  /** True while something time-based is still running (needs more frames). */
  busy(now: number): boolean {
    if (!this.preset) return false;
    if (now - this.lastMove < (this.preset.mouse.idleMs ?? 300) + 50) return true;
    for (const r of this.rt.values()) if (r.until > now || r.releaseUntil > now) return true;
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

  /** Mappings currently active (for the editor's live highlighting). */
  activeMappingIds(now = performance.now()): Set<string> {
    const out = new Set<string>();
    for (const m of this.preset?.mappings ?? []) if (this.isActive(m, now)) out.add(m.id);
    return out;
  }
}
