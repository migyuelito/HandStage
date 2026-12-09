// Device rig generators: a keyboard made of individual bound keys, and a
// mouse made of bound parts. Everything they create is ordinary components,
// so users can restyle, move, delete or re-bind any part afterwards. Using a
// single keyboard / mouse image instead keeps working exactly as before.

import { KEYBOARD_ROWS, NAV_ROWS, NUMPAD_ROWS, keyLabel, type VKey } from "./keys";
import { addComponent } from "./rigOps";
import { normalizeLabel, normalizeMapping } from "./schema";
import type { Facing, Library, Mapping, Preset, Trigger } from "./types";

/** A generated part's own binding: reacts while its input is held, below your mappings (priority 0). */
export function pressBinding(trigger: Trigger, o: Partial<Mapping> = {}): Mapping[] {
  return [normalizeMapping({ id: "main", name: "Press", trigger, keepImage: true, mode: "replace", behavior: "hold", duration: 0, priority: 0, transitionMs: 40, ...o })];
}

export interface KeyboardOptions {
  name?: string;
  x?: number;
  y?: number;
  /** Size of one key unit in px (a standard key is 1 unit). */
  unit?: number;
  gap?: number;
  sections?: { main?: boolean; nav?: boolean; numpad?: boolean };
  /** Only create these keys (e.g. a zone or key group). Positions keep their keyboard layout. */
  onlyKeys?: string[];
  keycapAssetId?: string | null;
  pressedAssetId?: string | null;
  bodyAssetId?: string | null;
  labels?: boolean;
  /** Default "across": space bar at the top (towards your arms). */
  facing?: Facing;
}

interface Placed { code: string; x: number; y: number; w: number; h: number }

/** Lays out key rows (in units) into px rectangles. */
function place(rows: VKey[][], unit: number, gap: number, ox: number): Placed[] {
  const out: Placed[] = [];
  rows.forEach((row, ri) => {
    let x = 0;
    for (const k of row) {
      x += (k.gap ?? 0) * unit;
      const w = (k.w ?? 1) * unit - gap;
      out.push({ code: k.code, x: ox + x + w / 2, y: ri * unit + (unit - gap) / 2, w, h: unit - gap });
      x += (k.w ?? 1) * unit;
    }
  });
  return out;
}

const rowsWidth = (rows: VKey[][], unit: number) => Math.max(...rows.map((r) => r.reduce((s, k) => s + ((k.w ?? 1) + (k.gap ?? 0)) * unit, 0)));

/** Creates a keyboard group with one bound key part per physical key. Returns the group id. */
export function generateKeyboard(p: Preset, lib: Library, opts: KeyboardOptions = {}): string {
  const unit = opts.unit ?? 38, gap = opts.gap ?? 4;
  const sec = { main: true, nav: false, numpad: false, ...opts.sections };
  let placed: Placed[] = [];
  let ox = 0;
  const block = (rows: VKey[][], on: boolean | undefined) => {
    if (!on) return;
    placed = placed.concat(place(rows, unit, gap, ox));
    ox += rowsWidth(rows, unit) + unit * 0.5;
  };
  block(KEYBOARD_ROWS, sec.main);
  block(NAV_ROWS, sec.nav);
  block(NUMPAD_ROWS, sec.numpad);
  if (opts.onlyKeys) {
    const want = new Set(opts.onlyKeys);
    placed = placed.filter((k) => want.has(k.code));
  }
  // centre the keys on the group origin
  const minX = Math.min(...placed.map((k) => k.x - k.w / 2)), maxX = Math.max(...placed.map((k) => k.x + k.w / 2));
  const minY = Math.min(...placed.map((k) => k.y - k.h / 2)), maxY = Math.max(...placed.map((k) => k.y + k.h / 2));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  // across the desk: rows mirrored top ↔ bottom, left stays left (like a webcam)
  const fy = (opts.facing ?? "across") === "across" ? -1 : 1;

  const group = addComponent(p, { name: opts.name ?? "Keyboard", type: "keyboard", x: opts.x ?? Math.round(p.canvas.width / 2), y: opts.y ?? Math.round(p.canvas.height / 2) });
  if (opts.bodyAssetId) addComponent(p, { name: "Keyboard body", type: "keyboard body", parentId: group.id, assetId: opts.bodyAssetId, artFlipY: fy < 0 });
  const cap = opts.keycapAssetId ? lib.assets.find((a) => a.id === opts.keycapAssetId) : undefined;
  for (const k of placed) {
    // keycap art is stretched to the key's size; with no art the label draws a keycap
    const sx = cap?.width ? k.w / cap.width : 1, sy = cap?.height ? k.h / cap.height : 1;
    addComponent(p, {
      name: keyLabel(k.code), type: "key", parentId: group.id,
      x: Math.round((k.x - cx) * 10) / 10, y: Math.round(fy * (k.y - cy) * 10) / 10 || 0,
      assetId: opts.keycapAssetId ?? null, scaleX: sx, scaleY: sy,
      bindings: pressBinding({ type: "key", key: k.code }, opts.pressedAssetId
        ? { keepImage: false, assetId: opts.pressedAssetId, offsetY: 2, transitionMs: 30 }
        : { keepImage: true, offsetY: 3, scale: 0.94, transitionMs: 40 }),
      label: opts.labels === false ? null : normalizeLabel({
        text: keyLabel(k.code), style: cap ? "text" : "keycap",
        width: k.w, height: k.h, size: Math.max(8, Math.round(unit * 0.3)) / Math.min(sx, sy),
      }),
    });
  }
  return group.id;
}

