// Input Mapping folders: organisation only. Nothing here touches a mapping's
// trigger, target, priority or behaviour; only `folderId` and the folder list.

import type { MappingFolder, Preset } from "./types";

/** True when `id` is `ancestor` or sits somewhere inside it. */
export function inFolder(folders: MappingFolder[], id: string | null, ancestor: string): boolean {
  const byId = new Map(folders.map((f) => [f.id, f]));
  for (let f = id; f; f = byId.get(f)?.parentId ?? null) if (f === ancestor) return true;
  return false;
}

/** Deletes a folder; its mappings and subfolders move up one level (top level = unorganised). */
export function deleteFolder(p: Preset, id: string) {
  const f = p.mappingFolders.find((x) => x.id === id);
  if (!f) return;
  for (const c of p.mappingFolders) if (c.parentId === id) c.parentId = f.parentId;
  for (const m of p.mappings) if (m.folderId === id) m.folderId = f.parentId;
  p.mappingFolders = p.mappingFolders.filter((x) => x.id !== id);
}

/**
 * Moves a folder before / after / inside another one, or to the end of the
 * top level (`targetId` null). Moving a folder into itself is ignored.
 */
export function moveFolder(p: Preset, id: string, targetId: string | null, where: "before" | "after" | "inside") {
  const list = p.mappingFolders;
  const f = list.find((x) => x.id === id);
  const t = targetId ? list.find((x) => x.id === targetId) : undefined;
  if (!f || (targetId && !t) || (t && inFolder(list, t.id, id))) return;
  list.splice(list.indexOf(f), 1);
  if (!t) { f.parentId = null; list.push(f); return; }
  f.parentId = where === "inside" ? t.id : t.parentId;
  list.splice(where === "before" ? list.indexOf(t) : list.indexOf(t) + 1, 0, f);
}

/** The folder a mapping shows in (a deleted folder counts as unorganised). */
export function folderOf(p: Preset, folderId: string | null): string | null {
  return folderId && p.mappingFolders.some((f) => f.id === folderId) ? folderId : null;
}
