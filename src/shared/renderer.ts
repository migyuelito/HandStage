// DOM renderer shared by the OBS overlay and the control panel preview.
//
// Performance notes:
// * Elements/layers are real DOM nodes positioned with CSS transforms
//   (GPU-composited). Nothing re-renders wholesale on input.
// * Each sprite caches its last asset / transform / frame and only touches the
//   DOM when a value actually changes.
// * requestAnimationFrame only runs while something is animating (frame
//   sequences, timed one-shots, cursor smoothing). When idle, the overlay
//   costs ~0% CPU. Animated GIF/WebP play natively without any JS.

import { Engine, type ResolvedSprite } from "./engine";
import type { Asset, ElementDef, InputEvent, Library, LiveSettings, Preset, ScreenRect } from "./types";

export interface RendererOptions {
  /** Base URL for artwork, e.g. "" (same origin) or "http://127.0.0.1:47913" */
  artBase: string;
  /** Preview mode draws placeholders for missing art and element outlines. */
  preview?: boolean;
  onMissingAsset?: (assetId: string) => void;
}

const EASING: Record<string, string> = { "ease-out": "ease-out", linear: "linear", "ease-in-out": "ease-in-out", overshoot: "cubic-bezier(.34,1.56,.64,1)" };

export function assetUrl(base: string, asset: Asset, file = asset.files[0]) {
  return `${base}/art/${asset.id}/${encodeURIComponent(file ?? "")}`;
}

class Sprite {
  node: HTMLImageElement | HTMLDivElement | null = null;
  private assetId: string | null | undefined = undefined;
  private asset: Asset | null = null;
  private transform = "";
  private frame = -1;
  private start = 0;
  private loop = true;
  private visible: boolean | null = null;
  private transition = -1;
  private easing = "";
  constructor(private host: HTMLElement, private r: Renderer, private isOverlay: boolean) {}

  set(s: ResolvedSprite, now: number) {
    if (s.assetId !== this.assetId) {
      this.assetId = s.assetId;
      this.asset = s.assetId ? this.r.assets.get(s.assetId) ?? null : null;
      this.build(s.assetId);
      this.frame = -1;
      this.start = s.start || now;
    } else if (s.start && s.start !== this.start && this.asset && this.asset.kind !== "image") {
      this.start = s.start; // re-trigger restarts frame animations
      this.frame = -1;
    }
    this.loop = s.loop;
    if (!this.node) return;
    const animOn = this.r.live.animationsEnabled;
    const tms = animOn ? s.transitionMs : 0;
    if (tms !== this.transition || s.easing !== this.easing) {
      this.easing = s.easing;
      this.transition = tms;
      const ease = EASING[s.easing] ?? "ease-out";
      this.node.style.transition = tms > 0 ? `transform ${tms}ms ${ease}, opacity ${tms}ms ${ease}` : "none";
    }
    const tf = `translate(-50%,-50%) translate(${s.offsetX}px,${s.offsetY}px) rotate(${s.rotate}deg) scale(${s.scale})`;
    if (tf !== this.transform) {
      this.transform = tf;
      this.node.style.transform = tf;
    }
    if (s.visible !== this.visible) {
      this.visible = s.visible;
      this.node.style.opacity = s.visible ? "1" : "0";
      if (!this.isOverlay) this.node.style.visibility = s.visible ? "visible" : "hidden";
    }
  }

