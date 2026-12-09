// Validation / normalisation. Anything loaded from disk or an imported file goes
// through these so missing or wrong-typed fields never crash the renderer.

import type {
  Anchor, ArtSet, Asset, Clip, ClipKey, Component, DeviceBind, HandDef, KeyGroup, Library, Mapping, MappingFolder, MouseConfig, PartLabel, Pose, Preset, PressState, RouteRule, RouteWhen, Trigger, View,
} from "./types";
import { repairParents } from "./rig";

/** Current preset format: 3 = anchors with targets (R2), 4 = a list of bindings per part (R5), 5 = Z depth + six-direction follow ranges. */
export const SCHEMA_VERSION = 5;

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d;
const str = (v: unknown, d = "") => (typeof v === "string" ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const strOrNull = (v: unknown) => (typeof v === "string" && v ? v : null);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as any) : {});

const penState = (v: unknown) => (v === "hover" || v === "contact" ? v : "near");

export function normalizeTrigger(t: any): Trigger {
  const o = obj(t);
  switch (o.type) {
    case "key": return { type: "key", key: str(o.key, "Space") };
    case "combo": return { type: "combo", keys: arr<string>(o.keys).filter((k) => typeof k === "string") };
    case "group": return { type: "group", groupId: str(o.groupId) };
    case "anyKey": return { type: "anyKey" };
    case "mouse": return { type: "mouse", button: ["left", "right", "middle", "x1", "x2"].includes(o.button) ? o.button : "left" };
    case "wheel": return { type: "wheel", dir: ["up", "down", "left", "right", "any"].includes(o.dir) ? o.dir : "up" };
    case "mouseAny": return { type: "mouseAny" };
    case "mouseMove": return { type: "mouseMove" };
    case "pen": return { type: "pen", state: penState(o.state), minPressure: num(o.minPressure, 0, 0, 1) };
    case "penButton": return { type: "penButton", button: str(o.button, "barrel") || "barrel" };
    case "manual": return { type: "manual" };
    case "hand": return { type: "hand", handId: str(o.handId), anchorId: str(o.anchorId), state: o.state === "at" ? "at" : "moving" };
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
    componentId: str(o.componentId) || str(o.layerId), // v1 mappings targeted layers
    poseId: strOrNull(o.poseId),
    clipId: strOrNull(o.clipId),
    artSetId: strOrNull(o.artSetId),
    assetId: strOrNull(o.assetId),
    keepImage: bool(o.keepImage, false),
    mode: o.mode === "overlay" || o.mode === "additive" ? o.mode : "replace",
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
    folderId: strOrNull(o.folderId),
  };
}

const scaleNum = (v: unknown, d: number) => {
  const n = num(v, d, -20, 20);
  return Math.abs(n) < 0.01 ? (n < 0 ? -0.01 : 0.01) : n; // never 0: it would make the art vanish and break inverse maths
};

export function defaultComponent(partial: Partial<Component> = {}): Component {
  return normalizeComponent({ id: uid(), name: "Component", type: "sprite", ...partial });
}

