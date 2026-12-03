import { describe, expect, it } from "vitest";
import { Engine } from "./engine";
import { deleteFolder, folderOf, moveFolder } from "./folders";
import { normalizePreset } from "./schema";

const LIB = { assets: [], categories: [], collections: [] };
const preset = () => normalizePreset({
  id: "p", name: "t",
  components: [{ id: "paw", assetId: "idle" }],
  groups: [{ id: "g", keys: ["KeyA"] }],
  mappingFolders: [{ id: "a", name: "A" }, { id: "b", name: "B", parentId: "a" }, { id: "c", name: "C" }],
  mappings: [
    { id: "m1", componentId: "paw", trigger: { type: "group", groupId: "g" }, assetId: "press", folderId: "b" },
    { id: "m2", componentId: "paw", trigger: { type: "key", key: "KeyB" }, assetId: "b", folderId: "a" },
  ],
});

describe("mapping folders", () => {
  it("load from old presets as unorganised, and repair loops / missing parents", () => {
    expect(normalizePreset({ id: "x", name: "x", mappings: [{ id: "m" }] })).toMatchObject({ mappingFolders: [], mappings: [{ folderId: null }] });
    const p = normalizePreset({ id: "x", name: "x", mappingFolders: [{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }, { id: "c", parentId: "gone" }, { id: "c" }] });
    expect(p.mappingFolders.map((f) => [f.id, f.parentId])).toEqual([["a", null], ["b", "a"], ["c", null]]);
  });

  it("deleting a folder moves its mappings and subfolders up, never deletes mappings", () => {
    const p = preset();
    deleteFolder(p, "a");
    expect(p.mappings.map((m) => m.folderId)).toEqual(["b", null]);
    expect(p.mappingFolders.map((f) => [f.id, f.parentId])).toEqual([["b", null], ["c", null]]);
  });

  it("reorders and nests folders, refusing to nest a folder inside itself", () => {
    const p = preset();
    moveFolder(p, "c", "a", "before");
    expect(p.mappingFolders.map((f) => f.id)).toEqual(["c", "a", "b"]);
    moveFolder(p, "a", "b", "inside"); // b is inside a: ignored
    expect(p.mappingFolders.find((f) => f.id === "a")!.parentId).toBeNull();
    moveFolder(p, "c", "b", "inside");
    expect(p.mappingFolders.find((f) => f.id === "c")!.parentId).toBe("b");
    moveFolder(p, "c", null, "inside");
    expect(p.mappingFolders.map((f) => [f.id, f.parentId])).toEqual([["a", null], ["b", "a"], ["c", null]]);
  });

  it("a mapping in a deleted folder shows as unorganised", () => {
    const p = preset();
    expect(folderOf(p, "zzz")).toBeNull();
    expect(folderOf(p, "b")).toBe("b");
  });

  it("folders never change how mappings behave (key groups included)", () => {
    const p = preset();
    const run = (q: typeof p) => {
      const e = new Engine();
      e.setPreset(q, LIB, 0);
      e.handle({ type: "key", code: "KeyA", down: true }, 0);
      return e.resolve("paw", "idle", 10).base.assetId;
    };
    const before = run(p);
    const q = preset();
    for (const m of q.mappings) m.folderId = null;
    deleteFolder(q, "a");
    expect(run(q)).toBe(before);
    expect(before).toBe("press");
    expect(q.mappings[0].trigger).toEqual({ type: "group", groupId: "g" });
  });
});
