// Editing helpers for hands, anchors, routing rules and keyboard zones (pure,
// mutate the preset draft they are given).

import { anchorPoint } from "./hands";
import { canvasToLocal, computeWorlds, descendants, indexRig, localFromWorld } from "./rig";
import { normalizeHand, normalizeRule, uid } from "./schema";
import type { Anchor, Component, HandDef, KeyGroup, Preset, RouteRule } from "./types";

const handOf = (p: Preset, handId: string) => p.hands.find((x) => x.id === handId);
const round = (v: number) => Math.round(v * 10) / 10;

/** Adds a hand that moves `componentId`; its "Home" anchor is the part's Rig Editor position (and follows it). */
export function addHand(p: Preset, componentId: string, name = "Hand"): HandDef {
  const home: Anchor = { id: uid(), name: "Home", on: "rest", partId: null, pointId: null, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
  const h = normalizeHand({ id: uid(), name, componentId, anchors: [home], homeAnchorId: home.id });
  p.hands.push(h);
  return h;
}

/** Canvas position of an anchor (where the hand's origin goes), rig at rest. */
export function anchorCanvasPoint(p: Preset, h: HandDef, a: Anchor) {
  const idx = indexRig(p.components);
  return anchorPoint(idx, computeWorlds(idx), h, a);
}

/** Offsets that put an anchor with this target at canvas point `pt`. */
function offsetsAt(p: Preset, h: HandDef, a: Pick<Anchor, "on" | "partId" | "pointId">, pt: { x: number; y: number }) {
  if (a.on === "canvas") return { x: pt.x, y: pt.y };
  const idx = indexRig(p.components), worlds = computeWorlds(idx);
  const t = a.on === "part" ? idx.byId.get(a.partId ?? "") : undefined;
  if (t) {
    const l = canvasToLocal(worlds.get(t.id)!, pt.x, pt.y);
    const ap = a.pointId ? t.attachPoints.find((x) => x.id === a.pointId) : undefined;
    return { x: l.x - (ap?.x ?? 0), y: l.y - (ap?.y ?? 0) };
  }
  // "rest": relative to the hand part's own X/Y
  const c = idx.byId.get(h.componentId);
  if (!c) return { x: pt.x, y: pt.y };
  const parent = c.parentId ? idx.byId.get(c.parentId) : undefined;
  const l = localFromWorld(c, parent, parent ? worlds.get(parent.id) : undefined, { x: pt.x, y: pt.y, rotation: 0, scaleX: 1, scaleY: 1 });
  return { x: l.x - c.x, y: l.y - c.y };
}

/** Moves an anchor to a canvas point, keeping what it is attached to (pin drag). */
export function moveAnchorTo(p: Preset, handId: string, anchorId: string, pt: { x: number; y: number }, snap: (v: number) => number = round): boolean {
  const h = handOf(p, handId), a = h?.anchors.find((x) => x.id === anchorId);
  if (!h || !a) return false;
  if (a.on === "part" && !p.components.some((c) => c.id === a.partId)) Object.assign(a, { on: "rest", partId: null, pointId: null });
  const o = offsetsAt(p, h, a, pt);
  a.x = snap(o.x);
  a.y = snap(o.y);
  return true;
}

/**
 * Attaches an anchor to something else. A part / attachment point / the
 * hand's Rig Editor position places it right there (automatic placement);
 * the canvas keeps it where it is now.
 */
export function setAnchorTarget(p: Preset, handId: string, anchorId: string, on: Anchor["on"], partId: string | null = null, pointId: string | null = null): boolean {
  const h = handOf(p, handId), a = h?.anchors.find((x) => x.id === anchorId);
  if (!h || !a || (on === "part" && !p.components.some((c) => c.id === partId))) return false;
  const here = anchorCanvasPoint(p, h, a);
  Object.assign(a, { on, partId: on === "part" ? partId : null, pointId: on === "part" ? pointId : null });
  if (on === "canvas") Object.assign(a, { x: round(here.x), y: round(here.y) });
  else Object.assign(a, { x: 0, y: 0 });
  return true;
}

/** Back to automatic: right on its target, with the hand's own rotation and scale. */
export function resetAnchor(p: Preset, handId: string, anchorId: string): boolean {
  const a = handOf(p, handId)?.anchors.find((x) => x.id === anchorId);
  if (!a) return false;
  if (a.on !== "canvas") Object.assign(a, { x: 0, y: 0 });
  Object.assign(a, { rotation: 0, scaleX: 1, scaleY: 1 });
  return true;
}

/** True when an anchor sits exactly on its target (nothing to restore). */
export const isAutoAnchor = (a: Anchor) => a.on !== "canvas" && !a.x && !a.y && !a.rotation && a.scaleX === 1 && a.scaleY === 1;

/**
 * "Set from layout": stores where the hand part is now in the Rig Editor into
 * an anchor (new or existing). Rotation and scale are stored relative to the
 * part's saved home pose, so use Reset layout afterwards. An anchor on the
 * hand's own position is pinned to the hand's parent instead (it would
 * otherwise move along when the layout is reset).
 */
export function captureAnchor(p: Preset, handId: string, anchorId: string | null, name = "Anchor"): Anchor | null {
  const h = handOf(p, handId);
  const c = h && p.components.find((x) => x.id === h.componentId);
  if (!h || !c) return null;
  let a = anchorId ? h.anchors.find((x) => x.id === anchorId) : undefined;
  if (anchorId && !a) return null;
  if (!a) { a = { id: uid(), name, on: "rest", partId: null, pointId: null, x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 }; h.anchors.push(a); }
  if (a.on === "rest") {
    const parent = c.parentId ? p.components.find((x) => x.id === c.parentId) : undefined;
    Object.assign(a, parent && c.inherit.position ? { on: "part", partId: parent.id, pointId: c.attachTo } : { on: "canvas", partId: null, pointId: null });
  }
  const idx = indexRig(p.components);
  const w = computeWorlds(idx).get(c.id)!;
  const o = offsetsAt(p, h, a, w);
  Object.assign(a, {
    x: round(o.x), y: round(o.y), rotation: round(c.rotation - c.home.rotation),
    scaleX: c.scaleX / (c.home.scaleX || 1), scaleY: c.scaleY / (c.home.scaleY || 1),
  });
  return a;
}

/** The keyboard part a hand would visit: the generator's "keyboard" group, else the outermost part named like a keyboard. */
export function findKeyboard(p: Preset, handId: string): Component | undefined {
  const h = handOf(p, handId);
  const idx = indexRig(p.components);
  const mine = new Set(h ? [h.componentId, ...descendants(idx, h.componentId)] : []);
  return idx.order
    .filter((c) => !mine.has(c.id) && (c.type === "keyboard" || /keyboard/i.test(c.name)))
    .sort((a, b) => Number(b.type === "keyboard") - Number(a.type === "keyboard") || idx.depth.get(a.id)! - idx.depth.get(b.id)!)[0];
}

export function deleteAnchor(p: Preset, handId: string, anchorId: string): boolean {
  const h = p.hands.find((x) => x.id === handId);
  if (!h || h.anchors.length <= 1) return false; // a hand always keeps a home
  h.anchors = h.anchors.filter((a) => a.id !== anchorId);
  h.rules = h.rules.filter((r) => r.anchorId !== anchorId);
  if (h.homeAnchorId === anchorId) h.homeAnchorId = h.anchors[0].id;
  return true;
}

export function addRule(p: Preset, handId: string, partial: Partial<RouteRule>): RouteRule | null {
  const h = p.hands.find((x) => x.id === handId);
  if (!h) return null;
  const r = normalizeRule({ id: uid(), name: "Rule", anchorId: h.homeAnchorId, ...partial });
  h.rules.push(r);
  return r;
}

/** Keys of the right/left half of a standard keyboard, as quick-fill zone templates. */
export const HALF_KEYS = {
  left: ["Escape", "F1", "F2", "F3", "F4", "F5", "Backquote", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Tab", "KeyQ", "KeyW", "KeyE", "KeyR", "KeyT",
    "CapsLock", "KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "ShiftLeft", "IntlBackslash", "KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "ControlLeft", "MetaLeft", "AltLeft"],
  right: ["F6", "F7", "F8", "F9", "F10", "F11", "F12", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "Minus", "Equal", "Backspace", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP",
    "BracketLeft", "BracketRight", "Backslash", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon", "Quote", "Enter", "KeyN", "KeyM", "Comma", "Period", "Slash", "ShiftRight",
    "AltRight", "MetaRight", "ContextMenu", "ControlRight", "Insert", "Delete", "Home", "End", "PageUp", "PageDown", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
};

export function addZone(p: Preset, name: string, keys: string[] = [], color = "#4FC3F7"): KeyGroup {
  const g: KeyGroup = { id: uid(), name, color, keys: [...keys], zone: true };
  p.groups.push(g);
  return g;
}

/**
 * One-click "hand on the mouse that visits the keyboard" setup:
 * home anchor = the hand's position (on the mouse); adds a "Keyboard" anchor
 * on the keyboard part (over the zone's keys when the keyboard is built key
 * by key; 300 px to the left of the hand when there is no keyboard part),
 * a zone rule and a mouse rule. `zoneId` defaults to a new "Right half" zone.
 */
export function setupMouseKeyboard(p: Preset, handId: string, zoneId?: string): boolean {
  const h = handOf(p, handId);
  if (!h) return false;
  const home = h.anchors.find((a) => a.id === h.homeAnchorId) ?? h.anchors[0];
  if (!home) return false;
  const zone = zoneId ? p.groups.find((g) => g.id === zoneId) : addZone(p, "Right half", HALF_KEYS.right);
  if (!zone) return false;
  zone.zone = true;
  home.name = home.name === "Home" ? "On mouse" : home.name;
  let kb = h.anchors.find((a) => a.name === "Keyboard");
  if (!kb) {
    kb = { id: uid(), name: "Keyboard", on: "rest", partId: null, pointId: null, x: -300, y: -40, rotation: 0, scaleX: 1, scaleY: 1 };
    const board = findKeyboard(p, handId);
    if (board) {
      Object.assign(kb, { on: "part", partId: board.id, x: 0, y: 0 });
      // a keyboard built key by key: sit over the zone's keys
      const idx = indexRig(p.components), worlds = computeWorlds(idx);
      const keys = descendants(idx, board.id).map((id) => idx.byId.get(id)!).filter((c) => c.bindings.some((b) => b.trigger.type === "key" && zone.keys.includes(b.trigger.key)));
      if (keys.length) {
        const cx = keys.reduce((s, c) => s + worlds.get(c.id)!.x, 0) / keys.length, cy = keys.reduce((s, c) => s + worlds.get(c.id)!.y, 0) / keys.length;
        const l = canvasToLocal(worlds.get(board.id)!, cx, cy);
        Object.assign(kb, { x: round(l.x), y: round(l.y) });
      }
    }
    h.anchors.push(kb);
  }
  h.rules.push(
    normalizeRule({ id: uid(), name: `${zone.name} → keyboard`, when: { type: "zone", groupId: zone.id }, anchorId: kb.id, priority: 10, delayMs: 80, holdMs: 500, durationMs: 220, easing: "ease-in-out" }),
    normalizeRule({ id: uid(), name: "Mouse → back to mouse", when: { type: "mouse" }, anchorId: home.id, priority: 10, delayMs: 0, holdMs: 250, durationMs: 220, easing: "ease-in-out" }),
  );
  return true;
}