/** `scrollMs`: the preset's scroll display time, used to convert a pre-R5 wheel binding exactly. */
export function normalizeComponent(c: any, scrollMs = 260): Component {
  const o = obj(c);
  const id = str(o.id) || uid();
  const f = obj(o.follow);
  const inh = obj(o.inherit);
  const x = num(o.x, 0), y = num(o.y, 0), rotation = num(o.rotation, 0, -3600, 3600);
  const scaleX = scaleNum(o.scaleX, 1), scaleY = scaleNum(o.scaleY, 1);
  const h = obj(o.home);
  const dp = obj(o.depth);
  const minScale = num(dp.minScale, 0.5, 0.01, 1);
  return {
    id,
    name: str(o.name, "Component"),
    type: str(o.type, "sprite") || "sprite",
    parentId: strOrNull(o.parentId),
    attachTo: strOrNull(o.attachTo),
    visible: bool(o.visible, true),
    locked: bool(o.locked, false),
    assetId: strOrNull(o.assetId),
    x, y, rotation, scaleX, scaleY,
    // depth (v5): absent in older presets = Z 0 at the neutral depth, so nothing changes size
    z: num(o.z, 0, -100000, 100000),
    depth: {
      neutral: num(dp.neutral, 0, -100000, 100000),
      strength: num(dp.strength, 1, 0, 10),
      minScale,
      maxScale: num(dp.maxScale, 2, Math.max(1, minScale), 100),
      curve: dp.curve === "linear" ? "linear" : "perspective",
    },
    opacity: num(o.opacity, 1, 0, 1),
    pivotX: num(o.pivotX, 0),
    pivotY: num(o.pivotY, 0),
    artRotation: num(o.artRotation, 0, -3600, 3600),
    artFlipX: bool(o.artFlipX, false),
    artFlipY: bool(o.artFlipY, false),
    inherit: { position: bool(inh.position, true), rotation: bool(inh.rotation, true), scale: bool(inh.scale, true), opacity: bool(inh.opacity, true) },
    attachPoints: arr(o.attachPoints).map((a: any) => ({ id: str(obj(a).id) || uid(), name: str(obj(a).name, "Point"), x: num(obj(a).x, 0), y: num(obj(a).y, 0) })),
    home: { x: num(h.x, x), y: num(h.y, y), rotation: num(h.rotation, rotation), scaleX: scaleNum(h.scaleX, scaleX), scaleY: scaleNum(h.scaleY, scaleY) },
    follow: {
      enabled: bool(f.enabled, false),
      // v5 split each range into its two directions; older presets used one range both ways
      xNeg: num(f.xNeg, num(f.rangeX, 40, 0, 5000), 0, 5000),
      xPos: num(f.xPos, num(f.rangeX, 40, 0, 5000), 0, 5000),
      yNeg: num(f.yNeg, num(f.rangeY, 25, 0, 5000), 0, 5000),
      yPos: num(f.yPos, num(f.rangeY, 25, 0, 5000), 0, 5000),
      zNeg: num(f.zNeg, 100, 0, 100000),
      zPos: num(f.zPos, 100, 0, 100000),
      zSource: ["cursorY", "cursorX", "penPressure"].includes(f.zSource) ? f.zSource : "none",
      invertZ: bool(f.invertZ, false),
      rotate: num(f.rotate, 0, -90, 90),
      invertX: bool(f.invertX, false),
      invertY: bool(f.invertY, false),
      source: f.source === "pen" ? "pen" : "mouse",
      tilt: num(f.tilt, 0, -2, 2),
      pressure: num(f.pressure, 0, -500, 500),
    },
    bindings: Array.isArray(o.bindings)
      ? o.bindings.map((b: unknown) => ({ ...normalizeMapping(b), componentId: id }))
      : legacyBinding(o, id, scrollMs),
    label: o.label ? normalizeLabel(o.label) : null,
  };
}

/**
 * Pre-R5 parts had one binding (`bind` + `press`); it becomes the first entry
 * of `bindings` and behaves exactly as before (hold; the wheel plays for the
 * preset's scroll time). Its id is fixed so every overlay converts it alike.
 */
function legacyBinding(o: Record<string, any>, componentId: string, scrollMs: number): Mapping[] {
  const b = normalizeBind(o.bind);
  if (!b) return [];
  const pr = normalizePress(o.press);
  const trigger: Trigger =
    b.kind === "key" ? { type: "key", key: b.code }
    : b.kind === "mouse" ? (b.button === "any" ? { type: "mouseAny" } : { type: "mouse", button: b.button })
    : b.kind === "pen" ? { type: "pen", state: b.state, minPressure: b.minPressure }
    : b.kind === "penButton" ? { type: "penButton", button: b.button }
    : { type: "wheel", dir: b.dir };
  const wheel = b.kind === "wheel";
  return [{
    ...normalizeMapping({ id: "main", name: "Press" }),
    trigger, componentId, assetId: pr.assetId, keepImage: pr.mode === "replace" && pr.keepImage, mode: pr.mode,
    behavior: wheel ? "oneshot" : "hold", duration: wheel ? scrollMs : 0, priority: pr.priority, loop: true,
    offsetX: pr.dx, offsetY: pr.dy, rotate: pr.rotation, scale: pr.scale, transitionMs: pr.transitionMs, easing: pr.easing,
    releaseAssetId: pr.releaseAssetId, releaseMs: pr.releaseMs,
  }];
}

