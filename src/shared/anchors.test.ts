import { describe, expect, it } from "vitest";
import { anchorPoses } from "./hands";
import { anchorCanvasPoint, addHand, findKeyboard, moveAnchorTo, resetAnchor, setAnchorTarget, setupMouseKeyboard } from "./handOps";
import { generateKeyboard } from "./devices";
import { computeWorlds, indexRig } from "./rig";
import { repairRig, rigProblems } from "./rigHealth";
import { Engine } from "./engine";
import { normalizePreset, SCHEMA_VERSION } from "./schema";
import type { Preset } from "./types";

const LIB = { assets: [], categories: [], collections: [] };
const poses = (p: Preset, i = 0) => { const idx = indexRig(p.components); return anchorPoses(idx, computeWorlds(idx), p.hands[i]); };
const close = (a: Record<string, number>, b: Record<string, number>) => { for (const k of Object.keys(b)) expect(a[k], k).toBeCloseTo(b[k], 6); };
/** A preset saved before anchors had targets (schema v2): anchors are the hand part's absolute local pose. */
const legacy = (components: unknown[], anchors: Record<string, unknown>[]) => normalizePreset({
  id: "p", name: "t", schemaVersion: 2, components,
  hands: [{ id: "h", name: "Hand", componentId: "hand", anchors, homeAnchorId: anchors[0].id }],
});

describe("old presets keep every anchor exactly where it was", () => {
  it("top-level hand with its own rotation and scale", () => {
    const old = [{ id: "a", name: "A", x: 100, y: 50, rotation: 45, scaleX: -1.5, scaleY: 1.5 }, { id: "b", name: "B", x: 0, y: 0 }];
    const p = legacy([{ id: "hand", x: 300, y: 200, rotation: 30, scaleX: 2, scaleY: 2 }], old);
    expect(p.schemaVersion).toBe(SCHEMA_VERSION);
    expect(p.hands[0].anchors[0]).toMatchObject({ on: "canvas", x: 100, y: 50, rotation: 15, scaleX: -0.75, scaleY: 0.75 });
    close(poses(p).get("a")! as any, { x: 100, y: 50, rotation: 45, scaleX: -1.5, scaleY: 1.5 });
    close(poses(p).get("b")! as any, { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 });
  });

  it("hand inside a rotated, mirrored parent on an attachment point", () => {
    const p = legacy([
      { id: "arm", x: 200, y: 100, rotation: 90, scaleX: 2, scaleY: -1, attachPoints: [{ id: "wrist", name: "Wrist", x: 10, y: 5 }] },
      { id: "hand", parentId: "arm", attachTo: "wrist", x: 7, y: 3, rotation: 5 },
    ], [{ id: "a", name: "A", x: 40, y: -20, rotation: 25 }]);
    expect(p.hands[0].anchors[0]).toMatchObject({ on: "part", partId: "arm", pointId: "wrist", x: 40, y: -20, rotation: 20 });
    close(poses(p).get("a")! as any, { x: 40, y: -20, rotation: 25, scaleX: 1, scaleY: 1 });
  });

  it("hand that does not follow its parent's position", () => {
    const p = legacy([
      { id: "arm", x: 200, y: 100, attachPoints: [{ id: "pt", name: "P", x: 10, y: 5 }] },
      { id: "hand", parentId: "arm", attachTo: "pt", inherit: { position: false, rotation: true, scale: true, opacity: true } },
    ], [{ id: "a", name: "A", x: 40, y: -20 }]);
    expect(p.hands[0].anchors[0]).toMatchObject({ on: "canvas", x: 50, y: -15 });
    close(poses(p).get("a")! as any, { x: 40, y: -20 });
  });

  it("a hand whose part was switched to a child of another group (anchors stay where they were, off canvas or not)", () => {
    const p = legacy([
      { id: "grp", name: "Mouse + right paw", x: 800, y: 380 },
      { id: "hand", name: "Mouse", parentId: "grp", x: 300, y: 250 },
    ], [{ id: "m", name: "On mouse", x: 300, y: 250 }, { id: "k", name: "Keyboard", x: 0, y: 210 }]);
    expect(p.hands[0].anchors.map((a) => [a.on, a.partId, a.x, a.y])).toEqual([["part", "grp", 300, 250], ["part", "grp", 0, 210]]);
    close(poses(p).get("k")! as any, { x: 0, y: 210 });
    // the canvas position it resolves to is the same one the old engine drew
    expect(anchorCanvasPoint(p, p.hands[0], p.hands[0].anchors[1])).toEqual({ x: 800, y: 590 });
  });
});

