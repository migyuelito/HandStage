// DOM renderer shared by the OBS overlay and the control panel preview.
//
// Rendering is FLAT: every component is drawn as one absolutely positioned
// sprite directly under the stage, placed with a CSS transform computed from
// its world transform (see rig.ts). This is what makes selective inheritance,
// pivots and attachment points possible, and it keeps large rigs cheap.
//
// Performance notes:
// * Each sprite caches its last asset / transform / frame and only touches the
//   DOM when a value actually changes. Hidden subtrees skip resolution.
// * Mapping motion (offset/rotate/scale) is tweened in JS, not with CSS
//   transitions, so children stay glued to parents that move every frame.
// * requestAnimationFrame only runs while something animates (frames, tweens,
//   timed states, cursor smoothing). When idle, the overlay costs ~0% CPU.

import { Engine } from "./engine";
import { artScreenRotation, computeWorlds, cssTransform, EASE, followTarget, followTilt, indexRig, localToCanvas, NO_DELTA, worldOf, type Delta, type RigIndex, type World } from "./rig";
import type { Asset, Component, InputEvent, Library, LiveSettings, Preset, ScreenRect } from "./types";

export interface RendererOptions {
  /** Base URL for artwork, e.g. "" (same origin) or "http://127.0.0.1:47913" */
  artBase: string;
  /** Preview mode draws placeholders for missing art. */
  preview?: boolean;
  onMissingAsset?: (assetId: string) => void;
}

const CSS_EASING: Record<string, string> = { "ease-out": "ease-out", linear: "linear", "ease-in-out": "ease-in-out", overshoot: "cubic-bezier(.34,1.56,.64,1)" };

export function assetUrl(base: string, asset: Asset, file = asset.files[0]) {
  return `${base}/art/${asset.id}/${encodeURIComponent(file ?? "")}`;
}

/** Pixel size of one frame of an asset (0 if unknown). */
export function assetSize(a: Asset | undefined): { w: number; h: number } {
  if (!a) return { w: 0, h: 0 };
  return a.kind === "spritesheet" ? { w: a.width / a.cols, h: a.height / a.rows } : { w: a.width, h: a.height };
}

class Sprite {
  node: HTMLImageElement | HTMLDivElement | null = null;
  private assetId: string | null | undefined = undefined;
  private asset: Asset | null = null;
  private transform = "";
  private frame = -1;
  private start = 0;
  private loop = true;
  private shown: boolean | null = null;
  private opacity = -1;
  private z = -1;
  private fade = "";
  constructor(private stage: HTMLElement, private r: Renderer, private isOverlay: boolean) {}

  setAsset(assetId: string | null, start: number, loop: boolean, now: number) {
    if (assetId !== this.assetId) {
      this.assetId = assetId;
      this.asset = assetId ? this.r.assets.get(assetId) ?? null : null;
      this.build(assetId);
      this.frame = -1;
      this.start = start || now;
    } else if (start && start !== this.start && this.asset && this.asset.kind !== "image") {
      this.start = start; // re-trigger restarts frame animations
      this.frame = -1;
    }
    this.loop = loop;
  }

  /** Places the sprite. `shown` false hides it (overlays fade via CSS opacity). */
  place(tf: string, shown: boolean, opacity: number, z: number, fadeMs = 0, easing = "ease-out") {
    if (!this.node) return;
    if (tf !== this.transform) { this.transform = tf; this.node.style.transform = tf; }
    if (z !== this.z) { this.z = z; this.node.style.zIndex = String(z); }
    if (this.isOverlay) {
      const fade = fadeMs > 0 && this.r.live.animationsEnabled ? `opacity ${fadeMs}ms ${CSS_EASING[easing] ?? "ease-out"}` : "none";
      if (fade !== this.fade) { this.fade = fade; this.node.style.transition = fade; }
    }
    const o = shown ? opacity : 0;
    if (o !== this.opacity) { this.opacity = o; this.node.style.opacity = String(o); }
    if (!this.isOverlay && shown !== this.shown) { this.shown = shown; this.node.style.visibility = shown ? "visible" : "hidden"; }
  }

