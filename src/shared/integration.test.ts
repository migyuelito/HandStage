// R6: the four refinement systems working together (anchors, orientation,
// directional editing, multiple bindings) on a rig built the way a streamer
// would: generated keyboard and mouse facing across the desk, a routed paw with
// anchors on those parts, image flips, and several bindings on the paw.
import { describe, expect, it } from "vitest";
import { generateKeyboard, generateMouse, pressBinding } from "./devices";
import { Engine } from "./engine";
import { addHand, anchorCanvasPoint, setAnchorTarget, setupMouseKeyboard } from "./handOps";
import { anchorPoses } from "./hands";
import { computeWorlds, cssTransform, indexRig, treeRows } from "./rig";
import { groupComponent, moveAmongSiblings, nudge, reparentKeepWorld } from "./rigOps";
import { normalizeMapping, normalizePreset, SCHEMA_VERSION } from "./schema";
import type { Mapping, Preset } from "./types";

const LIB = { assets: [], categories: [], collections: [] };
const bind = (id: string, o: Partial<Mapping>) => normalizeMapping({ id, name: id, priority: 10, transitionMs: 0, ...o });

function studio() {
  const p = normalizePreset({
    id: "studio", name: "Studio", canvas: { width: 1000, height: 560 },
    artSets: [{ id: "day", name: "Day", swaps: {} }, { id: "night", name: "Night", swaps: { "paw-idle": "paw-idle-night", click: "click-night" } }],
    components: [
      { id: "paw", name: "Right paw", x: 800, y: 330 },
      { id: "paw-art", name: "Paw art", parentId: "paw", assetId: "paw-idle", artFlipX: true },
    ],
  });
  const keyboard = generateKeyboard(p, LIB, { x: 400, y: 420, unit: 30 });
  const mouse = generateMouse(p, { x: 800, y: 380 });
  const h = addHand(p, "paw", "Right paw");
  setupMouseKeyboard(p, h.id); // "Keyboard" anchor on the keyboard part, over the right-half keys
  setAnchorTarget(p, h.id, h.homeAnchorId, "part", mouse); // home: on the mouse part
  p.components.find((c) => c.id === "paw-art")!.bindings = [
    bind("click", { trigger: { type: "mouse", button: "left" }, assetId: "click" }),
    bind("alt", { trigger: { type: "mouse", button: "right" }, assetId: "alt-click" }),
    bind("scroll", { trigger: { type: "wheel", dir: "any" }, mode: "additive", offsetY: 4, behavior: "oneshot", duration: 200 }),
    bind("typing", { trigger: { type: "anyKey" }, mode: "overlay", assetId: "sparkles" }),
  ];
  return { p, h, keyboard, mouse, kbAnchor: h.anchors.find((a) => a.name === "Keyboard")! };
}
const run = (e: Engine, from: number, to: number) => { for (let t = from; t <= to; t += 10) e.evaluate(t); };
const at = (p: Preset, id: string) => computeWorlds(indexRig(p.components)).get(id)!;
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => { expect(a.x).toBeCloseTo(b.x, 4); expect(a.y).toBeCloseTo(b.y, 4); };

