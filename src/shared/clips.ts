// Animation clips: keyframed motion of any number of parts (pure).
//
// A track holds keys for one part. Each key is the part's extra motion
// (offset, rotation, scale, opacity, optional image) at a time; values ease
// in from the previous key using the key's easing. Before the first key the
// part is at rest (the clip starts from zero motion); after the last key it
// holds the last key. Clip motion is ADDED to whatever the part already shows,
// so clips coexist with mappings, poses, routing and each other.

import { EASE } from "./rig";
import { uid } from "./schema";
import type { Clip, ClipKey, ClipTrack, Preset } from "./types";

export interface ClipSample {
  dx: number;
  dy: number;
  rotation: number;
  scale: number;
  opacity: number;
  /** Image from the latest key at or before t that sets one (undefined = none). */
  assetId?: string | null;
}

export const REST: ClipSample = { dx: 0, dy: 0, rotation: 0, scale: 1, opacity: 1 };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function sampleTrack(track: ClipTrack, t: number): ClipSample {
  const keys = track.keys;
  if (!keys.length) return { ...REST };
  let prev: ClipKey | ClipSample & { t: number } = { ...REST, t: 0 };
  let next: ClipKey | null = null;
  let assetId: string | null | undefined;
  for (const k of keys) {
    if (k.t <= t) { prev = k; if (k.assetId !== undefined) assetId = k.assetId; }
    else { next = k; break; }
  }
  if (!next || next.t <= prev.t) return { dx: prev.dx, dy: prev.dy, rotation: prev.rotation, scale: prev.scale, opacity: prev.opacity, assetId };
  const e = (EASE[next.easing] ?? EASE["ease-in-out"])((t - prev.t) / (next.t - prev.t));
  return {
    dx: lerp(prev.dx, next.dx, e), dy: lerp(prev.dy, next.dy, e), rotation: lerp(prev.rotation, next.rotation, e),
    scale: lerp(prev.scale, next.scale, e), opacity: lerp(prev.opacity, next.opacity, e), assetId,
  };
}

/** Clip-local time for a play that started at `start` (looping or clamped). */
export function clipTime(clip: Clip, elapsedMs: number): number {
  if (elapsedMs <= 0) return 0;
  return clip.loop ? elapsedMs % clip.durationMs : Math.min(elapsedMs, clip.durationMs);
}

// ---- editing helpers (mutate the preset draft) ----

export function addClip(p: Preset, name = "Animation"): Clip {
  const c: Clip = { id: uid(), name, durationMs: 1000, loop: false, idle: false, blend: "add", priority: 0, tracks: [] };
  p.clips.push(c);
  return c;
}

export function duplicateClip(p: Preset, id: string): Clip | null {
  const src = p.clips.find((c) => c.id === id);
  if (!src) return null;
  const copy = { ...structuredClone(src), id: uid(), name: `${src.name} copy` };
  p.clips.splice(p.clips.indexOf(src) + 1, 0, copy);
  return copy;
}

/** Deletes a clip and the mappings that play it. Returns how many mappings went. */
export function deleteClip(p: Preset, id: string): number {
  p.clips = p.clips.filter((c) => c.id !== id);
  const before = p.mappings.length;
  p.mappings = p.mappings.filter((m) => m.clipId !== id);
  for (const c of p.components) c.bindings = c.bindings.filter((b) => b.clipId !== id);
  return before - p.mappings.length;
}

/** Sets (adds or replaces) a key at time t on a part's track; creates the track if needed. */
export function setKey(clip: Clip, componentId: string, key: Partial<ClipKey> & { t: number }): ClipKey {
  let track = clip.tracks.find((tr) => tr.componentId === componentId);
  if (!track) { track = { componentId, keys: [] }; clip.tracks.push(track); }
  const t = Math.max(0, Math.min(clip.durationMs, Math.round(key.t)));
  const existing = track.keys.find((k) => Math.abs(k.t - t) < 0.5);
  const base = existing ?? { ...sampleTrack(track, t), easing: "ease-in-out" as const, t };
  const k: ClipKey = { ...base, ...key, t };
  if (existing) Object.assign(existing, k);
  else track.keys.push(k);
  track.keys.sort((a, b) => a.t - b.t);
  return existing ?? k;
}

/** "Pose sequences": bakes a saved pose into keys at time t (one key per posed part). */
export function insertPose(p: Preset, clip: Clip, poseId: string, t: number): number {
  const pose = p.poses.find((x) => x.id === poseId);
  if (!pose) return 0;
  for (const e of pose.entries) {
    setKey(clip, e.componentId, { t, dx: e.dx, dy: e.dy, rotation: e.rotation, scale: e.scale, ...(e.keepImage ? {} : { assetId: e.assetId }) });
  }
  return pose.entries.length;
}

/** Rest keys (no motion) at time t for every track — e.g. to return to rest at the end. */
export function restKeys(clip: Clip, t: number) {
  for (const tr of clip.tracks) setKey(clip, tr.componentId, { t, ...REST });
}
