import { describe, expect, it } from "vitest";
import { HandController, type RouteInputs } from "./hands";
import { Engine } from "./engine";
import { defaultMapping, normalizeHand, normalizePreset } from "./schema";

// Right hand: home on the mouse, can go to the right keyboard zone.
const def = (over: Record<string, unknown> = {}) => normalizeHand({
  id: "rh", name: "Right hand", componentId: "paw",
  anchors: [{ id: "mouse", name: "On mouse", x: 800, y: 380 }, { id: "kb", name: "Keyboard right", x: 500, y: 300, rotation: -10 }],
  homeAnchorId: "mouse",
  rules: [
    { id: "r-kb", name: "Right zone → keyboard", when: { type: "zone", groupId: "right" }, anchorId: "kb", priority: 10, delayMs: 100, holdMs: 400, durationMs: 200, easing: "linear" },
    { id: "r-mouse", name: "Mouse → mouse", when: { type: "mouse" }, anchorId: "mouse", priority: 10, delayMs: 0, holdMs: 300, durationMs: 200, easing: "linear" },
  ],
  returnAfterMs: 1500, returnDurationMs: 300,
  ...over,
});

function inputs(): RouteInputs & { press: (k: string, t: number) => void; release: (k: string, t: number) => void; click: (t: number, down: boolean) => void } {
  const i = {
    keys: new Set<string>(), keyTimes: new Map<string, number>(),
    groupKeys: new Map([["right", new Set(["KeyJ", "KeyK", "KeyL", "Enter"])]]),
    mouseButtonsDown: false, lastMouse: -Infinity, penNear: false, lastPen: -Infinity,
    press(k: string, t: number) { i.keys.add(k); i.keyTimes.set(k, t); },
    release(k: string, t: number) { i.keys.delete(k); i.keyTimes.set(k, t); },
    click(t: number, down: boolean) { i.mouseButtonsDown = down; i.lastMouse = t; },
  };
  return i;
}
/** Steps the controller every 10 ms up to `until` (like animation frames). */
function run(h: HandController, inp: RouteInputs, from: number, until: number) {
  for (let t = from; t <= until; t += 10) h.update(t, inp);
}

