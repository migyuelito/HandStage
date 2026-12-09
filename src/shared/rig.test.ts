import { describe, expect, it } from "vitest";
import { computeWorlds, cssTransform, depthScale, descendants, followTarget, followTilt, indexRig, localFromWorld, localToCanvas, repairParents, wouldCycle, worldOf } from "./rig";
import { defaultComponent, migrateV1, normalizePreset, SCHEMA_VERSION } from "./schema";
import type { Component } from "./types";

const C = (p: Partial<Component>) => defaultComponent(p);
const close = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe("rig tree", () => {
  it("orders depth-first, siblings in array order, children after parents", () => {
    const idx = indexRig([C({ id: "b" }), C({ id: "a1", parentId: "a" }), C({ id: "a" }), C({ id: "a2", parentId: "a" })]);
    expect(idx.order.map((c) => c.id)).toEqual(["b", "a", "a1", "a2"]);
    expect(descendants(idx, "a")).toEqual(["a1", "a2"]);
    expect(wouldCycle(idx, "a", "a2")).toBe(true);
    expect(wouldCycle(idx, "a2", "b")).toBe(false);
  });

  it("repairs cycles and dangling parents", () => {
    const list = repairParents([C({ id: "x", parentId: "y" }), C({ id: "y", parentId: "x" }), C({ id: "z", parentId: "gone" })]);
    expect(list.find((c) => c.id === "z")!.parentId).toBeNull();
    expect(list.filter((c) => c.parentId === null).length).toBeGreaterThanOrEqual(2);
    expect(indexRig(list).order.length).toBe(3); // nothing lost
  });

  it("supports any depth (hand → finger → joint → tip)", () => {
    const comps = [C({ id: "hand", x: 100 }), C({ id: "finger", parentId: "hand", x: 10 }), C({ id: "joint", parentId: "finger", x: 10 }), C({ id: "tip", parentId: "joint", x: 10 })];
    const w = computeWorlds(indexRig(comps));
    close(w.get("tip")!.x, 130);
  });
});

describe("transforms", () => {
  const parent = C({ id: "p", x: 100, y: 50, rotation: 90, scaleX: 2, scaleY: 2, opacity: 0.5 });
  const pw = worldOf(parent, undefined, undefined);

  it("inherits everything by default", () => {
    const w = worldOf(C({ parentId: "p", x: 10, y: 0, rotation: 10, opacity: 0.5 }), parent, pw);
    close(w.x, 100); close(w.y, 70); // (10,0) scaled ×2 then rotated 90°
    close(w.rotation, 100);
    close(w.scaleX, 2);
    close(w.opacity, 0.25);
  });

  it("each inherit flag can be turned off independently", () => {
    const noPos = worldOf(C({ x: 10, y: 0, inherit: { position: false, rotation: true, scale: true, opacity: true } }), parent, pw);
    close(noPos.x, 10); close(noPos.rotation, 90);
    const noRot = worldOf(C({ x: 10, rotation: 5, inherit: { position: true, rotation: false, scale: true, opacity: true } }), parent, pw);
    close(noRot.y, 70); close(noRot.rotation, 5);
    const noScale = worldOf(C({ inherit: { position: true, rotation: true, scale: false, opacity: true } }), parent, pw);
    close(noScale.scaleX, 1);
    const noOpacity = worldOf(C({ opacity: 0.8, inherit: { position: true, rotation: true, scale: true, opacity: false } }), parent, pw);
    close(noOpacity.opacity, 0.8);
  });

  it("hidden parents hide children", () => {
    const hidden = worldOf(parent, undefined, undefined);
    expect(worldOf(C({}), parent, { ...hidden, visible: false }).visible).toBe(false);
  });

  it("attach points offset the child in the parent space", () => {
    const p = C({ id: "palm", x: 0, y: 0, attachPoints: [{ id: "knuckle", name: "Knuckle", x: 20, y: -30 }] });
    const w = worldOf(C({ parentId: "palm", attachTo: "knuckle", x: 1, y: 2 }), p, worldOf(p, undefined, undefined));
    close(w.x, 21); close(w.y, -28);
  });

  it("mirrored parents mirror child rotation", () => {
    const m = C({ id: "m", scaleX: -1 });
    const w = worldOf(C({ rotation: 30 }), m, worldOf(m, undefined, undefined));
    close(w.rotation, -30);
    close(w.scaleX, -1);
  });

  it("localFromWorld inverts worldOf (reparenting keeps the world pose)", () => {
    const child = C({ parentId: "p", x: 13, y: -7, rotation: 25, scaleX: 1.5, scaleY: 0.5 });
    const w = worldOf(child, parent, pw);
    const local = localFromWorld(child, parent, pw, w);
    close(local.x, 13); close(local.y, -7); close(local.rotation, 25); close(local.scaleX, 1.5); close(local.scaleY, 0.5);
  });

  it("pivot is the rotation origin of the artwork", () => {
    // art centre sits at position - R·S·pivot
    const w = worldOf(C({ x: 0, y: 0, rotation: 180 }), undefined, undefined);
    const centre = localToCanvas(w, -10, 0);
    close(centre.x, 10); close(centre.y, 0);
    expect(cssTransform(w, 10, 0)).toContain("translate(-10px,0px)");
  });
});

