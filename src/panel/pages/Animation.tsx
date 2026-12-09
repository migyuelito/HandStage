import { useEffect, useRef, useState } from "react";
import { Crosshair } from "lucide-react";
import { Card, Field, NumberInput, Select, Slider, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { onLiveInput, useStore } from "../store";
import { useWs } from "../workspace";
import { indexRig, treeRows } from "../../shared/rig";
import type { Component, FollowSettings } from "../../shared/types";
import { Split } from "../workspace";

export function AnimationPage() {
  const { preset, settings, editPreset, patchSettings, screen } = useStore();
  const lastPos = useRef<{ x: number; y: number } | null>(null);
  const [countdown, setCountdown] = useState<{ corner: "tl" | "br"; n: number } | null>(null);
  const [showAll, setShowAll] = useWs("timing.showAll", false);

  useEffect(() => onLiveInput((ev) => { if (ev.type === "pos") lastPos.current = { x: ev.x, y: ev.y }; }), []);
  useEffect(() => {
    if (!countdown) return;
    if (countdown.n === 0) {
      const p = lastPos.current;
      if (p) editPreset((pr) => {
        const b = pr.mouse.bounds;
        if (b.auto) Object.assign(b, { auto: false, x: screen.x, y: screen.y, w: screen.w, h: screen.h });
        if (countdown.corner === "tl") {
          const right = b.x + b.w, bottom = b.y + b.h;
          b.x = p.x; b.y = p.y; b.w = Math.max(1, right - p.x); b.h = Math.max(1, bottom - p.y);
        } else {
          b.w = Math.max(1, p.x - b.x); b.h = Math.max(1, p.y - b.y);
        }
      });
      setCountdown(null);
      return;
    }
    const t = window.setTimeout(() => setCountdown({ ...countdown, n: countdown.n - 1 }), 1000);
    return () => clearTimeout(t);
  }, [countdown, editPreset, screen]);

  if (!preset || !settings) return null;
  const mo = preset.mouse;
  const setMouse = (patch: Partial<typeof mo>) => editPreset((p) => { Object.assign(p.mouse, patch); });

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Animation</h1>
          <p className="sub">Timing, speed and cursor-follow behaviour. Per-mapping options (priority, duration, transitions) live in Input Mapping.</p>
        </div>
      </div>
      <Split id="timing" fill panes={[{ min: 340 }, { size: 560, min: 340, max: 1400 }]}>
        <div className="col">
          <Card title="Global">
            <Toggle label="Animations enabled" hint="Off = frame animations freeze and transitions become instant (inputs still swap art)." checked={settings.animationsEnabled} onChange={(v) => patchSettings({ animationsEnabled: v })} />
            <Field label="Animation speed" hint="Scales frame rates and one-shot durations for this preset">
              <Slider min={0.1} max={4} step={0.05} value={preset.animation.speed} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => editPreset((p) => { p.animation.speed = v; })} />
            </Field>
          </Card>
          <Card title="Mouse timing">
            <div className="grid3">
              <Field label="Click minimum" hint="Very fast clicks still show for this long"><NumberInput value={mo.clickMs} min={0} max={5000} suffix="ms" onChange={(v) => setMouse({ clickMs: v })} /></Field>
              <Field label="Scroll duration" hint="How long each wheel tick shows"><NumberInput value={mo.scrollMs} min={0} max={5000} suffix="ms" onChange={(v) => setMouse({ scrollMs: v })} /></Field>
              <Field label="Movement idle" hint="“Mouse moving” ends after this"><NumberInput value={mo.idleMs} min={16} max={10000} suffix="ms" onChange={(v) => setMouse({ idleMs: v })} /></Field>
            </div>
          </Card>
          <Card title="Cursor tracking">
            <Toggle label="Track mouse movement" hint="Global switch (also on the Dashboard)" checked={settings.mouseMoveEnabled} onChange={(v) => patchSettings({ mouseMoveEnabled: v })} />
            <Field label="Smoothing"><Slider min={0} max={0.95} step={0.01} value={mo.smoothing} format={(v) => (v === 0 ? "off" : v.toFixed(2))} onChange={(v) => setMouse({ smoothing: v })} /></Field>
            <Field label="Sensitivity"><Slider min={0.1} max={4} step={0.05} value={mo.sensitivity} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => setMouse({ sensitivity: v })} /></Field>
            <Field label="Dead zone" hint="Ignore small movements around the centre"><Slider min={0} max={0.4} step={0.005} value={mo.deadzone} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setMouse({ deadzone: v })} /></Field>
            <Field label="Update rate" hint="How often cursor position is sent (higher = smoother, slightly more CPU)">
              <Slider min={15} max={240} step={5} value={settings.mousePosHz} format={(v) => `${v} Hz`} onChange={(v) => patchSettings({ mousePosHz: v })} />
            </Field>
          </Card>
          <Card title="Tracking area (calibration)">
            <Toggle label="Use all monitors automatically" hint={`Detected desktop: ${screen.w}×${screen.h} at ${screen.x},${screen.y}`} checked={mo.bounds.auto} onChange={(v) => setMouse({ bounds: { ...mo.bounds, auto: v, ...(v ? {} : { x: screen.x, y: screen.y, w: screen.w, h: screen.h }) } })} />
            {!mo.bounds.auto && (
              <>
                <div className="grid4">
                  <Field label="Left"><NumberInput value={mo.bounds.x} onChange={(v) => setMouse({ bounds: { ...mo.bounds, x: v } })} /></Field>
                  <Field label="Top"><NumberInput value={mo.bounds.y} onChange={(v) => setMouse({ bounds: { ...mo.bounds, y: v } })} /></Field>
                  <Field label="Width"><NumberInput value={mo.bounds.w} min={1} onChange={(v) => setMouse({ bounds: { ...mo.bounds, w: v } })} /></Field>
                  <Field label="Height"><NumberInput value={mo.bounds.h} min={1} onChange={(v) => setMouse({ bounds: { ...mo.bounds, h: v } })} /></Field>
                </div>
                <div className="row gap">
                  <button className="btn small" disabled={!!countdown} onClick={() => setCountdown({ corner: "tl", n: 3 })}><Crosshair size={14} /> Capture top-left</button>
                  <button className="btn small" disabled={!!countdown} onClick={() => setCountdown({ corner: "br", n: 3 })}><Crosshair size={14} /> Capture bottom-right</button>
                  {countdown && <span className="tag on">Move your cursor to the {countdown.corner === "tl" ? "top-left" : "bottom-right"} corner… {countdown.n}</span>}
                </div>
                <p className="hint">Tip: limit tracking to your game monitor or drawing tablet area.</p>
              </>
            )}
          </Card>
        </div>
        <div className="col">
          <Card title="Preview"><Preview className="anim-preview" /></Card>
          <Card title="Parts that follow the cursor or pen">
            <p className="hint">The part (and everything attached to it) is nudged within these limits as your cursor or pen moves; each direction has its own limit, so movement can be lopsided. Pen: tracks the pen while it is near and glides back when it leaves. Depth (Z) makes the part grow toward you or shrink away using its Rig Editor perspective; HandStage has no real depth sensor, so Z is driven by an input you choose.</p>
            {(() => {
              const idx = indexRig(preset.components);
              const rows = treeRows(idx);
              // groups and top-level parts first; children only on demand (their motion adds to their group's)
              const shown = rows.filter((c) => showAll || !c.parentId || c.follow.enabled);
              return <>
                {rows.some((c) => c.parentId && !c.follow.enabled) && <Toggle label="Show every part (child overrides)" hint="A child's own follow adds on top of what its group already does." checked={showAll} onChange={setShowAll} />}
                {shown.map((el) => <FollowRow key={el.id} c={el} depth={idx.depth.get(el.id) ?? 0} />)}
              </>;
            })()}
            {!preset.components.length && <span className="hint">No components yet.</span>}
          </Card>
        </div>
      </Split>
    </div>
  );
}

