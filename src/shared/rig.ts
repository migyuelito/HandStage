// Rig tree + transform math (pure, no DOM).
//
// World transforms use position / rotation / scale composition (no shear),
// like most 2D rigging tools: a child follows the parts of its parent that
// its `inherit` flags allow. Rendering is flat, so this is the single place
// where hierarchy turns into positions.

import type { Component, DepthSettings, FollowSettings } from "./types";

export interface World {
  x: number;
  y: number;
  /** Depth in the rig (parent depth + local Z); already folded into scaleX / scaleY. */
  z: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  visible: boolean;
}

/** Extra local motion applied on top of a component (mappings, tweens, cursor follow). */
export interface Delta {
  dx: number;
  dy: number;
  /** Depth motion (cursor / pen depth follow). */
  dz?: number;
  rotation: number;
  scale: number;
}

export const NO_DELTA: Delta = { dx: 0, dy: 0, rotation: 0, scale: 1 };

/** Scales a -1..1 input by the range for its direction (negative side, positive side). */
const directional = (u: number, neg: number, pos: number) => (u >= 0 ? u * pos : u * neg);

/**
 * Where cursor / pen follow wants a part (before smoothing), in its parent's
 * space with Y down like the rest of the rig: x/y px, z depth units.
 * `src` is the followed point (-1..1 each way, +y down the screen).
 */
export function followTarget(f: FollowSettings, src: { x: number; y: number }, cursor: { x: number; y: number }, pen: { near: boolean; pressure: number }) {
  const sy = src.y * (f.invertY ? -1 : 1);
  const raw = f.zSource === "cursorY" ? -cursor.y : f.zSource === "cursorX" ? cursor.x : f.zSource === "penPressure" ? (pen.near ? pen.pressure : 0) : 0;
  return {
    x: directional(src.x * (f.invertX ? -1 : 1), f.xNeg, f.xPos),
    // +y on screen is down = the "-Y" (downward) range
    y: directional(sy, f.yPos, f.yNeg),
    z: directional(raw * (f.invertZ ? -1 : 1), f.zNeg, f.zPos),
  };
}

/** Follow tilt: share of the way to the horizontal limit on the side the part is on. */
export const followTilt = (f: FollowSettings, fx: number) => {
  const lim = fx >= 0 ? f.xPos : f.xNeg;
  return lim ? (fx / lim) * f.rotate : 0;
};
const RAD = Math.PI / 180;

export interface RigIndex {
  byId: Map<string, Component>;
  children: Map<string | null, Component[]>;
  /** Depth-first, parents before children, siblings in array order = draw order. */
  order: Component[];
  depth: Map<string, number>;
}

export function indexRig(components: Component[]): RigIndex {
  const byId = new Map(components.map((c) => [c.id, c]));
  const children = new Map<string | null, Component[]>();
  for (const c of components) {
    const p = c.parentId && byId.has(c.parentId) ? c.parentId : null;
    if (!children.has(p)) children.set(p, []);
    children.get(p)!.push(c);
  }
  const order: Component[] = [];
  const depth = new Map<string, number>();
  const walk = (parent: string | null, d: number) => {
    for (const c of children.get(parent) ?? []) {
      if (depth.has(c.id)) continue; // cycle guard (normalizeComponents already breaks cycles)
      depth.set(c.id, d);
      order.push(c);
      walk(c.id, d + 1);
    }
  };
  walk(null, 0);
  return { byId, children, order, depth };
}

/** Breaks parent cycles and dangling parents (they become roots). Mutates and returns the list. */
export function repairParents(components: Component[]): Component[] {
  const byId = new Map(components.map((c) => [c.id, c]));
  for (const c of components) {
    if (c.parentId === c.id || (c.parentId && !byId.has(c.parentId))) { c.parentId = null; continue; }
    const seen = new Set([c.id]);
    let p = c.parentId;
    while (p) {
      if (seen.has(p)) { c.parentId = null; break; }
      seen.add(p);
      p = byId.get(p)?.parentId ?? null;
    }
  }
  return components;
}

/**
 * Rows of the editor's component tree: parents before their children, and
 * siblings FRONT-MOST FIRST like a layer panel, so "up" in the list means
 * "drawn on top". (`idx.order` is the opposite: back to front, for drawing.)
 */
export function treeRows(idx: RigIndex): Component[] {
  const out: Component[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null) => {
    for (const c of [...(idx.children.get(parent) ?? [])].reverse()) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push(c);
      walk(c.id);
    }
  };
  walk(null);
  return out;
}