describe("schema v1 → v2 migration", () => {
  const v1: any = {
    id: "p1", name: "Old", schemaVersion: 1,
    elements: [
      { id: "el", name: "Hand", x: 300, y: 200, scale: 1.5, rotation: 30, flipX: true, opacity: 0.9, visible: true, locked: true,
        follow: { enabled: true, rangeX: 40 },
        layers: [{ id: "ly", name: "Paw", assetId: "a", offsetX: 12, offsetY: -8, scale: 0.8, rotation: 15 }, { id: "ly2", name: "Glow", assetId: "b" }] },
      { id: "el2", name: "Dup ids", layers: [{ id: "ly", name: "Collides", assetId: "c" }] },
    ],
    mappings: [{ id: "m1", elementId: "el", layerId: "ly" }, { id: "m2", elementId: "el2", layerId: "ly" }],
  };

  it("keeps every element and layer as components with ids and properties", () => {
    const p = normalizePreset(v1);
    expect(p.schemaVersion).toBe(SCHEMA_VERSION); // always the current version
    expect(p.components.length).toBe(5);
    const hand = p.components.find((c) => c.id === "el")!;
    expect([hand.type, hand.scaleX, hand.scaleY, hand.locked, hand.follow.enabled]).toEqual(["group", -1.5, 1.5, true, true]);
    const paw = p.components.find((c) => c.id === "ly")!;
    expect([paw.parentId, paw.x, paw.y, paw.scaleX, paw.rotation, paw.assetId]).toEqual(["el", 12, -8, 0.8, 15, "a"]);
  });

  it("retargets mappings, including layer id collisions", () => {
    const p = normalizePreset(v1);
    const collided = p.components.find((c) => c.parentId === "el2")!;
    expect(collided.id).not.toBe("ly");
    expect(p.mappings.find((m) => m.id === "m1")!.componentId).toBe("ly");
    expect(p.mappings.find((m) => m.id === "m2")!.componentId).toBe(collided.id);
  });

  it("golden: migrated art lands exactly where the v1 renderer drew it", () => {
    // v1 drew: element(translate, rotate, scale·flip) ∘ layer(translate, rotate, scale) ∘ art centred
    const e = v1.elements[0], l = e.layers[0];
    const rad = (d: number) => (d * Math.PI) / 180;
    const ex = l.offsetX * e.scale * -1, ey = l.offsetY * e.scale;
    const v1x = e.x + ex * Math.cos(rad(e.rotation)) - ey * Math.sin(rad(e.rotation));
    const v1y = e.y + ex * Math.sin(rad(e.rotation)) + ey * Math.cos(rad(e.rotation));
    const p = normalizePreset(v1);
    const w = computeWorlds(indexRig(p.components)).get("ly")!;
    close(w.x, v1x); close(w.y, v1y);
    close(Math.abs(w.scaleX), e.scale * l.scale);
    expect(Math.sign(w.scaleX)).toBe(-1); // still mirrored
    close(w.rotation, e.rotation - l.rotation); // mirrored parent flips the child rotation, as CSS did
  });

  it("leaves v2 presets untouched", () => {
    const v2 = { components: [{ id: "x" }], elements: [{ id: "ignored" }] };
    expect(migrateV1(v2)).toBe(v2);
  });

  it("never produces zero scale", () => {
    expect(defaultComponent({ scaleX: 0 }).scaleX).not.toBe(0);
  });
});

