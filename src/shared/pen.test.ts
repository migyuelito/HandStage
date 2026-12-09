import { describe, expect, it } from "vitest";
import { toInput } from "./connection";
import { generateTablet } from "./devices";
import { Engine } from "./engine";
import { HandController, type RouteInputs } from "./hands";
import { addHandTemplate, addPenGripPoses } from "./poses";
import { defaultMapping, normalizeHand, normalizePreset } from "./schema";
import type { InputEvent, PenInput, ServerMessage } from "./types";

const LIB = { assets: [], categories: [], collections: [] };
const pen = (s: Partial<PenInput>): InputEvent => ({ type: "pen", near: true, contact: false, pressure: 0, tiltX: 0, tiltY: 0, buttons: [], ...s });

describe("pen protocol", () => {
  it("turns the device channel message into a pen input", () => {
    const m: ServerMessage = { t: "x", dev: "pen", ev: "down", s: { r: 1, c: 1, p: 0.42, x: 0.25, y: 0.75, tx: 20, ty: -10, b: ["barrel"] } };
    expect(toInput(m)).toEqual({ type: "pen", near: true, contact: true, pressure: 0.42, x: 0.25, y: 0.75, tiltX: 20, tiltY: -10, buttons: ["barrel"] });
  });
  it("privacy mode (no x/y) and unknown devices", () => {
    const ev = toInput({ t: "x", dev: "pen", ev: "move", s: { r: 1, c: 0, p: 0, tx: 0, ty: 0, b: [] } }) as any;
    expect(ev.x).toBeUndefined();
    expect(toInput({ t: "x", dev: "midi", ev: "note", s: {} } as any)).toBeNull();
  });
});

describe("pen triggers", () => {
  function setup() {
    const p = normalizePreset({ id: "p", name: "t", components: [{ id: "a" }] });
    p.mappings = [
      defaultMapping({ id: "near", componentId: "a", trigger: { type: "pen", state: "near", minPressure: 0 } }),
      defaultMapping({ id: "hover", componentId: "a", trigger: { type: "pen", state: "hover", minPressure: 0 } }),
      defaultMapping({ id: "touch", componentId: "a", trigger: { type: "pen", state: "contact", minPressure: 0 } }),
      defaultMapping({ id: "hard", componentId: "a", trigger: { type: "pen", state: "contact", minPressure: 0.6 } }),
      defaultMapping({ id: "barrel", componentId: "a", trigger: { type: "penButton", button: "barrel" } }),
      defaultMapping({ id: "t1", componentId: "a", trigger: { type: "penButton", button: "tablet1" } }),
    ];
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    const active = (t: number) => [...e.activeMappingIds(t)].sort();
    return { e, active };
  }

  it("proximity, hover, contact and pressure tiers", () => {
    const { e, active } = setup();
    expect(active(0)).toEqual([]);
    e.handle(pen({}), 1);
    expect(active(1)).toEqual(["hover", "near"]);
    e.handle(pen({ contact: true, pressure: 0.3 }), 2);
    expect(active(2)).toEqual(["near", "touch"]);
    e.handle(pen({ contact: true, pressure: 0.8 }), 3);
    expect(active(3)).toEqual(["hard", "near", "touch"]);
    e.handle(pen({ contact: false }), 4);
    expect(active(4)).toEqual(["hover", "near"]);
    e.handle(pen({ near: false }), 5);
    expect(active(5)).toEqual([]);
  });

  it("pen and tablet buttons, also while hovering", () => {
    const { e, active } = setup();
    e.handle(pen({ buttons: ["barrel", "tablet1"] }), 1);
    expect(active(1)).toEqual(["barrel", "hover", "near", "t1"]);
    e.handle(pen({ near: false, buttons: ["tablet1"] }), 2); // express keys work with the pen away
    expect(active(2)).toEqual(["t1"]);
  });

  it("keeps the last position when none is sent (privacy mode) and reset clears everything", () => {
    const { e, active } = setup();
    e.handle(pen({ x: 0.25, y: 1 }), 1);
    e.handle(pen({ contact: true, pressure: 1 }), 2);
    expect(e.penNormalized()).toEqual({ x: -0.5, y: 1 });
    e.handle({ type: "reset" }, 3);
    expect(active(3)).toEqual([]);
    expect(e.pen.near).toBe(false);
    expect(e.penNormalized()).toEqual({ x: 0, y: 0 });
  });

  it("keyboard and mouse keep working alongside the pen", () => {
    const p = normalizePreset({ id: "p", name: "t", components: [{ id: "a" }] });
    p.mappings = [
      defaultMapping({ id: "k", componentId: "a", trigger: { type: "key", key: "KeyA" } }),
      defaultMapping({ id: "m", componentId: "a", trigger: { type: "mouse", button: "left" } }),
      defaultMapping({ id: "touch", componentId: "a", trigger: { type: "pen", state: "contact", minPressure: 0 } }),
    ];
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "key", code: "KeyA", down: true }, 1);
    e.handle(pen({ contact: true, pressure: 0.5 }), 2);
    e.handle({ type: "mouse", button: "left", down: true }, 3);
    expect([...e.activeMappingIds(3)].sort()).toEqual(["k", "m", "touch"]);
  });
});