describe("anchors attached to parts", () => {
  const rig = () => {
    const p = normalizePreset({
      id: "p", name: "t", canvas: { width: 1000, height: 560 },
      components: [
        { id: "kb", name: "Keyboard", x: 400, y: 400, assetId: "kb-art", attachPoints: [{ id: "wasd", name: "WASD", x: -120, y: -10 }] },
        { id: "hand", name: "Paw", x: 800, y: 380 },
      ],
    });
    const h = addHand(p, "hand", "Paw");
    h.anchors.push({ id: "k", name: "Keyboard", on: "part", partId: "kb", pointId: null, x: 10, y: -20, rotation: -10, scaleX: 1, scaleY: 1 });
    return { p, h };
  };

  it("home follows the hand's Rig Editor position; rotation/scale are relative to it", () => {
    const { p } = rig();
    close(poses(p).get(p.hands[0].homeAnchorId)! as any, { x: 800, y: 380, rotation: 0 });
    Object.assign(p.components[1], { x: 820, rotation: 15, scaleX: 0.5, scaleY: 0.5 });
    close(poses(p).get(p.hands[0].homeAnchorId)! as any, { x: 820, y: 380, rotation: 15, scaleX: 0.5 });
    close(poses(p).get("k")! as any, { x: 410, y: 380, rotation: 5, scaleX: 0.5 });
  });

  it("moving, rotating or scaling the part carries its anchors along", () => {
    const { p } = rig();
    p.components[0].x = 450;
    close(poses(p).get("k")! as any, { x: 460, y: 380 });
    Object.assign(p.components[0], { rotation: 90, scaleX: 2, scaleY: 2 });
    close(poses(p).get("k")! as any, { x: 450 + 40, y: 400 + 20 }); // (10,-20) turned 90° and doubled
  });

  it("an attachment point is the base the offsets start from", () => {
    const { p, h } = rig();
    expect(setAnchorTarget(p, h.id, "k", "part", "kb", "wasd")).toBe(true);
    expect(h.anchors[1]).toMatchObject({ x: 0, y: 0, pointId: "wasd" });
    close(poses(p).get("k")! as any, { x: 280, y: 390 });
  });

  it("swapping art and resizing the canvas don't move anchors", () => {
    const { p } = rig();
    const before = poses(p);
    p.components[0].assetId = "other-art";
    p.canvas = { width: 1920, height: 1080 };
    expect(poses(p)).toEqual(before);
  });

  it("switching the hand part keeps part/canvas anchors in place; home follows the new part", () => {
    const { p, h } = rig();
    p.components.push(...normalizePreset({ components: [{ id: "grp", x: 100, y: 100, rotation: 30 }, { id: "paw2", parentId: "grp", x: 50, y: 0 }] }).components);
    const at = anchorCanvasPoint(p, h, h.anchors[1]);
    h.componentId = "paw2";
    expect(anchorCanvasPoint(p, h, h.anchors[1])).toEqual(at);
    const w = computeWorlds(indexRig(p.components)).get("paw2")!;
    const home = anchorCanvasPoint(p, h, h.anchors[0]);
    expect(home.x).toBeCloseTo(w.x, 6);
    expect(home.y).toBeCloseTo(w.y, 6);
  });

  it("dragging a pin lands it exactly there, whatever the target's transform", () => {
    const { p, h } = rig();
    Object.assign(p.components[0], { rotation: 37, scaleX: -1.5, scaleY: 0.8 });
    p.components.push(...normalizePreset({ components: [{ id: "grp", x: 100, y: 100, rotation: -60, scaleX: 2, scaleY: 2 }] }).components);
    p.components[1].parentId = "grp";
    const exact = (v: number) => v;
    for (const a of h.anchors) {
      expect(moveAnchorTo(p, h.id, a.id, { x: 512, y: 288 }, exact)).toBe(true);
      const pt = anchorCanvasPoint(p, h, a);
      expect(pt.x).toBeCloseTo(512, 6);
      expect(pt.y).toBeCloseTo(288, 6);
    }
    expect(setAnchorTarget(p, h.id, "k", "canvas")).toBe(true);
    expect(h.anchors[1]).toMatchObject({ on: "canvas", x: 512, y: 288 }); // the canvas keeps its place
  });

  it("choosing a part puts the anchor on it; reset to automatic clears the offsets", () => {
    const { p, h } = rig();
    expect(resetAnchor(p, h.id, "k")).toBe(true);
    expect(h.anchors[1]).toMatchObject({ x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 });
    expect(anchorCanvasPoint(p, h, h.anchors[1])).toEqual({ x: 400, y: 400 });
  });

  it("a deleted target falls back to the hand's own position and is repaired", () => {
    const { p, h } = rig();
    p.components = p.components.filter((c) => c.id !== "kb");
    expect(anchorCanvasPoint(p, h, h.anchors[1])).toEqual({ x: 800, y: 380 });
    expect(rigProblems(p, LIB).some((m) => m.includes("attached to no longer exists"))).toBe(true);
    expect(repairRig(p)).toBeGreaterThan(0);
    expect(h.anchors[1]).toMatchObject({ on: "rest", partId: null, x: 0, y: 0 });
  });

  it("editing the anchor the hand is at moves the hand at once (and re-aims a move in progress)", () => {
    const { p, h } = rig();
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "hand", hand: h.id, anchor: "k" }, 0);
    for (let t = 0; t <= 1000; t += 10) e.evaluate(t);
    expect(e.handPose("hand")).toMatchObject({ x: 410, y: 380 });
    h.anchors[1].x = 60;
    e.setPreset(p, LIB, 1010);
    e.evaluate(1020);
    expect(e.handPose("hand")).toMatchObject({ x: 460, y: 380 });
  });
});

