import { describe, expect, it } from "vitest";
import { generateKeyboard, generateMouse } from "./devices";
import { bindMappings, Engine } from "./engine";
import { KEYBOARD_ROWS, NAV_ROWS, NUMPAD_ROWS } from "./keys";
import { computeWorlds, indexRig } from "./rig";
import { defaultComponent, defaultMapping, normalizePreset } from "./schema";

const LIB = { assets: [{ id: "cap", name: "cap", category: "", collection: "", kind: "image" as const, files: ["c.png"], width: 64, height: 64, fps: 12, loop: true, cols: 1, rows: 1, frameCount: 1, createdAt: 0 }], categories: [], collections: [] };
const blank = () => normalizePreset({ id: "p", name: "t", canvas: { width: 1600, height: 900 } });
const count = (rows: typeof KEYBOARD_ROWS) => rows.reduce((n, r) => n + r.length, 0);

// Parts saved before R5 had ONE binding (`bind` + `press`). These tests load
// exactly that old format: after migration every part must behave as before.
describe("bound parts react on their own (old single-binding presets, migrated)", () => {
  const rig = () => {
    const p = blank();
    p.components = [
      { id: "k-w", bind: { kind: "key", code: "KeyW" }, press: { dy: 3, scale: 0.9, keepImage: true }, assetId: "cap" },
      { id: "k-a", bind: { kind: "key", code: "KeyA" }, press: { keepImage: false, assetId: "cap-down", releaseAssetId: "cap-bounce", releaseMs: 100 }, assetId: "cap" },
      { id: "lmb", bind: { kind: "mouse", button: "left" }, press: { mode: "overlay", keepImage: false, assetId: "glow-l" } },
      { id: "wheel", bind: { kind: "wheel", dir: "any" }, press: { mode: "overlay", keepImage: false, assetId: "glow-w" } },
      { id: "light", bind: { kind: "mouse", button: "any" }, press: { mode: "overlay", keepImage: false, assetId: "rgb" } },
    ] as any;
    return normalizePreset(p);
  };

  it("a bound key shows its press state with no mappings at all", () => {
    const e = new Engine();
    e.setPreset(rig(), LIB, 0);
    e.handle({ type: "key", code: "KeyW", down: true }, 0);
    expect(e.resolve("k-w", "cap", 1).base).toMatchObject({ assetId: "cap", offsetY: 3, scale: 0.9 });
    e.handle({ type: "key", code: "KeyW", down: false }, 2);
    expect(e.resolve("k-w", "cap", 3).base).toMatchObject({ offsetY: 0, scale: 1 });
  });

  it("press art and release frame", () => {
    const e = new Engine();
    e.setPreset(rig(), LIB, 0);
    e.handle({ type: "key", code: "KeyA", down: true }, 0);
    expect(e.resolve("k-a", "cap", 1).base.assetId).toBe("cap-down");
    e.handle({ type: "key", code: "KeyA", down: false }, 10);
    expect(e.resolve("k-a", "cap", 50).base.assetId).toBe("cap-bounce");
    expect(e.resolve("k-a", "cap", 200).base.assetId).toBe("cap");
  });

  it("simultaneous keys, mouse buttons, wheel and lighting all react independently", () => {
    const e = new Engine();
    e.setPreset(rig(), LIB, 0);
    e.handle({ type: "key", code: "KeyW", down: true }, 0);
    e.handle({ type: "key", code: "KeyA", down: true }, 1);
    e.handle({ type: "mouse", button: "left", down: true }, 2);
    e.handle({ type: "wheel", dir: "down" }, 3);
    const ov = (id: string) => e.resolve(id, null, 5).overlays.filter((o) => o.visible).map((o) => o.assetId);
    expect(e.resolve("k-w", "cap", 5).base.offsetY).toBe(3);
    expect(e.resolve("k-a", "cap", 5).base.assetId).toBe("cap-down");
    expect(ov("lmb")).toEqual(["glow-l"]);
    expect(ov("wheel")).toEqual(["glow-w"]);
    expect(ov("light")).toEqual(["rgb"]); // any button
    e.handle({ type: "mouse", button: "left", down: false }, 6);
    expect(ov("light")).toEqual([]);
  });

  it("your own mappings with higher priority override the built-in press state", () => {
    const p = rig();
    p.mappings = [defaultMapping({ componentId: "k-w", trigger: { type: "key", key: "KeyW" }, assetId: "special", priority: 10 })];
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "key", code: "KeyW", down: true }, 0);
    expect(e.resolve("k-w", "cap", 1).base.assetId).toBe("special");
  });

  it("bind mappings are generated per binding (one each after migration)", () => {
    expect(bindMappings(rig()).map((m) => m.id)).toEqual(["bind:k-w:main", "bind:k-a:main", "bind:lmb:main", "bind:wheel:main", "bind:light:main"]);
    const wheel = rig().components.find((c) => c.id === "wheel")!.bindings[0];
    expect(wheel).toMatchObject({ trigger: { type: "wheel", dir: "any" }, behavior: "oneshot", duration: 260, mode: "overlay", priority: 0 });
  });
});

