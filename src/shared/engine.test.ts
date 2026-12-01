import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { defaultMapping, normalizePreset } from "./schema";
import type { Mapping } from "./types";

function setup(mappings: Partial<Mapping>[], extra: any = {}) {
  const preset = normalizePreset({
    id: "p", name: "t",
    elements: [{ id: "el", layers: [{ id: "ly", assetId: "idle" }] }],
    groups: [{ id: "g", keys: ["KeyQ", "KeyW", "KeyE"] }],
    mappings: mappings.map((m) => defaultMapping({ elementId: "el", layerId: "ly", ...m })),
    mouse: { clickMs: 100, scrollMs: 200, idleMs: 300 },
    ...extra,
  });
  const e = new Engine();
  e.setPreset(preset, { assets: [], categories: [], collections: [] });
  const base = (now: number) => e.resolveLayer("el", "ly", "idle", now).base.assetId;
  return { e, base };
}

describe("engine", () => {
  it("shows idle when nothing is pressed", () => {
    const { base } = setup([{ trigger: { type: "key", key: "KeyA" }, assetId: "a" }]);
    expect(base(0)).toBe("idle");
  });

  it("keeps the remaining key's state when one of two held keys is released", () => {
    const { e, base } = setup([
      { trigger: { type: "key", key: "KeyW" }, assetId: "w", priority: 10 },
      { trigger: { type: "key", key: "KeyA" }, assetId: "a", priority: 10 },
    ]);
    e.handle({ type: "key", code: "KeyW", down: true }, 0);
    e.handle({ type: "key", code: "KeyA", down: true }, 10);
    expect(base(10)).toBe("a"); // most recent wins on equal priority
    e.handle({ type: "key", code: "KeyA", down: false }, 20);
    expect(base(20)).toBe("w"); // falls back to W, not idle
    e.handle({ type: "key", code: "KeyW", down: false }, 30);
    expect(base(30)).toBe("idle");
  });

  it("respects priority over recency", () => {
    const { e, base } = setup([
      { trigger: { type: "key", key: "ShiftLeft" }, assetId: "shift", priority: 50 },
      { trigger: { type: "key", key: "KeyA" }, assetId: "a", priority: 10 },
    ]);
    e.handle({ type: "key", code: "ShiftLeft", down: true }, 0);
    e.handle({ type: "key", code: "KeyA", down: true }, 5);
    expect(base(5)).toBe("shift");
  });

  it("group stays active while any member is held", () => {
    const { e, base } = setup([{ trigger: { type: "group", groupId: "g" }, assetId: "grp" }]);
    e.handle({ type: "key", code: "KeyQ", down: true }, 0);
    e.handle({ type: "key", code: "KeyW", down: true }, 1);
    e.handle({ type: "key", code: "KeyQ", down: false }, 2);
    expect(base(2)).toBe("grp");
    e.handle({ type: "key", code: "KeyW", down: false }, 3);
    expect(base(3)).toBe("idle");
  });

  it("combo only fires when all keys are held", () => {
    const { e, base } = setup([{ trigger: { type: "combo", keys: ["ControlLeft", "KeyC"] }, assetId: "copy" }]);
    e.handle({ type: "key", code: "KeyC", down: true }, 0);
    expect(base(0)).toBe("idle");
    e.handle({ type: "key", code: "ControlLeft", down: true }, 1);
    expect(base(1)).toBe("copy");
  });

  it("one-shot plays for its duration even if released immediately", () => {
    const { e, base } = setup([{ trigger: { type: "key", key: "KeyE" }, assetId: "boom", behavior: "oneshot", duration: 500 }]);
    e.handle({ type: "key", code: "KeyE", down: true }, 0);
    e.handle({ type: "key", code: "KeyE", down: false }, 10);
    expect(base(400)).toBe("boom");
    expect(base(600)).toBe("idle");
  });

  it("toggle flips on each press", () => {
    const { e, base } = setup([{ trigger: { type: "key", key: "KeyT" }, assetId: "on", behavior: "toggle" }]);
    e.handle({ type: "key", code: "KeyT", down: true }, 0);
    e.handle({ type: "key", code: "KeyT", down: false }, 5);
    expect(base(10)).toBe("on");
    e.handle({ type: "key", code: "KeyT", down: true }, 20);
    expect(base(25)).toBe("idle");
  });

  it("mouse clicks show for at least clickMs", () => {
    const { e, base } = setup([{ trigger: { type: "mouse", button: "left" }, assetId: "click" }]);
    e.handle({ type: "mouse", button: "left", down: true }, 0);
    e.handle({ type: "mouse", button: "left", down: false }, 5);
    expect(base(50)).toBe("click");
    expect(base(150)).toBe("idle");
  });

  it("wheel ticks pulse for scrollMs", () => {
    const { e, base } = setup([{ trigger: { type: "wheel", dir: "down" }, assetId: "scroll", duration: 0 }]);
    e.handle({ type: "wheel", dir: "down" }, 0);
    expect(base(150)).toBe("scroll");
    expect(base(250)).toBe("idle");
  });

  it("overlay mappings stack without replacing the base", () => {
    const { e } = setup([
      { trigger: { type: "mouse", button: "left" }, assetId: "glowL", mode: "overlay" },
      { trigger: { type: "mouse", button: "right" }, assetId: "glowR", mode: "overlay" },
    ]);
    e.handle({ type: "mouse", button: "left", down: true }, 0);
    e.handle({ type: "mouse", button: "right", down: true }, 1);
    const r = e.resolveLayer("el", "ly", "idle", 2);
    expect(r.base.assetId).toBe("idle");
    expect(r.overlays.filter((o) => o.visible).map((o) => o.assetId).sort()).toEqual(["glowL", "glowR"]);
  });

  it("art sets swap images for both idle and mapped states", () => {
    const { e, base } = setup([{ trigger: { type: "key", key: "KeyA" }, assetId: "a" }], {
      artSets: [{ id: "day", swaps: {} }, { id: "night", swaps: { idle: "idleN", a: "aN" } }],
      activeArtSetId: "night",
    });
    expect(base(0)).toBe("idleN");
    e.handle({ type: "key", code: "KeyA", down: true }, 1);
    expect(base(1)).toBe("aN");
  });

  it("shows the release image after letting go", () => {
    const { e, base } = setup([{ trigger: { type: "key", key: "KeyA" }, assetId: "a", releaseAssetId: "rel", releaseMs: 100 }]);
    e.handle({ type: "key", code: "KeyA", down: true }, 0);
    e.handle({ type: "key", code: "KeyA", down: false }, 50);
    expect(base(80)).toBe("rel");
    expect(base(200)).toBe("idle");
  });

  it("manual triggers fire one-shots by id", () => {
    const { e, base } = setup([{ id: "fx", trigger: { type: "manual" }, assetId: "spark", behavior: "oneshot", duration: 300 }]);
    e.handle({ type: "trigger", id: "fx" }, 0);
    expect(base(100)).toBe("spark");
  });

  it("reset clears every held state", () => {
    const { e, base } = setup([{ trigger: { type: "key", key: "KeyA" }, assetId: "a" }]);
    e.handle({ type: "key", code: "KeyA", down: true }, 0);
    e.handle({ type: "reset" }, 1);
    expect(base(2)).toBe("idle");
  });

  it("handles many simultaneous inputs (W+A+Shift+click)", () => {
    const { e, base } = setup([
      { trigger: { type: "key", key: "KeyW" }, assetId: "w", priority: 10 },
      { trigger: { type: "key", key: "KeyA" }, assetId: "a", priority: 10 },
      { trigger: { type: "key", key: "ShiftLeft" }, assetId: "s", priority: 5 },
      { trigger: { type: "mouse", button: "left" }, assetId: "glow", mode: "overlay" },
    ]);
    e.handle({ type: "key", code: "KeyW", down: true }, 0);
    e.handle({ type: "key", code: "ShiftLeft", down: true }, 1);
    e.handle({ type: "key", code: "KeyA", down: true }, 2);
    e.handle({ type: "mouse", button: "left", down: true }, 3);
    expect(base(4)).toBe("a");
    expect(e.resolveLayer("el", "ly", "idle", 4).overlays.find((o) => o.visible)?.assetId).toBe("glow");
    e.handle({ type: "key", code: "KeyA", down: false }, 5);
    e.handle({ type: "key", code: "KeyW", down: false }, 6);
    expect(base(7)).toBe("s");
  });

  it("cursor normalisation applies dead zone and clamps", () => {
    const { e } = setup([], { mouse: { deadzone: 0.1, sensitivity: 1, bounds: { auto: true } } });
    e.handle({ type: "pos", x: 960, y: 540 }, 0);
    expect(e.cursorNormalized({ x: 0, y: 0, w: 1920, h: 1080 })).toEqual({ x: 0, y: 0 });
    e.handle({ type: "pos", x: 5000, y: -100 }, 1);
    expect(e.cursorNormalized({ x: 0, y: 0, w: 1920, h: 1080 })).toEqual({ x: 1, y: -1 });
  });
  it("pinned states show without any input (preview only) and respect priority", () => {
    const { e, base } = setup([
      { id: "pose", trigger: { type: "manual" }, assetId: "pose", priority: 5 },
      { trigger: { type: "key", key: "KeyA" }, assetId: "a", priority: 10 },
    ]);
    e.pinned.add("pose");
    expect(base(0)).toBe("pose");
    e.handle({ type: "key", code: "KeyA", down: true }, 1);
    expect(base(1)).toBe("a"); // higher priority still wins over a pin
    e.pinned.clear();
    e.handle({ type: "key", code: "KeyA", down: false }, 2);
    expect(base(2)).toBe("idle");
  });

  it("passes the mapping easing through to the sprite", () => {
    const { e } = setup([{ trigger: { type: "key", key: "KeyA" }, assetId: "a", easing: "overshoot", transitionMs: 200 }]);
    e.handle({ type: "key", code: "KeyA", down: true }, 0);
    const r = e.resolveLayer("el", "ly", "idle", 1).base;
    expect([r.easing, r.transitionMs]).toEqual(["overshoot", 200]);
    e.handle({ type: "key", code: "KeyA", down: false }, 2);
    expect(e.resolveLayer("el", "ly", "idle", 3).base.easing).toBe("overshoot"); // return-to-idle reuses it
  });
  it("a manual toggle pose flips on each trigger (hotkey / dashboard / OBS)", () => {
    const { e, base } = setup([{ id: "pose", trigger: { type: "manual" }, assetId: "pose", behavior: "toggle", priority: 30 }]);
    e.handle({ type: "trigger", id: "pose" }, 0);
    expect(base(1000)).toBe("pose");
    e.handle({ type: "trigger", id: "pose" }, 2000);
    expect(base(2001)).toBe("idle");
  });
});
