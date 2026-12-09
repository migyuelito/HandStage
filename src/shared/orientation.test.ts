import { describe, expect, it } from "vitest";
import { artScreenRotation, computeWorlds, cssTransform, indexRig, worldOf, type World } from "./rig";
import { generateMouse, generateTablet } from "./devices";
import { addHandTemplate } from "./poses";
import { addHand, setupMouseKeyboard } from "./handOps";
import { Engine } from "./engine";
import { defaultComponent, normalizeComponent, normalizePreset } from "./schema";

const LIB = { assets: [], categories: [], collections: [] };
const W: World = { x: 100, y: 50, z: 0, rotation: 30, scaleX: 2, scaleY: 2, opacity: 1, visible: true };

describe("image-only orientation (art rotation / flip)", () => {
  it("turns and flips the image around its own centre, after the part's transform", () => {
    expect(cssTransform(W, 10, 0)).toBe("translate(100px,50px) rotate(30deg) scale(2,2) translate(-10px,0px) translate(-50%,-50%)"); // unchanged without art turn
    const t = cssTransform(W, 10, 0, undefined, { artRotation: 90, artFlipX: false, artFlipY: true });
    expect(t).toBe("translate(100px,50px) rotate(30deg) scale(2,2) translate(-10px,0px) rotate(90deg) scale(1,-1) translate(-50%,-50%)");
    // overlays (press glows) get the same turn after their own offset
    expect(cssTransform(W, 0, 0, { dx: 5, dy: 0, rotation: 0, scale: 1 }, { artRotation: 0, artFlipX: true, artFlipY: false })).toContain("translate(5px,0px) rotate(0deg) scale(1) translate(0px,0px) scale(-1,1)");
  });

  it("never moves children, attachment points or anchors", () => {
    const p = normalizePreset({ id: "p", name: "t", components: [
      { id: "paw", x: 300, y: 200, assetId: "a", attachPoints: [{ id: "tip", name: "Tip", x: 0, y: -40 }] },
      { id: "claw", parentId: "paw", attachTo: "tip", x: 5, y: 0 },
    ] });
    const before = computeWorlds(indexRig(p.components));
    Object.assign(p.components[0], { artRotation: 135, artFlipX: true, artFlipY: true });
    expect(computeWorlds(indexRig(p.components))).toEqual(before);
  });

  it("a mirrored part turns its image the other way on screen (editor box, labels)", () => {
    const art = { artRotation: 20, artFlipX: false, artFlipY: false };
    expect(artScreenRotation(W, art)).toBe(50);
    expect(artScreenRotation({ ...W, scaleX: -2 }, art)).toBe(10);
  });

  it("defaults to no turn and survives a save/load round trip", () => {
    expect(defaultComponent()).toMatchObject({ artRotation: 0, artFlipX: false, artFlipY: false });
    const c = normalizeComponent(JSON.parse(JSON.stringify(defaultComponent({ artRotation: -90, artFlipY: true }))));
    expect(c).toMatchObject({ artRotation: -90, artFlipX: false, artFlipY: true });
  });
});

describe("transforms propagate through the tree like matrices", () => {
  // 2D affine for position/rotation/uniform scale (mirroring via a negative X scale)
  type M = [number, number, number, number, number, number];
  const mat = (x: number, y: number, rot: number, sx: number, sy: number): M => {
    const r = (rot * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
    return [c * sx, s * sx, -s * sy, c * sy, x, y];
  };
  const mul = (a: M, b: M): M => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];

  it("grandchild position matches the composed matrix for rotated, scaled and mirrored parents", () => {
    for (const [sx, sy] of [[1, 1], [2, 2], [-1, 1], [1.5, -1.5], [-0.5, -0.5]]) {
      const comps = normalizePreset({ components: [
        { id: "a", x: 400, y: 300, rotation: 33, scaleX: sx, scaleY: sy, attachPoints: [{ id: "p", name: "P", x: 20, y: -10 }] },
        { id: "b", parentId: "a", attachTo: "p", x: 15, y: 40, rotation: -50, scaleX: 1.2, scaleY: 1.2 },
        { id: "c", parentId: "b", x: -30, y: 25, rotation: 10 },
      ] }).components;
      const w = computeWorlds(indexRig(comps));
      const m = mul(mul(mat(400, 300, 33, sx, sy), mat(15 + 20, 40 - 10, -50, 1.2, 1.2)), mat(-30, 25, 10, 1, 1));
      expect(w.get("c")!.x).toBeCloseTo(m[4], 6);
      expect(w.get("c")!.y).toBeCloseTo(m[5], 6);
      // the grandchild's local X axis points where the matrix says (rotation, incl. mirroring)
      const axis = Math.atan2(m[1], m[0]) * 180 / Math.PI;
      const wc = w.get("c")!;
      const wAxis = Math.atan2(Math.sin(wc.rotation * Math.PI / 180) * Math.sign(wc.scaleX), Math.cos(wc.rotation * Math.PI / 180) * Math.sign(wc.scaleX)) * 180 / Math.PI;
      expect(((wAxis - axis + 540) % 360) - 180).toBeCloseTo(0, 6);
    }
    expect(worldOf(normalizeComponent({ id: "x", x: 1, y: 2 }), undefined, undefined)).toMatchObject({ x: 1, y: 2 });
  });
});