describe("Z depth (perspective)", () => {
  const D = (d: Partial<Component["depth"]> = {}) => ({ neutral: 0, strength: 1, minScale: 0.5, maxScale: 2, curve: "perspective" as const, ...d });

  it("Z grows parts toward the viewer and shrinks them away, 1x at the neutral depth", () => {
    close(depthScale(D(), 0), 1);
    close(depthScale(D(), 200), 1.25); // 1000 / (1000 - 200)
    close(depthScale(D(), -1000 / 3), 0.75);
    close(depthScale(D({ neutral: 100 }), 100), 1);
    close(depthScale(D({ curve: "linear" }), 250), 1.25);
    close(depthScale(D({ strength: 0 }), 900), 1); // strength 0: depth never changes size
    close(depthScale(D({ strength: 2 }), 100), 1.25); // twice as dramatic
  });

  it("extreme Z stays within the part's size limits (never infinite, never invisible)", () => {
    close(depthScale(D(), 999), 2);
    close(depthScale(D(), 5000), 2);
    close(depthScale(D(), -1e6), 0.5);
    close(depthScale(D({ curve: "linear", minScale: 0.1 }), -1e6), 0.1);
  });

  it("depth multiplies the part's own scale and its world size, not its stored scale", () => {
    const c = C({ id: "hand", scaleX: 2, scaleY: -1.5, z: 200, depth: D() });
    const w = worldOf(c, undefined, undefined);
    close(w.z, 200); close(w.scaleX, 2.5); close(w.scaleY, -1.875);
    expect(c.scaleX).toBe(2);
  });

  it("children follow the parent's depth once (no double scaling) and keep their own offset", () => {
    const idx = indexRig([
      C({ id: "hand", x: 100, y: 100, z: 200, depth: D() }),
      C({ id: "finger", parentId: "hand", x: 40, y: 0 }),
      C({ id: "tip", parentId: "hand", x: 0, y: -40, z: 100 }),
      C({ id: "free", parentId: "hand", x: 10, inherit: { position: true, rotation: true, scale: false, opacity: true } }),
    ]);
    const w = computeWorlds(idx);
    close(w.get("finger")!.scaleX, 1.25); // exactly the hand's size
    close(w.get("finger")!.z, 200);
    close(w.get("finger")!.x, 150); // the offset grows with the hand
    close(w.get("tip")!.z, 300);
    close(w.get("tip")!.scaleX, 1000 / 700); // its own depth, measured from the camera
    close(w.get("free")!.scaleX, 1.25); // not inheriting scale: sized by its own world depth alone
  });

  it("a delta's dz moves depth like a local Z offset", () => {
    const c = C({ z: 100, depth: D() });
    close(worldOf(c, undefined, undefined, { dx: 0, dy: 0, dz: 100, rotation: 0, scale: 1 }).scaleX, 1.25);
  });

  it("localFromWorld round-trips with depth and keeps the world depth when reparenting", () => {
    const parent = C({ id: "p", x: 50, y: 20, z: -100, rotation: 20, depth: D() });
    const c = C({ id: "c", parentId: "p", x: 30, y: 10, z: 250, scaleX: 1.2, scaleY: 1.2, depth: D() });
    const pw = worldOf(parent, undefined, undefined);
    const w = worldOf(c, parent, pw);
    const l = localFromWorld(c, parent, pw, w);
    close(l.x, 30); close(l.y, 10); close(l.z, 250); close(l.scaleX, 1.2);
    const root = localFromWorld(c, undefined, undefined, w); // detached to the top level: same place, same size
    close(root.z, w.z);
    close(worldOf({ ...c, ...root, parentId: null }, undefined, undefined).scaleX, w.scaleX);
  });

  it("older presets load at Z 0 with neutral perspective, so nothing changes size", () => {
    const c = defaultComponent({});
    expect(c.z).toBe(0);
    expect(c.depth).toEqual({ neutral: 0, strength: 1, minScale: 0.5, maxScale: 2, curve: "perspective" });
    close(worldOf(c, undefined, undefined).scaleX, 1);
  });
});