  private build(assetId: string | null) {
    this.node?.remove();
    this.node = null;
    this.transform = "";
    this.shown = null;
    this.opacity = -1;
    this.z = -1;
    this.fade = "";
    if (!assetId) return;
    const a = this.asset;
    if (!a || !a.files.length) {
      this.r.reportMissing(assetId);
      if (this.r.opts.preview) this.node = this.placeholder("Missing art");
      if (this.node) this.stage.appendChild(this.node);
      return;
    }
    if (a.kind === "spritesheet") {
      const d = document.createElement("div");
      d.className = "hs-sprite";
      d.style.backgroundImage = `url("${assetUrl(this.r.opts.artBase, a)}")`;
      d.style.backgroundSize = `${a.cols * 100}% ${a.rows * 100}%`;
      d.style.width = `${Math.max(1, a.width / a.cols)}px`;
      d.style.height = `${Math.max(1, a.height / a.rows)}px`;
      this.node = d;
    } else {
      const img = document.createElement("img");
      img.className = "hs-sprite";
      img.draggable = false;
      img.decoding = "async";
      img.src = assetUrl(this.r.opts.artBase, a);
      img.onerror = () => {
        this.r.reportMissing(a.id);
        if (this.r.opts.preview && this.node === img) {
          const ph = this.placeholder("Image failed to load");
          ph.style.transform = img.style.transform;
          ph.style.zIndex = img.style.zIndex;
          img.replaceWith(ph);
          this.node = ph;
        }
      };
      this.node = img;
      if (a.kind === "frames") this.r.preload(a);
    }
    this.stage.appendChild(this.node);
  }

  private placeholder(text: string) {
    const d = document.createElement("div");
    d.className = "hs-sprite hs-missing";
    d.textContent = text;
    return d;
  }

  /** Advances frame animations. Returns true if it needs more frames. */
  tick(now: number): boolean {
    const a = this.asset;
    if (!a || !this.node || a.kind === "image") return false;
    const count = a.kind === "frames" ? a.files.length : Math.max(1, Math.min(a.frameCount, a.cols * a.rows));
    if (count <= 1) return false;
    let f = 0;
    let more = false;
    if (this.r.live.animationsEnabled && this.opacity !== 0) {
      const fps = a.fps * this.r.engine.speed();
      const raw = Math.floor(((now - this.start) / 1000) * fps);
      const loop = this.loop && a.loop;
      f = loop ? ((raw % count) + count) % count : Math.min(count - 1, Math.max(0, raw));
      more = loop || raw < count - 1;
    }
    if (f !== this.frame) {
      this.frame = f;
      if (a.kind === "frames") {
        (this.node as HTMLImageElement).src = assetUrl(this.r.opts.artBase, a, a.files[f]);
      } else {
        const col = f % a.cols, row = Math.floor(f / a.cols);
        const px = a.cols > 1 ? (col / (a.cols - 1)) * 100 : 0;
        const py = a.rows > 1 ? (row / (a.rows - 1)) * 100 : 0;
        this.node.style.backgroundPosition = `${px}% ${py}%`;
      }
    }
    return more;
  }

  destroy() {
    this.node?.remove();
  }
}

interface Tween { from: Delta; to: Delta; t0: number; dur: number; ease: string }

interface ComponentView {
  base: Sprite;
  label: HTMLDivElement | null;
  labelKey: string;
  labelTf: string;
  overlays: Map<string, Sprite>;
  cur: Delta;       // current (tweened) mapping motion
  tween: Tween | null;
  fx: number;       // smoothed cursor-follow offset
  fy: number;
  fz: number;       // smoothed follow depth
}

