import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { computeWorlds, indexRig } from "./rig";
import { addHandTemplate, applyPoseToLayout, capturePose, deletePose, duplicatePose, updatePose } from "./poses";
import { defaultMapping, mappingProblems, normalizePreset } from "./schema";
import type { Preset } from "./types";

const LIB = { assets: [], categories: [], collections: [] };

/** Palm with three fingers; one pose per finger, one key per pose. */
function fingers(): Preset {
  const p = normalizePreset({
    id: "p", name: "fingers",
    components: [
      { id: "palm", assetId: "palm" },
      { id: "index", parentId: "palm", assetId: "index-up" },
      { id: "middle", parentId: "palm", assetId: "middle-up" },
      { id: "ring", parentId: "palm", assetId: "ring-up" },
    ],
    poses: [
      { id: "p-index", name: "Index press", entries: [{ componentId: "index", dy: 8, rotation: -10, keepImage: false, assetId: "index-down" }] },
      { id: "p-middle", name: "Middle press", entries: [{ componentId: "middle", dy: 8, keepImage: false, assetId: "middle-down" }] },
      { id: "p-ring", name: "Ring press", entries: [{ componentId: "ring", dy: 8, keepImage: false, assetId: "ring-down" }] },
      { id: "p-fist", name: "Fist", entries: [{ componentId: "index", rotation: 80 }, { componentId: "middle", rotation: 80 }, { componentId: "ring", rotation: 80 }] },
    ],
  });
  p.mappings = [
    defaultMapping({ id: "w", poseId: "p-index", trigger: { type: "key", key: "KeyW" } }),
    defaultMapping({ id: "e", poseId: "p-middle", trigger: { type: "key", key: "KeyE" } }),
    defaultMapping({ id: "r", poseId: "p-ring", trigger: { type: "key", key: "KeyR" } }),
    defaultMapping({ id: "fist", poseId: "p-fist", trigger: { type: "key", key: "KeyF" }, priority: 50 }),
  ];
  return p;
}
const look = (e: Engine, id: string, t = 1) => {
  const b = e.resolve(id, `${id}-up`, t).base;
  return [b.assetId, b.offsetY, b.rotate];
};

describe("poses in the engine", () => {
  it("W + E + R held → three fingers in their own poses at once", () => {
    const e = new Engine();
    e.setPreset(fingers(), LIB);
    for (const k of ["KeyW", "KeyE", "KeyR"]) e.handle({ type: "key", code: k, down: true }, 0);
    expect(look(e, "index")).toEqual(["index-down", 8, -10]);
    expect(look(e, "middle")).toEqual(["middle-down", 8, 0]);
    expect(look(e, "ring")).toEqual(["ring-down", 8, 0]);
  });

  it("releasing E resets only the middle finger", () => {
    const e = new Engine();
    e.setPreset(fingers(), LIB);
    for (const k of ["KeyW", "KeyE", "KeyR"]) e.handle({ type: "key", code: k, down: true }, 0);
    e.handle({ type: "key", code: "KeyE", down: false }, 1);
    expect(look(e, "middle", 2)).toEqual(["middle-up", 0, 0]);
    expect(look(e, "index", 2)).toEqual(["index-down", 8, -10]);
    expect(look(e, "ring", 2)).toEqual(["ring-down", 8, 0]);
  });

  it("one key can move many parts (a multi-part pose) and priority still decides per part", () => {
    const e = new Engine();
    e.setPreset(fingers(), LIB);
    e.handle({ type: "key", code: "KeyW", down: true }, 0);
    e.handle({ type: "key", code: "KeyF", down: true }, 1); // fist has priority 50
    expect(look(e, "index", 2)).toEqual(["index-up", 0, 80]); // keepImage: fist keeps the idle art
    expect(look(e, "ring", 2)[2]).toBe(80);
    e.handle({ type: "key", code: "KeyF", down: false }, 3);
    expect(look(e, "index", 4)).toEqual(["index-down", 8, -10]); // back to the still-held W pose
  });

  it("additive mappings stack on top of the winning state", () => {
    const p = fingers();
    p.mappings.push(defaultMapping({ id: "nudge", componentId: "index", mode: "additive", offsetX: 5, rotate: 3, trigger: { type: "key", key: "ShiftLeft" } }));
    const e = new Engine();
    e.setPreset(p, LIB);
    e.handle({ type: "key", code: "ShiftLeft", down: true }, 0);
    expect(e.resolve("index", "index-up", 1).base).toMatchObject({ assetId: "index-up", offsetX: 5, rotate: 3 }); // on idle
    e.handle({ type: "key", code: "KeyW", down: true }, 2);
    expect(e.resolve("index", "index-up", 3).base).toMatchObject({ assetId: "index-down", offsetX: 5, offsetY: 8, rotate: -7 }); // on the pose
  });

  it("flags mappings whose pose or posed parts are gone", () => {
    const p = fingers();
    p.poses = p.poses.filter((x) => x.id !== "p-ring");
    expect(mappingProblems(p.mappings.find((m) => m.id === "r")!, p, LIB)).toContain("Pose no longer exists");
    p.components = p.components.filter((c) => c.id !== "index");
    expect(mappingProblems(p.mappings.find((m) => m.id === "w")!, p, LIB)).toContain("Pose moves a part that no longer exists");
  });
});