describe("routed hands in the Rig Editor", () => {
  it("stay at their Rig Editor pose while rules move them, unless an anchor is being previewed", () => {
    const p = normalizePreset({ id: "p", name: "t", components: [{ id: "kb", name: "Keyboard", x: 400, y: 400 }, { id: "paw", name: "Paw", x: 800, y: 380 }] });
    const h = addHand(p, "paw");
    setupMouseKeyboard(p, h.id);
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    for (let t = 0; t <= 600; t += 10) e.evaluate(t);
    expect(e.handPose("paw")).toMatchObject({ x: 400, y: 400 }); // live: at the keyboard
    expect(e.handAway("paw")).toBe(true);
    expect(e.handPose("paw", true)).toBeUndefined(); // editor: drawn at its own position
    expect(e.handAway("paw", true)).toBe(false);
    e.handle({ type: "hand", hand: h.id, anchor: h.anchors[1].id }, 700);
    expect(e.handPose("paw", true)).toBeDefined(); // a pin preview still moves it
  });
});

describe("across the desk (default) vs over the shoulder", () => {
  it("mouse: buttons towards the viewer, art drawn buttons-up is flipped", () => {
    const p = normalizePreset({ id: "p", name: "t" });
    generateMouse(p);
    const left = p.components.find((c) => c.name === "Left button")!;
    expect(left.y).toBeGreaterThan(0);
    const q = normalizePreset({ id: "q", name: "t" });
    generateMouse(q, { facing: "behind", art: { body: "b", left: "l" } });
    expect(q.components.find((c) => c.name === "Left button")!).toMatchObject({ y: 0, artFlipY: false });
    const r = normalizePreset({ id: "r", name: "t" });
    generateMouse(r, { art: { body: "b", left: "l" } });
    expect(r.components.find((c) => c.name === "Mouse body")!.artFlipY).toBe(true);
    expect(r.components.find((c) => c.name === "Left button")!.artFlipY).toBe(true);
    expect(r.components.find((c) => c.name === "Right button")!.artFlipY).toBe(false); // no art: a drawn placeholder
  });

  it("tablet: moving the pen away from you moves the stylus down the screen", () => {
    const p = normalizePreset({ id: "p", name: "t" });
    const { stylus } = generateTablet(p);
    expect(p.components.find((c) => c.id === stylus)!.follow.invertY).toBe(true);
    const q = normalizePreset({ id: "q", name: "t" });
    const t2 = generateTablet(q, { facing: "behind" });
    expect(q.components.find((c) => c.id === t2.stylus)!.follow.invertY).toBe(false);
  });

  it("hand template: right hand fingers point at the viewer, thumb on the left; a left hand mirrors it", () => {
    const world = (side: "left" | "right", facing: "across" | "behind") => {
      const p = normalizePreset({ id: "h", name: "h", canvas: { width: 1000, height: 600 } });
      const id = addHandTemplate(p, { side, facing });
      const w = computeWorlds(indexRig(p.components));
      const at = (n: string) => w.get(p.components.find((c) => c.name === n)!.id)!;
      return { hand: p.components.find((c) => c.id === id)!, thumb: at("Thumb 1").x, pinky: at("Pinky 1").x, base: at("Index 1").y, tip: at("Index 3").y };
    };
    const ra = world("right", "across");
    expect(ra.hand).toMatchObject({ name: "Right hand", scaleX: 1, scaleY: -1 });
    expect(ra.thumb).toBeLessThan(ra.pinky);
    expect(ra.tip).toBeGreaterThan(ra.base); // fingers point down, at the viewer
    const la = world("left", "across");
    expect(la.hand).toMatchObject({ name: "Left hand", scaleX: -1, scaleY: -1 });
    expect(la.thumb).toBeGreaterThan(la.pinky);
    expect(la.tip).toBeGreaterThan(la.base);
    const rb = world("right", "behind");
    expect(rb.thumb).toBeLessThan(rb.pinky);
    expect(rb.tip).toBeLessThan(rb.base); // over the shoulder: fingers point up
  });
});