const sameDelta = (a: Delta, b: Delta) => a.dx === b.dx && a.dy === b.dy && a.rotation === b.rotation && a.scale === b.scale;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class Renderer {
  engine = new Engine();
  assets = new Map<string, Asset>();
  live: LiveSettings = { ...this.engine.live };
  screen: ScreenRect = { x: 0, y: 0, w: 1920, h: 1080 };
  /** Rig Editor: routed hands stay at their Rig Editor pose (except an anchor preview). */
  holdHands = false;
  stage: HTMLDivElement;
  rig: RigIndex = indexRig([]);
  private views = new Map<string, ComponentView>();
  private raf = 0;
  private preloaded = new Set<string>();
  private missing = new Set<string>();
  private resizeObs: ResizeObserver;
  private lastFrame = performance.now();
  private structureKey = "";
  private viewKey = "";
  /** Called after each processed frame. */
  onFrame?: () => void;

  constructor(private root: HTMLElement, public opts: RendererOptions) {
    this.stage = document.createElement("div");
    this.stage.className = "hs-stage";
    root.appendChild(this.stage);
    this.resizeObs = new ResizeObserver(() => this.fit());
    this.resizeObs.observe(root);
  }

  get preset(): Preset | null {
    return this.engine.preset;
  }

  setConfig(preset: Preset, library: Library, live?: LiveSettings, screen?: ScreenRect) {
    if (live) this.live = live;
    this.engine.live = this.live;
    if (screen) this.screen = screen;
    this.assets = new Map(library.assets.map((a) => [a.id, a]));
    this.missing.clear();
    const viewKey = `${preset.id}/${preset.activeViewId}`;
    const rigChanged = viewKey !== this.viewKey; // another view or preset
    const viewChanged = this.viewKey !== "" && rigChanged && this.engine.preset?.id === preset.id;
    if (viewChanged && preset.viewTransition.type === "fade" && preset.viewTransition.ms > 0 && this.live.animationsEnabled) {
      this.crossFade(preset.viewTransition.ms);
    }
    this.viewKey = viewKey;
    this.engine.setPreset(preset, library);
    this.rig = indexRig(preset.components);
    // Sprites are only rebuilt when components are added/removed or assets
    // change; moves, reparenting and reordering just update transforms / z.
    const key = JSON.stringify([preset.components.map((c) => c.id), library.assets.map((a) => [a.id, a.files, a.kind, a.cols, a.rows, a.width, a.height])]);
    if (key !== this.structureKey) {
      this.structureKey = key;
      this.build(preset.components);
    }
    if (rigChanged) {
      // a new rig starts clean: no motion carried over from parts of the old view/preset
      for (const v of this.views.values()) { v.cur = { ...NO_DELTA }; v.tween = null; v.fx = 0; v.fy = 0; v.fz = 0; }
    }
    this.stage.style.width = `${preset.canvas.width}px`;
    this.stage.style.height = `${preset.canvas.height}px`;
    this.stage.style.display = this.live.overlayVisible ? "" : "none";
    this.fit();
    this.render();
  }

  /** Fades a frozen copy of the outgoing view out while the new view fades in. */
  private crossFade(ms: number) {
    const ghost = this.stage.cloneNode(true) as HTMLDivElement;
    ghost.classList.add("hs-ghost");
    this.root.appendChild(ghost);
    this.stage.style.opacity = "0";
    const go = () => {
      ghost.style.transition = this.stage.style.transition = `opacity ${ms}ms ease-in-out`;
      ghost.style.opacity = "0";
      this.stage.style.opacity = "1";
    };
    requestAnimationFrame(() => requestAnimationFrame(go));
    // timers, not transitionend: cleanup must happen even if frames are paused
    window.setTimeout(() => { ghost.remove(); this.stage.style.opacity = "1"; this.stage.style.transition = ""; }, ms + 60);
  }

  private build(components: Component[]) {
    const keep = new Map<string, ComponentView>();
    for (const c of components) {
      const old = this.views.get(c.id);
      if (old) { old.base.destroy(); old.overlays.forEach((s) => s.destroy()); }
      // keep motion state so an asset edit doesn't make a moving part jump
      old?.label?.remove();
      keep.set(c.id, { base: new Sprite(this.stage, this, false), label: null, labelKey: "", labelTf: "", overlays: new Map(), cur: old?.cur ?? { ...NO_DELTA }, tween: null, fx: old?.fx ?? 0, fy: old?.fy ?? 0, fz: old?.fz ?? 0 });
    }
    for (const [id, v] of this.views) if (!keep.has(id)) { v.base.destroy(); v.overlays.forEach((s) => s.destroy()); v.label?.remove(); }
    this.views = keep;
  }

  fit() {
    const p = this.engine.preset;
    if (!p) return;
    const w = this.root.clientWidth || p.canvas.width;
    const h = this.root.clientHeight || p.canvas.height;
    const k = Math.min(w / p.canvas.width, h / p.canvas.height);
    const ox = (w - p.canvas.width * k) / 2;
    const oy = (h - p.canvas.height * k) / 2;
    this.stage.style.transform = `translate(${ox}px, ${oy}px) scale(${k})`;
  }

  /** Current fit scale (preview editor uses it to convert mouse deltas). */
  scale(): number {
    const p = this.engine.preset;
    if (!p) return 1;
    return Math.min((this.root.clientWidth || p.canvas.width) / p.canvas.width, (this.root.clientHeight || p.canvas.height) / p.canvas.height);
  }

  input(ev: InputEvent) {
    this.engine.handle(ev);
    this.request();
  }

  request() {
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  private render() {
    const now = performance.now();
    const dt = Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    const p = this.engine.preset;
    if (!p) return;
    this.engine.evaluate(now);
    // hidden overlay: keep the input state current but skip all drawing work
    if (!this.live.overlayVisible) return;
    let more = this.engine.busy(now);
    const cursor = this.engine.cursorNormalized(this.screen);
    const pen = this.engine.penNormalized();
    const penNow = this.engine.pen;
    const sm = p.mouse.smoothing;
    const alpha = sm <= 0 ? 1 : 1 - Math.pow(sm, dt / 16.67); // frame-rate independent smoothing
    const animOn = this.live.animationsEnabled;
    const worlds = new Map<string, World>();

    this.rig.order.forEach((c, i) => {
      const v = this.views.get(c.id);
      if (!v) return;
      const parent = c.parentId ? this.rig.byId.get(c.parentId) : undefined;
      const pw = parent ? worlds.get(parent.id) : undefined;
      if (pw && !pw.visible || !c.visible) {
        // hidden subtree: no resolution work, just hide
        worlds.set(c.id, { ...(pw ?? worldOf(c, undefined, undefined)), visible: false });
        v.base.place("", false, 0, i * 3);
        v.overlays.forEach((s) => s.place("", false, 0, i * 3 + 1));
        if (v.label) v.label.style.visibility = "hidden";
        return;
      }
      const res = this.engine.resolve(c.id, c.assetId, now);

      // tween mapping motion towards its target
      const target: Delta = { dx: res.base.offsetX, dy: res.base.offsetY, rotation: res.base.rotate, scale: res.base.scale };
      if (!v.tween || !sameDelta(v.tween.to, target)) {
        v.tween = { from: { ...v.cur }, to: target, t0: now, dur: animOn ? res.base.transitionMs : 0, ease: res.base.easing };
      }
      const tw = v.tween;
      const t = tw.dur > 0 ? Math.min(1, (now - tw.t0) / tw.dur) : 1;
      const e = (EASE[tw.ease] ?? EASE["ease-out"])(t);
      v.cur = { dx: lerp(tw.from.dx, tw.to.dx, e), dy: lerp(tw.from.dy, tw.to.dy, e), rotation: lerp(tw.from.rotation, tw.to.rotation, e), scale: lerp(tw.from.scale, tw.to.scale, e) };
      if (t < 1) more = true;

      // cursor follow (in parent space)
      let fRot = 0;
      const byPen = c.follow.source === "pen";
      if (c.follow.enabled && (byPen || (this.live.mouseMoveEnabled && !this.engine.handAway(c.id, this.holdHands)))) {
        // pen: track the pen while it is near the tablet, glide back to rest when it leaves
        const src = byPen ? (penNow.near ? pen : { x: 0, y: 0 }) : cursor;
        const g = followTarget(c.follow, src, cursor, penNow);
        const gx = g.x, gy = g.y + (byPen ? penNow.pressure * c.follow.pressure : 0), gz = g.z;
        // depth eases with the same smoothing as X / Y, so size never jumps
        v.fx += (gx - v.fx) * alpha;
        v.fy += (gy - v.fy) * alpha;
        v.fz += (gz - v.fz) * alpha;
        if (Math.abs(gx - v.fx) > 0.05 || Math.abs(gy - v.fy) > 0.05 || Math.abs(gz - v.fz) > 0.05) more = true;
        fRot = followTilt(c.follow, v.fx) + (byPen && penNow.near ? penNow.tiltX * c.follow.tilt : 0);
      } else {
        v.fx = 0; v.fy = 0; v.fz = 0;
      }

      // A routed hand's root takes its position from the hand state machine.
      const hp = this.engine.handPose(c.id, this.holdHands);
      const cc = hp ? { ...c, x: hp.x, y: hp.y, rotation: hp.rotation, scaleX: hp.scaleX, scaleY: hp.scaleY } : c;
      // animation clips add their motion on top (children follow); opacity multiplies down the tree
      const cd = this.engine.clipDelta(c.id);
      const w = worldOf(cc, parent, pw, {
        dx: v.cur.dx + v.fx + (cd?.dx ?? 0), dy: v.cur.dy + v.fy + (cd?.dy ?? 0), dz: v.fz,
        rotation: v.cur.rotation + fRot + (cd?.rotation ?? 0), scale: v.cur.scale * (cd?.scale ?? 1),
      });
      if (cd) w.opacity *= cd.opacity;
      worlds.set(c.id, w);

      v.base.setAsset(cd?.assetId !== undefined ? this.engine.swap(cd.assetId) : res.base.assetId, res.base.start, res.base.loop, now);
      v.base.place(cssTransform(w, c.pivotX, c.pivotY, undefined, c), cd?.assetId !== undefined ? cd.assetId !== null : res.base.visible, w.opacity, i * 3);
      this.placeLabel(c, v, w, i * 3 + 2, now);
      if (v.base.tick(now)) more = true;

      const seen = new Set<string>();
      for (const o of res.overlays) {
        seen.add(o.key);
        let s = v.overlays.get(o.key);
        if (!s) {
          if (!o.visible) continue; // created lazily on first activation
          s = new Sprite(this.stage, this, true);
          v.overlays.set(o.key, s);
        }
        s.setAsset(o.assetId, o.start, o.loop, now);
        s.place(cssTransform(w, c.pivotX, c.pivotY, { dx: o.offsetX, dy: o.offsetY, rotation: o.rotate, scale: o.scale }, c), o.visible, w.opacity, i * 3 + 1, o.transitionMs, o.easing);
        if (o.visible && s.tick(now)) more = true;
      }
      for (const [k, s] of v.overlays) if (!seen.has(k)) { s.destroy(); v.overlays.delete(k); }
    });
    this.onFrame?.();
    if (more) this.request();
  }

  /**
   * Key legends / drawn keycaps. Labels follow the part's position, rotation
   * and press motion, use its smallest scale (so stretched keycap art doesn't
   * distort text), and light up while the part's bound input is pressed.
   */
  private placeLabel(c: Component, v: ComponentView, w: World, z: number, now: number) {
    const lb = c.label;
    if (!lb || (!lb.text && lb.style !== "keycap")) {
      if (v.label) { v.label.remove(); v.label = null; v.labelKey = ""; v.labelTf = ""; }
      return;
    }
    if (!v.label) {
      v.label = document.createElement("div");
      this.stage.appendChild(v.label);
      v.labelKey = v.labelTf = "";
    }
    const pressed = this.engine.bindActive(c.id, now);
    const key = [lb.text, lb.color, lb.size, lb.style, lb.width, lb.height, pressed, z].join("|");
    if (key !== v.labelKey) {
      v.labelKey = key;
      const el = v.label;
      el.className = `hs-label ${lb.style}${pressed ? " pressed" : ""}`;
      el.textContent = lb.text;
      el.style.color = lb.color;
      el.style.fontSize = `${lb.size}px`;
      el.style.zIndex = String(z);
      if (lb.style === "keycap") { el.style.width = `${lb.width}px`; el.style.height = `${lb.height}px`; }
      else { el.style.width = el.style.height = ""; }
    }
    const ctr = localToCanvas(w, -c.pivotX, -c.pivotY);
    const u = Math.min(Math.abs(w.scaleX), Math.abs(w.scaleY));
    // labels turn with the art but are never mirrored (text stays readable)
    const tf = `translate(${ctr.x}px,${ctr.y}px) rotate(${artScreenRotation(w, c)}deg) scale(${u}) translate(-50%,-50%)`;
    if (tf !== v.labelTf) { v.labelTf = tf; v.label.style.transform = tf; }
    v.label.style.visibility = w.visible ? "visible" : "hidden";
    v.label.style.opacity = String(w.opacity);
  }

  preload(a: Asset) {
    if (this.preloaded.has(a.id + a.files.join())) return;
    this.preloaded.add(a.id + a.files.join());
    for (const f of a.files) {
      const i = new Image();
      i.src = assetUrl(this.opts.artBase, a, f);
    }
  }

  reportMissing(id: string) {
    if (this.missing.has(id)) return;
    this.missing.add(id);
    this.opts.onMissingAsset?.(id);
  }

  /** World transforms at rest (no input motion) — what the layout editor edits. */
  restWorlds(): Map<string, World> {
    return computeWorlds(this.rig);
  }

  /**
   * Editor box for a component in canvas space: centre, size and rotation of
   * its artwork, or the axis-aligned bounds of its descendants for art-less groups.
   */
  componentBox(id: string, worlds = this.restWorlds(), rig = this.rig): { cx: number; cy: number; w: number; h: number; rotation: number } | null {
    const c = rig.byId.get(id); // the editor passes its own (newer) rig: this.rig updates a render later
    const w = worlds.get(id);
    if (!c || !w) return null;
    const { w: aw, h: ah } = assetSize(c.assetId ? this.assets.get(c.assetId) : undefined);
    if (!c.assetId && c.label?.style === "keycap") {
      const ctr = localToCanvas(w, -c.pivotX, -c.pivotY);
      const u = Math.min(Math.abs(w.scaleX), Math.abs(w.scaleY));
      return { cx: ctr.x, cy: ctr.y, w: c.label.width * u, h: c.label.height * u, rotation: artScreenRotation(w, c) };
    }
    if (c.assetId) {
      const ctr = localToCanvas(w, -c.pivotX, -c.pivotY);
      return { cx: ctr.x, cy: ctr.y, w: (aw || 100) * Math.abs(w.scaleX), h: (ah || 100) * Math.abs(w.scaleY), rotation: artScreenRotation(w, c) };
    }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const child of rig.children.get(id) ?? []) {
      const b = this.componentBox(child.id, worlds, rig);
      if (!b) continue;
      const r = Math.max(b.w, b.h) / 2; // conservative for rotated children
      x0 = Math.min(x0, b.cx - (b.rotation ? r : b.w / 2)); x1 = Math.max(x1, b.cx + (b.rotation ? r : b.w / 2));
      y0 = Math.min(y0, b.cy - (b.rotation ? r : b.h / 2)); y1 = Math.max(y1, b.cy + (b.rotation ? r : b.h / 2));
    }
    if (!Number.isFinite(x0)) return { cx: w.x, cy: w.y, w: 60, h: 60, rotation: 0 };
    return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0, rotation: 0 };
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.stage.remove();
  }
}