describe("automatic keyboard anchor", () => {
  it("lands on the keyboard part, not at a fixed offset", () => {
    const p = normalizePreset({ id: "p", name: "t", components: [
      { id: "kbg", name: "Keyboard", type: "group", x: 390, y: 420 },
      { id: "kba", name: "Keyboard", parentId: "kbg", assetId: "x", rotation: 180 },
      { id: "paw", name: "Paw", x: 800, y: 380 },
    ] });
    const h = addHand(p, "paw");
    expect(findKeyboard(p, h.id)?.id).toBe("kbg"); // the group, not its art
    setupMouseKeyboard(p, h.id);
    expect(h.anchors.find((a) => a.name === "Keyboard")).toMatchObject({ on: "part", partId: "kbg", x: 0, y: 0 });
  });

  it("over the zone's keys for a keyboard built key by key", () => {
    const p = normalizePreset({ id: "p", name: "t", canvas: { width: 1600, height: 900 }, components: [{ id: "paw", x: 1400, y: 500 }] });
    const g = generateKeyboard(p, LIB, { x: 600, y: 500 });
    const h = addHand(p, "paw");
    setupMouseKeyboard(p, h.id);
    const kb = h.anchors.find((a) => a.name === "Keyboard")!;
    expect(kb).toMatchObject({ on: "part", partId: g });
    expect(kb.x).toBeGreaterThan(50); // the right half of the board
    const pt = anchorCanvasPoint(p, h, kb);
    expect(pt.x).toBeGreaterThan(650);
    expect(pt.x).toBeLessThan(900);
  });

  it("falls back to beside the hand when there is no keyboard part", () => {
    const p = normalizePreset({ id: "p", name: "t", components: [{ id: "paw", x: 800, y: 380 }] });
    const h = addHand(p, "paw");
    setupMouseKeyboard(p, h.id);
    expect(anchorCanvasPoint(p, h, h.anchors.find((a) => a.name === "Keyboard")!)).toEqual({ x: 500, y: 340 });
  });
});