export function normalizeBind(b: unknown): DeviceBind | null {
  const o = obj(b);
  if (o.kind === "key" && str(o.code)) return { kind: "key", code: str(o.code) };
  if (o.kind === "mouse") return { kind: "mouse", button: ["left", "right", "middle", "x1", "x2", "any"].includes(o.button) ? o.button : "left" };
  if (o.kind === "wheel") return { kind: "wheel", dir: ["up", "down", "left", "right", "any"].includes(o.dir) ? o.dir : "any" };
  if (o.kind === "pen") return { kind: "pen", state: penState(o.state), minPressure: num(o.minPressure, 0, 0, 1) };
  if (o.kind === "penButton") return { kind: "penButton", button: str(o.button, "barrel") || "barrel" };
  return null;
}

export function normalizePress(p: unknown): PressState {
  const o = obj(p);
  return {
    assetId: strOrNull(o.assetId),
    keepImage: bool(o.keepImage, true),
    mode: o.mode === "overlay" ? "overlay" : "replace",
    dx: num(o.dx, 0), dy: num(o.dy, 0),
    rotation: num(o.rotation, 0, -3600, 3600),
    scale: num(o.scale, 1, 0.01, 20),
    transitionMs: num(o.transitionMs, 40, 0, 5000),
    easing: ["linear", "ease-in-out", "overshoot"].includes(o.easing) ? o.easing : "ease-out",
    releaseAssetId: strOrNull(o.releaseAssetId),
    releaseMs: num(o.releaseMs, 100, 0, 10000),
    priority: num(o.priority, 0, -1000, 1000),
  };
}

export function normalizeLabel(l: unknown): PartLabel {
  const o = obj(l);
  return {
    text: str(o.text),
    color: str(o.color, "#2b2d42"),
    size: num(o.size, 13, 4, 200),
    style: o.style === "keycap" ? "keycap" : "text",
    width: num(o.width, 34, 4, 2000),
    height: num(o.height, 34, 4, 2000),
  };
}

/**
 * Schema v1 (elements → layers) to v2 (component tree). Lossless: each element
 * becomes a group component with the same id, each layer becomes a child
 * sprite with the same id (renamed only on an id collision), and mappings are
 * retargeted from (elementId, layerId) to componentId.
 */
export function migrateV1(o: Record<string, any>): Record<string, any> {
  if (!Array.isArray(o.elements) || Array.isArray(o.components)) return o;
  const used = new Set<string>();
  const remap = new Map<string, string>(); // "elementId/layerId" -> component id
  const components: any[] = [];
  const take = (id: string) => { let v = id || uid(); while (used.has(v)) v = `${id}-${uid().slice(0, 4)}`; used.add(v); return v; };
  for (const e of o.elements.map(obj)) {
    const eid = take(str(e.id));
    const s = num(e.scale, 1, 0.01, 20), flip = bool(e.flipX, false) ? -1 : 1;
    const h = obj(e.home);
    components.push({
      id: eid, name: str(e.name, "Element"), type: "group", parentId: null, visible: bool(e.visible, true), locked: bool(e.locked, false),
      assetId: null, x: num(e.x, 200), y: num(e.y, 200), rotation: num(e.rotation, 0), scaleX: s * flip, scaleY: s, opacity: num(e.opacity, 1, 0, 1),
      home: { x: num(h.x, num(e.x, 200)), y: num(h.y, num(e.y, 200)), rotation: num(h.rotation, num(e.rotation, 0)), scaleX: num(h.scale, s) * flip, scaleY: num(h.scale, s) },
      follow: e.follow,
    });
    for (const l of arr(e.layers).map(obj)) {
      const lid = take(str(l.id));
      remap.set(`${str(e.id)}/${str(l.id)}`, lid);
      const ls = num(l.scale, 1, 0.01, 20);
      components.push({
        id: lid, name: str(l.name, "Layer"), type: "sprite", parentId: eid, visible: bool(l.visible, true), assetId: strOrNull(l.assetId),
        x: num(l.offsetX, 0), y: num(l.offsetY, 0), rotation: num(l.rotation, 0), scaleX: ls, scaleY: ls,
      });
    }
  }
  const mappings = arr(o.mappings).map((m: any) => {
    const mo = obj(m);
    return { ...mo, componentId: remap.get(`${str(mo.elementId)}/${str(mo.layerId)}`) ?? str(mo.layerId) };
  });
  const { elements: _drop, ...rest } = o;
  void _drop;
  return { ...rest, components, mappings };
}

