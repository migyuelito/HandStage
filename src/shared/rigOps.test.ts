import { describe, expect, it } from "vitest";
import { computeWorlds, indexRig, treeRows } from "./rig";
import { addComponent, deleteSubtree, duplicateSubtree, groupComponent, indent, isLocked, moveAmongSiblings, moveInTree, nudge, outdent, reparentKeepWorld, setAllLocked, ungroup } from "./rigOps";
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
  it("tree drag-and-drop reorders, reparents and refuses cycles", () => {
    const p = rig();
    const rows = () => treeRows(indexRig(p.components)).map((c) => c.id);
    const f = world(p, "finger"), n = world(p, "nail");
    // drop the finger above the mouse: a root sibling drawn in front of it
    expect(moveInTree(p, "finger", "mouse", "before")).toBe(true);
    expect(p.components.find((c) => c.id === "finger")!.parentId).toBeNull();
    expect(rows()).toEqual(["finger", "nail", "mouse", "hand"]);
    sameWorld(world(p, "finger"), f);
    sameWorld(world(p, "nail"), n);
    // below the mouse: drawn behind it
    expect(moveInTree(p, "finger", "mouse", "after")).toBe(true);
    expect(rows()).toEqual(["mouse", "finger", "nail", "hand"]);
    // into the hand, then re-dropping inside makes it the front-most child again
    expect(moveInTree(p, "mouse", "hand", "inside")).toBe(true);
    expect(moveInTree(p, "finger", "hand", "inside")).toBe(true);
    expect(moveInTree(p, "mouse", "hand", "inside")).toBe(true);
    expect(rows()).toEqual(["hand", "mouse", "finger", "nail"]);
    sameWorld(world(p, "finger"), f);
    // invalid: into itself, into its own child, next to its own child
    expect(moveInTree(p, "finger", "finger", "inside")).toBe(false);
    expect(moveInTree(p, "finger", "nail", "inside")).toBe(false);
    expect(moveInTree(p, "hand", "nail", "before")).toBe(false);
    // nothing lost or duplicated, mappings untouched
    expect(p.components.map((c) => c.id).sort()).toEqual(["finger", "hand", "mouse", "nail"]);
    expect(p.mappings.map((m) => m.componentId)).toEqual(["finger", "mouse"]);
  });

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
    indent(p, "sleeve"); // the sibling shown above it (drawn in front) is finger
    expect(p.components.find((c) => c.id === "sleeve")!.parentId).toBe("finger");
    outdent(p, "sleeve");
    expect(p.components.find((c) => c.id === "sleeve")!.parentId).toBe("hand");
  });

  describe("tree directions match what you see", () => {
    const rows = (p: ReturnType<typeof rig>) => treeRows(indexRig(p.components)).map((c) => c.id);
    const drawn = (p: ReturnType<typeof rig>) => indexRig(p.components).order.map((c) => c.id);

    it("lists front-most parts first, parents before children", () => {
      const p = rig();
      addComponent(p, { id: "sleeve", parentId: "hand" });
      expect(drawn(p)).toEqual(["hand", "finger", "nail", "sleeve", "mouse"]); // back to front
      expect(rows(p)).toEqual(["mouse", "hand", "sleeve", "finger", "nail"]); // the tree: top = on top
    });

    it("↑ moves the row up AND draws it on top; ↓ the opposite", () => {
      const p = rig();
      addComponent(p, { id: "sleeve", parentId: "hand" });
      expect(rows(p).indexOf("finger")).toBeGreaterThan(rows(p).indexOf("sleeve"));
      moveAmongSiblings(p, "finger", 1); // ↑
      expect(rows(p).indexOf("finger")).toBeLessThan(rows(p).indexOf("sleeve"));
      expect(drawn(p).indexOf("finger")).toBeGreaterThan(drawn(p).indexOf("sleeve"));
      moveAmongSiblings(p, "finger", -1); // ↓
      expect(rows(p).indexOf("finger")).toBeGreaterThan(rows(p).indexOf("sleeve"));
    });

    it("attach to the part above: indents in place under the row above", () => {
      const p = rig();
      addComponent(p, { id: "sleeve", parentId: "hand" });
      addComponent(p, { id: "cuff", parentId: "sleeve" });
      // rows: mouse, hand, sleeve, cuff, finger, nail → finger attaches to sleeve (the sibling above it)
      const before = rows(p).indexOf("finger");
      const w = world(p, "finger");
      expect(indent(p, "finger")).toBe(true);
      expect(p.components.find((c) => c.id === "finger")!.parentId).toBe("sleeve");
      expect(rows(p).indexOf("finger")).toBe(before); // same row, one level deeper
      sameWorld(world(p, "finger"), w);
      expect(indent(p, "mouse")).toBe(false); // nothing above it
    });

    it("detach one level up: lands just above its old parent and keeps drawing over it", () => {
      const p = rig();
      outdent(p, "finger");
      expect(p.components.find((c) => c.id === "finger")!.parentId).toBeNull();
      expect(rows(p)).toEqual(["mouse", "finger", "nail", "hand"]); // finger (with its nail) right above hand
      expect(drawn(p).indexOf("finger")).toBeGreaterThan(drawn(p).indexOf("hand"));
    });

    it("arrow nudges move the part on screen under rotated, scaled and mirrored parents", () => {
      for (const parent of [{ rotation: 180 }, { scaleX: -1 }, { rotation: 37, scaleX: 2, scaleY: 2 }, { rotation: -90, scaleX: -0.5, scaleY: 0.5 }]) {
        const p = normalizePreset({ id: "p", name: "t", components: [{ id: "arm", x: 300, y: 200, ...parent }, { id: "paw", parentId: "arm", x: 40, y: 10 }] });
        for (const [dx, dy] of [[-1, 0], [10, 0], [0, -1], [0, 10]]) {
          const w0 = world(p, "paw");
          expect(nudge(p, "paw", dx, dy)).toBe(true);
          const w1 = world(p, "paw");
          expect(w1.x - w0.x).toBeCloseTo(dx, 1);
          expect(w1.y - w0.y).toBeCloseTo(dy, 1);
        }
      }
    });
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
