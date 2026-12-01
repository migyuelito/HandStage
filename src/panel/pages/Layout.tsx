import { useCallback, useEffect, useRef, useState } from "react";
import {
  Plus, Trash2, Eye, EyeOff, Lock, Unlock, ArrowUp, ArrowDown, Undo2, Redo2, Home, AlignCenterHorizontal,
  AlignCenterVertical, AlignStartVertical, AlignEndVertical, AlignStartHorizontal, AlignEndHorizontal, FlipHorizontal, Copy,
} from "lucide-react";
import type { Renderer } from "../../shared/renderer";
import { defaultElement, defaultLayer, uid } from "../../shared/schema";
import type { ElementDef, Preset } from "../../shared/types";
import { AssetPicker } from "../components/AssetPicker";
import { Card, ConfirmButton, Empty, Field, NumberInput, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { useStore } from "../store";

const CANVAS_PRESETS = [
  [1920, 1080], [1280, 720], [1000, 560], [800, 450], [1080, 1080], [1080, 1920],
];

export function LayoutEditor() {
  const { preset, editPreset, setPreset } = useStore();
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [grid, setGrid] = useState(20);
  const [snap, setSnap] = useState(true);
  const [guides, setGuides] = useState(true);
  const [checker, setChecker] = useState(true);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const hostRef = useRef<HTMLDivElement>(null);
  const past = useRef<Preset[]>([]);
  const future = useRef<Preset[]>([]);
  const [, force] = useState(0);

  useEffect(() => {
    if (!hostRef.current) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(hostRef.current);
    return () => ro.disconnect();
  }, []);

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
    const prev = past.current.pop();
    const cur = useStore.getState().preset;
    if (!prev || !cur) return;
    future.current.push(structuredClone(cur));
    setPreset(prev);
    force((x) => x + 1);
  }, [setPreset]);
  const redo = useCallback(() => {
    const next = future.current.pop();
    const cur = useStore.getState().preset;
    if (!next || !cur) return;
    past.current.push(structuredClone(cur));
    setPreset(next);
    force((x) => x + 1);
  }, [setPreset]);

  // Keyboard: undo/redo + arrow nudge.
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.ctrlKey && e.key.toLowerCase() === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
      if (e.ctrlKey && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (!selId || !e.key.startsWith("Arrow")) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      commit((p) => {
        const el = p.elements.find((x) => x.id === selId);
        if (!el || el.locked) return;
        if (e.key === "ArrowLeft") el.x -= step;
        if (e.key === "ArrowRight") el.x += step;
        if (e.key === "ArrowUp") el.y -= step;
        if (e.key === "ArrowDown") el.y += step;
      });
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [selId, commit, undo, redo]);

  if (!preset) return null;
  const cw = preset.canvas.width, ch = preset.canvas.height;
  const k = size.w && size.h ? Math.min(size.w / cw, size.h / ch) : 1;
  const ox = (size.w - cw * k) / 2, oy = (size.h - ch * k) / 2;
  const sel = preset.elements.find((e) => e.id === selId) ?? null;
  const snapV = (v: number) => (snap && grid > 1 ? Math.round(v / grid) * grid : Math.round(v));
  const updEl = (id: string, fn: (e: ElementDef) => void) => editPreset((p) => { const e = p.elements.find((x) => x.id === id); if (e) fn(e); });

  const startDrag = (e: React.PointerEvent, el: ElementDef, kind: "move" | "scale" | "rotate") => {
    e.stopPropagation();
    e.preventDefault();
    setSelId(el.id);
    if (el.locked) return;
    snapshot();
    const startX = e.clientX, startY = e.clientY;
    const start = { x: el.x, y: el.y, scale: el.scale, rotation: el.rotation };
    const rect = hostRef.current!.getBoundingClientRect();
    const cx = rect.left + ox + el.x * k, cy = rect.top + oy + el.y * k;
    const d0 = Math.hypot(startX - cx, startY - cy) || 1;
    const move = (ev: PointerEvent) => {
      if (kind === "move") {
        updEl(el.id, (x) => { x.x = snapV(start.x + (ev.clientX - startX) / k); x.y = snapV(start.y + (ev.clientY - startY) / k); });
      } else if (kind === "scale") {
        const d = Math.hypot(ev.clientX - cx, ev.clientY - cy);
        updEl(el.id, (x) => { x.scale = Math.max(0.05, Math.round(start.scale * (d / d0) * 100) / 100); });
      } else {
        let a = (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI + 90;
        if (ev.shiftKey || snap) a = Math.round(a / 5) * 5;
        updEl(el.id, (x) => { x.rotation = ((a + 540) % 360) - 180; });
      }
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const align = (how: string) => {
    if (!sel || !renderer) return;
    const b = renderer.elementBox(sel);
    const hw = (b.w * sel.scale) / 2, hh = (b.h * sel.scale) / 2;
    commit((p) => {
      const e = p.elements.find((x) => x.id === sel.id)!;
      if (how === "cx") e.x = cw / 2;
      if (how === "cy") e.y = ch / 2;
      if (how === "l") e.x = hw;
      if (how === "r") e.x = cw - hw;
      if (how === "t") e.y = hh;
      if (how === "b") e.y = ch - hh;
      e.x = Math.round(e.x); e.y = Math.round(e.y);
    });
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Layout Editor</h1>
          <p className="sub">Drag to move · corner handle to scale · top handle to rotate · arrows to nudge (Shift = 10px) · Ctrl+Z / Ctrl+Y.</p>
        </div>
        <div className="row gap">
          <button className="btn small" onClick={undo} disabled={!past.current.length}><Undo2 size={15} /> Undo</button>
          <button className="btn small" onClick={redo} disabled={!future.current.length}><Redo2 size={15} /> Redo</button>
          <button className="btn small" title="Move every element back to its saved home position" onClick={() => commit((p) => p.elements.forEach((e) => Object.assign(e, { x: e.home.x, y: e.home.y, scale: e.home.scale, rotation: e.home.rotation })))}><Home size={15} /> Reset layout</button>
          <button className="btn small" title="Remember current positions as home (used by Reset layout and its hotkey)" onClick={() => commit((p) => p.elements.forEach((e) => { e.home = { x: e.x, y: e.y, scale: e.scale, rotation: e.rotation }; }))}>Save as home</button>
        </div>
      </div>

      <div className="layout-layout">
        <div className="col">
          <div className="layout-canvas-wrap">
            <Preview checker={checker} className="layout-preview" onRenderer={setRenderer}>
              <div className="editor-layer" ref={hostRef} onPointerDown={() => setSelId(null)}>
                <div className="editor-canvas" style={{
                  width: cw, height: ch, transform: `translate(${ox}px, ${oy}px) scale(${k})`,
                  backgroundSize: guides && grid > 1 ? `${grid}px ${grid}px` : undefined,
                }} data-grid={guides && grid > 1 ? "on" : "off"}>
                  {guides && <><div className="guide v" style={{ left: cw / 2 }} /><div className="guide h" style={{ top: ch / 2 }} /></>}
                  {preset.elements.map((el) => {
                    if (!el.visible) return null;
                    const b = renderer?.elementBox(el) ?? { w: 120, h: 120 };
                    const isSel = el.id === selId;
                    return (
                      <div key={el.id} className={`el-box ${isSel ? "sel" : ""} ${el.locked ? "locked" : ""}`}
                        style={{ left: el.x, top: el.y, width: b.w * el.scale, height: b.h * el.scale, transform: `translate(-50%,-50%) rotate(${el.rotation}deg)`, borderWidth: 2 / k }}
                        onPointerDown={(e) => startDrag(e, el, "move")}>
                        <span className="el-label" style={{ transform: `scale(${1 / k})` }}>{el.name}{el.locked && " 🔒"}</span>
                        {isSel && !el.locked && (
                          <>
                            <span className="handle scale" style={{ width: 14 / k, height: 14 / k }} onPointerDown={(e) => startDrag(e, el, "scale")} />
                            <span className="handle rotate" style={{ width: 14 / k, height: 14 / k, top: -34 / k }} onPointerDown={(e) => startDrag(e, el, "rotate")} />
                          </>
                        )}
                      </div>
                    );
                  })}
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
              </div></div>
            </div>
            <p className="hint">Set your OBS Browser Source to the same width and height as the canvas for pixel-perfect output.</p>
          </Card>
        </div>

        <div className="col side">
          <Card title="Elements" actions={<button className="btn small" onClick={() => { const el = defaultElement({ name: `Element ${preset.elements.length + 1}`, x: Math.round(cw / 2), y: Math.round(ch / 2) }); el.home = { x: el.x, y: el.y, scale: 1, rotation: 0 }; commit((p) => { p.elements.push(el); }); setSelId(el.id); }}><Plus size={14} /> Add</button>}>
            {preset.elements.length === 0 && <Empty title="No elements yet">An element is one thing on the canvas — a hand, the keyboard, the mouse… Each has one or more image layers.</Empty>}
            <div className="el-list">
              {[...preset.elements].reverse().map((el) => {
                const i = preset.elements.indexOf(el);
                return (
                  <div key={el.id} className={`el-row ${el.id === selId ? "sel" : ""}`} onClick={() => setSelId(el.id)}>
                    <span className="grow">{el.name}</span>
                    <button className="icon-btn small" title="Bring forward" disabled={i === preset.elements.length - 1} onClick={(e) => { e.stopPropagation(); commit((p) => { const [x] = p.elements.splice(i, 1); p.elements.splice(i + 1, 0, x); }); }}><ArrowUp size={14} /></button>
                    <button className="icon-btn small" title="Send backward" disabled={i === 0} onClick={(e) => { e.stopPropagation(); commit((p) => { const [x] = p.elements.splice(i, 1); p.elements.splice(i - 1, 0, x); }); }}><ArrowDown size={14} /></button>
                    <button className="icon-btn small" title={el.locked ? "Unlock" : "Lock position"} onClick={(e) => { e.stopPropagation(); commit((p) => { p.elements[i].locked = !el.locked; }); }}>{el.locked ? <Lock size={14} /> : <Unlock size={14} />}</button>
                    <button className="icon-btn small" title={el.visible ? "Hide" : "Show"} onClick={(e) => { e.stopPropagation(); commit((p) => { p.elements[i].visible = !el.visible; }); }}>{el.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                  </div>
                );
              })}
            </div>
          </Card>

          {sel && (
            <Card title={<input className="title-input" value={sel.name} onChange={(e) => updEl(sel.id, (x) => { x.name = e.target.value; })} />}
              actions={<>
                <button className="btn small" title="Duplicate" onClick={() => { const c = structuredClone(sel); c.id = uid(); c.name += " copy"; c.x += 30; c.y += 30; c.layers.forEach((l) => (l.id = uid())); commit((p) => { p.elements.push(c); }); setSelId(c.id); }}><Copy size={14} /></button>
                <ConfirmButton className="btn small danger" confirmText="Delete?" onConfirm={() => { commit((p) => { p.elements = p.elements.filter((x) => x.id !== sel.id); }); setSelId(null); }}><Trash2 size={14} /></ConfirmButton>
              </>}>
              <div className="grid4">
                <Field label="X"><NumberInput value={sel.x} onChange={(v) => commit((p) => { p.elements.find((x) => x.id === sel.id)!.x = v; })} /></Field>
                <Field label="Y"><NumberInput value={sel.y} onChange={(v) => commit((p) => { p.elements.find((x) => x.id === sel.id)!.y = v; })} /></Field>
                <Field label="Scale"><NumberInput value={sel.scale} step={0.05} min={0.05} onChange={(v) => commit((p) => { p.elements.find((x) => x.id === sel.id)!.scale = v; })} /></Field>
                <Field label="Rotate"><NumberInput value={sel.rotation} suffix="°" onChange={(v) => commit((p) => { p.elements.find((x) => x.id === sel.id)!.rotation = v; })} /></Field>
              </div>
              <div className="row gap wrap">
                <Field label="Opacity"><NumberInput value={sel.opacity} step={0.05} min={0} max={1} onChange={(v) => commit((p) => { p.elements.find((x) => x.id === sel.id)!.opacity = v; })} width={90} /></Field>
                <div className="field"><span className="field-label">Align</span>
                  <div className="row tight">
                    <button className="icon-btn small" title="Left" onClick={() => align("l")}><AlignStartVertical size={15} /></button>
                    <button className="icon-btn small" title="Centre horizontally" onClick={() => align("cx")}><AlignCenterVertical size={15} /></button>
                    <button className="icon-btn small" title="Right" onClick={() => align("r")}><AlignEndVertical size={15} /></button>
                    <button className="icon-btn small" title="Top" onClick={() => align("t")}><AlignStartHorizontal size={15} /></button>
                    <button className="icon-btn small" title="Centre vertically" onClick={() => align("cy")}><AlignCenterHorizontal size={15} /></button>
                    <button className="icon-btn small" title="Bottom" onClick={() => align("b")}><AlignEndHorizontal size={15} /></button>
                    <button className={`icon-btn small ${sel.flipX ? "on" : ""}`} title="Mirror" onClick={() => commit((p) => { const e = p.elements.find((x) => x.id === sel.id)!; e.flipX = !e.flipX; })}><FlipHorizontal size={15} /></button>
                  </div>
                </div>
              </div>

              <div className="layers-head">
                <h4>Layers <span className="hint">(top of list = drawn on top)</span></h4>
                <button className="btn small" onClick={() => commit((p) => { p.elements.find((x) => x.id === sel.id)!.layers.push(defaultLayer({ name: `Layer ${sel.layers.length + 1}` })); })}><Plus size={14} /> Layer</button>
              </div>
              {sel.layers.length === 0 && <p className="hint">Add a layer and choose its idle artwork.</p>}
              {[...sel.layers].reverse().map((l) => {
                const li = sel.layers.indexOf(l);
                const updL = (fn: (x: typeof l) => void) => commit((p) => { fn(p.elements.find((x) => x.id === sel.id)!.layers[li]); });
                return (
                  <div key={l.id} className="layer-card">
                    <div className="row gap">
                      <input className="grow" value={l.name} onChange={(e) => updEl(sel.id, (x) => { x.layers[li].name = e.target.value; })} />
                      <button className="icon-btn small" disabled={li === sel.layers.length - 1} onClick={() => commit((p) => { const ls = p.elements.find((x) => x.id === sel.id)!.layers; const [x] = ls.splice(li, 1); ls.splice(li + 1, 0, x); })}><ArrowUp size={14} /></button>
                      <button className="icon-btn small" disabled={li === 0} onClick={() => commit((p) => { const ls = p.elements.find((x) => x.id === sel.id)!.layers; const [x] = ls.splice(li, 1); ls.splice(li - 1, 0, x); })}><ArrowDown size={14} /></button>
                      <button className="icon-btn small" onClick={() => updL((x) => { x.visible = !x.visible; })}>{l.visible ? <Eye size={14} /> : <EyeOff size={14} />}</button>
                      <ConfirmButton className="icon-btn small" confirmText="?" onConfirm={() => commit((p) => { p.elements.find((x) => x.id === sel.id)!.layers.splice(li, 1); })}><Trash2 size={14} /></ConfirmButton>
                    </div>
                    <Field label="Idle artwork"><AssetPicker value={l.assetId} onChange={(id) => updL((x) => { x.assetId = id; })} noneLabel="Empty (only mappings show art)" /></Field>
                    <div className="grid4">
                      <Field label="Off X"><NumberInput value={l.offsetX} onChange={(v) => updL((x) => { x.offsetX = v; })} /></Field>
                      <Field label="Off Y"><NumberInput value={l.offsetY} onChange={(v) => updL((x) => { x.offsetY = v; })} /></Field>
                      <Field label="Scale"><NumberInput value={l.scale} step={0.05} min={0.01} onChange={(v) => updL((x) => { x.scale = v; })} /></Field>
                      <Field label="Rot"><NumberInput value={l.rotation} onChange={(v) => updL((x) => { x.rotation = v; })} /></Field>
                    </div>
                  </div>
                );
              })}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
