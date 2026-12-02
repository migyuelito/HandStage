import { describe, expect, it } from "vitest";
import { bindMappings, Engine, priorityTies } from "./engine";
import { pressBinding } from "./devices";
import { duplicateSubtree } from "./rigOps";
import { deletePose } from "./poses";
import { deleteClip } from "./clips";
import { repairRig, rigProblems } from "./rigHealth";
import { defaultMapping, normalizeMapping, normalizePreset } from "./schema";
import type { Mapping } from "./types";

const LIB = { assets: [], categories: [], collections: [] };
const bind = (id: string, o: Partial<Mapping>) => normalizeMapping({ id, name: id, priority: 10, transitionMs: 60, ...o });

/** The right paw from the feature request: several independent bindings on ONE part. */
function paw(extra: Mapping[] = []) {
  return normalizePreset({
    id: "p", name: "t",
    poses: [{ id: "alt", name: "Alt pose", entries: [{ componentId: "paw", dx: 0, dy: -10, keepImage: true }, { componentId: "thumb", rotation: 30, keepImage: true }] }],
    clips: [{ id: "scroll", name: "Scroll wiggle", durationMs: 300, tracks: [{ componentId: "paw", keys: [{ t: 0, dy: 0 }, { t: 150, dy: 6 }, { t: 300, dy: 0 }] }] }],
    components: [
      { id: "paw", name: "Right paw", assetId: "idle", bindings: [
        bind("click", { trigger: { type: "mouse", button: "left" }, assetId: "click", easing: "overshoot", transitionMs: 30 }),
        bind("alt-click", { trigger: { type: "mouse", button: "right" }, assetId: "alt-click", transitionMs: 90 }),
        bind("scroll", { trigger: { type: "wheel", dir: "any" }, mode: "additive", offsetY: 4, behavior: "oneshot", duration: 200 }),
        bind("typing", { trigger: { type: "anyKey" }, mode: "overlay", assetId: "sparkles" }),
        bind("modifiers", { trigger: { type: "combo", keys: ["ShiftLeft", "ControlLeft"] }, poseId: "alt", priority: 20 }),
        bind("off", { trigger: { type: "key", key: "KeyX" }, assetId: "never", enabled: false, priority: 99 }),
        ...extra,
      ] },
      { id: "thumb", parentId: "paw" },
    ],
  });
}
const start = (p = paw()) => { const e = new Engine(); e.setPreset(p, LIB, 0); return e; };