describe("hand routing state machine", () => {
  it("starts at home (on the mouse)", () => {
    const h = new HandController(def());
    expect([h.target, h.pose.x]).toEqual(["mouse", 800]);
  });

  it("right-zone key moves the hand to the keyboard after the delay, over the duration", () => {
    const h = new HandController(def()), i = inputs();
    i.press("KeyJ", 0);
    run(h, i, 0, 90);
    expect(h.pose.x).toBe(800); // still inside the 100 ms delay
    run(h, i, 100, 200);
    expect(h.target).toBe("kb");
    expect(h.pose.x).toBeCloseTo(650, 0); // halfway through a 200 ms linear move
    run(h, i, 210, 320);
    expect([h.pose.x, h.pose.y, h.pose.rotation]).toEqual([500, 300, -10]);
  });

  it("a quick tap shorter than the delay doesn't move the hand", () => {
    const h = new HandController(def({ rules: [{ ...def().rules[0], holdMs: 0 }] })), i = inputs();
    i.press("KeyK", 0); run(h, i, 0, 40); i.release("KeyK", 50);
    run(h, i, 50, 400);
    expect(h.target).toBe("mouse");
  });

  it("mouse activity brings the hand back from the keyboard", () => {
    const h = new HandController(def()), i = inputs();
    i.press("KeyJ", 0); run(h, i, 0, 400); i.release("KeyJ", 400);
    run(h, i, 400, 900); // zone hold (400 ms) expires
    expect(h.target).toBe("kb");
    i.click(900, true); run(h, i, 900, 1200);
    expect([h.target, h.pose.x]).toEqual(["mouse", 800]);
  });

  it("simultaneous keyboard and mouse: equal priority follows the most recent input event", () => {
    const h = new HandController(def()), i = inputs();
    i.click(0, true); run(h, i, 0, 50);
    i.press("KeyL", 60); run(h, i, 60, 400); // both active; the key press is newer
    expect(h.target).toBe("kb");
    i.click(420, true); // a fresh click while the key is still held → mouse is newest
    run(h, i, 420, 800);
    expect(h.target).toBe("mouse");
    i.release("KeyL", 810); i.press("KeyL", 820); // typing again → keyboard is newest
    run(h, i, 820, 1200);
    expect(h.target).toBe("kb");
  });

  it("a key right after a click goes to the keyboard even while the click still lingers", () => {
    const h = new HandController(def()), i = inputs();
    i.press("KeyJ", 0); run(h, i, 0, 400); i.release("KeyJ", 400); // zone rule lingers until 900
    i.click(450, true); run(h, i, 450, 600); i.click(600, false);  // back to the mouse
    expect(h.target).toBe("mouse");
    i.press("KeyK", 610); // zone rule never went inactive, but this is a NEW input
    run(h, i, 610, 1000);
    expect(h.target).toBe("kb");
  });

  it("priorities decide when both are active", () => {
    const d = def();
    d.rules[1].priority = 50; // mouse beats keyboard
    const h = new HandController(d), i = inputs();
    i.click(0, true); i.press("KeyJ", 10);
    run(h, i, 0, 500);
    expect(h.target).toBe("mouse");
  });

  it("tie-break 'stay' keeps the current target instead of chasing the newest input", () => {
    const h = new HandController(def({ tieBreak: "stay" })), i = inputs();
    i.click(0, true); run(h, i, 0, 50);
    i.press("KeyJ", 60); run(h, i, 60, 400);
    expect(h.target).toBe("mouse");
  });

  it("interrupting a move retargets from the current position (no jump)", () => {
    const h = new HandController(def()), i = inputs();
    i.press("KeyJ", 0); run(h, i, 0, 200); // halfway to the keyboard (x≈650)
    const mid = h.pose.x;
    i.release("KeyJ", 200); i.keyTimes.clear(); // stop the zone rule immediately
    i.click(200, true);
    h.update(210, i);
    expect(Math.abs(h.pose.x - mid)).toBeLessThan(20); // continues smoothly from where it was
    run(h, i, 220, 500);
    expect(h.pose.x).toBe(800);
  });

  it("keys released during a transition don't leave it stuck; it finishes, then returns after inactivity", () => {
    const h = new HandController(def()), i = inputs();
    i.press("KeyJ", 0); run(h, i, 0, 150); i.release("KeyJ", 150);
    run(h, i, 150, 1000);
    expect([h.target, h.pose.x]).toEqual(["kb", 500]); // finished the move
    run(h, i, 1000, 2600); // 1500 ms after the last activity (550) + 300 ms return
    expect([h.target, h.pose.x]).toEqual(["mouse", 800]);
  });

  it("returnAfterMs = 0 keeps the hand where it is", () => {
    const h = new HandController(def({ returnAfterMs: 0 })), i = inputs();
    i.press("KeyJ", 0); run(h, i, 0, 400); i.release("KeyJ", 400);
    run(h, i, 400, 5000);
    expect(h.target).toBe("kb");
  });

  it("manual override holds against rules until cleared", () => {
    const h = new HandController(def()), i = inputs();
    h.override = "kb";
    i.click(0, true); run(h, i, 0, 400);
    expect(h.target).toBe("kb");
    h.override = null;
    run(h, i, 400, 800);
    expect(h.target).toBe("mouse");
  });

  it("reset (emergency stop, pause, preset change) clears overrides and returns home", () => {
    const h = new HandController(def()), i = inputs();
    h.override = "kb"; run(h, i, 0, 400);
    h.reset(400, true);
    expect([h.target, h.pose.x, h.override]).toEqual(["mouse", 800, null]);
    h.override = "kb"; run(h, i, 410, 700);
    h.reset(700);
    run(h, i, 700, 1100);
    expect([h.target, h.pose.x]).toEqual(["mouse", 800]);
  });

  it("missing anchors and disabled rules are ignored safely", () => {
    const d = def();
    d.rules[0].anchorId = "deleted";
    d.rules[1].enabled = false;
    const h = new HandController(d), i = inputs();
    i.press("KeyJ", 0); i.click(0, true);
    run(h, i, 0, 500);
    expect(h.target).toBe("mouse");
    const none = new HandController(normalizeHand({ id: "x", componentId: "c" }));
    expect(none.active).toBe(false);
    expect(none.update(0, i)).toBe(false);
  });
});