describe("pose editing workflow", () => {
  it("capture stores only what moved from home, then the rig returns home", () => {
    const p = fingers();
    p.poses = [];
    const idx = p.components.find((c) => c.id === "index")!;
    idx.y += 12; idx.rotation = 25;
    const pose = capturePose(p, "Point");
    expect(pose.entries).toEqual([{ componentId: "index", dx: 0, dy: 12, rotation: 25, scale: 1, assetId: null, keepImage: true }]);
    expect([idx.y, idx.rotation]).toEqual([0, 0]);
  });

  it("apply → adjust → update round-trips and keeps image choices", () => {
    const p = fingers();
    expect(applyPoseToLayout(p, "p-index")).toBe(true);
    const idx = p.components.find((c) => c.id === "index")!;
    expect([idx.y, idx.rotation]).toEqual([8, -10]);
    idx.rotation = -20; // tweak on the canvas
    updatePose(p, "p-index");
    const e = p.poses.find((x) => x.id === "p-index")!.entries[0];
    expect([e.dy, e.rotation, e.assetId, e.keepImage]).toEqual([8, -20, "index-down", false]);
    expect(idx.rotation).toBe(0);
  });

  it("duplicate is independent; delete removes the pose and its mappings", () => {
    const p = fingers();
    const copy = duplicatePose(p, "p-index")!;
    copy.entries[0].dy = 99;
    expect(p.poses.find((x) => x.id === "p-index")!.entries[0].dy).toBe(8);
    expect(deletePose(p, "p-index")).toBe(1);
    expect(p.mappings.some((m) => m.poseId === "p-index")).toBe(false);
  });

  it("hand template chains joints through attachment points", () => {
    const p = normalizePreset({ id: "h", name: "h", canvas: { width: 1000, height: 600 } });
    const hand = addHandTemplate(p, { fingers: 5, joints: 3, facing: "behind" }); // unmirrored: fingers point up
    expect(p.components.length).toBe(1 + 1 + 15);
    const idx = indexRig(p.components);
    const index1 = p.components.find((c) => c.name === "Index 1")!;
    const index3 = p.components.find((c) => c.name === "Index 3")!;
    expect(idx.depth.get(index3.id)).toBe(4); // hand → palm → 1 → 2 → 3
    // straight finger: joint 3 base sits two segments above joint 1 base
    let w = computeWorlds(idx);
    expect(w.get(index1.id)!.y - w.get(index3.id)!.y).toBeCloseTo(80, 6);
    // bending joint 1 swings the rest of the finger
    index1.rotation = 90;
    w = computeWorlds(indexRig(p.components));
    expect(w.get(index3.id)!.x - w.get(index1.id)!.x).toBeCloseTo(80, 6);
    expect(p.components.find((c) => c.id === hand)!.type).toBe("hand");
  });
});
