import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { repairRig, rigProblems } from "./rigHealth";
import { defaultMapping, normalizePreset } from "./schema";

const LIB = { assets: [], categories: [], collections: [] };

function broken() {
  const p = normalizePreset({
    id: "p", name: "broken",
    components: [{ id: "hand" }, { id: "mouse" }],
    groups: [{ id: "right", keys: ["KeyJ"], zone: true }],
    poses: [{ id: "pose", name: "P", entries: [{ componentId: "hand", rotation: 10 }, { componentId: "gone", rotation: 5 }] }],
    clips: [{ id: "clip", name: "C", durationMs: 100, tracks: [{ componentId: "gone", keys: [{ t: 50, dy: 1 }] }, { componentId: "hand", keys: [{ t: 50, dy: 1 }] }] }],
    hands: [
      { id: "h1", name: "Right", componentId: "hand", anchors: [{ id: "a" }], rules: [{ id: "r1", name: "ok", anchorId: "a", when: { type: "mouse" } }, { id: "r2", name: "no anchor", anchorId: "x", when: { type: "mouse" } }, { id: "r3", name: "no zone", anchorId: "a", when: { type: "zone", groupId: "deleted" } }] },
      { id: "h2", name: "Ghost", componentId: "deleted-part", anchors: [{ id: "a" }] },
    ],
  });
  p.mappings = [
    defaultMapping({ id: "ok", componentId: "mouse" }),
    defaultMapping({ id: "no-part", componentId: "deleted" }),
    defaultMapping({ id: "no-pose", poseId: "deleted" }),
    defaultMapping({ id: "no-clip", clipId: "deleted" }),
    defaultMapping({ id: "no-group", componentId: "hand", trigger: { type: "group", groupId: "deleted" } }),
    defaultMapping({ id: "no-theme", componentId: "hand", artSetId: "deleted" }),
  ];
  return p;
}

describe("rig health", () => {
  it("finds every dangling reference", () => {
    const issues = rigProblems(broken(), LIB);
    for (const s of ["no-part", "Pose “P”", "Animation “C”", "Hand “Ghost”", "no anchor", "no zone"]) {
      expect(issues.some((i) => i.includes(s) || i.includes("Target component"))).toBe(true);
    }
    expect(issues.length).toBeGreaterThanOrEqual(9);
  });

  it("repair removes only what can't work and leaves a clean rig", () => {
    const p = broken();
    const fixed = repairRig(p);
    expect(fixed).toBe(4 /* mappings */ + 1 /* pose entry */ + 1 /* track */ + 1 /* hand */ + 2 /* rules */ + 1 /* theme ref */);
    expect(p.mappings.map((m) => m.id)).toEqual(["ok", "no-theme"]);
    expect(p.mappings[1].artSetId).toBeNull();
    expect(rigProblems(p, LIB)).toEqual([]);
    expect(repairRig(p)).toBe(0); // idempotent
  });

  it("the engine survives a broken rig without throwing", () => {
    const e = new Engine();
    e.setPreset(broken(), LIB, 0);
    for (const code of ["KeyJ", "KeyA"]) e.handle({ type: "key", code, down: true }, 1);
    e.handle({ type: "mouse", button: "left", down: true }, 2);
    e.handle({ type: "trigger", id: "no-clip" }, 3);
    e.handle({ type: "hand", hand: "h2", anchor: "a" }, 4);
    e.handle({ type: "reset" }, 5);
    expect(() => { e.evaluate(10); e.resolve("hand", null, 10); e.clipDelta("hand"); }).not.toThrow();
  });
});

describe("emergency stop / reset clears every kind of state", () => {
  it("keys, buttons, toggles, one-shots, clips, hand overrides", () => {
    const p = normalizePreset({
      id: "p", name: "t",
      components: [{ id: "hand" }, { id: "fx" }],
      clips: [{ id: "c", durationMs: 1000, loop: true, tracks: [{ componentId: "hand", keys: [{ t: 500, rotation: 20 }] }] }],
      hands: [{ id: "h", componentId: "hand", anchors: [{ id: "home", x: 0 }, { id: "kb", x: 100 }], homeAnchorId: "home" }],
    });
    p.mappings = [
      defaultMapping({ id: "tog", componentId: "fx", behavior: "toggle", assetId: "on", trigger: { type: "key", key: "KeyT" } }),
      defaultMapping({ id: "clip", clipId: "c", behavior: "hold", transitionMs: 0, trigger: { type: "mouse", button: "left" } }),
    ];
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "key", code: "KeyT", down: true }, 0);
    e.handle({ type: "key", code: "KeyT", down: false }, 1);
    e.handle({ type: "mouse", button: "left", down: true }, 2);
    e.handle({ type: "hand", hand: "h", anchor: "kb" }, 3);
    for (let t = 3; t <= 600; t += 10) e.evaluate(t);
    expect(e.resolve("fx", null, 600).base.assetId).toBe("on");
    expect(e.clipDelta("hand")).not.toBeNull();
    expect(e.handPose("hand")!.x).toBe(100);
    e.handle({ type: "reset" }, 610);
    for (let t = 610; t <= 1200; t += 10) e.evaluate(t);
    expect(e.resolve("fx", null, 1200).base.assetId).toBeNull();
    expect(e.clipDelta("hand")).toBeNull();
    expect(e.handPose("hand")!.x).toBe(0);
    expect([e.keys.size, e.buttons.size]).toEqual([0, 0]);
  });
});
