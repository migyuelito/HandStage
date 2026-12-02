// Rig health: finds references that point at things that no longer exist
// (after deleting parts, poses, animations, zones…) and repairs them.
// Missing ARTWORK is only reported, never removed: you may re-import it.

import { mappingProblems } from "./schema";
import type { Library, Preset } from "./types";

export function rigProblems(p: Preset, lib: Library): string[] {
  const out: string[] = [];
  const comps = new Set(p.components.map((c) => c.id));
  const groups = new Set(p.groups.map((g) => g.id));
  for (const m of p.mappings) for (const e of mappingProblems(m, p, lib)) out.push(`Mapping “${m.name}”: ${e}`);
  for (const c of p.components) for (const b of c.bindings) for (const e of mappingProblems(b, p, lib)) out.push(`Part “${c.name}”, binding “${b.name}”: ${e}`);
  for (const c of p.components) if (c.assetId && !lib.assets.some((a) => a.id === c.assetId)) out.push(`Part “${c.name}”: idle art missing`);
  for (const pose of p.poses) {
    const gone = pose.entries.filter((e) => !comps.has(e.componentId)).length;
    if (gone) out.push(`Pose “${pose.name}”: ${gone} part(s) no longer exist`);
  }
  for (const clip of p.clips) {
    const gone = clip.tracks.filter((t) => !comps.has(t.componentId)).length;
    if (gone) out.push(`Animation “${clip.name}”: ${gone} track(s) for missing parts`);
  }
  for (const h of p.hands) {
    if (!comps.has(h.componentId)) out.push(`Hand “${h.name}”: its part no longer exists`);
    for (const a of h.anchors) if (a.pointId && !p.components.find((c) => c.id === a.partId)?.attachPoints.some((x) => x.id === a.pointId) && comps.has(a.partId ?? "")) out.push(`Hand “${h.name}”, anchor “${a.name}”: its attachment point no longer exists`);
    for (const a of h.anchors) if (a.on === "part" && !comps.has(a.partId ?? "")) out.push(`Hand “${h.name}”, anchor “${a.name}”: the part it is attached to no longer exists`);
    for (const r of h.rules) {
      if (!h.anchors.some((a) => a.id === r.anchorId)) out.push(`Hand “${h.name}”, rule “${r.name}”: anchor missing`);
      if (r.when.type === "zone" && !groups.has(r.when.groupId)) out.push(`Hand “${h.name}”, rule “${r.name}”: zone missing`);
    }
  }
  return out;
}

/** Removes dangling references. Returns how many things were fixed. */
export function repairRig(p: Preset): number {
  let fixed = 0;
  const comps = new Set(p.components.map((c) => c.id));
  const groups = new Set(p.groups.map((g) => g.id));
  const poses = new Set(p.poses.map((x) => x.id));
  const clips = new Set(p.clips.map((x) => x.id));
  const before = p.mappings.length;
  p.mappings = p.mappings.filter((m) => {
    if (m.clipId) return clips.has(m.clipId);
    if (m.poseId) return poses.has(m.poseId);
    if (!comps.has(m.componentId)) return false;
    if (m.trigger.type === "group" && !groups.has(m.trigger.groupId)) return false;
    return true;
  });
  fixed += before - p.mappings.length;
  // part bindings: same rule (their part exists by definition)
  for (const c of p.components) {
    const n = c.bindings.length;
    c.bindings = c.bindings.filter((m) => (m.clipId ? clips.has(m.clipId) : m.poseId ? poses.has(m.poseId) : m.trigger.type !== "group" || groups.has(m.trigger.groupId)));
    fixed += n - c.bindings.length;
    for (const m of c.bindings) if (m.artSetId && !p.artSets.some((a) => a.id === m.artSetId)) { m.artSetId = null; fixed++; }
  }
  for (const pose of p.poses) { const n = pose.entries.length; pose.entries = pose.entries.filter((e) => comps.has(e.componentId)); fixed += n - pose.entries.length; }
  for (const clip of p.clips) { const n = clip.tracks.length; clip.tracks = clip.tracks.filter((t) => comps.has(t.componentId)); fixed += n - clip.tracks.length; }
  const hands = p.hands.length;
  p.hands = p.hands.filter((h) => comps.has(h.componentId));
  fixed += hands - p.hands.length;
  for (const h of p.hands) {
    // an anchor on a deleted part goes back to the hand's own position (where it already falls back to)
    for (const a of h.anchors) if (a.on === "part" && !comps.has(a.partId ?? "")) { Object.assign(a, { on: "rest", partId: null, pointId: null, x: 0, y: 0 }); fixed++; }
    for (const a of h.anchors) if (a.pointId && !p.components.find((c) => c.id === a.partId)?.attachPoints.some((x) => x.id === a.pointId)) { a.pointId = null; fixed++; }
    const n = h.rules.length;
    h.rules = h.rules.filter((r) => h.anchors.some((a) => a.id === r.anchorId) && (r.when.type !== "zone" || groups.has(r.when.groupId)));
    fixed += n - h.rules.length;
  }
  for (const m of p.mappings) if (m.artSetId && !p.artSets.some((a) => a.id === m.artSetId)) { m.artSetId = null; fixed++; }
  return fixed;
}