  private build(assetId: string | null) {
    this.node?.remove();
    this.node = null;
    if (!assetId) return;
    const a = this.asset;
    if (!a || !a.files.length) {
      this.r.reportMissing(assetId);
      if (this.r.opts.preview) this.node = this.placeholder("Missing art");
      if (this.node) this.host.appendChild(this.node);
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
          img.replaceWith(ph);
          this.node = ph;
        }
      };
      this.node = img;
      if (a.kind === "frames") this.r.preload(a);
    }
    this.node.style.opacity = "1";
    this.transform = "";
    this.visible = null;
    this.transition = -1;
    this.host.appendChild(this.node);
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
    if (this.r.live.animationsEnabled && this.visible !== false) {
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

interface LayerView {
  id: string;
  node: HTMLDivElement;
  base: Sprite;
  overlays: Map<string, Sprite>;
}

interface ElementView {
  def: ElementDef;
  node: HTMLDivElement;
  layers: LayerView[];
  fx: number; // smoothed follow offset
  fy: number;
  lastTf: string;
}

export class Renderer {
  engine = new Engine();
  assets = new Map<string, Asset>();
  live: LiveSettings = { ...this.engine.live };
  screen: ScreenRect = { x: 0, y: 0, w: 1920, h: 1080 };
  stage: HTMLDivElement;
  private views: ElementView[] = [];
  private raf = 0;
  private preloaded = new Set<string>();
  private missing = new Set<string>();
  private resizeObs: ResizeObserver;
  private lastFrame = performance.now();
  private structureKey = "";
  /** Called after each processed frame (used for the editor's live highlights). */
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
    this.engine.setPreset(preset, library);
    // Rebuild DOM only when the element/layer structure or assets change;
    // position-only edits just update transforms.
    const key = JSON.stringify([
      preset.elements.map((e) => [e.id, e.layers.map((l) => l.id)]),
      library.assets.map((a) => [a.id, a.files, a.kind, a.cols, a.rows, a.width, a.height]),
    ]);
    if (key !== this.structureKey) {
      this.structureKey = key;
      this.build(preset);
    } else {
      for (const v of this.views) v.def = preset.elements.find((e) => e.id === v.def.id)!;
    }
    this.stage.style.width = `${preset.canvas.width}px`;
    this.stage.style.height = `${preset.canvas.height}px`;
    this.stage.style.display = this.live.overlayVisible ? "" : "none";
    this.fit();
    this.render(true);
  }

  private build(preset: Preset) {
    for (const v of this.views) {
      for (const l of v.layers) { l.base.destroy(); l.overlays.forEach((s) => s.destroy()); }
      v.node.remove();
    }
    this.views = preset.elements.map((def) => {
      const node = document.createElement("div");
      node.className = "hs-element";
      node.dataset.id = def.id;
      this.stage.appendChild(node);
      const layers = def.layers.map((l) => {
        const ln = document.createElement("div");
        ln.className = "hs-layer";
        node.appendChild(ln);
        return { id: l.id, node: ln, base: new Sprite(ln, this, false), overlays: new Map<string, Sprite>() };
      });
      return { def, node, layers, fx: 0, fy: 0, lastTf: "" };
    });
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
      this.render(false);
    });
  }

  private render(force: boolean) {
    const now = performance.now();
    const dt = Math.min(100, now - this.lastFrame);
    this.lastFrame = now;
    const p = this.engine.preset;
    if (!p) return;
    this.engine.evaluate(now);
    let more = this.engine.busy(now);
    const cursor = this.engine.cursorNormalized(this.screen);
    // Exponential smoothing that is frame-rate independent.
    const sm = p.mouse.smoothing;
    const alpha = sm <= 0 ? 1 : 1 - Math.pow(sm, dt / 16.67);

    this.views.forEach((v, zi) => {
      const d = v.def;
      if (!d) return;
      v.node.style.zIndex = String(zi);
      v.node.style.display = d.visible ? "" : "none";
      if (!d.visible) return;
      let tx = 0, ty = 0, rot = 0;
      if (d.follow.enabled && this.live.mouseMoveEnabled) {
        const gx = cursor.x * d.follow.rangeX * (d.follow.invertX ? -1 : 1);
        const gy = cursor.y * d.follow.rangeY * (d.follow.invertY ? -1 : 1);
        v.fx += (gx - v.fx) * alpha;
        v.fy += (gy - v.fy) * alpha;
        if (Math.abs(gx - v.fx) > 0.05 || Math.abs(gy - v.fy) > 0.05) more = true;
        tx = v.fx; ty = v.fy;
        rot = d.follow.rangeX ? (v.fx / d.follow.rangeX) * d.follow.rotate : 0;
      }
      const tf = `translate(${d.x + tx}px, ${d.y + ty}px) rotate(${d.rotation + rot}deg) scale(${d.scale * (d.flipX ? -1 : 1)}, ${d.scale})`;
      if (tf !== v.lastTf || force) {
        v.lastTf = tf;
        v.node.style.transform = tf;
        v.node.style.opacity = String(d.opacity);
      }
      d.layers.forEach((ld, li) => {
        const lv = v.layers[li];
        if (!lv) return;
        lv.node.style.display = ld.visible ? "" : "none";
        lv.node.style.transform = `translate(${ld.offsetX}px, ${ld.offsetY}px) rotate(${ld.rotation}deg) scale(${ld.scale})`;
        if (!ld.visible) return;
        const res = this.engine.resolveLayer(d.id, ld.id, ld.assetId, now);
        lv.base.set(res.base, now);
        if (lv.base.tick(now)) more = true;
        const seen = new Set<string>();
        for (const o of res.overlays) {
          seen.add(o.key);
          let s = lv.overlays.get(o.key);
          if (!s) {
            if (!o.visible) continue; // create lazily on first activation
            s = new Sprite(lv.node, this, true);
            lv.overlays.set(o.key, s);
          }
          s.set(o, now);
          if (s.node) s.node.style.zIndex = "1";
          if (o.visible && s.tick(now)) more = true;
        }
        for (const [k, s] of lv.overlays) if (!seen.has(k)) { s.destroy(); lv.overlays.delete(k); }
      });
    });
    this.onFrame?.();
    if (more) this.request();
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

  /** Bounding boxes in canvas coordinates (used by the layout editor). */
  elementBox(def: ElementDef): { w: number; h: number } {
    let w = 0, h = 0;
    for (const l of def.layers) {
      const a = l.assetId ? this.assets.get(l.assetId) : undefined;
      if (!a) continue;
      const aw = a.kind === "spritesheet" ? a.width / a.cols : a.width;
      const ah = a.kind === "spritesheet" ? a.height / a.rows : a.height;
      w = Math.max(w, (aw || 100) * l.scale + Math.abs(l.offsetX) * 2);
      h = Math.max(h, (ah || 100) * l.scale + Math.abs(l.offsetY) * 2);
    }
    return { w: w || 120, h: h || 120 };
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
.hs-element { position: absolute; left: 0; top: 0; width: 0; height: 0; transform-origin: 0 0; will-change: transform; }
.hs-layer { position: absolute; left: 0; top: 0; width: 0; height: 0; }
.hs-sprite { position: absolute; left: 0; top: 0; transform-origin: 50% 50%; max-width: none; user-select: none; image-rendering: auto; }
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
