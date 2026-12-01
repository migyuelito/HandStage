// Validation / normalisation. Anything loaded from disk or an imported file goes
// through these so missing or wrong-typed fields never crash the renderer.

import type {
  ArtSet, Asset, ElementDef, KeyGroup, Layer, Library, Mapping, MouseConfig, Preset, Trigger,
} from "./types";

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const strOrNull = (v: unknown) => (typeof v === "string" && v ? v : null);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as any) : {});

export function normalizeTrigger(t: any): Trigger {
  const o = obj(t);
  switch (o.type) {
    case "key": return { type: "key", key: str(o.key, "Space") };
    case "combo": return { type: "combo", keys: arr<string>(o.keys).filter((k) => typeof k === "string") };
    case "group": return { type: "group", groupId: str(o.groupId) };
    case "anyKey": return { type: "anyKey" };
    case "mouse": return { type: "mouse", button: ["left", "right", "middle", "x1", "x2"].includes(o.button) ? o.button : "left" };
    case "wheel": return { type: "wheel", dir: ["up", "down", "left", "right"].includes(o.dir) ? o.dir : "up" };
    case "mouseMove": return { type: "mouseMove" };
    case "manual": return { type: "manual" };
    default: return { type: "manual" };
  }
}

export function defaultMapping(partial: Partial<Mapping> = {}): Mapping {
  return normalizeMapping({ id: uid(), name: "New mapping", ...partial });
}

export function normalizeMapping(m: any): Mapping {
  const o = obj(m);
  return {
    id: str(o.id) || uid(),
    name: str(o.name, "Mapping"),
    enabled: bool(o.enabled, true),
    trigger: normalizeTrigger(o.trigger),
    elementId: str(o.elementId),
    layerId: str(o.layerId),
    artSetId: strOrNull(o.artSetId),
    assetId: strOrNull(o.assetId),
    keepImage: bool(o.keepImage, false),
    mode: o.mode === "overlay" ? "overlay" : "replace",
    behavior: ["hold", "oneshot", "toggle"].includes(o.behavior) ? o.behavior : "hold",
    duration: num(o.duration, 150, 0, 60000),
    priority: num(o.priority, 10, -1000, 1000),
    loop: bool(o.loop, true),
    offsetX: num(o.offsetX, 0),
    offsetY: num(o.offsetY, 0),
    rotate: num(o.rotate, 0, -360, 360),
    scale: num(o.scale, 1, 0.01, 20),
    transitionMs: num(o.transitionMs, 60, 0, 5000),
    easing: ["linear", "ease-in-out", "overshoot"].includes(o.easing) ? o.easing : "ease-out",
    releaseAssetId: strOrNull(o.releaseAssetId),
    releaseMs: num(o.releaseMs, 120, 0, 10000),
  };
}

export function defaultLayer(partial: Partial<Layer> = {}): Layer {
  return normalizeLayer({ id: uid(), name: "Layer", ...partial });
}

export function normalizeLayer(l: any): Layer {
  const o = obj(l);
  return {
    id: str(o.id) || uid(),
    name: str(o.name, "Layer"),
    visible: bool(o.visible, true),
    assetId: strOrNull(o.assetId),
    offsetX: num(o.offsetX, 0),
    offsetY: num(o.offsetY, 0),
    scale: num(o.scale, 1, 0.01, 20),
    rotation: num(o.rotation, 0, -360, 360),
  };
}

export function defaultElement(partial: Partial<ElementDef> = {}): ElementDef {
  return normalizeElement({ id: uid(), name: "Element", layers: [defaultLayer({ name: "Base" })], ...partial });
}

export function normalizeElement(e: any): ElementDef {
  const o = obj(e);
  const f = obj(o.follow);
  const x = num(o.x, 200), y = num(o.y, 200), scale = num(o.scale, 1, 0.01, 20), rotation = num(o.rotation, 0, -360, 360);
  const h = obj(o.home);
  return {
    id: str(o.id) || uid(),
    name: str(o.name, "Element"),
    visible: bool(o.visible, true),
    locked: bool(o.locked, false),
    x, y, scale, rotation,
    opacity: num(o.opacity, 1, 0, 1),
    flipX: bool(o.flipX, false),
    home: { x: num(h.x, x), y: num(h.y, y), scale: num(h.scale, scale), rotation: num(h.rotation, rotation) },
    follow: {
      enabled: bool(f.enabled, false),
      rangeX: num(f.rangeX, 40, 0, 5000),
      rangeY: num(f.rangeY, 25, 0, 5000),
      rotate: num(f.rotate, 0, -90, 90),
      invertX: bool(f.invertX, false),
      invertY: bool(f.invertY, false),
    },
    layers: arr(o.layers).map(normalizeLayer),
  };
}