export function normalizeComponents(list: unknown, scrollMs = 260): Component[] {
  const seen = new Set<string>();
  const comps = arr(list).map((c) => normalizeComponent(c, scrollMs)).filter((c) => (seen.has(c.id) ? false : (seen.add(c.id), true)));
  return repairParents(comps);
}

export function normalizePose(p: any): Pose {
  const o = obj(p);
  return {
    id: str(o.id) || uid(),
    name: str(o.name, "Pose"),
    entries: arr(o.entries).map((e: any) => {
      const x = obj(e);
      return {
        componentId: str(x.componentId),
        dx: num(x.dx, 0), dy: num(x.dy, 0),
        rotation: num(x.rotation, 0, -3600, 3600),
        scale: num(x.scale, 1, 0.01, 20),
        assetId: strOrNull(x.assetId),
        keepImage: bool(x.keepImage, true),
      };
    }).filter((e) => e.componentId),
  };
}

const EASINGS = ["linear", "ease-out", "ease-in-out", "overshoot"];

/**
 * `hand` / `parent` (the hand part and its parent, when known) convert anchors
 * saved before schema v3, which stored the hand part's absolute local pose:
 * they become anchors on that parent (or the canvas) at exactly the same place.
 */
export function normalizeAnchor(a: any, hand?: Component, parent?: Component): Anchor {
  const o = obj(a);
  const base = { id: str(o.id) || uid(), name: str(o.name, "Anchor"), x: num(o.x, 0), y: num(o.y, 0), rotation: num(o.rotation, 0, -3600, 3600), scaleX: scaleNum(o.scaleX, 1), scaleY: scaleNum(o.scaleY, 1) };
  if (typeof o.on === "string") {
    const partId = o.on === "part" ? strOrNull(o.partId) : null;
    const on = partId ? "part" : o.on === "canvas" ? "canvas" : "rest";
    return { ...base, on, partId, pointId: partId ? strOrNull(o.pointId) : null };
  }
  // pre-v3: rotation/scale were absolute, now they are relative to the hand part's Rig Editor pose
  const rel = {
    rotation: base.rotation - (hand?.rotation ?? 0),
    scaleX: scaleNum(base.scaleX / (hand?.scaleX || 1), 1), scaleY: scaleNum(base.scaleY / (hand?.scaleY || 1), 1),
  };
  const at = hand?.attachTo && parent ? parent.attachPoints.find((p) => p.id === hand.attachTo) : undefined;
  if (hand && parent && hand.inherit.position) return { ...base, ...rel, on: "part", partId: parent.id, pointId: at?.id ?? null };
  return { ...base, ...rel, on: "canvas", partId: null, pointId: null, x: base.x + (at?.x ?? 0), y: base.y + (at?.y ?? 0) };
}

export function normalizeRouteWhen(w: any): RouteWhen {
  const o = obj(w);
  if (o.type === "zone") return { type: "zone", groupId: str(o.groupId) };
  if (o.type === "key") return { type: "key", key: str(o.key, "Space") };
  if (o.type === "pen") return { type: "pen" };
  return { type: "mouse" };
}