export function descendants(idx: RigIndex, id: string): string[] {
  const out: string[] = [];
  const walk = (pid: string) => (idx.children.get(pid) ?? []).forEach((c) => { out.push(c.id); walk(c.id); });
  walk(id);
  return out;
}

/** True if making `childId` a child of `newParentId` would create a cycle. */
export function wouldCycle(idx: RigIndex, childId: string, newParentId: string | null): boolean {
  return newParentId !== null && (newParentId === childId || descendants(idx, childId).includes(newParentId));
}

export function componentPath(idx: RigIndex, id: string): string {
  const names: string[] = [];
  let c = idx.byId.get(id);
  while (c) { names.unshift(c.name); c = c.parentId ? idx.byId.get(c.parentId) : undefined; }
  return names.join(" › ");
}

/** Dropdown options for every component, in tree order, labelled with its path. */
export function componentOptions(components: Component[]): { value: string; label: string }[] {
  const idx = indexRig(components);
  return idx.order.map((c) => ({ value: c.id, label: componentPath(idx, c.id) }));
}

/** Distance from the virtual camera to the neutral plane, in Z units. */
export const CAMERA_Z = 1000;

/** Apparent size at depth `z` (1 at the neutral depth), clamped to the part's limits. */
export function depthScale(d: DepthSettings, z: number): number {
  const e = (z - d.neutral) * d.strength;
  if (e === 0) return Math.min(d.maxScale, Math.max(d.minScale, 1));
  const s = d.curve === "linear" ? 1 + e / CAMERA_Z : CAMERA_Z / Math.max(1e-3, CAMERA_Z - e);
  return Math.min(d.maxScale, Math.max(d.minScale, s));
}

/**
 * Size factor depth adds to one part: its size at its world depth, divided by
 * the size its parent's depth already gave it through scale inheritance, so a
 * child at Z 0 under a moving parent scales exactly with it (never twice).
 */
function depthFactor(c: Component, z: number, pw: World | undefined): number {
  return depthScale(c.depth, z) / (pw && c.inherit.scale ? depthScale(c.depth, pw.z) : 1);
}
const worldZ = (c: Component, pw: World | undefined, localZ: number) => (pw && c.inherit.position ? pw.z : 0) + localZ;

function attachOffset(c: Component, parent: Component | undefined) {
  if (!parent || !c.attachTo) return { x: 0, y: 0 };
  const p = parent.attachPoints.find((a) => a.id === c.attachTo);
  return p ? { x: p.x, y: p.y } : { x: 0, y: 0 };
}

/** World transform of one component given its parent world (parents first!). */
export function worldOf(c: Component, parent: Component | undefined, pw: World | undefined, d: Delta = NO_DELTA): World {
  const at = attachOffset(c, parent);
  const lx = c.x + d.dx + at.x, ly = c.y + d.dy + at.y;
  const lrot = c.rotation + d.rotation;
  const z = worldZ(c, pw, c.z + (d.dz ?? 0));
  const k = depthFactor(c, z, pw);
  const lsx = c.scaleX * d.scale * k, lsy = c.scaleY * d.scale * k;
  if (!pw) return { x: lx, y: ly, z, rotation: lrot, scaleX: lsx, scaleY: lsy, opacity: c.opacity, visible: c.visible };
  const mirror = Math.sign(pw.scaleX * pw.scaleY) || 1; // a mirrored parent mirrors child rotation
  let x = lx, y = ly;
  if (c.inherit.position) {
    const sx = lx * pw.scaleX, sy = ly * pw.scaleY;
    const cos = Math.cos(pw.rotation * RAD), sin = Math.sin(pw.rotation * RAD);
    x = pw.x + sx * cos - sy * sin;
    y = pw.y + sx * sin + sy * cos;
  }
  return {
    x, y, z,
    rotation: (c.inherit.rotation ? pw.rotation : 0) + lrot * (c.inherit.rotation ? mirror : 1),
    scaleX: c.inherit.scale ? pw.scaleX * lsx : lsx,
    scaleY: c.inherit.scale ? pw.scaleY * lsy : lsy,
    opacity: c.inherit.opacity ? pw.opacity * c.opacity : c.opacity,
    visible: pw.visible && c.visible, // hiding a parent always hides its children
  };
}

/** World transforms for the whole rig. */
export function computeWorlds(idx: RigIndex, deltaOf: (id: string) => Delta | undefined = () => undefined): Map<string, World> {
  const out = new Map<string, World>();
  for (const c of idx.order) {
    const parent = c.parentId ? idx.byId.get(c.parentId) : undefined;
    out.set(c.id, worldOf(c, parent, parent ? out.get(parent.id) : undefined, deltaOf(c.id)));
  }
  return out;
}