export function normalizeGroup(g: any): KeyGroup {
  const o = obj(g);
  return { id: str(o.id) || uid(), name: str(o.name, "Group"), color: str(o.color, "#7C6CF2"), keys: arr<string>(o.keys).filter((k) => typeof k === "string") };
}

export function normalizeArtSet(a: any): ArtSet {
  const o = obj(a);
  const swaps: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj(o.swaps))) if (typeof v === "string" && v) swaps[k] = v;
  return { id: str(o.id) || uid(), name: str(o.name, "Art set"), swaps };
}

export function normalizeMouse(m: any): MouseConfig {
  const o = obj(m);
  const b = obj(o.bounds);
  return {
    clickMs: num(o.clickMs, 120, 0, 5000),
    scrollMs: num(o.scrollMs, 260, 0, 5000),
    idleMs: num(o.idleMs, 300, 16, 10000),
    smoothing: num(o.smoothing, 0.3, 0, 0.98),
    sensitivity: num(o.sensitivity, 1, 0.05, 10),
    deadzone: num(o.deadzone, 0.01, 0, 0.45),
    bounds: { auto: bool(b.auto, true), x: num(b.x, 0), y: num(b.y, 0), w: num(b.w, 1920, 1), h: num(b.h, 1080, 1) },
  };
}

export function normalizePreset(p: any): Preset {
  const o = obj(p);
  const c = obj(o.canvas);
  let artSets = arr(o.artSets).map(normalizeArtSet);
  if (!artSets.length) artSets = [{ id: "default", name: "Default", swaps: {} }];
  const active = str(o.activeArtSetId);
  return {
    id: str(o.id) || uid(),
    name: str(o.name, "Preset"),
    schemaVersion: 1,
    canvas: { width: num(c.width, 1280, 64, 7680), height: num(c.height, 720, 64, 4320) },
    artSets,
    activeArtSetId: artSets.some((a) => a.id === active) ? active : artSets[0].id,
    elements: arr(o.elements).map(normalizeElement),
    groups: arr(o.groups).map(normalizeGroup),
    mappings: arr(o.mappings).map(normalizeMapping),
    animation: { speed: num(obj(o.animation).speed, 1, 0.1, 5) },
    mouse: normalizeMouse(o.mouse),
  };
}

export function normalizeAsset(a: any): Asset {
  const o = obj(a);
  const kind = ["image", "frames", "spritesheet"].includes(o.kind) ? o.kind : "image";
  return {
    id: str(o.id),
    name: str(o.name, "Untitled"),
    category: str(o.category),
    collection: str(o.collection),
    kind,
    files: arr<string>(o.files).filter((f) => typeof f === "string"),
    width: num(o.width, 0, 0),
    height: num(o.height, 0, 0),
    fps: num(o.fps, 12, 0.1, 120),
    loop: bool(o.loop, true),
    cols: Math.round(num(o.cols, 1, 1, 256)),
    rows: Math.round(num(o.rows, 1, 1, 256)),
    frameCount: Math.round(num(o.frameCount, 1, 1, 10000)),
    createdAt: num(o.createdAt, 0),
  };
}

export function normalizeLibrary(l: any): Library {
  const o = obj(l);
  return {
    assets: arr(o.assets).map(normalizeAsset).filter((a) => a.id),
    categories: arr<string>(o.categories).filter((c) => typeof c === "string"),
    collections: arr<string>(o.collections).filter((c) => typeof c === "string"),
  };
}

/** Problems that would make a mapping do nothing — shown in the mapping editor and diagnostics. */
export function mappingProblems(m: Mapping, p: Preset, lib: Library): string[] {
  const out: string[] = [];
  const el = p.elements.find((e) => e.id === m.elementId);
  if (!el) out.push("Target element no longer exists");
  else if (!el.layers.some((l) => l.id === m.layerId)) out.push("Target layer no longer exists");
  if (m.assetId && !lib.assets.some((a) => a.id === m.assetId)) out.push("Artwork is missing from the library");
  if (m.releaseAssetId && !lib.assets.some((a) => a.id === m.releaseAssetId)) out.push("Release artwork is missing");
  if (m.trigger.type === "group" && !p.groups.some((g) => g.id === (m.trigger as any).groupId)) out.push("Key group no longer exists");
  if (m.trigger.type === "combo" && (m.trigger as any).keys.length === 0) out.push("Combo has no keys");
  if (m.artSetId && !p.artSets.some((a) => a.id === m.artSetId)) out.push("Art set no longer exists");
  return out;
}