export function normalizeRule(r: any): RouteRule {
  const o = obj(r);
  return {
    id: str(o.id) || uid(), name: str(o.name, "Rule"), enabled: bool(o.enabled, true),
    when: normalizeRouteWhen(o.when), anchorId: str(o.anchorId),
    priority: num(o.priority, 10, -1000, 1000), delayMs: num(o.delayMs, 0, 0, 10000), holdMs: num(o.holdMs, 400, 0, 60000),
    durationMs: num(o.durationMs, 220, 0, 10000), easing: EASINGS.includes(o.easing) ? o.easing : "ease-in-out",
    travelLock: o.travelLock === "on" || o.travelLock === "off" ? o.travelLock : "inherit",
  };
}

/** `components`: the rig the hand belongs to (needed to convert pre-v3 anchors). */
export function normalizeHand(h: any, components: Component[] = []): HandDef {
  const o = obj(h);
  const part = components.find((c) => c.id === str(o.componentId));
  const parent = part?.parentId ? components.find((c) => c.id === part.parentId) : undefined;
  const anchors = arr(o.anchors).map((a) => normalizeAnchor(a, part, parent));
  const home = str(o.homeAnchorId);
  return {
    id: str(o.id) || uid(), name: str(o.name, "Hand"), componentId: str(o.componentId), anchors,
    homeAnchorId: anchors.some((a) => a.id === home) ? home : anchors[0]?.id ?? "",
    rules: arr(o.rules).map(normalizeRule),
    returnAfterMs: num(o.returnAfterMs, 1500, 0, 600000), returnDurationMs: num(o.returnDurationMs, 300, 0, 10000),
    tieBreak: o.tieBreak === "stay" ? "stay" : "latest",
  };
}

export function normalizeClip(c: any): Clip {
  const o = obj(c);
  const durationMs = num(o.durationMs, 1000, 16, 600000);
  return {
    id: str(o.id) || uid(), name: str(o.name, "Animation"), durationMs,
    loop: bool(o.loop, false), idle: bool(o.idle, false),
    blend: o.blend === "override" ? "override" : "add",
    priority: num(o.priority, 0, -1000, 1000),
    tracks: arr(o.tracks).map((t: any) => {
      const to = obj(t);
      return {
        componentId: str(to.componentId),
        keys: arr(to.keys).map((k: any) => {
          const ko = obj(k);
          const key: ClipKey = {
            t: num(ko.t, 0, 0, durationMs), dx: num(ko.dx, 0), dy: num(ko.dy, 0), rotation: num(ko.rotation, 0, -3600, 3600),
            scale: num(ko.scale, 1, 0.01, 20), opacity: num(ko.opacity, 1, 0, 1),
            easing: ["linear", "ease-out", "ease-in-out", "overshoot"].includes(ko.easing) ? ko.easing : "ease-in-out",
          };
          if (ko.assetId === null || typeof ko.assetId === "string") key.assetId = ko.assetId;
          return key;
        }).sort((a, b) => a.t - b.t),
      };
    }).filter((t) => t.componentId),
  };
}

export function normalizeGroup(g: any): KeyGroup {
  const o = obj(g);
  return { id: str(o.id) || uid(), name: str(o.name, "Group"), color: str(o.color, "#7C6CF2"), keys: arr<string>(o.keys).filter((k) => typeof k === "string"), zone: bool(o.zone, false) };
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
  const o = migrateV1(obj(p));
  const c = obj(o.canvas);
  let artSets = arr(o.artSets).map(normalizeArtSet);
  if (!artSets.length) artSets = [{ id: "default", name: "Default", swaps: {} }];
  const active = str(o.activeArtSetId);
  const canvas = normalizeCanvas(c);
  // Views: the active view's rig is the top level; others are stored in their entry.
  let views = arr(o.views).map(obj).filter((v) => str(v.id));
  if (!views.length) views = [{ id: "main", name: "Main", kind: "top" }];
  const activeViewId = views.some((v) => v.id === str(o.activeViewId)) ? str(o.activeViewId) : str(views[0].id);
  const vt = obj(o.viewTransition);
  const scrollMs = normalizeMouse(o.mouse).scrollMs;
  const components = normalizeComponents(o.components, scrollMs);
  return {
    id: str(o.id) || uid(),
    name: str(o.name, "Preset"),
    schemaVersion: SCHEMA_VERSION,
    views: views.map((v) => normalizeView(v, v.id === activeViewId, canvas, scrollMs)),
    activeViewId,
    viewTransition: { type: vt.type === "fade" ? "fade" : "cut", ms: num(vt.ms, 250, 0, 5000) },
    canvas,
    artSets,
    activeArtSetId: artSets.some((a) => a.id === active) ? active : artSets[0].id,
    components,
    poses: arr(o.poses).map(normalizePose),
    hands: arr(o.hands).map((h) => normalizeHand(h, components)),
    clips: arr(o.clips).map(normalizeClip),
    groups: arr(o.groups).map(normalizeGroup),
    mappings: arr(o.mappings).map(normalizeMapping),
    animation: { speed: num(obj(o.animation).speed, 1, 0.1, 5), travelLock: bool(obj(o.animation).travelLock, true) },
    mouse: normalizeMouse(o.mouse),
    mappingFolders: normalizeFolders(o.mappingFolders),
  };
}

