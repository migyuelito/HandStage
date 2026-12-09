// Editing operations on a preset's component tree. Pure functions that mutate
// the preset they are given (the panel passes a draft copy), so every
// operation is undoable with the panel's snapshot undo and unit-testable.

import { computeWorlds, descendants, indexRig, localFromWorld, wouldCycle } from "./rig";
import { defaultComponent, uid } from "./schema";
import type { Component, Preset } from "./types";

const find = (p: Preset, id: string) => p.components.find((c) => c.id === id);

export function addComponent(p: Preset, partial: Partial<Component>): Component {
  const c = defaultComponent(partial);
  c.home = { x: c.x, y: c.y, rotation: c.rotation, scaleX: c.scaleX, scaleY: c.scaleY };
  p.components.push(c);
  return c;
}

/** Moves `id` under `newParent` (null = root) without changing where it appears on the canvas. */
export function reparentKeepWorld(p: Preset, id: string, newParent: string | null): boolean {
  const idx = indexRig(p.components);
  const c = find(p, id);
  if (!c || c.parentId === newParent || wouldCycle(idx, id, newParent)) return false;
  const worlds = computeWorlds(idx);
  const w = worlds.get(id)!;
  const np = newParent ? find(p, newParent) : undefined;
  c.parentId = newParent;
  c.attachTo = null;
  Object.assign(c, localFromWorld(c, np, np ? worlds.get(np.id) : undefined, w));
  // last sibling = drawn on top of its new siblings
  p.components.splice(p.components.indexOf(c), 1);
  p.components.push(c);
  return true;
}

/**
 * Tree drag-and-drop. "inside": becomes the target's front-most child.
 * "before" / "after": becomes the target's sibling shown just above / below it
 * in the tree, i.e. drawn just in front of / behind it. Keeps the part where
 * it is on the canvas. Refuses moves into itself or its own descendants.
 */
export function moveInTree(p: Preset, id: string, targetId: string, where: "before" | "inside" | "after"): boolean {
  const idx = indexRig(p.components);
  const c = find(p, id), t = find(p, targetId);
  if (!c || !t || id === targetId) return false;
  const parent = where === "inside" ? targetId : (t.parentId && idx.byId.has(t.parentId) ? t.parentId : null);
  if (wouldCycle(idx, id, parent)) return false;
  if ((c.parentId && idx.byId.has(c.parentId) ? c.parentId : null) !== parent) reparentKeepWorld(p, id, parent);
  p.components.splice(p.components.indexOf(c), 1);
  if (where === "inside") { p.components.push(c); return true; } // last = the parent's front-most child
  // draw order is array order: in front of the target = right after it
  p.components.splice(p.components.indexOf(t) + (where === "before" ? 1 : 0), 0, c);
  return true;
}

/** Copies a component and all its descendants (new ids), offset so the copy is visible. */
export function duplicateSubtree(p: Preset, id: string, offset = 30): string | null {
  const idx = indexRig(p.components);
  const root = find(p, id);
  if (!root) return null;
  const ids = [id, ...descendants(idx, id)];
  const remap = new Map(ids.map((x) => [x, uid()]));
  const copies = ids.map((x) => {
    const c = structuredClone(find(p, x)!);
    c.id = remap.get(x)!;
    if (c.parentId && remap.has(c.parentId)) c.parentId = remap.get(c.parentId)!;
    c.attachPoints = c.attachPoints.map((a) => ({ ...a }));
    return c;
  });
  copies[0].name = `${root.name} copy`;
  copies[0].x += offset;
  copies[0].y += offset;
  p.components.push(...copies);
  return copies[0].id;
}

/** Deletes a component, its descendants, the mappings that target them and their pose entries. Returns how many mappings went. */
export function deleteSubtree(p: Preset, id: string): number {
  const ids = new Set([id, ...descendants(indexRig(p.components), id)]);
  p.components = p.components.filter((c) => !ids.has(c.id));
  for (const pose of p.poses) pose.entries = pose.entries.filter((e) => !ids.has(e.componentId));
  for (const clip of p.clips) clip.tracks = clip.tracks.filter((t) => !ids.has(t.componentId));
  const before = p.mappings.length;
  p.mappings = p.mappings.filter((m) => !ids.has(m.componentId));
  return before - p.mappings.length;
}

