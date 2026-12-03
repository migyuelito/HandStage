// Animation Travel Lock: a routed hand's interaction animations wait until it
// actually arrives (driven by the hand's real travel state, never a timer).
import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { normalizePreset } from "./schema";

const LIB = { assets: [], categories: [], collections: [] };

/** Paw (home on the mouse) that travels to the keyboard on J; paw-art presses on J / clicks on left mouse. */
function setup(over: { travelLock?: boolean; ruleLock?: string; durationMs?: number; delayMs?: number } = {}) {
  const preset = normalizePreset({
    id: "p", name: "t",
    animation: { speed: 1, travelLock: over.travelLock ?? true },
    components: [{ id: "paw" }, { id: "paw-art", parentId: "paw", assetId: "idle" }, { id: "key-j", assetId: "j-up" }],
    groups: [{ id: "right", keys: ["KeyJ", "KeyK"] }],
    mappings: [
      { id: "press", trigger: { type: "key", key: "KeyJ" }, componentId: "paw-art", assetId: "press", transitionMs: 0 },
      { id: "click", trigger: { type: "mouse", button: "left" }, componentId: "paw-art", assetId: "click", transitionMs: 0 },
      { id: "tap", trigger: { type: "key", key: "KeyK" }, componentId: "paw-art", assetId: "tap", behavior: "oneshot", duration: 1000, transitionMs: 0 },
      { id: "scroll", trigger: { type: "wheel", dir: "any" }, componentId: "paw-art", assetId: "scroll", transitionMs: 0 },
      { id: "travel-pose", trigger: { type: "hand", handId: "rh", anchorId: "kb", state: "moving" }, componentId: "paw-art", assetId: "reach", priority: 5, transitionMs: 0 },
      // the key itself is not part of the hand: it reacts at once
      { id: "keycap", trigger: { type: "key", key: "KeyJ" }, componentId: "key-j", assetId: "j-down", transitionMs: 0 },
    ],
    hands: [{
      id: "rh", name: "Right paw", componentId: "paw", homeAnchorId: "mouse",
      anchors: [{ id: "mouse", name: "Mouse", on: "canvas", x: 800, y: 400 }, { id: "kb", name: "Keyboard", on: "canvas", x: 400, y: 400 }],
      rules: [
        { id: "r-kb", when: { type: "zone", groupId: "right" }, anchorId: "kb", priority: 10, delayMs: over.delayMs ?? 0, holdMs: 400, durationMs: over.durationMs ?? 200, easing: "linear", travelLock: over.ruleLock ?? "inherit" },
        { id: "r-mouse", when: { type: "mouse" }, anchorId: "mouse", priority: 10, delayMs: 0, holdMs: 300, durationMs: 300, easing: "linear" },
      ],
      returnAfterMs: 0, returnDurationMs: 300,
    }],
  });
  const e = new Engine();
  e.setPreset(preset, LIB, 0);
  const art = (t: number) => e.resolve("paw-art", "idle", t).base.assetId;
  const run = (from: number, to: number) => { for (let t = from; t <= to; t += 10) e.evaluate(t); };
  const hand = () => e.hands.get("rh")!;
  return { e, art, run, hand };
}