/**
 * Local x/y/rotation/scale that give `world` under `parent` (inverse of worldOf
 * with no delta). Used to keep a component in place when it is reparented,
 * grouped or dragged on the canvas.
 */
export function localFromWorld(c: Component, parent: Component | undefined, pw: World | undefined, world: Pick<World, "x" | "y" | "rotation" | "scaleX" | "scaleY"> & { z?: number }) {
  // depth: keep the world depth when given (reparenting), else the part's own Z; its size factor comes off the scale
  const z = world.z ?? worldZ(c, pw, c.z);
  const lz = z - (pw && c.inherit.position ? pw.z : 0);
  const k = depthFactor(c, z, pw) || 1;
  if (!pw) return { x: world.x, y: world.y, z: lz, rotation: world.rotation, scaleX: world.scaleX / k, scaleY: world.scaleY / k };
  const at = attachOffset(c, parent);
  const mirror = Math.sign(pw.scaleX * pw.scaleY) || 1;
  let x = world.x, y = world.y;
  if (c.inherit.position) {
    const vx = world.x - pw.x, vy = world.y - pw.y;
    const cos = Math.cos(-pw.rotation * RAD), sin = Math.sin(-pw.rotation * RAD);
    x = (vx * cos - vy * sin) / (pw.scaleX || 1);
    y = (vx * sin + vy * cos) / (pw.scaleY || 1);
  }
  return {
    x: x - at.x,
    y: y - at.y,
    z: lz,
    rotation: c.inherit.rotation ? (world.rotation - pw.rotation) * mirror : world.rotation,
    scaleX: (c.inherit.scale ? world.scaleX / (pw.scaleX || 1) : world.scaleX) / k,
    scaleY: (c.inherit.scale ? world.scaleY / (pw.scaleY || 1) : world.scaleY) / k,
  };
}

/** Image-only orientation of a part (see Component.artRotation). */
export type ArtTurn = Pick<Component, "artRotation" | "artFlipX" | "artFlipY">;

/**
 * CSS transform placing artwork (centred, `transform-origin: 0 0`) at a world
 * transform. The art turn/flip happens last, around the image's own centre,
 * so it never moves the part's origin.
 */
export function cssTransform(w: World, pivotX: number, pivotY: number, extra?: { dx: number; dy: number; rotation: number; scale: number }, art?: ArtTurn): string {
  let t = `translate(${w.x}px,${w.y}px) rotate(${w.rotation}deg) scale(${w.scaleX},${w.scaleY})`;
  if (extra) t += ` translate(${extra.dx}px,${extra.dy}px) rotate(${extra.rotation}deg) scale(${extra.scale})`;
  t += ` translate(${-pivotX}px,${-pivotY}px)`;
  if (art?.artRotation) t += ` rotate(${art.artRotation}deg)`;
  if (art?.artFlipX || art?.artFlipY) t += ` scale(${art.artFlipX ? -1 : 1},${art.artFlipY ? -1 : 1})`;
  return `${t} translate(-50%,-50%)`;
}

/** On-screen rotation of a part's image: a mirrored part turns its art the other way. */
export const artScreenRotation = (w: World, art: ArtTurn) => w.rotation + (Math.sign(w.scaleX * w.scaleY) || 1) * art.artRotation;

/** Canvas point → a component's local space (inverse of localToCanvas). */
export function canvasToLocal(w: World, x: number, y: number) {
  const vx = x - w.x, vy = y - w.y;
  const cos = Math.cos(-w.rotation * RAD), sin = Math.sin(-w.rotation * RAD);
  return { x: (vx * cos - vy * sin) / (w.scaleX || 1), y: (vx * sin + vy * cos) / (w.scaleY || 1) };
}

/** Point in a component local space → canvas space. */
export function localToCanvas(w: World, px: number, py: number) {
  const sx = px * w.scaleX, sy = py * w.scaleY;
  const cos = Math.cos(w.rotation * RAD), sin = Math.sin(w.rotation * RAD);
  return { x: w.x + sx * cos - sy * sin, y: w.y + sx * sin + sy * cos };
}

// ---- easing (used by tweens) ----
export const EASE: Record<string, (t: number) => number> = {
  linear: (t) => t,
  "ease-out": (t) => 1 - Math.pow(1 - t, 3),
  "ease-in-out": (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  overshoot: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
};