export interface TabletOptions {
  name?: string;
  x?: number;
  y?: number;
  /** Drawing area size in px (the stylus travels across it). */
  width?: number;
  height?: number;
  /** Express keys to create (bound to tablet1…tabletN). */
  buttons?: number;
  art?: Partial<Record<"body" | "pen" | "nib", string | null>>;
  /** Default "across": moving the pen away from you moves the stylus down the screen. */
  facing?: Facing;
}

/**
 * Creates a drawing tablet: body, drawing area (lights up while the pen is
 * near), express keys, and a stylus that follows the pen across the area,
 * leans with its tilt and dips with pressure. The nib lights up on contact
 * and a barrel-button part on the stylus reacts to the side button.
 * Returns { group, stylus } ids; attach a hand (or its art) to the stylus.
 */
export function generateTablet(p: Preset, opts: TabletOptions = {}): { group: string; stylus: string } {
  const w = opts.width ?? 260, h = opts.height ?? 160, art = opts.art ?? {};
  const nButtons = Math.max(0, Math.min(8, opts.buttons ?? 2));
  const group = addComponent(p, { name: opts.name ?? "Drawing tablet", type: "tablet", x: opts.x ?? Math.round(p.canvas.width / 2), y: opts.y ?? Math.round(p.canvas.height * 0.6) });
  const side = nButtons ? 50 : 0;
  addComponent(p, { name: "Tablet body", type: "tablet body", parentId: group.id, x: -side / 2, assetId: art.body ?? null, label: art.body ? null : normalizeLabel({ text: "", style: "keycap", width: w + 40 + side, height: h + 40 }) });
  addComponent(p, {
    name: "Drawing area", type: "drawing area", parentId: group.id,
    bindings: pressBinding({ type: "pen", state: "near", minPressure: 0 }, { transitionMs: 120 }),
    label: normalizeLabel({ text: "", style: "keycap", width: w, height: h }),
  });
  for (let i = 0; i < nButtons; i++) {
    addComponent(p, {
      name: "Express key " + (i + 1), type: "tablet button", parentId: group.id,
      x: -w / 2 - side / 2 - 10, y: (i - (nButtons - 1) / 2) * 34,
      bindings: pressBinding({ type: "penButton", button: "tablet" + (i + 1) }, { scale: 0.9 }),
      label: normalizeLabel({ text: String(i + 1), style: "keycap", width: 28, height: 26, size: 12 }),
    });
  }
  // the stylus origin is the nib: it follows the pen across the drawing area
  const stylus = addComponent(p, {
    name: "Stylus", type: "stylus", parentId: group.id,
    follow: { enabled: true, source: "pen", xNeg: w / 2, xPos: w / 2, yNeg: h / 2, yPos: h / 2, zNeg: 100, zPos: 100, zSource: "none", invertZ: false, rotate: 0, invertX: false, invertY: (opts.facing ?? "across") === "across", tilt: 0.5, pressure: 3 },
  });
  const pen = addComponent(p, {
    name: "Pen", type: "pen", parentId: stylus.id, assetId: art.pen ?? null, rotation: 20,
    // origin = pivot = the nib: the art (centred 45 px above) hangs above it and leans around it
    pivotY: 45,
    label: art.pen ? null : normalizeLabel({ text: "", style: "keycap", width: 12, height: 90 }),
  });
  addComponent(p, {
    name: "Nib", type: "nib", parentId: stylus.id, assetId: art.nib ?? null,
    bindings: pressBinding({ type: "pen", state: "contact", minPressure: 0 }, { scale: 1.5 }),
    label: art.nib ? null : normalizeLabel({ text: "", style: "keycap", width: 8, height: 8 }),
  });
  addComponent(p, {
    // on the pen, so it leans with it
    name: "Barrel button", type: "pen button", parentId: pen.id, x: 6, y: -40,
    bindings: pressBinding({ type: "penButton", button: "barrel" }, { scale: 0.85 }),
    label: normalizeLabel({ text: "", style: "keycap", width: 6, height: 12 }),
  });
  return { group: group.id, stylus: stylus.id };
}