describe("animation travel lock", () => {
  it("mouse → keyboard: the press waits for arrival, travel pose shows on the way, and it plays while still held", () => {
    const { e, art, run, hand } = setup();
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    run(0, 100);
    expect(hand().moving).toBe(true);
    expect(art(100)).toBe("reach"); // "hand moving" mappings are the travel pose, never locked
    expect(e.resolve("key-j", "j-up", 100).base.assetId).toBe("j-down"); // the keyboard itself is not held back
    run(100, 190);
    expect(art(190)).toBe("reach");
    run(190, 210); // arrives at 200 (the duration, not a fixed delay)
    expect(hand().moving).toBe(false);
    expect(art(210)).toBe("press");
  });

  it("keyboard → mouse: the click waits for arrival", () => {
    const { e, art, run, hand } = setup();
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    run(0, 300);
    e.handle({ type: "key", code: "KeyJ", down: false }, 300);
    run(300, 1000);
    e.handle({ type: "mouse", button: "left", down: true }, 1000);
    run(1000, 1290);
    expect(hand().target).toBe("mouse");
    expect(art(1290)).toBe("idle");
    run(1290, 1310);
    expect(art(1310)).toBe("click");
  });

  it("an input released during travel never plays afterwards (also one-shots and wheel ticks)", () => {
    const { e, art, run } = setup();
    e.handle({ type: "key", code: "KeyK", down: true }, 0); // one-shot, 1 s long
    e.handle({ type: "key", code: "KeyK", down: false }, 50);
    e.handle({ type: "wheel", dir: "down" }, 60);
    run(0, 600);
    expect(art(600)).toBe("idle");
  });

  it("an animation already playing stops when the hand leaves, and does not resume on arrival", () => {
    const { e, art, run } = setup();
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    run(0, 300);
    e.handle({ type: "key", code: "KeyK", down: true }, 300); // one-shot until 1300, hand already at keyboard
    e.handle({ type: "key", code: "KeyK", down: false }, 310);
    e.handle({ type: "key", code: "KeyJ", down: false }, 310);
    expect(art(320)).toBe("tap");
    e.handle({ type: "mouse", button: "left", down: true }, 400);
    e.handle({ type: "mouse", button: "left", down: false }, 410);
    run(400, 690);
    expect(art(690)).toBe("idle"); // neutral while travelling
    run(690, 800);
    expect(art(800)).toBe("idle"); // arrived; the old one-shot (and the released click) stay gone
  });

  it("interrupting travel re-aims; animations wait for the NEW destination", () => {
    const { e, art, run, hand } = setup({ durationMs: 400 });
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    run(0, 200); // halfway to the keyboard
    e.handle({ type: "mouse", button: "left", down: true }, 200);
    run(200, 300);
    expect(hand().target).toBe("mouse");
    expect(art(300)).toBe("idle"); // neither the press nor the click mid-way
    run(300, 490); // (J stays held: releasing it would be newer input than the click and send the paw back)
    expect(art(490)).toBe("idle");
    run(490, 520); // arrived back on the mouse (300 ms trip from the current position)
    expect(hand().moving).toBe(false);
    // both inputs are still held, so both start now (equal priority: the usual tie rule picks one)
    expect(["click", "press"]).toContain(art(520));
    expect(e.isActive(e.mappings.find((m) => m.id === "click")!, 520)).toBe(true);
  });

  it("waits through a rule's start delay too (the hand has not left yet)", () => {
    const { e, art, run, hand } = setup({ delayMs: 100 });
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    run(0, 50);
    expect(hand().moving).toBe(false);
    expect(art(50)).toBe("idle");
    run(50, 310);
    expect(art(310)).toBe("press");
  });

  it("off in the preset: old behaviour (animations play during travel)", () => {
    const { e, art, run } = setup({ travelLock: false });
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    run(0, 100);
    expect(art(100)).toBe("press");
  });

  it("a rule can override the preset either way", () => {
    const off = setup({ ruleLock: "off" });
    off.e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    off.run(0, 100);
    expect(off.art(100)).toBe("press");
    const on = setup({ travelLock: false, ruleLock: "on" });
    on.e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    on.run(0, 100);
    expect(on.art(100)).toBe("reach");
  });

  it("old presets load with the lock on and rules inheriting it", () => {
    const p = normalizePreset({ id: "x", name: "x", animation: { speed: 2 }, hands: [{ id: "h", rules: [{ id: "r" }] }] });
    expect(p.animation).toEqual({ speed: 2, travelLock: true });
    expect(p.hands[0].rules[0].travelLock).toBe("inherit");
  });
});
