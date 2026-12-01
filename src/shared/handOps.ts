// Editing helpers for hands, anchors, routing rules and keyboard zones (pure,
// mutate the preset draft they are given).

import { normalizeHand, normalizeRule, uid } from "./schema";
import type { Anchor, HandDef, KeyGroup, Preset, RouteRule } from "./types";

/** Adds a hand that moves `componentId`; its first anchor ("Home") is where the part is now. */
export function addHand(p: Preset, componentId: string, name = "Hand"): HandDef {
  const c = p.components.find((x) => x.id === componentId);
  const home: Anchor = { id: uid(), name: "Home", x: c?.x ?? 0, y: c?.y ?? 0, rotation: c?.rotation ?? 0, scaleX: c?.scaleX ?? 1, scaleY: c?.scaleY ?? 1 };
  const h = normalizeHand({ id: uid(), name, componentId, anchors: [home], homeAnchorId: home.id });
  p.hands.push(h);
  return h;
}

/** Stores the hand part's current (rest) layout position into an anchor (new or existing). */
export function captureAnchor(p: Preset, handId: string, anchorId: string | null, name = "Anchor"): Anchor | null {
  const h = p.hands.find((x) => x.id === handId);
  const c = h && p.components.find((x) => x.id === h.componentId);
  if (!h || !c) return null;
  const pose = { x: c.x, y: c.y, rotation: c.rotation, scaleX: c.scaleX, scaleY: c.scaleY };
  let a = anchorId ? h.anchors.find((x) => x.id === anchorId) : undefined;
  if (a) Object.assign(a, pose);
  else { a = { id: uid(), name, ...pose }; h.anchors.push(a); }
  return a;
}

/** Moves the hand part in the layout to an anchor so it can be adjusted, then re-captured. */
export function applyAnchor(p: Preset, handId: string, anchorId: string): boolean {
  const h = p.hands.find((x) => x.id === handId);
  const a = h?.anchors.find((x) => x.id === anchorId);
  const c = h && p.components.find((x) => x.id === h.componentId);
  if (!a || !c) return false;
  Object.assign(c, { x: a.x, y: a.y, rotation: a.rotation, scaleX: a.scaleX, scaleY: a.scaleY });
  return true;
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
 * home anchor = where the hand is now (on the mouse); adds a "Keyboard" anchor
 * (offset so it's visible — adjust it), a zone rule and a mouse rule.
 * `zoneId` defaults to a new "Right half" zone.
 */
export function setupMouseKeyboard(p: Preset, handId: string, zoneId?: string): boolean {
  const h = p.hands.find((x) => x.id === handId);
  if (!h) return false;
  const home = h.anchors.find((a) => a.id === h.homeAnchorId) ?? h.anchors[0];
  if (!home) return false;
  home.name = home.name === "Home" ? "On mouse" : home.name;
  let kb = h.anchors.find((a) => a.name === "Keyboard");
  if (!kb) { kb = { ...home, id: uid(), name: "Keyboard", x: home.x - 300, y: home.y - 40 }; h.anchors.push(kb); }
  const zone = zoneId ? p.groups.find((g) => g.id === zoneId) : addZone(p, "Right half", HALF_KEYS.right);
  if (!zone) return false;
  zone.zone = true;
  h.rules.push(
    normalizeRule({ id: uid(), name: `${zone.name} → keyboard`, when: { type: "zone", groupId: zone.id }, anchorId: kb.id, priority: 10, delayMs: 80, holdMs: 500, durationMs: 220, easing: "ease-in-out" }),
    normalizeRule({ id: uid(), name: "Mouse → back to mouse", when: { type: "mouse" }, anchorId: home.id, priority: 10, delayMs: 0, holdMs: 250, durationMs: 220, easing: "ease-in-out" }),
  );
  return true;
}