export interface MouseOptions {
  name?: string;
  x?: number;
  y?: number;
  /** Art per part (all optional). Buttons/wheel/lighting art is shown while pressed (as a glow over the body). */
  art?: Partial<Record<"body" | "left" | "right" | "middle" | "wheel" | "x1" | "x2" | "lighting", string | null>>;
  /** Default "across": buttons at the bottom (towards the viewer); art drawn buttons-up is flipped to match. */
  facing?: Facing;
}

/** Creates a mouse group: body + bound buttons, wheel, side buttons and lighting. Returns the group id. */
export function generateMouse(p: Preset, opts: MouseOptions = {}): string {
  const art = opts.art ?? {};
  const across = (opts.facing ?? "across") === "across";
  const group = addComponent(p, { name: opts.name ?? "Mouse", type: "mouse", x: opts.x ?? Math.round(p.canvas.width * 0.8), y: opts.y ?? Math.round(p.canvas.height * 0.6) });
  addComponent(p, { name: "Mouse body", type: "mouse body", parentId: group.id, assetId: art.body ?? null, artFlipY: across && !!art.body, label: art.body ? null : normalizeLabel({ text: "", style: "keycap", width: 110, height: 170 }) });
  const parts: [string, string, number, number, Trigger, string][] = [
    ["Left button", "left", -26, -50, { type: "mouse", button: "left" }, "L"],
    ["Right button", "right", 26, -50, { type: "mouse", button: "right" }, "R"],
    ["Middle button", "middle", 0, -72, { type: "mouse", button: "middle" }, "M"],
    ["Scroll wheel", "wheel", 0, -45, { type: "wheel", dir: "any" }, "⇕"],
    ["Side button (back)", "x1", -58, 0, { type: "mouse", button: "x1" }, "◀"],
    ["Side button (forward)", "x2", -58, 28, { type: "mouse", button: "x2" }, "▶"],
    ["Lighting", "lighting", 0, 60, { type: "mouseAny" }, "✦"],
  ];
  for (const [name, key, x, y, trigger, glyph] of parts) {
    const a = art[key as keyof typeof art] ?? null;
    addComponent(p, {
      name, type: key === "lighting" ? "mouse lighting" : key === "wheel" ? "scroll wheel" : "mouse button", parentId: group.id, x: a ? 0 : x, y: a ? 0 : across ? -y : y,
      artFlipY: across && !!a,
      // with art: idle shows nothing, the art appears (as an overlay) while pressed;
      // without art: a small labelled placeholder that lights up when pressed. The wheel plays once per scroll.
      bindings: pressBinding(trigger, {
        ...(a ? { mode: "overlay", keepImage: false, assetId: a } : { scale: 0.9 }),
        ...(trigger.type === "wheel" ? { behavior: "oneshot", duration: p.mouse.scrollMs } : {}),
      }),
      label: a ? null : normalizeLabel({ text: glyph, style: "keycap", width: 22, height: 22, size: 12 }),
    });
  }
  return group.id;
}
