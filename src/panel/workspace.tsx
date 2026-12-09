// Workspace layout: resizable panes and editor view preferences. Stored in the
// panel's localStorage (per machine), never in presets, so a layout survives
// restarts and is shared by every project.

import { Children, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { persist } from "zustand/middleware";

type Value = number | boolean;

interface WorkspaceState {
  values: Record<string, Value>;
  set: (key: string, v: Value) => void;
  reset: () => void;
}

export const useWorkspace = create<WorkspaceState>()(persist(
  (set) => ({
    values: {},
    set: (key, v) => set((s) => ({ values: { ...s.values, [key]: v } })),
    reset: () => set({ values: {} }),
  }),
  { name: "hs.workspace.v1" },
));

/** A persisted workspace value (pane size, panel visibility, editor toggle) with its default. */
export function useWs(key: string, def: number): [number, (v: number) => void];
export function useWs(key: string, def: boolean): [boolean, (v: boolean) => void];
export function useWs(key: string, def: Value): [Value, (v: any) => void] {
  const v = useWorkspace((s) => s.values[key]);
  const set = useWorkspace((s) => s.set);
  return [typeof v === typeof def ? v : def, (n: Value) => set(key, n)];
}

export interface PaneSpec {
  /** Default size in px; omit for the pane that fills the remaining space. */
  size?: number;
  min?: number;
  max?: number;
  /** Not rendered (its divider goes too). */
  hidden?: boolean;
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * Panes side by side (row) or stacked (col) with draggable dividers. Exactly
 * one pane has no `size` and takes the remaining space; each divider resizes
 * its sized neighbour. Every pane scrolls on its own. Double-click a divider
 * to restore that pane's default size.
 */
export function Split({ id, dir = "row", panes, fill = false, className = "", style, children }: {
  id: string; dir?: "row" | "col"; panes: PaneSpec[];
  /** Grow to the bottom of the page's visible area (top-level splits), so each pane scrolls on its own. */
  fill?: boolean;
  className?: string; style?: React.CSSProperties; children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const fillH = useFillHeight(box, fill);
  const values = useWorkspace((s) => s.values);
  const setValue = useWorkspace((s) => s.set);
  const kids = Children.toArray(children);
  const paneRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sizeOf = (i: number) => {
    const p = panes[i], v = values[`${id}.${i}`];
    return clamp(typeof v === "number" ? v : p.size ?? 0, p.min ?? 120, p.max ?? 2000);
  };

  const startDrag = (e: React.PointerEvent, i: number) => {
    // the sized pane next to this divider: the one before it, or else the one after
    const before = panes[i].size !== undefined;
    const target = before ? i : panes.findIndex((p, j) => j > i && !p.hidden);
    if (target < 0 || panes[target].size === undefined) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const start = dir === "row" ? e.clientX : e.clientY;
    // start from the pane's real size: it may be squeezed below its stored size
    const rect = paneRefs.current[target]?.getBoundingClientRect();
    const s0 = rect ? (dir === "row" ? rect.width : rect.height) : sizeOf(target);
    const p = panes[target];
    document.body.classList.add(dir === "row" ? "resizing-x" : "resizing-y");
    const move = (ev: PointerEvent) => {
      const d = (dir === "row" ? ev.clientX : ev.clientY) - start;
      setValue(`${id}.${target}`, Math.round(clamp(s0 + (before ? d : -d), p.min ?? 120, p.max ?? 2000)));
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      document.body.classList.remove("resizing-x", "resizing-y");
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const resetPane = (i: number) => {
    const target = panes[i].size !== undefined ? i : panes.findIndex((p, j) => j > i && !p.hidden);
    if (target >= 0) setValue(`${id}.${target}`, panes[target].size ?? 0);
  };

  const out: React.ReactNode[] = [];
  let prev = -1;
  panes.forEach((p, i) => {
    if (p.hidden) return;
    if (prev >= 0) {
      const at = prev;
      out.push(<div key={`d${i}`} className={`split-divider ${dir}`} role="separator" aria-orientation={dir === "row" ? "vertical" : "horizontal"}
        title="Drag to resize · double-click to restore" onPointerDown={(e) => startDrag(e, at)} onDoubleClick={() => resetPane(at)} />);
    }
    const sized = p.size !== undefined;
    const minKey = dir === "row" ? "minWidth" : "minHeight";
    out.push(
      <div key={`p${i}`} ref={(el) => { paneRefs.current[i] = el; }} className="split-pane"
        style={sized ? { flex: `0 1 ${sizeOf(i)}px`, [minKey]: p.min ?? 120 } : { flex: "1 1 0", [minKey]: p.min ?? 120 }}>
        {kids[i]}
      </div>,
    );
    prev = i;
  });
  return <div ref={box} className={`split ${dir} ${className}`} style={fill ? { height: fillH, ...style } : style}>{out}</div>;
}

/** Height from the element's top (page scrolled to the top) to the bottom of its scrolling page. */
function useFillHeight(ref: React.RefObject<HTMLDivElement | null>, on: boolean) {
  const [h, setH] = useState(520);
  useLayoutEffect(() => {
    const el = ref.current, page = el?.closest(".page") as HTMLElement | null;
    if (!on || !el || !page) return;
    const measure = () => {
      const top = el.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop;
      setH(Math.max(420, Math.floor(page.clientHeight - top - 16)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(page);
    if (el.parentElement) ro.observe(el.parentElement);
    return () => ro.disconnect();
  }, [ref, on]);
  return h;
}