describe("keyboard generator", () => {
  it("creates one bound key per physical key for the chosen sections", () => {
    const p = blank();
    generateKeyboard(p, LIB, { sections: { main: true, nav: true, numpad: true } });
    const keys = p.components.filter((c) => c.type === "key");
    expect(keys.length).toBe(count(KEYBOARD_ROWS) + count(NAV_ROWS) + count(NUMPAD_ROWS));
    expect(new Set(keys.map((k) => (k.bindings[0].trigger as any).key)).size).toBe(keys.length); // each key bound once
    expect(keys.every((k) => k.bindings.length === 1)).toBe(true);
    expect(keys.every((k) => k.label?.style === "keycap")).toBe(true); // no art → drawn keycaps
  });

  it("keeps the physical layout (A left of S; W above S over the shoulder, below it across the desk) and centres on the group", () => {
    const behind = blank();
    generateKeyboard(behind, LIB, { facing: "behind" });
    const wb = computeWorlds(indexRig(behind.components));
    const atB = (code: string) => wb.get(behind.components.find((c) => (c.bindings[0]?.trigger as any)?.key === code)!.id)!;
    expect(atB("KeyW").y).toBeLessThan(atB("KeyS").y);
    const p = blank();
    const g = generateKeyboard(p, LIB); // default: across the desk, space bar towards the arms (top)
    const w = computeWorlds(indexRig(p.components));
    const at = (code: string) => w.get(p.components.find((c) => (c.bindings[0]?.trigger as any)?.key === code)!.id)!;
    expect(at("KeyW").y).toBeGreaterThan(at("KeyS").y);
    expect(at("Space").y).toBeLessThan(at("KeyS").y);
    expect(at("KeyA").x).toBeLessThan(at("KeyS").x);
    const gw = w.get(g)!;
    const xs = p.components.filter((c) => c.parentId === g).map((c) => w.get(c.id)!.x);
    expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(gw.x, -1);
  });

  it("a subset (zone / group) creates only those keys, e.g. a WASD pad", () => {
    const p = blank();
    generateKeyboard(p, LIB, { onlyKeys: ["KeyW", "KeyA", "KeyS", "KeyD", "Space"] });
    expect(p.components.filter((c) => c.type === "key").map((c) => c.name).sort()).toEqual(["A", "D", "S", "Space", "W"]);
  });

  it("keycap art is stretched to each key; labels stay readable", () => {
    const p = blank();
    generateKeyboard(p, LIB, { keycapAssetId: "cap", pressedAssetId: "cap-down", bodyAssetId: "body", unit: 40, gap: 4 });
    const space = p.components.find((c) => (c.bindings[0]?.trigger as any)?.key === "Space")!;
    const q = p.components.find((c) => (c.bindings[0]?.trigger as any)?.key === "KeyQ")!;
    expect(q.scaleX).toBeCloseTo(36 / 64, 6);
    expect(space.scaleX).toBeGreaterThan(q.scaleX * 5);
    expect(q.label?.style).toBe("text");
    expect(q.bindings[0]).toMatchObject({ keepImage: false, assetId: "cap-down" });
    expect(p.components.some((c) => c.type === "keyboard body" && c.assetId === "body")).toBe(true);
  });
});

describe("mouse generator", () => {
  it("creates body, buttons, wheel, side buttons and lighting, each bound", () => {
    const p = blank();
    const g = generateMouse(p, { art: { body: "mbody", left: "glow-l" } });
    const parts = p.components.filter((c) => c.parentId === g);
    expect(parts.map((c) => c.name)).toEqual(["Mouse body", "Left button", "Right button", "Middle button", "Scroll wheel", "Side button (back)", "Side button (forward)", "Lighting"]);
    expect(parts.map((c) => c.bindings[0] ? (c.bindings[0].trigger.type === "mouse" ? (c.bindings[0].trigger as any).button : c.bindings[0].trigger.type) : null)).toEqual([null, "left", "right", "middle", "wheel", "x1", "x2", "mouseAny"]);
    const left = parts.find((c) => c.name === "Left button")!;
    expect(left.bindings[0]).toMatchObject({ mode: "overlay", assetId: "glow-l" });
    expect(parts.find((c) => c.name === "Right button")!.label?.text).toBe("R"); // no art → placeholder
  });

  it("is independent of a routed hand: routing never moves mouse parts", () => {
    const p = blank();
    const g = generateMouse(p);
    p.components.push(defaultComponent({ id: "paw", x: 1280, y: 540 }));
    p.hands = [{ id: "rh", name: "R", componentId: "paw", anchors: [{ id: "m", name: "m", on: "canvas", partId: null, pointId: null, x: 1280, y: 540, rotation: 0, scaleX: 1, scaleY: 1 }, { id: "k", name: "k", on: "canvas", partId: null, pointId: null, x: 600, y: 400, rotation: 0, scaleX: 1, scaleY: 1 }], homeAnchorId: "m", rules: [], returnAfterMs: 0, returnDurationMs: 0, tieBreak: "latest" }];
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "hand", hand: "rh", anchor: "k" }, 0);
    e.evaluate(1000);
    expect(e.handPose("paw")!.x).toBe(600);
    for (const c of p.components.filter((x) => x.parentId === g || x.id === g)) expect(e.handPose(c.id)).toBeUndefined();
  });
});

describe("responsiveness", () => {
  it("full 104-key keyboard + mouse rig: an input event and a full resolve stay well under a frame", () => {
    const p = blank();
    generateKeyboard(p, LIB, { sections: { main: true, nav: true, numpad: true } });
    generateMouse(p);
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    const codes = p.components.flatMap((c) => c.bindings.flatMap((b) => (b.trigger.type === "key" ? [b.trigger.key] : [])));
    const t0 = performance.now();
    let t = 1;
    for (let i = 0; i < 200; i++) {
      const code = codes[i % codes.length];
      e.handle({ type: "key", code, down: true }, t++);
      if (i % 3 === 0) e.handle({ type: "mouse", button: "left", down: i % 2 === 0 }, t++);
      for (const c of p.components) e.resolve(c.id, c.assetId, t); // what a render frame does
      e.handle({ type: "key", code, down: false }, t++);
    }
    const perEvent = (performance.now() - t0) / 200;
    expect(p.components.length).toBeGreaterThan(110);
    expect(perEvent).toBeLessThan(4); // input + resolving every part, well inside one 16 ms frame
  });
});