/** Base CSS for the renderer (injected once). */
export const RENDERER_CSS = `
.hs-stage { position: absolute; left: 0; top: 0; transform-origin: 0 0; overflow: hidden; pointer-events: none; }
.hs-ghost { z-index: 1; }
.hs-sprite { position: absolute; left: 0; top: 0; transform-origin: 0 0; max-width: none; user-select: none; image-rendering: auto; will-change: transform; }
.hs-label { position: absolute; left: 0; top: 0; transform-origin: 0 0; white-space: nowrap; font-family: system-ui, "Segoe UI", sans-serif; font-weight: 700; pointer-events: none; display: flex; align-items: center; justify-content: center; line-height: 1; }
.hs-label.keycap { box-sizing: border-box; background: #eef0f6; border: 2px solid #8d99ae; border-bottom-width: 4px; border-radius: 7px; transition: background 60ms, border-color 60ms; }
.hs-label.keycap.pressed { background: #b3a8ff; border-color: #6a5ae0; }
.hs-label.text.pressed { filter: brightness(1.4); }
.hs-missing { width: 120px; height: 120px; border: 3px dashed #ff5c7a; color: #ff5c7a; background: rgba(255,92,122,.08);
  display: flex; align-items: center; justify-content: center; text-align: center; font: 600 13px system-ui; border-radius: 10px; }
`;

export function injectRendererCss() {
  if (document.getElementById("hs-renderer-css")) return;
  const s = document.createElement("style");
  s.id = "hs-renderer-css";
  s.textContent = RENDERER_CSS;
  document.head.appendChild(s);
}
