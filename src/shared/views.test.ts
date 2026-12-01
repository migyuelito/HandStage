import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { defaultMapping, normalizePreset } from "./schema";
import { addView, deleteView, duplicateView, viewRig } from "./views";

const base = () => normalizePreset({
  id: "p", name: "t",
  canvas: { width: 1000, height: 560 },
  components: [{ id: "hand", assetId: "top-idle" }],
  mappings: [defaultMapping({ id: "m", componentId: "hand", trigger: { type: "key", key: "KeyA" }, assetId: "top-press" })],
});

describe("views", () => {
  it("old presets get one default view whose rig is the top level", () => {
    const p = base();
    expect(p.views.map((v) => [v.id, v.kind])).toEqual([["main", "top"]]);
    expect(p.activeViewId).toBe("main");
    expect(p.views[0].components).toBeUndefined(); // active rig is not duplicated
    expect(viewRig(p, "main")!.components[0].id).toBe("hand");
    expect(p.viewTransition).toEqual({ type: "cut", ms: 250 });
  });

  it("new views are empty and independent", () => {
    const p = base();
    const id = addView(p, "Front", "front");
    const rig = viewRig(p, id)!;
    expect([rig.components.length, rig.mappings.length, rig.canvas.width]).toEqual([0, 0, 1000]);
    rig.canvas.width = 1920;
    expect(p.canvas.width).toBe(1000);
  });

  it("duplicate deep-copies the rig; editing the copy leaves the original alone", () => {
    const p = base();
    const id = duplicateView(p, "main")!;
    const copy = viewRig(p, id)!;
    copy.components[0].x = 999;
    copy.mappings[0].assetId = "changed";
    expect(p.components[0].x).toBe(0);
    expect(p.mappings[0].assetId).toBe("top-press");
    expect(copy.components[0].id).toBe("hand"); // ids kept so hotkeys work in both views
    expect(copy.poses).toEqual(p.poses);
  });

  it("can't delete the active or the last view", () => {
    const p = base();
    expect(deleteView(p, "main")).toBe(false);
    const id = addView(p, "Extra", "custom");
    expect(deleteView(p, id)).toBe(true);
    expect(p.views.length).toBe(1);
  });

  it("stored views survive normalisation (save → load)", () => {
    const p = base();
    const id = duplicateView(p, "main")!;
    const loaded = normalizePreset(JSON.parse(JSON.stringify(p)));
    expect(viewRig(loaded, id)!.components[0].id).toBe("hand");
    expect(loaded.views.find((v) => v.id === "main")!.components).toBeUndefined();
  });

  it("an invalid activeViewId falls back to the first view", () => {
    const p = normalizePreset({ views: [{ id: "a", name: "A", kind: "front" }], activeViewId: "missing" });
    expect(p.activeViewId).toBe("a");
  });

  it("held input carries over when the active view changes (view switch keeps state)", () => {
    const e = new Engine();
    const p = base();
    e.setPreset(p, { assets: [], categories: [], collections: [] });
    e.handle({ type: "key", code: "KeyA", down: true }, 0);
    // simulate the Rust switch: front view becomes the top level, same preset id
    const front = normalizePreset({ ...p, activeViewId: "front", views: [{ id: "front", name: "Front", kind: "front" }, { id: "main", name: "Main", kind: "top", components: p.components, mappings: p.mappings }],
      components: [{ id: "hand", assetId: "front-idle" }],
      mappings: [defaultMapping({ id: "m2", componentId: "hand", trigger: { type: "key", key: "KeyA" }, assetId: "front-press" })] });
    e.setPreset(front, { assets: [], categories: [], collections: [] });
    expect(e.resolve("hand", "front-idle", 1).base.assetId).toBe("front-press"); // still-held A shows in the new view
  });
});
