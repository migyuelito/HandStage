import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Plus, Trash2, Eye, EyeOff, Lock, Unlock, ArrowUp, ArrowDown, Undo2, Redo2, Home, Copy, Group, Ungroup,
  IndentIncrease, IndentDecrease, AlignCenterHorizontal, AlignCenterVertical, Link2, Link2Off, CornerDownRight,
  PanelLeft, PanelRight, Maximize2, Minimize2,
} from "lucide-react";
import type { Renderer } from "../../shared/renderer";
import { computeWorlds, depthScale, descendants, indexRig, localFromWorld, treeRows } from "../../shared/rig";
import { anchorPoint } from "../../shared/hands";
import { moveAnchorTo } from "../../shared/handOps";
import {
  addComponent, deleteSubtree, duplicateSubtree, groupComponent, indent, isLocked, moveAmongSiblings, moveInTree, nudge, outdent,
  reparentKeepWorld, setAllLocked, ungroup,
} from "../../shared/rigOps";
import { uid } from "../../shared/schema";
import { flipY, fromEditor, toEditor } from "../../shared/canvasCoords";
import type { Anchor, Component, HandDef, Preset } from "../../shared/types";
import { AssetPicker } from "../components/AssetPicker";
import { Card, ConfirmButton, Empty, Field, NumberInput, Select, Slider, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { ViewManager } from "../components/ViewManager";
import { PoseEditor } from "../components/PoseEditor";
import { KeyboardModal, LabelSection, MouseModal, TabletModal } from "../components/DeviceTools";
import { BindingList } from "../components/BindingList";
import { useStore } from "../store";
import { Split, useWs } from "../workspace";

const CANVAS_PRESETS = [[1920, 1080], [1280, 720], [1000, 560], [800, 450], [1080, 1080], [1080, 1920]];
const TYPES = ["group", "sprite", "hand", "palm", "finger", "joint", "sleeve", "accessory", "mouse", "mouse button", "keyboard", "key", "effect"];

/** Rig editor: component tree + properties + direct manipulation on the canvas. */
export function LayoutEditor() {
  const { preset, editPreset, setPreset } = useStore();
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  // editor view preferences live in the workspace (they survive restarts, independent of the project)
  const [grid, setGrid] = useWs("rig.grid", 20);
  const [snap, setSnap] = useWs("rig.snap", true);
  const [guides, setGuides] = useWs("rig.guides", true);
  const [checker, setChecker] = useWs("rig.checker", true);
  const [showAnchors, setShowAnchors] = useWs("rig.anchors", true);
  const [showTree, setShowTree] = useWs("rig.showTree", true);
  const [showProps, setShowProps] = useWs("rig.showProps", true);
  const [maxCanvas, setMaxCanvas] = useWs("rig.maxCanvas", false);
  /** Hands the editor preview has sent to an anchor (cleared by clicking the empty canvas). */
  const previewed = useRef(new Set<string>());
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [dragOver, setDragOver] = useState<{ id: string; where: "before" | "inside" | "after" } | null>(null);
  const [editingPose, setEditingPose] = useState<string | null>(null);
  const [gen, setGen] = useState<"keyboard" | "mouse" | "tablet" | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  /** The tree row being dragged (dataTransfer can't be read during dragover). */
  const dragId = useRef<string | null>(null);
  const past = useRef<Preset[]>([]);
  const future = useRef<Preset[]>([]);
  const [, force] = useState(0);

  useEffect(() => {
    if (!hostRef.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(hostRef.current);
    return () => ro.disconnect();
  }, []);

  // ---- undo / redo (whole-preset snapshots) ----
  const snapshot = useCallback(() => {
    const p = useStore.getState().preset;
    if (!p) return;
    past.current.push(structuredClone(p));
    if (past.current.length > 100) past.current.shift();
    future.current = [];
    force((x) => x + 1);
  }, []);
  const commit = useCallback((fn: (p: Preset) => void) => { snapshot(); editPreset(fn); }, [snapshot, editPreset]);
  const undo = useCallback(() => {
    const prev = past.current.pop(), cur = useStore.getState().preset;
    if (!prev || !cur) return;
    future.current.push(structuredClone(cur));
    setPreset(prev);
    force((x) => x + 1);
  }, [setPreset]);
  const redo = useCallback(() => {
    const next = future.current.pop(), cur = useStore.getState().preset;
    if (!next || !cur) return;
    past.current.push(structuredClone(cur));
    setPreset(next);
    force((x) => x + 1);
  }, [setPreset]);

  // Undo snapshots belong to one view; a view switch starts a fresh history.
  const viewId = preset?.activeViewId;
  useEffect(() => { past.current = []; future.current = []; setSelId(null); setEditingPose(null); force((x) => x + 1); }, [viewId]);

  const idx = useMemo(() => indexRig(preset?.components ?? []), [preset]);
  const worlds = useMemo(() => computeWorlds(idx), [idx]);

  // keyboard: undo/redo, arrow nudge, delete is intentionally not bound
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (e.ctrlKey && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (!selId || !e.key.startsWith("Arrow")) return;
      const p = useStore.getState().preset;
      if (!p || isLocked(p, selId)) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      // on screen, like dragging: under a rotated or mirrored parent the part still moves the way the arrow points
      const [dx, dy] = e.key === "ArrowLeft" ? [-step, 0] : e.key === "ArrowRight" ? [step, 0] : e.key === "ArrowUp" ? [0, -step] : e.key === "ArrowDown" ? [0, step] : [0, 0];
      commit((d) => { nudge(d, selId, dx, dy); });
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [selId, commit, undo, redo]);

  if (!preset) return null;
  const cw = preset.canvas.width, ch = preset.canvas.height;
  const k = size.w && size.h ? Math.min(size.w / cw, size.h / ch) : 1;
  const ox = (size.w - cw * k) / 2, oy = (size.h - ch * k) / 2;
  const sel = preset.components.find((c) => c.id === selId) ?? null;
  // siblings drawn in front of / behind the selection (= shown above / below it in the tree)
  const sibs = sel ? idx.children.get(sel.parentId && idx.byId.has(sel.parentId) ? sel.parentId : null) ?? [] : [];
  const sibAfter = sel ? sibs[sibs.indexOf(sel) + 1] : undefined, sibBefore = sel ? sibs[sibs.indexOf(sel) - 1] : undefined;
  const snapV = (v: number) => (snap && grid > 1 ? Math.round(v / grid) * grid : Math.round(v * 10) / 10);
  const upd = (id: string, fn: (c: Component) => void) => editPreset((p) => { const c = p.components.find((x) => x.id === id); if (c) fn(c); });
  const commitC = (id: string, fn: (c: Component) => void) => commit((p) => { const c = p.components.find((x) => x.id === id); if (c) fn(c); });
  const allLocked = preset.components.length > 0 && preset.components.every((c) => c.locked);

  // ---- canvas manipulation ----
  const startDrag = (e: React.PointerEvent, c: Component, kind: "move" | "scale" | "rotate") => {
    e.stopPropagation();
    e.preventDefault();
    setSelId(c.id);
    if (isLocked(preset, c.id)) return;
    snapshot();
    const parent = c.parentId ? idx.byId.get(c.parentId) : undefined;
    const pw = parent ? worlds.get(parent.id) : undefined;
    const w0 = worlds.get(c.id)!;
    const sx = e.clientX, sy = e.clientY;
    const rect = hostRef.current!.getBoundingClientRect();
    const cx = rect.left + ox + w0.x * k, cy = rect.top + oy + w0.y * k;
    const d0 = Math.hypot(sx - cx, sy - cy) || 1;
    const start = { scaleX: c.scaleX, scaleY: c.scaleY };
    const move = (ev: PointerEvent) => {
      if (kind === "move") {
        const target = { ...w0, x: w0.x + (ev.clientX - sx) / k, y: w0.y + (ev.clientY - sy) / k };
        const l = localFromWorld(c, parent, pw, target);
        upd(c.id, (x) => { x.x = snapV(l.x); x.y = snapV(l.y); });
      } else if (kind === "scale") {
        const f = Math.max(0.02, Math.hypot(ev.clientX - cx, ev.clientY - cy) / d0);
        upd(c.id, (x) => { x.scaleX = Math.round(start.scaleX * f * 100) / 100 || 0.01; x.scaleY = Math.round(start.scaleY * f * 100) / 100 || 0.01; });
      } else {
        let a = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
        if (ev.shiftKey || snap) a = Math.round(a / 5) * 5;
        const l = localFromWorld(c, parent, pw, { ...w0, rotation: a });
        upd(c.id, (x) => { x.rotation = Math.round((((l.rotation + 540) % 360) - 180) * 10) / 10; });
      }
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Anchor pins: dragging moves the anchor relative to whatever it is attached to;
  // the preview's hand goes to that anchor so its art follows the pin.
  const dragAnchor = (e: React.PointerEvent, h: HandDef, a: Anchor, p0: { x: number; y: number }) => {
    e.stopPropagation();
    e.preventDefault();
    setSelId(null);
    renderer?.input({ type: "hand", hand: h.id, anchor: a.id });
    previewed.current.add(h.id);
    snapshot();
    const sx = e.clientX, sy = e.clientY;
    const move = (ev: PointerEvent) => editPreset((p) => { moveAnchorTo(p, h.id, a.id, { x: p0.x + (ev.clientX - sx) / k, y: p0.y + (ev.clientY - sy) / k }, snapV); });
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  const clearPreviewHands = () => {
    for (const id of previewed.current) renderer?.input({ type: "hand", hand: id, anchor: null });
    previewed.current.clear();
  };

  const center = (axis: "x" | "y") => {
    if (!sel) return;
    const parent = sel.parentId ? idx.byId.get(sel.parentId) : undefined;
    const w = worlds.get(sel.id)!;
    const l = localFromWorld(sel, parent, parent ? worlds.get(parent.id) : undefined, { ...w, [axis]: axis === "x" ? cw / 2 : ch / 2 });
    commitC(sel.id, (c) => { c.x = Math.round(l.x); c.y = Math.round(l.y); });
  };

  const addNew = (parentId: string | null) => {
    const parentW = parentId ? worlds.get(parentId) : undefined;
    let id = "";
    commit((p) => { id = addComponent(p, { name: parentId ? "New part" : `Component ${p.components.length + 1}`, type: parentId ? "sprite" : "group", parentId, x: parentW ? 0 : Math.round(cw / 2), y: parentW ? 0 : Math.round(ch / 2) }).id; });
    setSelId(id);
  };

  // boxes: every component with art, plus the selected component (groups too)
  const boxes = idx.order.filter((c) => worlds.get(c.id)?.visible && (c.assetId || c.label || c.id === selId));
  const selWorld = sel ? worlds.get(sel.id) : undefined;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Rig Editor</h1>
          <p className="sub">Build rigs from any number of parts. Drag to move · corner handle to scale · top handle to rotate · arrows nudge (Shift = 10px) · Ctrl+Z / Ctrl+Y. In the tree, drag a part onto the top or bottom edge of a row to draw it in front of or behind that part, or onto the middle to attach it. Locked parts stay visible but clicks pass through them. Coordinates: (0, 0) is the canvas centre, +X right, +Y up. Drag the round pins to place where routed hands rest (anchors).</p>
        </div>
        <div className="row gap">
          <span className="ws-tools">
            <button className={`icon-btn small ${showTree && !maxCanvas ? "on" : ""}`} title="Show / hide the Components and Poses panel" onClick={() => { setMaxCanvas(false); setShowTree(!showTree || maxCanvas); }}><PanelLeft size={15} /></button>
            <button className={`icon-btn small ${maxCanvas ? "on" : ""}`} title={maxCanvas ? "Restore the panels" : "Maximize the canvas (hide the side panels)"} onClick={() => setMaxCanvas(!maxCanvas)}>{maxCanvas ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
            <button className={`icon-btn small ${showProps && !maxCanvas ? "on" : ""}`} title="Show / hide the Properties panel" onClick={() => { setMaxCanvas(false); setShowProps(!showProps || maxCanvas); }}><PanelRight size={15} /></button>
          </span>
          <button className="btn small" onClick={undo} disabled={!past.current.length}><Undo2 size={15} /> Undo</button>
          <button className="btn small" onClick={redo} disabled={!future.current.length}><Redo2 size={15} /> Redo</button>
          <button className="btn small" title={allLocked ? "Unlock every part" : "Lock every part against accidental edits"} onClick={() => commit((p) => setAllLocked(p, !allLocked))}>{allLocked ? <Unlock size={15} /> : <Lock size={15} />} {allLocked ? "Unlock rig" : "Lock rig"}</button>
          <button className="btn small" title="Move every part back to its saved home pose" onClick={() => commit((p) => p.components.forEach((c) => Object.assign(c, { x: c.home.x, y: c.home.y, rotation: c.home.rotation, scaleX: c.home.scaleX, scaleY: c.home.scaleY })))}><Home size={15} /> Reset layout</button>
          <button className="btn small" disabled={!!editingPose} title="Remember the current pose as home (used by Reset layout, poses and its hotkey)" onClick={() => commit((p) => p.components.forEach((c) => { c.home = { x: c.x, y: c.y, rotation: c.rotation, scaleX: c.scaleX, scaleY: c.scaleY }; }))}>Save as home</button>
        </div>
      </div>

      <ViewManager />

      <Split id="rig" fill panes={[
        { size: 300, min: 220, max: 760, hidden: !showTree || maxCanvas },
        { min: 320 },
        { size: 360, min: 300, max: 860, hidden: !showProps || maxCanvas },
      ]}>
        <Split id="rig-left" dir="col" panes={[{ size: 420, min: 140, max: 3000 }, { min: 90 }]}>
        <Card title="Components" className="rig-tree-card fill" actions={<>
          <button className="btn small ghost" title="Build a keyboard from individual bound keys" onClick={() => setGen("keyboard")}>Keyboard…</button>
          <button className="btn small ghost" title="Build a mouse from bound parts" onClick={() => setGen("mouse")}>Mouse…</button>
          <button className="btn small ghost" title="Build a drawing tablet with a stylus that follows the pen" onClick={() => setGen("tablet")}>Tablet…</button>
          <button className="btn small" title="Add a top-level component" onClick={() => addNew(null)}><Plus size={14} /> Add</button>
        </>}>
          {preset.components.length === 0 && <Empty title="No components yet">A component is any part of your rig: a hand, a finger, a sleeve, the mouse, one key… Parts can contain parts.</Empty>}
          {preset.components.length > 0 && <div className="tree-order-hint"><span>▲ drawn in front</span><span>▼ drawn behind</span></div>}
          <div className={`rig-tree ${dragOver?.id === "__root" ? "drop-root" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragOver({ id: "__root", where: "inside" }); }}
            onDragLeave={() => setDragOver(null)}
            onDrop={(e) => { e.preventDefault(); setDragOver(null); dragId.current = null; const id = e.dataTransfer.getData("text/hs-comp"); if (id) commit((p) => { reparentKeepWorld(p, id, null); }); }}>
            {treeRows(idx).map((c) => {
              const depth = idx.depth.get(c.id) ?? 0;
              const locked = isLocked(preset, c.id);
              const drop = dragOver?.id === c.id ? dragOver.where : null;
              // invalid targets (itself, its own children) show no drop marker
              const canDrop = () => dragId.current !== null && dragId.current !== c.id && !descendants(idx, dragId.current).includes(c.id);
              return (
                <div key={c.id} className={`tree-row ${c.id === selId ? "sel" : ""} ${drop ? `drop-${drop}` : ""} ${c.visible ? "" : "dim"} ${locked ? "locked" : ""}`}
                  style={{ paddingLeft: 6 + depth * 16 }}
                  title={locked ? "Locked: it can be selected but not moved or edited" : "Drag onto the top / bottom edge of a row to put it in front of / behind that part, or onto the middle to attach it"}
                  draggable={!locked}
                  onDragStart={(e) => { dragId.current = c.id; e.dataTransfer.setData("text/hs-comp", c.id); e.dataTransfer.effectAllowed = "move"; e.stopPropagation(); }}
                  onDragEnd={() => { dragId.current = null; setDragOver(null); }}
                  onDragOver={(e) => {
                    e.preventDefault(); e.stopPropagation();
                    if (!canDrop()) { e.dataTransfer.dropEffect = "none"; setDragOver(null); return; }
                    const r = e.currentTarget.getBoundingClientRect(), f = (e.clientY - r.top) / r.height;
                    const where = f < 0.3 ? "before" : f > 0.7 ? "after" : "inside";
                    if (dragOver?.id !== c.id || dragOver.where !== where) setDragOver({ id: c.id, where });
                  }}
                  onDragLeave={() => setDragOver(null)}
                  onDrop={(e) => {
                    e.preventDefault(); e.stopPropagation(); setDragOver(null);
                    const id = e.dataTransfer.getData("text/hs-comp");
                    const ok = canDrop();
                    dragId.current = null;
                    if (id && drop && ok) commit((p) => { moveInTree(p, id, c.id, drop); });
                  }}
                  onClick={() => setSelId(c.id)}>
                  {depth > 0 && <CornerDownRight size={12} className="muted" />}
                  <span className="tree-name">{c.name}</span>
                  <span className="tree-type">{c.type}</span>
                  <button className="icon-btn small" title={c.locked ? "Unlock" : "Lock"} onClick={(e) => { e.stopPropagation(); commitC(c.id, (x) => { x.locked = !x.locked; }); }}>{c.locked ? <Lock size={13} /> : locked ? <Lock size={13} className="muted" /> : <Unlock size={13} />}</button>
                  <button className="icon-btn small" title={c.visible ? "Hide" : "Show"} onClick={(e) => { e.stopPropagation(); commitC(c.id, (x) => { x.visible = !x.visible; }); }}>{c.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button>
                </div>
              );
            })}
          </div>
          {sel && (
            <div className="tree-tools">
              <button className="icon-btn small" title="Add child part" onClick={() => addNew(sel.id)}><Plus size={15} /></button>
              <button className="icon-btn small" title="Move up (draw on top)" disabled={!sibAfter} onClick={() => commit((p) => { moveAmongSiblings(p, sel.id, 1); })}><ArrowUp size={15} /></button>
              <button className="icon-btn small" title="Move down (draw behind)" disabled={!sibBefore} onClick={() => commit((p) => { moveAmongSiblings(p, sel.id, -1); })}><ArrowDown size={15} /></button>
              <button className="icon-btn small" title="Attach to the part above" disabled={!sibAfter} onClick={() => commit((p) => { indent(p, sel.id); })}><IndentIncrease size={15} /></button>
              <button className="icon-btn small" title="Detach one level up (it lands just above its old parent)" disabled={!sel.parentId} onClick={() => commit((p) => { outdent(p, sel.id); })}><IndentDecrease size={15} /></button>
              <button className="icon-btn small" title="Wrap in a group" onClick={() => { let g = ""; commit((p) => { g = groupComponent(p, sel.id) ?? ""; }); if (g) setSelId(g); }}><Group size={15} /></button>
              <button className="icon-btn small" title="Ungroup (keep children, remove this part)" disabled={!idx.children.get(sel.id)?.length} onClick={() => { commit((p) => { ungroup(p, sel.id); }); setSelId(null); }}><Ungroup size={15} /></button>
              <button className="icon-btn small" title="Duplicate with all children" onClick={() => { let n = ""; commit((p) => { n = duplicateSubtree(p, sel.id) ?? ""; }); if (n) setSelId(n); }}><Copy size={15} /></button>
              <span className="grow" />
              <ConfirmButton className="icon-btn small" confirmText="Delete + children + mappings?" onConfirm={() => { commit((p) => { deleteSubtree(p, sel.id); }); setSelId(null); }}><Trash2 size={15} /></ConfirmButton>
            </div>
          )}
        </Card>
        <PoseEditor commit={commit} editing={editingPose} setEditing={setEditingPose} />
        </Split>

        <Split id="rig-center" dir="col" panes={[{ min: 180 }, { size: 150, min: 60, max: 900 }]}>
          <div className="layout-canvas-wrap" style={{ height: "100%" }}>
            <Preview checker={checker} className="layout-preview" onRenderer={(r) => { if (r) r.holdHands = true; setRenderer(r); }}>
              <div className="editor-layer" ref={hostRef} onPointerDown={() => { setSelId(null); clearPreviewHands(); }}>
                <div className="editor-canvas" style={{ width: cw, height: ch, transform: `translate(${ox}px, ${oy}px) scale(${k})`, backgroundSize: guides && grid > 1 ? `${grid}px ${grid}px` : undefined }} data-grid={guides && grid > 1 ? "on" : "off"}>
                  {guides && <><div className="guide v" style={{ left: cw / 2 }} /><div className="guide h" style={{ top: ch / 2 }} /></>}
                  {renderer && boxes.map((c) => {
                    const b = renderer.componentBox(c.id, worlds, idx);
                    if (!b) return null;
                    const isSel = c.id === selId;
                    const locked = isLocked(preset, c.id);
                    return (
                      <div key={c.id} className={`el-box ${isSel ? "sel" : ""} ${locked ? "locked" : ""} ${c.assetId ? "" : "group-box"}`}
                        style={{ left: b.cx, top: b.cy, width: b.w, height: b.h, transform: `translate(-50%,-50%) rotate(${b.rotation}deg)`, borderWidth: 2 / k, pointerEvents: locked ? "none" : undefined }}
                        onPointerDown={(e) => startDrag(e, c, "move")}>
                        <span className="el-label" style={{ transform: `scale(${1 / k})` }}>{c.name}{locked && " 🔒"}</span>
                        {isSel && !locked && (
                          <>
                            <span className="handle scale" style={{ width: 14 / k, height: 14 / k }} onPointerDown={(e) => startDrag(e, c, "scale")} />
                            <span className="handle rotate" style={{ width: 14 / k, height: 14 / k, top: -34 / k }} onPointerDown={(e) => startDrag(e, c, "rotate")} />
                          </>
                        )}
                      </div>
                    );
                  })}
                  {showAnchors && preset.hands.map((h) => h.anchors.map((a) => {
                    const pt = anchorPoint(idx, worlds, h, a);
                    const where = a.on === "part" ? idx.byId.get(a.partId ?? "")?.name ?? "deleted part" : a.on === "rest" ? "its own position" : "the canvas";
                    return (
                      <span key={h.id + a.id} className={`anchor-pin ${a.id === h.homeAnchorId ? "home" : ""}`} title={`${h.name}: ${a.name} (attached to ${where}). Drag to move.`}
                        style={{ left: pt.x, top: pt.y, width: 16 / k, height: 16 / k, borderWidth: 2 / k }} onPointerDown={(e) => dragAnchor(e, h, a, pt)}>
                        <span className="anchor-label" style={{ transform: `scale(${1 / k}) translate(-50%, 0)` }}>{h.name}: {a.name}</span>
                      </span>
                    );
                  }))}
                  {sel && selWorld && (
                    <>
                      <span className="pivot-dot" title="Origin / pivot" style={{ left: selWorld.x, top: selWorld.y, width: 10 / k, height: 10 / k }} />
                      {sel.attachPoints.map((a) => {
                        const r = (selWorld.rotation * Math.PI) / 180;
                        const px = a.x * selWorld.scaleX, py = a.y * selWorld.scaleY;
                        return <span key={a.id} className="attach-dot" title={`Attachment point: ${a.name}`} style={{ left: selWorld.x + px * Math.cos(r) - py * Math.sin(r), top: selWorld.y + px * Math.sin(r) + py * Math.cos(r), width: 10 / k, height: 10 / k }} />;
                      })}
                    </>
                  )}
                </div>
              </div>
            </Preview>
          </div>
          <Card>
            <div className="row gap wrap">
              <Field label="Canvas width"><NumberInput value={cw} min={64} max={7680} suffix="px" onChange={(v) => commit((p) => { p.canvas.width = Math.round(v); })} /></Field>
              <Field label="Canvas height"><NumberInput value={ch} min={64} max={4320} suffix="px" onChange={(v) => commit((p) => { p.canvas.height = Math.round(v); })} /></Field>
              <Field label="Size preset">
                <select value="" onChange={(e) => { const [w, h] = e.target.value.split("x").map(Number); if (w) commit((p) => { p.canvas = { width: w, height: h }; }); }}>
                  <option value="">Choose…</option>
                  {CANVAS_PRESETS.map(([w, h]) => <option key={`${w}x${h}`} value={`${w}x${h}`}>{w} × {h}</option>)}
                </select>
              </Field>
              <Field label="Grid"><NumberInput value={grid} min={1} max={500} suffix="px" onChange={setGrid} width={90} /></Field>
              <div className="field"><span className="field-label">&nbsp;</span><div className="row gap">
                <Toggle label="Snap" checked={snap} onChange={setSnap} />
                <Toggle label="Guides" checked={guides} onChange={setGuides} />
                <Toggle label="Transparency" checked={checker} onChange={setChecker} />
                {preset.hands.length > 0 && <Toggle label="Anchors" checked={showAnchors} onChange={setShowAnchors} />}
              </div></div>
            </div>
            <p className="hint">Set your OBS Browser Source to the same width and height as the canvas for pixel-perfect output.</p>
          </Card>
        </Split>

        <div className="col">
          {sel ? <Properties key={sel.id} c={sel} preset={preset} commitC={commitC} upd={upd} center={center} /> : (
            <Card><Empty title="Select a part">Click a part on the canvas or in the tree to edit it.</Empty></Card>
          )}
        </div>
      </Split>
      {gen === "keyboard" && <KeyboardModal onClose={() => setGen(null)} commit={commit} />}
      {gen === "mouse" && <MouseModal onClose={() => setGen(null)} commit={commit} />}
      {gen === "tablet" && <TabletModal onClose={() => setGen(null)} commit={commit} />}
    </div>
  );
}

function Properties({ c, preset, commitC, upd, center }: {
  c: Component; preset: Preset; commitC: (id: string, fn: (c: Component) => void) => void; upd: (id: string, fn: (c: Component) => void) => void;
  center: (axis: "x" | "y") => void;
}) {
  const [linkScale, setLinkScale] = useState(Math.abs(c.scaleX) === Math.abs(c.scaleY));
  const parent = c.parentId ? preset.components.find((x) => x.id === c.parentId) : undefined;
  const set = (fn: (x: Component) => void) => commitC(c.id, fn);
  const usedBy = preset.mappings.filter((m) => m.componentId === c.id).length;
  const locked = isLocked(preset, c.id);
  // X / Y in editor units: canvas space (top-level, or not following the parent's position) is centre-origin; parent space only flips Y
  const canvasSpace = !parent || !c.inherit.position;
  const ed = canvasSpace ? toEditor(c.x, c.y, preset.canvas) : { x: c.x, y: flipY(c.y) };
  const setXY = (ex: number, ey: number) => set((x) => { const st = canvasSpace ? fromEditor(ex, ey, preset.canvas) : { x: ex, y: flipY(ey) }; x.x = st.x; x.y = st.y; });
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return (
    <Card title={<input className="title-input" value={c.name} disabled={locked} onChange={(e) => upd(c.id, (x) => { x.name = e.target.value; })} />}>
      {locked && (
        <div className="lock-banner"><Lock size={14} /> {c.locked ? "Locked: it stays visible but can't be moved or edited." : "Locked by a parent group."}
          {c.locked && <button className="btn small ghost" onClick={() => commitC(c.id, (x) => { x.locked = false; })}><Unlock size={13} /> Unlock</button>}
        </div>
      )}
      <fieldset className="plain" disabled={locked}>
      <div className="grid2">
        <Field label="Type">
          <input list="hs-comp-types" value={c.type} onChange={(e) => upd(c.id, (x) => { x.type = e.target.value; })} />
          <datalist id="hs-comp-types">{TYPES.map((t) => <option key={t} value={t} />)}</datalist>
        </Field>
        <Field label="Parent"><input value={parent?.name ?? "— (top level)"} disabled /></Field>
      </div>
      <Field label="Artwork"><AssetPicker value={c.assetId} onChange={(id) => set((x) => { x.assetId = id; })} noneLabel="None (group / empty part)" /></Field>
      {(c.assetId || c.label) && (
        <div className="grid2">
          <Field label="Image rotation" hint="turns the image only"><NumberInput value={c.artRotation} suffix="°" onChange={(v) => set((x) => { x.artRotation = v; })} /></Field>
          <div className="field"><span className="field-label">Image orientation</span>
            <div className="row tight">
              <button className="icon-btn small" title="Turn the image 90° (the part, its children and its movement stay as they are)" onClick={() => set((x) => { x.artRotation = (((x.artRotation + 90) % 360) + 360) % 360; })}>↻</button>
              <button className={`icon-btn small ${c.artFlipX ? "on" : ""}`} title="Flip the image left ↔ right (image only)" onClick={() => set((x) => { x.artFlipX = !x.artFlipX; })}>⇋</button>
              <button className={`icon-btn small ${c.artFlipY ? "on" : ""}`} title="Flip the image upside down (image only)" onClick={() => set((x) => { x.artFlipY = !x.artFlipY; })}>⇅</button>
            </div>
          </div>
        </div>
      )}

      <h4 className="mt">Transform</h4>
      <div className="grid3">
        <Field label="X" hint={canvasSpace ? "0 = canvas centre, + right" : "in the parent's space, + right"}><NumberInput value={r2(ed.x)} onChange={(v) => setXY(v, ed.y)} /></Field>
        <Field label="Y" hint={canvasSpace ? "0 = canvas centre, + up" : "+ up"}><NumberInput value={r2(ed.y)} onChange={(v) => setXY(ed.x, v)} /></Field>
        <Field label="Rotation" hint="+ clockwise"><NumberInput value={c.rotation} suffix="°" onChange={(v) => set((x) => { x.rotation = v; })} /></Field>
      </div>
      <div className="grid3">
        <Field label="Scale X"><NumberInput value={c.scaleX} step={0.05} onChange={(v) => set((x) => { x.scaleX = v || 0.01; if (linkScale) x.scaleY = Math.sign(x.scaleY || 1) * Math.abs(v || 0.01); })} /></Field>
        <Field label="Scale Y"><NumberInput value={c.scaleY} step={0.05} onChange={(v) => set((x) => { x.scaleY = v || 0.01; if (linkScale) x.scaleX = Math.sign(x.scaleX || 1) * Math.abs(v || 0.01); })} /></Field>
        <div className="field"><span className="field-label">&nbsp;</span>
          <div className="row tight">
            <button className={`icon-btn small ${linkScale ? "on" : ""}`} title="Keep X and Y scale together" onClick={() => setLinkScale((l) => !l)}>{linkScale ? <Link2 size={15} /> : <Link2Off size={15} />}</button>
            <button className="icon-btn small" title="Mirror this part and everything attached to it (e.g. turn a right hand into a left hand). To flip only the image, use Image orientation." onClick={() => set((x) => { x.scaleX = -x.scaleX; })}>⇋</button>
            <button className="icon-btn small" title="Centre horizontally on canvas" onClick={() => center("x")}><AlignCenterVertical size={15} /></button>
            <button className="icon-btn small" title="Centre vertically on canvas" onClick={() => center("y")}><AlignCenterHorizontal size={15} /></button>
          </div>
        </div>
      </div>
      <div className="grid3">
        <Field label="Opacity"><NumberInput value={c.opacity} step={0.05} min={0} max={1} onChange={(v) => set((x) => { x.opacity = v; })} /></Field>
        <Field label="Pivot X" hint="from art centre"><NumberInput value={c.pivotX} onChange={(v) => set((x) => { x.pivotX = v; })} /></Field>
        <Field label="Pivot Y" hint="+ up"><NumberInput value={flipY(c.pivotY)} onChange={(v) => set((x) => { x.pivotY = flipY(v); })} /></Field>
      </div>
      <DepthSection c={c} preset={preset} set={set} upd={upd} />

      {parent && (
        <>
          <h4 className="mt">Follow parent</h4>
          <div className="grid2">
            {(["position", "rotation", "scale", "opacity"] as const).map((k) => (
              <Toggle key={k} label={k[0].toUpperCase() + k.slice(1)} checked={c.inherit[k]} onChange={(v) => set((x) => { x.inherit[k] = v; })} />
            ))}
          </div>
          <Field label="Attach to" hint="An attachment point on the parent (e.g. a knuckle)">
            <select value={c.attachTo ?? ""} onChange={(e) => set((x) => { x.attachTo = e.target.value || null; })}>
              <option value="">Parent origin</option>
              {parent.attachPoints.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
        </>
      )}

      <div className="layers-head">
        <h4>Attachment points <span className="hint">(children can attach here)</span></h4>
        <button className="btn small" onClick={() => set((x) => { x.attachPoints.push({ id: uid(), name: `Point ${x.attachPoints.length + 1}`, x: 0, y: 0 }); })}><Plus size={13} /> Point</button>
      </div>
      {c.attachPoints.map((a, i) => (
        <div key={a.id} className="row gap">
          <input className="grow" value={a.name} onChange={(e) => upd(c.id, (x) => { x.attachPoints[i].name = e.target.value; })} />
          <NumberInput value={a.x} width={70} onChange={(v) => set((x) => { x.attachPoints[i].x = v; })} />
          <NumberInput value={flipY(a.y)} width={70} onChange={(v) => set((x) => { x.attachPoints[i].y = flipY(v); })} />
          <button className="icon-btn small" title="Remove point" onClick={() => set((x) => { x.attachPoints.splice(i, 1); })}><Trash2 size={13} /></button>
        </div>
      ))}
      <BindingList c={c} preset={preset} set={set} />
      <LabelSection c={c} set={set} />
      <p className="hint">{usedBy ? `${usedBy} mapping(s) animate this part.` : "No mappings target this part yet (Input Mapping / Art States)."}</p>
      </fieldset>
    </Card>
  );
}

/** Z depth + perspective: simulated distance from the viewer, shown as size. Never changes draw order. */
function DepthSection({ c, preset, set, upd }: { c: Component; preset: Preset; set: (fn: (x: Component) => void) => void; upd: (id: string, fn: (c: Component) => void) => void }) {
  const [open, setOpen] = useState(false);
  const d = c.depth;
  // world depth at rest: the parents' Z adds up when the part follows their position
  const idx = indexRig(preset.components);
  const wz = computeWorlds(idx).get(c.id)?.z ?? c.z;
  const size = depthScale(d, wz);
  const setD = (fn: (x: Component["depth"]) => void) => set((x) => fn(x.depth));
  return (
    <>
      <div className="layers-head">
        <h4 title="+Z = toward the viewer">Depth (Z) <span className="hint">size ×{size.toFixed(2)}</span></h4>
        <button className="btn small ghost" onClick={() => setOpen((o) => !o)}>{open ? "Hide perspective" : "Perspective…"}</button>
      </div>
      <div className="row gap wrap">
        <Field label="Z" hint="+ toward you"><NumberInput value={c.z} step={10} width={90} onChange={(v) => set((x) => { x.z = v; })} /></Field>
        <div className="field grow" style={{ minWidth: 140 }}><span className="field-label">&nbsp;</span>
          <Slider min={-800} max={800} step={5} value={Math.max(-800, Math.min(800, c.z))} format={(v) => `${v}`} onChange={(v) => upd(c.id, (x) => { x.z = v; })} />
        </div>
        <div className="field"><span className="field-label">&nbsp;</span>
          <div className="row tight">
            <button className="icon-btn small" title="Further away (−10, Shift-click −100)" onClick={(e) => set((x) => { x.z -= e.shiftKey ? 100 : 10; })}>−</button>
            <button className="icon-btn small" title="Closer (+10, Shift-click +100)" onClick={(e) => set((x) => { x.z += e.shiftKey ? 100 : 10; })}>+</button>
            <button className="btn small ghost" disabled={c.z === d.neutral} title="Back to the neutral depth (its own scale)" onClick={() => set((x) => { x.z = x.depth.neutral; })}>Reset</button>
          </div>
        </div>
      </div>
      {open && (
        <>
          <div className="grid2">
            <Field label="Strength" hint="0 = Z never resizes"><NumberInput value={d.strength} step={0.1} min={0} max={10} onChange={(v) => setD((x) => { x.strength = v; })} /></Field>
            <Field label="Neutral depth" hint="Z at its own size"><NumberInput value={d.neutral} step={10} onChange={(v) => setD((x) => { x.neutral = v; })} /></Field>
          </div>
          <div className="grid2">
            <Field label="Min size" hint="farthest"><NumberInput value={d.minScale} step={0.05} min={0.01} max={1} suffix="×" onChange={(v) => setD((x) => { x.minScale = Math.min(1, Math.max(0.01, v)); })} /></Field>
            <Field label="Max size" hint="closest"><NumberInput value={d.maxScale} step={0.05} min={1} max={100} suffix="×" onChange={(v) => setD((x) => { x.maxScale = Math.max(1, v); })} /></Field>
          </div>
          <div className="row gap wrap">
            <Field label="Curve">
              <Select value={d.curve} onChange={(v) => setD((x) => { x.curve = v; })} options={[{ value: "perspective", label: "Perspective" }, { value: "linear", label: "Linear" }]} />
            </Field>
            <div className="field"><span className="field-label">&nbsp;</span>
              <button className="btn small ghost" onClick={() => setD((x) => Object.assign(x, { neutral: 0, strength: 1, minScale: 0.5, maxScale: 2, curve: "perspective" }))}>Default perspective</button>
            </div>
          </div>
          <p className="hint">With the default perspective, Z +200 shows a part at 1.25× and Z −333 at 0.75×. Children move and scale with their parent's depth, plus their own Z. Depth never changes which parts draw in front: use the tree order for that.</p>
        </>
      )}
    </>
  );
}
