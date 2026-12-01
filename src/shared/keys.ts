// Physical key identifiers (browser KeyboardEvent.code) and display helpers.

const LABELS: Record<string, string> = {
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
  Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", IntlBackslash: "Intl \\",
  Space: "Space", Enter: "Enter", Escape: "Esc", Tab: "Tab", Backspace: "Bksp", CapsLock: "Caps",
  ShiftLeft: "L Shift", ShiftRight: "R Shift", ControlLeft: "L Ctrl", ControlRight: "R Ctrl",
  AltLeft: "L Alt", AltRight: "R Alt", MetaLeft: "L Win", MetaRight: "R Win", ContextMenu: "Menu",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Insert: "Ins", Delete: "Del", Home: "Home", End: "End", PageUp: "PgUp", PageDown: "PgDn",
  PrintScreen: "PrtSc", ScrollLock: "ScrLk", Pause: "Pause", NumLock: "NumLk",
  NumpadDivide: "Num /", NumpadMultiply: "Num *", NumpadSubtract: "Num -", NumpadAdd: "Num +",
  NumpadEnter: "Num Enter", NumpadDecimal: "Num .",
  Control: "Ctrl", Shift: "Shift", Alt: "Alt", Meta: "Win",
};

export function keyLabel(code: string): string {
  if (LABELS[code]) return LABELS[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "Num " + code.slice(6);
  return code;
}

export const comboLabel = (keys: string[]) => keys.map(keyLabel).join(" + ");

/** Normalised names used by hotkeys (either Ctrl key works, etc.). */
export function normalizeModifier(code: string): string {
  if (code === "ControlLeft" || code === "ControlRight") return "Control";
  if (code === "ShiftLeft" || code === "ShiftRight") return "Shift";
  if (code === "AltLeft" || code === "AltRight") return "Alt";
  if (code === "MetaLeft" || code === "MetaRight") return "Meta";
  return code;
}

const MOD_ORDER = ["Control", "Shift", "Alt", "Meta"];
export function sortHotkey(keys: string[]): string[] {
  return [...new Set(keys)].sort((a, b) => {
    const ia = MOD_ORDER.indexOf(a), ib = MOD_ORDER.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 9 : ia) - (ib === -1 ? 9 : ib);
    return a.localeCompare(b);
  });
}

export interface VKey { code: string; w?: number; gap?: number }

/** A full-size ANSI/ISO-agnostic layout used by the key picker and simulator. */
export const KEYBOARD_ROWS: VKey[][] = [
  [{ code: "Escape" }, { code: "F1", gap: 0.5 }, { code: "F2" }, { code: "F3" }, { code: "F4" }, { code: "F5", gap: 0.5 }, { code: "F6" }, { code: "F7" }, { code: "F8" }, { code: "F9", gap: 0.5 }, { code: "F10" }, { code: "F11" }, { code: "F12" }],
  [{ code: "Backquote" }, ...["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((d) => ({ code: "Digit" + d })), { code: "Minus" }, { code: "Equal" }, { code: "Backspace", w: 2 }],
  [{ code: "Tab", w: 1.5 }, ..."QWERTYUIOP".split("").map((c) => ({ code: "Key" + c })), { code: "BracketLeft" }, { code: "BracketRight" }, { code: "Backslash", w: 1.5 }],
  [{ code: "CapsLock", w: 1.75 }, ..."ASDFGHJKL".split("").map((c) => ({ code: "Key" + c })), { code: "Semicolon" }, { code: "Quote" }, { code: "Enter", w: 2.25 }],
  [{ code: "ShiftLeft", w: 2.25 }, ..."ZXCVBNM".split("").map((c) => ({ code: "Key" + c })), { code: "Comma" }, { code: "Period" }, { code: "Slash" }, { code: "ShiftRight", w: 2.75 }],
  [{ code: "ControlLeft", w: 1.25 }, { code: "MetaLeft", w: 1.25 }, { code: "AltLeft", w: 1.25 }, { code: "Space", w: 6.25 }, { code: "AltRight", w: 1.25 }, { code: "MetaRight", w: 1.25 }, { code: "ContextMenu", w: 1.25 }, { code: "ControlRight", w: 1.25 }],
];

export const NAV_ROWS: VKey[][] = [
  [{ code: "PrintScreen" }, { code: "ScrollLock" }, { code: "Pause" }],
  [{ code: "Insert" }, { code: "Home" }, { code: "PageUp" }],
  [{ code: "Delete" }, { code: "End" }, { code: "PageDown" }],
  [],
  [{ code: "ArrowUp", gap: 1 }],
  [{ code: "ArrowLeft" }, { code: "ArrowDown" }, { code: "ArrowRight" }],
];

export const NUMPAD_ROWS: VKey[][] = [
  [{ code: "NumLock" }, { code: "NumpadDivide" }, { code: "NumpadMultiply" }, { code: "NumpadSubtract" }],
  [{ code: "Numpad7" }, { code: "Numpad8" }, { code: "Numpad9" }, { code: "NumpadAdd" }],
  [{ code: "Numpad4" }, { code: "Numpad5" }, { code: "Numpad6" }],
  [{ code: "Numpad1" }, { code: "Numpad2" }, { code: "Numpad3" }, { code: "NumpadEnter" }],
  [{ code: "Numpad0", w: 2 }, { code: "NumpadDecimal" }],
];

/** Quick-add presets for key groups. */
export const GROUP_TEMPLATES: Record<string, string[]> = {
  "Movement (WASD)": ["KeyW", "KeyA", "KeyS", "KeyD"],
  "Arrow keys": ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
  Modifiers: ["ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight"],
  "Gaming (left hand)": ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyA", "KeyS", "KeyD", "KeyF", "KeyZ", "KeyX", "KeyC", "Space", "ShiftLeft", "ControlLeft", "Tab", "Digit1", "Digit2", "Digit3", "Digit4"],
  "Typing (all letters)": "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((c) => "Key" + c),
  "Number row": ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((d) => "Digit" + d),
  "Function keys": Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
  Numpad: ["Numpad0", "Numpad1", "Numpad2", "Numpad3", "Numpad4", "Numpad5", "Numpad6", "Numpad7", "Numpad8", "Numpad9", "NumpadAdd", "NumpadSubtract", "NumpadMultiply", "NumpadDivide", "NumpadEnter", "NumpadDecimal"],
};