describe("six-direction follow", () => {
  const F = (f: Partial<Component["follow"]> = {}) => ({ ...defaultComponent({}).follow, enabled: true, ...f });
  const still = { x: 0, y: 0 }, noPen = { near: false, pressure: 0 };

  it("each direction has its own limit (asymmetric movement)", () => {
    const f = F({ xNeg: 20, xPos: 100, yNeg: 10, yPos: 60 });
    expect(followTarget(f, { x: 1, y: 0 }, still, noPen).x).toBe(100); // right
    expect(followTarget(f, { x: -1, y: 0 }, still, noPen).x).toBe(-20); // left
    expect(followTarget(f, { x: 0.5, y: 0 }, still, noPen).x).toBe(50);
    expect(followTarget(f, { x: 0, y: 1 }, still, noPen).y).toBe(10); // cursor down → 10px down (stored +y)
    expect(followTarget(f, { x: 0, y: -1 }, still, noPen).y).toBe(-60); // cursor up → 60px up
  });

  it("invert swaps which limit applies", () => {
    const f = F({ xNeg: 20, xPos: 100, invertX: true });
    expect(followTarget(f, { x: 1, y: 0 }, still, noPen).x).toBe(-20);
  });

  it("Z comes only from the chosen input, within its own two limits", () => {
    expect(followTarget(F({ zSource: "none" }), still, { x: 1, y: -1 }, { near: true, pressure: 1 }).z).toBe(0);
    const f = F({ zNeg: 15, zPos: 80, zSource: "cursorY" });
    expect(followTarget(f, still, { x: 0, y: -1 }, noPen).z).toBe(80); // cursor at the top → toward the viewer
    expect(followTarget(f, still, { x: 0, y: 1 }, noPen).z).toBe(-15);
    expect(followTarget({ ...f, invertZ: true }, still, { x: 0, y: 1 }, noPen).z).toBe(80);
    expect(followTarget(F({ zSource: "cursorX", zPos: 40 }), still, { x: 0.5, y: 0 }, noPen).z).toBe(20);
    const pen = F({ zSource: "penPressure", zPos: 80 });
    expect(followTarget(pen, still, still, { near: true, pressure: 0.5 }).z).toBe(40);
    expect(followTarget(pen, still, still, { near: false, pressure: 0.5 }).z).toBe(0); // pen gone: back to rest
  });

  it("tilt uses the limit on the side the part is on", () => {
    const f = F({ xNeg: 20, xPos: 100, rotate: 10 });
    close(followTilt(f, 50), 5);
    close(followTilt(f, -20), -10);
    expect(followTilt(F({ xNeg: 0, xPos: 0, rotate: 10 }), 0)).toBe(0);
  });

  it("older presets keep their behaviour: one range becomes the same limit both ways", () => {
    const c = defaultComponent({ follow: { enabled: true, rangeX: 45, rangeY: 28 } as any });
    expect([c.follow.xNeg, c.follow.xPos, c.follow.yNeg, c.follow.yPos]).toEqual([45, 45, 28, 28]);
    expect(c.follow.zSource).toBe("none");
    const old = { x: 0.6, y: -0.4 };
    const t = followTarget(c.follow, old, still, noPen);
    close(t.x, 0.6 * 45); close(t.y, -0.4 * 28); expect(t.z).toBe(0); // exactly the pre-v5 formula
    expect(normalizePreset({ id: "p", name: "p" }).schemaVersion).toBe(SCHEMA_VERSION);
  });
});
