// Poses: named arrangements of several parts, stored per view.
//
// Artist workflow: arrange parts on the Rig Editor canvas (curl a finger, tilt
// the palm…), then "Save as pose". The pose stores how each part differs from
// its HOME pose, and the rig snaps back home. Mappings can then target the
// pose, so one input moves many parts at once.

import { uid } from "./schema";
import { addComponent } from "./rigOps";
import type { Component, Pose, PoseEntry, Preset } from "./types";

const EPS = 1e-6;

function entryFor(c: Component): PoseEntry | null {
  const dx = c.x - c.home.x, dy = c.y - c.home.y, rotation = c.rotation - c.home.rotation;
  const scale = c.home.scaleX ? c.scaleX / c.home.scaleX : 1;
  if (Math.abs(dx) < EPS && Math.abs(dy) < EPS && Math.abs(rotation) < EPS && Math.abs(scale - 1) < EPS) return null;
  return { componentId: c.id, dx, dy, rotation, scale, assetId: null, keepImage: true };
}

/** Moves every part back to its saved home pose. */
export function restoreHome(p: Preset) {
  for (const c of p.components) Object.assign(c, { x: c.home.x, y: c.home.y, rotation: c.home.rotation, scaleX: c.home.scaleX, scaleY: c.home.scaleY });
}

/** Saves every part that moved away from home as a new pose, then returns the rig to home. */
export function capturePose(p: Preset, name: string): Pose {
  const pose: Pose = { id: uid(), name, entries: p.components.map(entryFor).filter((e): e is PoseEntry => !!e) };
  p.poses.push(pose);
  restoreHome(p);
  return pose;
}

/** Re-captures an existing pose from the current layout (keeps image choices of parts still in it). */
export function updatePose(p: Preset, poseId: string): boolean {
  const pose = p.poses.find((x) => x.id === poseId);
  if (!pose) return false;
  const old = new Map(pose.entries.map((e) => [e.componentId, e]));
  pose.entries = p.components.map(entryFor).filter((e): e is PoseEntry => !!e)
    .map((e) => ({ ...e, assetId: old.get(e.componentId)?.assetId ?? null, keepImage: old.get(e.componentId)?.keepImage ?? true }));
  restoreHome(p);
  return true;
}

/** Puts the rig into a pose on the canvas so it can be adjusted (then call updatePose). */
export function applyPoseToLayout(p: Preset, poseId: string): boolean {
  const pose = p.poses.find((x) => x.id === poseId);
  if (!pose) return false;
  restoreHome(p);
  for (const e of pose.entries) {
    const c = p.components.find((x) => x.id === e.componentId);
    if (!c) continue;
    c.x = c.home.x + e.dx;
    c.y = c.home.y + e.dy;
    c.rotation = c.home.rotation + e.rotation;
    c.scaleX = c.home.scaleX * e.scale;
    c.scaleY = c.home.scaleY * e.scale;
  }
  return true;
}

export function duplicatePose(p: Preset, poseId: string): Pose | null {
  const src = p.poses.find((x) => x.id === poseId);
  if (!src) return null;
  const copy: Pose = { ...structuredClone(src), id: uid(), name: `${src.name} copy` };
  p.poses.splice(p.poses.indexOf(src) + 1, 0, copy);
  return copy;
}

/** Deletes a pose and every mapping that applies it. Returns how many mappings went. */
export function deletePose(p: Preset, poseId: string): number {
  p.poses = p.poses.filter((x) => x.id !== poseId);
  const before = p.mappings.length;
  p.mappings = p.mappings.filter((m) => m.poseId !== poseId);
  return before - p.mappings.length;
}

/**
 * Optional starter rig: a hand group with a palm and N fingers made of chained
 * joints. Each joint attaches to the tip point of the one before it, and
 * rotates around its base, so rotating a joint swings everything after it.
 * Parts have no artwork yet — assign your own in the Rig Editor.
 */
export function addHandTemplate(p: Preset, opts: { name?: string; fingers?: number; joints?: number; x?: number; y?: number } = {}): string {
  const fingers = Math.max(1, Math.min(5, opts.fingers ?? 5));
  const joints = Math.max(1, Math.min(4, opts.joints ?? 3));
  const names = ["Thumb", "Index", "Middle", "Ring", "Pinky"].slice(5 - fingers);
  const seg = 40; // joint length in px (placeholder until art is assigned)
  const hand = addComponent(p, { name: opts.name ?? "Hand", type: "hand", x: opts.x ?? Math.round(p.canvas.width / 2), y: opts.y ?? Math.round(p.canvas.height / 2) });
  const spread = 34;
  const palm = addComponent(p, {
    name: "Palm", type: "palm", parentId: hand.id,
    attachPoints: names.map((n, i) => ({ id: uid(), name: `${n} knuckle`, x: (i - (names.length - 1) / 2) * spread, y: -60 })),
  });
  names.forEach((n, i) => {
    let parent = palm, attach: string | null = palm.attachPoints[i].id;
    for (let j = 0; j < joints; j++) {
      const joint = addComponent(p, {
        name: `${n} ${j + 1}`, type: j === 0 ? "finger" : "joint", parentId: parent.id, attachTo: attach,
        // pivot (the part's origin) at the segment base, sitting on the attachment
        // point; the art extends upwards and the next joint attaches at the tip
        pivotY: seg / 2,
        attachPoints: [{ id: uid(), name: "Tip", x: 0, y: -seg }],
      });
      parent = joint;
      attach = joint.attachPoints[0].id;
    }
  });
  return hand.id;
}