/** Wraps a component in a new group placed at its position. Returns the group id. */
export function groupComponent(p: Preset, id: string, name = "Group"): string | null {
  const c = find(p, id);
  if (!c) return null;
  const g = defaultComponent({ name, type: "group", parentId: c.parentId, x: c.x, y: c.y });
  g.home = { x: g.x, y: g.y, rotation: 0, scaleX: 1, scaleY: 1 };
  p.components.splice(p.components.indexOf(c), 0, g); // group takes the component's slot in draw order
  reparentKeepWorld(p, id, g.id);
  return g.id;
}

/** Moves a group's children up to the group's parent (keeping their poses) and removes the group. */
export function ungroup(p: Preset, groupId: string): boolean {
  const g = find(p, groupId);
  if (!g) return false;
  const kids = p.components.filter((c) => c.parentId === groupId).map((c) => c.id);
  for (const k of kids) reparentKeepWorld(p, k, g.parentId);
  // put the freed children where the group was in draw order
  const freed = p.components.filter((c) => kids.includes(c.id));
  p.components = p.components.filter((c) => !kids.includes(c.id));
  p.components.splice(p.components.indexOf(find(p, groupId)!), 0, ...freed);
  deleteSubtree(p, groupId);
  return true;
}

function siblings(p: Preset, c: Component) {
  return p.components.filter((x) => x.parentId === c.parentId);
}

/** Moves a component one step up (+1, drawn later/on top) or down (-1) among its siblings. */
export function moveAmongSiblings(p: Preset, id: string, dir: 1 | -1): boolean {
  const c = find(p, id);
  if (!c) return false;
  const sib = siblings(p, c);
  const other = sib[sib.indexOf(c) + dir];
  if (!other) return false;
  const a = p.components.indexOf(c), b = p.components.indexOf(other);
  [p.components[a], p.components[b]] = [p.components[b], p.components[a]];
  return true;
}

/**
 * "Attach to the part above": makes the component a child of the sibling shown
 * just above it in the tree (the one drawn just in front of it, see treeRows).
 * It becomes that part's back-most child, so its row stays where it was.
 */
export function indent(p: Preset, id: string): boolean {
  const c = find(p, id);
  if (!c) return false;
  const sib = siblings(p, c);
  const above = sib[sib.indexOf(c) + 1];
  if (!above || !reparentKeepWorld(p, id, above.id)) return false;
  const first = p.components.find((x) => x.parentId === above.id && x.id !== id);
  if (first) {
    p.components.splice(p.components.indexOf(c), 1);
    p.components.splice(p.components.indexOf(first), 0, c);
  }
  return true;
}

/**
 * Makes the component a sibling of its parent, drawn right in front of it
 * (so it keeps drawing over its old parent; in the tree it shows just above it).
 */
export function outdent(p: Preset, id: string): boolean {
  const c = find(p, id);
  const parent = c?.parentId ? find(p, c.parentId) : undefined;
  if (!c || !parent) return false;
  reparentKeepWorld(p, id, parent.parentId);
  p.components.splice(p.components.indexOf(c), 1);
  p.components.splice(p.components.indexOf(parent) + 1, 0, c);
  return true;
}

/**
 * Moves a part by (dx, dy) canvas pixels ON SCREEN, whatever its parent's
 * rotation, scale or mirroring (arrow-key nudge, like dragging on the canvas).
 */
export function nudge(p: Preset, id: string, dx: number, dy: number): boolean {
  const idx = indexRig(p.components);
  const c = idx.byId.get(id);
  if (!c) return false;
  const worlds = computeWorlds(idx);
  const w = worlds.get(id)!;
  const parent = c.parentId ? idx.byId.get(c.parentId) : undefined;
  const l = localFromWorld(c, parent, parent ? worlds.get(parent.id) : undefined, { ...w, x: w.x + dx, y: w.y + dy });
  c.x = Math.round(l.x * 100) / 100;
  c.y = Math.round(l.y * 100) / 100;
  return true;
}

export function setAllLocked(p: Preset, locked: boolean) {
  p.components.forEach((c) => (c.locked = locked));
}

/** A component is effectively locked if it or any ancestor is locked. */
export function isLocked(p: Preset, id: string): boolean {
  let c = find(p, id);
  while (c) {
    if (c.locked) return true;
    c = c.parentId ? find(p, c.parentId) : undefined;
  }
  return false;
}