describe("several bindings on one part", () => {
  it("each binding reacts to its own input with its own art, transition and easing", () => {
    const e = start();
    e.handle({ type: "mouse", button: "left", down: true }, 0);
    expect(e.resolve("paw", "idle", 1).base).toMatchObject({ assetId: "click", transitionMs: 30, easing: "overshoot" });
    e.handle({ type: "mouse", button: "left", down: false }, 2);
    e.handle({ type: "mouse", button: "right", down: true }, 3);
    expect(e.resolve("paw", "idle", 4).base).toMatchObject({ assetId: "alt-click", transitionMs: 90 });
  });

  it("simultaneous inputs: equal priority → the newest wins, and releasing it falls back", () => {
    const e = start();
    e.handle({ type: "mouse", button: "left", down: true }, 0);
    e.handle({ type: "mouse", button: "right", down: true }, 10);
    expect(e.resolve("paw", "idle", 11).base.assetId).toBe("alt-click");
    e.handle({ type: "mouse", button: "right", down: false }, 20);
    expect(e.resolve("paw", "idle", 400).base.assetId).toBe("click");
  });

  it("a higher priority wins whatever the order; additive motion stacks; overlays show independently", () => {
    const e = start();
    e.handle({ type: "key", code: "ShiftLeft", down: true }, 0);
    e.handle({ type: "key", code: "ControlLeft", down: true }, 1); // pose binding, priority 20
    e.handle({ type: "mouse", button: "left", down: true }, 2); // newer but priority 10
    const r = e.resolve("paw", "idle", 3);
    expect(r.base).toMatchObject({ assetId: "idle", offsetY: -10 }); // the pose (keeps the image) wins
    expect(e.resolve("thumb", null, 3).base.rotate).toBe(30); // a pose moves other parts too
    expect(r.overlays.filter((o) => o.visible).map((o) => o.assetId)).toEqual(["sparkles"]); // any key
    e.handle({ type: "wheel", dir: "down" }, 4);
    expect(e.resolve("paw", "idle", 5).base.offsetY).toBe(-10 + 4); // scroll motion added on top
    expect(e.resolve("paw", "idle", 400).base.offsetY).toBe(-10); // one-shot over
  });

  it("disabled bindings do nothing; toggle and one-shot behaviours are per binding", () => {
    const toggle = bind("tog", { trigger: { type: "key", key: "KeyT" }, behavior: "toggle", assetId: "toggled", priority: 15 });
    const e = start(paw([toggle]));
    e.handle({ type: "key", code: "KeyX", down: true }, 0);
    expect(e.resolve("paw", "idle", 1).base.assetId).toBe("idle");
    e.handle({ type: "key", code: "KeyT", down: true }, 2); e.handle({ type: "key", code: "KeyT", down: false }, 3);
    expect(e.resolve("paw", "idle", 500).base.assetId).toBe("toggled");
    e.handle({ type: "key", code: "KeyT", down: true }, 600); e.handle({ type: "key", code: "KeyT", down: false }, 601);
    expect(e.resolve("paw", "idle", 900).base.assetId).toBe("idle");
  });

  it("a binding can play an animation", () => {
    const wiggle = bind("wiggle", { trigger: { type: "key", key: "KeyW" }, clipId: "scroll", behavior: "hold" });
    const e = start(paw([wiggle]));
    e.handle({ type: "key", code: "KeyW", down: true }, 0);
    for (let t = 0; t <= 150; t += 10) e.evaluate(t);
    expect(e.clipDelta("paw")?.dy).toBeGreaterThan(3);
  });

  it("bindings and Input Mappings share one set of rules", () => {
    const p = paw();
    p.mappings = [defaultMapping({ componentId: "paw", trigger: { type: "mouse", button: "left" }, assetId: "from-mapping", priority: 12 })];
    const e = start(p);
    e.handle({ type: "mouse", button: "left", down: true }, 0);
    expect(e.resolve("paw", "idle", 1).base.assetId).toBe("from-mapping"); // 12 beats the binding's 10
  });

  it("the label lights while any binding of the part is active", () => {
    const e = start();
    expect(e.bindActive("paw", 0)).toBe(false);
    e.handle({ type: "key", code: "KeyQ", down: true }, 1); // any key
    expect(e.bindActive("paw", 2)).toBe(true);
  });

  it("generated mappings are unique per part and binding, also after duplicating", () => {
    const p = paw();
    const copy = duplicateSubtree(p, "paw")!;
    const ids = bindMappings(p).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(`bind:${copy}:click`);
    expect(bindMappings(p).filter((m) => m.componentId === copy).length).toBe(6);
  });

  it("save → load keeps every binding", () => {
    const p = paw();
    const back = normalizePreset(JSON.parse(JSON.stringify(p)));
    expect(back.components[0].bindings).toEqual(p.components[0].bindings);
    expect(back.components[0].bindings.every((b) => b.componentId === "paw")).toBe(true);
  });

  it("ties are pointed out; deleting a pose or animation removes bindings that used it; rig repair cleans up", () => {
    const p = paw([bind("wiggle", { trigger: { type: "key", key: "KeyW" }, clipId: "scroll" })]);
    expect(priorityTies(p.components[0], p).map((g) => g.map((m) => m.id))).toEqual([["click", "alt-click"]]);
    deletePose(p, "alt");
    deleteClip(p, "scroll");
    expect(p.components[0].bindings.map((b) => b.id)).toEqual(["click", "alt-click", "scroll", "typing", "off"]);
    p.components[0].bindings.push(bind("g", { trigger: { type: "group", groupId: "gone" } }));
    expect(rigProblems(p, LIB).some((m) => m.includes("binding “g”"))).toBe(true);
    expect(repairRig(p)).toBe(1);
    expect(p.components[0].bindings.some((b) => b.id === "g")).toBe(false);
  });

  it("generator press bindings stay under your mappings (priority 0, hold)", () => {
    expect(pressBinding({ type: "key", key: "KeyA" })[0]).toMatchObject({ id: "main", priority: 0, behavior: "hold", keepImage: true, duration: 0 });
  });
});