describe("all four systems together", () => {
  it("keyboard ↔ mouse: the paw travels between anchors on the real parts while its bindings keep working; the mouse never moves", () => {
    const { p, h, mouse, kbAnchor } = studio();
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    const home = anchorCanvasPoint(p, h, h.anchors[0]), kb = anchorCanvasPoint(p, h, kbAnchor);
    near(e.handPose("paw")!, home); // starts on the mouse part
    near(home, at(p, mouse));
    // typing on the right half: travels to the keyboard, above the right-half keys
    e.handle({ type: "key", code: "KeyJ", down: true }, 0);
    run(e, 0, 400);
    near(e.handPose("paw")!, kb);
    expect(kb.x).toBeGreaterThan(at(p, h.anchors[1].partId!).x); // right of the keyboard's centre
    expect(e.resolve("paw-art", "paw-idle", 400).overlays.filter((o) => o.visible).map((o) => o.assetId)).toEqual(["sparkles"]);
    e.handle({ type: "key", code: "KeyJ", down: false }, 410);
    // a click: back to the mouse; the click binding waits for the paw to arrive (Animation Travel Lock)
    e.handle({ type: "mouse", button: "left", down: true }, 1000);
    run(e, 1000, 1100);
    expect(e.resolve("paw-art", "paw-idle", 1100).base.assetId).toBe("paw-idle");
    expect(e.handPose("paw")!.x).toBeGreaterThan(kb.x);
    run(e, 1100, 1400);
    near(e.handPose("paw")!, home);
    expect(e.resolve("paw-art", "paw-idle", 1400).base.assetId).toBe("click"); // still held on arrival
    expect(e.handPose(mouse)).toBeUndefined(); // the mouse group is not routed: it stays at its layout pose
  });

  it("simultaneous inputs: bindings resolve by priority / newest, scroll motion stacks, routing follows the newest device", () => {
    const { p } = studio();
    p.animation.travelLock = false; // resolution rules only (the key press below sends the paw travelling)
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "mouse", button: "left", down: true }, 0);
    e.handle({ type: "mouse", button: "right", down: true }, 10);
    e.handle({ type: "wheel", dir: "down" }, 20);
    e.handle({ type: "key", code: "KeyK", down: true }, 30);
    const r = e.resolve("paw-art", "paw-idle", 40);
    expect(r.base).toMatchObject({ assetId: "alt-click", offsetY: 4 }); // newest of the equal-priority clicks + added scroll motion
    expect(r.overlays.filter((o) => o.visible).map((o) => o.assetId)).toEqual(["sparkles"]);
    run(e, 40, 500);
    expect(e.hands.values().next().value!.target).not.toBe(p.hands[0].homeAnchorId); // the key press is the newest input → keyboard
  });

  it("moving or nudging a device after placing anchors carries the anchor; a paw sitting there follows at once", () => {
    const { p, h, keyboard, kbAnchor } = studio();
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "hand", hand: h.id, anchor: kbAnchor.id }, 0);
    run(e, 0, 500);
    const before = e.handPose("paw")!;
    nudge(p, keyboard, 0, -25); // arrow-key nudge, on screen
    p.components.find((c) => c.id === keyboard)!.x += 40; // dragged / typed
    e.setPreset(p, LIB, 510);
    e.evaluate(520);
    expect(e.handPose("paw")!.x).toBeCloseTo(before.x + 40, 4);
    expect(e.handPose("paw")!.y).toBeCloseTo(before.y - 25, 4);
  });

  it("swapping art, switching themes and resizing the canvas move nothing; image flips stay with the part", () => {
    const { p, h, keyboard } = studio();
    const idx = () => indexRig(p.components);
    const poses = () => anchorPoses(idx(), computeWorlds(idx()), p.hands[0]);
    const before = poses();
    p.components.find((c) => c.id === "paw-art")!.assetId = "paw-new-art";
    p.components.find((c) => c.id === keyboard)!.assetId = "new-board-art"; // the keyboard gets (different) art too
    p.canvas = { width: 1920, height: 1080 };
    p.activeArtSetId = "night";
    expect(poses()).toEqual(before);
    const art = p.components.find((c) => c.id === "paw-art")!;
    expect(art.artFlipX).toBe(true);
    expect(cssTransform(at(p, "paw-art"), art.pivotX, art.pivotY, undefined, art)).toContain("scale(-1,1)");
    const e = new Engine();
    e.setPreset(p, LIB, 0);
    e.handle({ type: "mouse", button: "left", down: true }, 0);
    expect(e.resolve("paw-art", art.assetId, 1).base.assetId).toBe("click-night"); // themes swap binding art too
    expect(h.anchors.length).toBe(2);
  });

  it("re-parenting the paw, reordering the tree and grouping keep every anchor on screen where it was", () => {
    const { p, h } = studio();
    const pts = () => h.anchors.map((a) => anchorCanvasPoint(p, h, a));
    const before = pts();
    const g = groupComponent(p, "paw", "Arm")!;
    reparentKeepWorld(p, "paw", null);
    reparentKeepWorld(p, "paw", g);
    moveAmongSiblings(p, g, -1);
    pts().forEach((pt, i) => near(pt, before[i]));
    expect(treeRows(indexRig(p.components))[0].id).not.toBe(g); // the arm went one row down (drawn behind)
  });

  it("an old preset (single bindings, absolute anchors) behaves the same before and after a save → load", () => {
    const old = {
      id: "old", name: "Old", schemaVersion: 2, canvas: { width: 1000, height: 560 },
      groups: [{ id: "right", name: "Right", keys: ["KeyJ", "KeyK"], zone: true }],
      components: [
        { id: "kb", name: "Keyboard", x: 400, y: 420 },
        { id: "j", name: "J", parentId: "kb", x: 60, y: 0, bind: { kind: "key", code: "KeyJ" }, press: { dy: 3, keepImage: true } },
        { id: "paw", name: "Paw", x: 800, y: 330, rotation: 5 },
      ],
      hands: [{ id: "h", name: "Paw", componentId: "paw", homeAnchorId: "m",
        anchors: [{ id: "m", name: "On mouse", x: 800, y: 330, rotation: 5 }, { id: "k", name: "Keyboard", x: 460, y: 380, rotation: -10 }],
        rules: [{ id: "r", when: { type: "zone", groupId: "right" }, anchorId: "k", priority: 10, delayMs: 0, holdMs: 300, durationMs: 100 }] }],
    };
    const play = (p: Preset) => {
      const e = new Engine();
      e.setPreset(p, LIB, 0);
      e.handle({ type: "key", code: "KeyJ", down: true }, 0);
      run(e, 0, 300);
      return { pose: e.handPose("paw"), key: e.resolve("j", null, 300).base.offsetY, lit: e.bindActive("j", 300) };
    };
    const first = normalizePreset(old);
    expect(first.schemaVersion).toBe(SCHEMA_VERSION);
    const a = play(first);
    expect(a).toMatchObject({ pose: { x: 460, y: 380, rotation: -10 }, key: 3, lit: true }); // exactly the old behaviour
    const b = play(normalizePreset(JSON.parse(JSON.stringify(first))));
    expect(b).toEqual(a);
  });

  it("generated parts keep one press binding each, so adding your own bindings never changes them", () => {
    const { p, keyboard } = studio();
    const keys = p.components.filter((c) => c.parentId === keyboard && c.type === "key");
    expect(keys.every((k) => k.bindings.length === 1 && k.bindings[0].id === pressBinding({ type: "anyKey" })[0].id)).toBe(true);
  });
});