const Z_SOURCES: { value: FollowSettings["zSource"]; label: string }[] = [
  { value: "none", label: "Off (Rig Editor Z only)" },
  { value: "cursorY", label: "Cursor up / down" },
  { value: "cursorX", label: "Cursor left / right" },
  { value: "penPressure", label: "Pen pressure" },
];

/** One part's follow settings: source, six directional limits, depth input. */
function FollowRow({ c, depth }: { c: Component; depth: number }) {
  const editPreset = useStore((s) => s.editPreset);
  const f = c.follow;
  const set = (fn: (x: FollowSettings) => void) => editPreset((p) => { const x = p.components.find((e) => e.id === c.id); if (x) fn(x.follow); });
  const dir = (label: string, hint: string, key: "xNeg" | "xPos" | "yNeg" | "yPos" | "zNeg" | "zPos", unit = "px") => (
    <Field label={label} hint={hint}><NumberInput value={f[key]} min={0} suffix={unit} onChange={(v) => set((x) => { x[key] = Math.max(0, v); })} /></Field>
  );
  return (
    <div className="follow-row" style={{ marginLeft: depth * 16 }}>
      <Toggle label={<>{c.name} <span className="tree-type">{c.type}</span></>} checked={f.enabled} onChange={(v) => set((x) => { x.enabled = v; })} />
      {f.enabled && (
        <>
          <div className="grid4">
            <Field label="Follow"><Select value={f.source} onChange={(v) => set((x) => { x.source = v; })} options={[{ value: "mouse", label: "Mouse cursor" }, { value: "pen", label: "Pen on tablet" }]} /></Field>
            <Field label="Tilt" hint="at the X limits"><NumberInput value={f.rotate} min={-90} max={90} suffix="°" onChange={(v) => set((x) => { x.rotate = v; })} /></Field>
            {f.source === "pen" && <Field label="Lean with pen" hint="Share of the pen's sideways tilt"><NumberInput value={Math.round(f.tilt * 100)} min={-200} max={200} suffix="%" onChange={(v) => set((x) => { x.tilt = v / 100; })} /></Field>}
            {f.source === "pen" && <Field label="Pressure push" hint="Moves down at full pressure"><NumberInput value={f.pressure} min={-500} max={500} suffix="px" onChange={(v) => set((x) => { x.pressure = v; })} /></Field>}
          </div>
          <div className="dir-grid">
            <span className="dir-axis">X</span>{dir("−X ←", "left", "xNeg")}{dir("+X →", "right", "xPos")}
            <label className="mini-check"><input type="checkbox" checked={f.invertX} onChange={(e) => set((x) => { x.invertX = e.target.checked; })} /> Invert</label>
            <span className="dir-axis">Y</span>{dir("−Y ↓", "down", "yNeg")}{dir("+Y ↑", "up", "yPos")}
            <label className="mini-check"><input type="checkbox" checked={f.invertY} onChange={(e) => set((x) => { x.invertY = e.target.checked; })} /> Invert</label>
            <span className="dir-axis">Z</span>{dir("−Z", "away", "zNeg", "")}{dir("+Z", "toward you", "zPos", "")}
            <label className="mini-check"><input type="checkbox" checked={f.invertZ} disabled={f.zSource === "none"} onChange={(e) => set((x) => { x.invertZ = e.target.checked; })} /> Invert</label>
          </div>
          <Field label="Depth (Z) driven by" hint={f.zSource === "cursorY" ? "Cursor up = +Z (toward you), down = −Z" : f.zSource === "cursorX" ? "Cursor right = +Z, left = −Z" : f.zSource === "penPressure" ? "Harder = +Z; the pen leaving the tablet glides back" : "Depth only comes from the Rig Editor Z value"}>
            <Select value={f.zSource} onChange={(v) => set((x) => { x.zSource = v; })} options={Z_SOURCES} />
          </Field>
        </>
      )}
    </div>
  );
}