/** Folders with unique ids; a missing or looping parent becomes top level. */
export function normalizeFolders(v: unknown): MappingFolder[] {
  const seen = new Set<string>();
  const out: MappingFolder[] = [];
  for (const f of arr(v)) {
    const o = obj(f);
    const id = str(o.id) || uid();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: str(o.name, "Folder"), parentId: strOrNull(o.parentId), collapsed: bool(o.collapsed, false) });
  }
  const byId = new Map(out.map((f) => [f.id, f]));
  for (const f of out) {
    const chain = new Set([f.id]);
    for (let p = f.parentId; p; p = byId.get(p)?.parentId ?? null) {
      if (!byId.has(p) || chain.has(p)) { f.parentId = null; break; }
      chain.add(p);
    }
  }
  return out;
}

function normalizeCanvas(c: unknown) {
  const o = obj(c);
  return { width: num(o.width, 1280, 64, 7680), height: num(o.height, 720, 64, 4320) };
}

export function normalizeView(v: any, isActive: boolean, fallbackCanvas = { width: 1280, height: 720 }, scrollMs = 260): View {
  const o = obj(v);
  const base: View = { id: str(o.id) || uid(), name: str(o.name, "View"), kind: ["top", "front", "custom"].includes(o.kind) ? o.kind : "custom" };
  if (isActive) return base; // its rig is the preset top level
  const components = normalizeComponents(o.components, scrollMs);
  return {
    ...base,
    canvas: o.canvas ? normalizeCanvas(o.canvas) : { ...fallbackCanvas },
    components,
    mappings: arr(o.mappings).map(normalizeMapping),
    poses: arr(o.poses).map(normalizePose),
    hands: arr(o.hands).map((h) => normalizeHand(h, components)),
    clips: arr(o.clips).map(normalizeClip),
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
  if (m.clipId) {
    if (!p.clips.some((c) => c.id === m.clipId)) out.push("Animation no longer exists");
  } else if (m.poseId) {
    const pose = p.poses.find((x) => x.id === m.poseId);
    if (!pose) out.push("Pose no longer exists");
    else if (pose.entries.some((e) => !p.components.some((c) => c.id === e.componentId))) out.push("Pose moves a part that no longer exists");
  } else if (!p.components.some((c) => c.id === m.componentId)) out.push("Target component no longer exists");
  if (m.assetId && !lib.assets.some((a) => a.id === m.assetId)) out.push("Artwork is missing from the library");
  if (m.releaseAssetId && !lib.assets.some((a) => a.id === m.releaseAssetId)) out.push("Release artwork is missing");
  if (m.trigger.type === "group" && !p.groups.some((g) => g.id === (m.trigger as any).groupId)) out.push("Key group no longer exists");
  if (m.trigger.type === "combo" && (m.trigger as any).keys.length === 0) out.push("Combo has no keys");
  if (m.artSetId && !p.artSets.some((a) => a.id === m.artSetId)) out.push("Art set no longer exists");
  return out;
}