describe("hand routing inside the engine", () => {
  const LIB = { assets: [], categories: [], collections: [] };
  const preset = () => {
    const p = normalizePreset({
      id: "p", name: "t",
      components: [{ id: "mouse", x: 800, y: 380, assetId: "mouse" }, { id: "paw", x: 800, y: 380, assetId: "paw" }],
      groups: [{ id: "right", name: "Right", keys: ["KeyJ", "KeyK"], zone: true }],
      hands: [def()],
    });
    p.mappings = [defaultMapping({ id: "glow", componentId: "mouse", mode: "overlay", assetId: "glow", trigger: { type: "mouse", button: "left" } })];
    return p;
  };
  const step = (e: Engine, from: number, to: number) => { for (let t = from; t <= to; t += 10) e.evaluate(t); };

  it("moves only the hand part; the mouse stays put and keeps reacting to clicks", () => {
    const e = new Engine();
    e.setPreset(preset(), LIB);
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    step(e, 0, 400);
    expect(e.handPose("paw")).toMatchObject({ x: 500, y: 300 });
    expect(e.handPose("mouse")).toBeUndefined(); // mouse is never routed
    // click while the hand is on the keyboard: the mouse still animates
    e.handle({ type: "mouse", button: "left", down: true }, 410);
    expect(e.resolve("mouse", "mouse", 411).overlays.find((o) => o.key === "glow")?.visible).toBe(true);
    expect(e.handAway("paw")).toBe(false); // the click starts the trip back (mouse rule, no delay)
  });

  it("a view or preset change starts hands at home; edits to the same view keep their state", () => {
    const e = new Engine();
    const p = preset();
    const T = 0;
    e.setPreset(p, LIB, T);
    e.handle({ type: "key", code: "KeyJ", down: true }, T);
    step(e, T, T + 400);
    e.setPreset({ ...p, name: "edited" }, LIB, T + 410); // same view → keep position
    expect(e.handPose("paw")!.x).toBe(500);
    e.setPreset({ ...p, activeViewId: "other", views: [{ id: "other", name: "O", kind: "front" }] }, LIB, T + 420);
    expect(e.handPose("paw")!.x).toBe(800);
  });

  it("manual override messages and reset recover the hand", () => {
    const e = new Engine();
    e.setPreset(preset(), LIB);
    e.handle({ type: "hand", hand: "rh", anchor: "kb" }, 0);
    step(e, 0, 400);
    expect(e.handPose("paw")!.x).toBe(500);
    e.handle({ type: "hand", hand: "rh", anchor: "does-not-exist" }, 400); // invalid → back to automatic
    e.handle({ type: "reset" }, 410);
    step(e, 410, 900);
    expect(e.handPose("paw")!.x).toBe(800);
  });

  it("idle engine with hands at home needs no frames", () => {
    const e = new Engine();
    e.setPreset(preset(), LIB);
    e.evaluate(10000);
    expect(e.busy(10000)).toBe(false);
  });
});

describe("hand & zone editing helpers", () => {
  it("add hand → mouse↔keyboard setup → set from layout works end to end", async () => {
    const { addHand, captureAnchor, deleteAnchor, setupMouseKeyboard } = await import("./handOps");
    const p = normalizePreset({ id: "p", name: "t", components: [{ id: "paw", x: 800, y: 380 }, { id: "mouse", x: 800, y: 380 }] });
    const h = addHand(p, "paw", "Right hand");
    expect(h.anchors[0]).toMatchObject({ name: "Home", on: "rest", x: 0, y: 0 });
    expect(setupMouseKeyboard(p, h.id)).toBe(true);
    expect(p.groups[0]).toMatchObject({ name: "Right half", zone: true });
    expect(h.rules.map((r) => r.when.type)).toEqual(["zone", "mouse"]);
    const kb = h.anchors.find((a) => a.name === "Keyboard")!;
    // adjust the keyboard anchor through the layout: move/turn the hand, capture, reset the layout
    p.components[0].x = 470; p.components[0].rotation = -12;
    captureAnchor(p, h.id, kb.id);
    expect(kb).toMatchObject({ on: "canvas", x: 470, y: 380, rotation: -12 });
    expect(p.components[1].x).toBe(800); // the mouse never moved
    // the full machine routes with the generated setup
    const e = new Engine();
    p.components[0].x = 800; p.components[0].rotation = 0;
    e.setPreset(p, { assets: [], categories: [], collections: [] }, 0);
    e.handle({ type: "key", code: "KeyL", down: true }, 0);
    for (let t = 0; t <= 600; t += 10) e.evaluate(t);
    expect(e.handPose("paw")).toMatchObject({ x: 470, rotation: -12 });
    // deleting an anchor removes its rules; the home anchor can't be the last one removed
    expect(deleteAnchor(p, h.id, kb.id)).toBe(true);
    expect(h.rules.length).toBe(1);
    expect(deleteAnchor(p, h.id, h.anchors[0].id)).toBe(false);
  });
});
