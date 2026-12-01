import { describe, expect, it } from "vitest";
import { computeWorlds, indexRig } from "./rig";
import { addComponent, deleteSubtree, duplicateSubtree, groupComponent, indent, isLocked, moveAmongSiblings, outdent, reparentKeepWorld, setAllLocked, ungroup } from "./rigOps";
import { defaultMapping, normalizePreset } from "./schema";

function rig() {
  const p = normalizePreset({
    id: "p", name: "t",
    components: [
      { id: "hand", x: 100, y: 100, rotation: 30, scaleX: 2, scaleY: 2 },
      { id: "finger", parentId: "hand", x: 20, y: -10, rotation: 10 },
      { id: "nail", parentId: "finger", x: 5, y: 0 },
      { id: "mouse", x: 400, y: 300 },
    ],
  });
  p.mappings = [defaultMapping({ id: "m-finger", componentId: "finger" }), defaultMapping({ id: "m-mouse", componentId: "mouse" })];
  return p;
}
const world = (p: ReturnType<typeof rig>, id: string) => computeWorlds(indexRig(p.components)).get(id)!;
const sameWorld = (a: ReturnType<typeof world>, b: ReturnType<typeof world>) => {
  expect(a.x).toBeCloseTo(b.x, 6); expect(a.y).toBeCloseTo(b.y, 6);
  expect(a.rotation).toBeCloseTo(b.rotation, 6); expect(a.scaleX).toBeCloseTo(b.scaleX, 6);
};

describe("rig editing operations", () => {
  it("reparent keeps the world pose and refuses cycles", () => {
    const p = rig();
    const before = world(p, "finger"), nailBefore = world(p, "nail");
    expect(reparentKeepWorld(p, "finger", "mouse")).toBe(true);
    sameWorld(world(p, "finger"), before);
    sameWorld(world(p, "nail"), nailBefore); // children come along unchanged
    expect(reparentKeepWorld(p, "finger", "nail")).toBe(false); // a node can't go under its own child
    expect(reparentKeepWorld(p, "finger", "finger")).toBe(false);
  });

  it("group and ungroup keep every world pose", () => {
    const p = rig();
    const f = world(p, "finger"), n = world(p, "nail");
    const g = groupComponent(p, "finger", "Finger rig")!;
    expect(p.components.find((c) => c.id === "finger")!.parentId).toBe(g);
    sameWorld(world(p, "finger"), f);
    sameWorld(world(p, "nail"), n);
    ungroup(p, g);
    expect(p.components.some((c) => c.id === g)).toBe(false);
    expect(p.components.find((c) => c.id === "finger")!.parentId).toBe("hand");
    sameWorld(world(p, "finger"), f);
  });

  it("duplicate copies the whole subtree with new ids", () => {
    const p = rig();
    const copy = duplicateSubtree(p, "finger")!;
    const kids = p.components.filter((c) => c.parentId === copy);
    expect(kids.length).toBe(1);
    expect(kids[0].id).not.toBe("nail");
    expect(p.components.length).toBe(6);
  });

  it("delete removes descendants and their mappings", () => {
    const p = rig();
    p.poses = [{ id: "ps", name: "x", entries: [{ componentId: "nail", dx: 1, dy: 0, rotation: 0, scale: 1, assetId: null, keepImage: true }, { componentId: "mouse", dx: 1, dy: 0, rotation: 0, scale: 1, assetId: null, keepImage: true }] }];
    expect(deleteSubtree(p, "hand")).toBe(1);
    expect(p.poses[0].entries.map((e) => e.componentId)).toEqual(["mouse"]);
    expect(p.components.map((c) => c.id)).toEqual(["mouse"]);
    expect(p.mappings.map((m) => m.id)).toEqual(["m-mouse"]);
  });

  it("reorders siblings and indents / outdents", () => {
    const p = rig();
    addComponent(p, { id: "sleeve", parentId: "hand" });
    const order = () => indexRig(p.components).order.map((c) => c.id);
    expect(order()).toEqual(["hand", "finger", "nail", "sleeve", "mouse"]);
    moveAmongSiblings(p, "sleeve", -1);
    expect(order()).toEqual(["hand", "sleeve", "finger", "nail", "mouse"]);
    indent(p, "finger"); // previous sibling is sleeve
    expect(p.components.find((c) => c.id === "finger")!.parentId).toBe("sleeve");
    outdent(p, "finger");
    expect(p.components.find((c) => c.id === "finger")!.parentId).toBe("hand");
  });

  it("locks inherit down the tree and can lock the whole rig", () => {
    const p = rig();
    p.components.find((c) => c.id === "hand")!.locked = true;
    expect(isLocked(p, "nail")).toBe(true);
    expect(isLocked(p, "mouse")).toBe(false);
    setAllLocked(p, false);
    expect(isLocked(p, "nail")).toBe(false);
  });

  it("scales to large rigs (150 components) without hard limits", () => {
    const p = rig();
    for (let i = 0; i < 150; i++) addComponent(p, { id: `k${i}`, parentId: i % 2 ? "mouse" : null, x: i });
    const idx = indexRig(p.components);
    expect(idx.order.length).toBe(154);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) computeWorlds(idx);
    expect((performance.now() - t0) / 100).toBeLessThan(2); // ms per full rig solve
  });
});