describe("drawing tablet rig", () => {
  it("generated parts react to the pen through their bindings", () => {
    const p = normalizePreset({ id: "p", name: "t", canvas: { width: 1000, height: 600 } });
    const { group, stylus } = generateTablet(p, { buttons: 2 });
    const byName = (n: string) => p.components.find((c) => c.name === n)!;
    expect(p.components.filter((c) => c.parentId === group).map((c) => c.name)).toEqual(["Tablet body", "Drawing area", "Express key 1", "Express key 2", "Stylus"]);
    expect(p.components.find((c) => c.id === stylus)!.follow).toMatchObject({ enabled: true, source: "pen", xNeg: 130, xPos: 130, yNeg: 80, yPos: 80 });
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    const on = (n: string, t: number) => e.bindActive(byName(n).id, t);
    e.handle(pen({}), 1);
    expect([on("Drawing area", 1), on("Nib", 1), on("Barrel button", 1)]).toEqual([true, false, false]);
    e.handle(pen({ contact: true, pressure: 0.5, buttons: ["barrel", "tablet2"] }), 2);
    expect([on("Nib", 2), on("Barrel button", 2), on("Express key 2", 2), on("Express key 1", 2)]).toEqual([true, true, true, false]);
    // the nib press state scales it up
    expect(e.resolve(byName("Nib").id, null, 200).base.scale).toBe(1.5);
  });

  it("pen grip poses: holding while near, pressing while touching", () => {
    const p = normalizePreset({ id: "p", name: "t" });
    const hand = addHandTemplate(p, { fingers: 5, joints: 3 });
    expect(addPenGripPoses(p, hand)).toBeGreaterThan(10);
    expect(p.poses.map((x) => x.name)).toEqual(["Right hand: pen grip", "Right hand: pen pressing"]);
    const index2 = p.components.find((c) => c.name === "Index 2")!.id;
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    expect(e.resolve(index2, null, 0).base.rotate).toBe(0);
    e.handle(pen({}), 1);
    expect(e.resolve(index2, null, 1).base.rotate).toBe(35);
    e.handle(pen({ contact: true, pressure: 0.4 }), 2);
    expect(e.resolve(index2, null, 2).base.rotate).toBe(45);
    expect(e.resolve(hand, null, 2).base.offsetY).toBe(3);
    // a part without named fingers gets nothing
    expect(addPenGripPoses(p, "nope")).toBe(0);
  });
});

describe("hand routing to the tablet", () => {
  it("a pen rule brings the hand to the tablet; the newest device wins ties", () => {
    const h = new HandController(normalizeHand({
      id: "h", componentId: "hand", homeAnchorId: "mouse", returnAfterMs: 0,
      anchors: [{ id: "mouse", x: 0 }, { id: "tablet", x: 300 }],
      rules: [
        { id: "pen", anchorId: "tablet", when: { type: "pen" }, priority: 10, delayMs: 0, holdMs: 200, durationMs: 100 },
        { id: "mouse", anchorId: "mouse", when: { type: "mouse" }, priority: 10, delayMs: 0, holdMs: 200, durationMs: 100 },
      ],
    }));
    const inp: RouteInputs = { keys: new Set(), keyTimes: new Map(), groupKeys: new Map(), mouseButtonsDown: false, lastMouse: -Infinity, penNear: false, lastPen: -Infinity };
    const run = (from: number, to: number) => { for (let t = from; t <= to; t += 10) h.update(t, inp); };
    run(0, 50);
    expect(h.target).toBe("mouse");
    inp.penNear = true; inp.lastPen = 60;
    run(60, 300);
    expect([h.target, h.pose.x]).toEqual(["tablet", 300]);
    inp.lastMouse = 400; // a click with the other hand while the pen still hovers: newest input wins the tie
    run(400, 550);
    expect(h.target).toBe("mouse");
    run(560, 700); // mouse use over, pen still hovering: back to the tablet
    expect(h.target).toBe("tablet");
  });
});

describe("schema", () => {
  it("old presets get mouse-follow defaults; pen fields round-trip", () => {
    const old = normalizePreset({ id: "p", name: "t", components: [{ id: "a", follow: { enabled: true } }] });
    expect(old.components[0].follow).toMatchObject({ source: "mouse", tilt: 0, pressure: 0 });
    const p = normalizePreset({
      id: "p", name: "t",
      components: [{ id: "a", follow: { source: "pen", tilt: 0.5, pressure: 4 }, bind: { kind: "pen", state: "contact", minPressure: 0.7 } }, { id: "b", bind: { kind: "penButton", button: "tablet3" } }],
      mappings: [{ id: "m", componentId: "a", trigger: { type: "pen", state: "bogus", minPressure: 5 } }],
    });
    expect(p.components[0].follow).toMatchObject({ source: "pen", tilt: 0.5, pressure: 4 });
    // pre-R5 single bindings migrate into the bindings list
    expect(p.components[0].bindings[0].trigger).toEqual({ type: "pen", state: "contact", minPressure: 0.7 });
    expect(p.components[1].bindings[0].trigger).toEqual({ type: "penButton", button: "tablet3" });
    expect(p.mappings[0].trigger).toEqual({ type: "pen", state: "near", minPressure: 1 });
  });
});
