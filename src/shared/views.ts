// View management (pure; mutates the preset draft it is given).
// Switching the active view is done by the Rust `switchView` action so that
// hotkeys, tray and panel share one code path; these helpers cover the rest.

import { uid } from "./schema";
import type { Clip, Component, HandDef, Mapping, Pose, Preset, View, ViewKind } from "./types";

export interface Rig {
  canvas: { width: number; height: number };
  components: Component[];
  mappings: Mapping[];
  poses: Pose[];
  hands: HandDef[];
  clips: Clip[];
}

/** The rig of any view (the active one lives at the preset top level). */
export function viewRig(p: Preset, viewId: string): Rig | null {
  if (viewId === p.activeViewId) return { canvas: p.canvas, components: p.components, mappings: p.mappings, poses: p.poses, hands: p.hands, clips: p.clips };
  const v = p.views.find((x) => x.id === viewId);
  if (!v) return null;
  return { canvas: v.canvas ?? p.canvas, components: v.components ?? [], mappings: v.mappings ?? [], poses: v.poses ?? [], hands: v.hands ?? [], clips: v.clips ?? [] };
}

export function activeView(p: Preset): View {
  return p.views.find((v) => v.id === p.activeViewId) ?? p.views[0];
}

/** Adds an empty view (same canvas size as the current one). Returns its id. */
export function addView(p: Preset, name: string, kind: ViewKind): string {
  const id = uid();
  p.views.push({ id, name, kind, canvas: { ...p.canvas }, components: [], mappings: [], poses: [], hands: [], clips: [] });
  return id;
}

/**
 * Copies a view's whole rig into a new view. Component and mapping ids are
 * kept on purpose: hotkeys that target a part or a manual animation then work
 * in both views, and ids only need to be unique within one view.
 */
export function duplicateView(p: Preset, viewId: string): string | null {
  const src = p.views.find((v) => v.id === viewId);
  const rig = viewRig(p, viewId);
  if (!src || !rig) return null;
  const id = uid();
  p.views.splice(p.views.indexOf(src) + 1, 0, { id, name: `${src.name} copy`, kind: src.kind, ...structuredClone(rig) });
  return id;
}

/** Deletes an inactive view (the active view and the last view can't be deleted). */
export function deleteView(p: Preset, viewId: string): boolean {
  if (viewId === p.activeViewId || p.views.length <= 1) return false;
  const before = p.views.length;
  p.views = p.views.filter((v) => v.id !== viewId);
  return p.views.length < before;
}
