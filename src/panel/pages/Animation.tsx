import { useEffect, useRef, useState } from "react";
import { Crosshair } from "lucide-react";
import { Card, Field, NumberInput, Select, Slider, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { onLiveInput, useStore } from "../store";

export function AnimationPage() {
  const { preset, settings, editPreset, patchSettings, screen } = useStore();
  const lastPos = useRef<{ x: number; y: number } | null>(null);
  const [countdown, setCountdown] = useState<{ corner: "tl" | "br"; n: number } | null>(null);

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
      <div className="anim-layout">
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
            <p className="hint">Pen: the part tracks the pen across the tablet while it is near (great for a stylus or a drawing hand) and glides back when it leaves. The part (and everything attached to it) stays in place and is nudged within this range as your cursor moves — great for a mouse + hand. For a cursor that roams freely, use a large range.</p>
            {preset.components.filter((c) => !c.parentId || c.follow.enabled).map((el) => (
              <div key={el.id} className="follow-row">
                <Toggle label={el.name} checked={el.follow.enabled} onChange={(v) => editPreset((p) => { p.components.find((e) => e.id === el.id)!.follow.enabled = v; })} />
                {el.follow.enabled && (
                  <div className="grid4">
                    <Field label="Range X"><NumberInput value={el.follow.rangeX} min={0} suffix="px" onChange={(v) => editPreset((p) => { p.components.find((e) => e.id === el.id)!.follow.rangeX = v; })} /></Field>
                    <Field label="Range Y"><NumberInput value={el.follow.rangeY} min={0} suffix="px" onChange={(v) => editPreset((p) => { p.components.find((e) => e.id === el.id)!.follow.rangeY = v; })} /></Field>
                    <Field label="Follow"><Select value={el.follow.source} onChange={(v) => editPreset((p) => { p.components.find((e) => e.id === el.id)!.follow.source = v; })} options={[{ value: "mouse", label: "Mouse cursor" }, { value: "pen", label: "Pen on tablet" }]} /></Field>
                    <Field label="Tilt"><NumberInput value={el.follow.rotate} min={-90} max={90} suffix="°" onChange={(v) => editPreset((p) => { p.components.find((e) => e.id === el.id)!.follow.rotate = v; })} /></Field>
                    {el.follow.source === "pen" && <Field label="Lean with pen" hint="Share of the pen's sideways tilt"><NumberInput value={Math.round(el.follow.tilt * 100)} min={-200} max={200} suffix="%" onChange={(v) => editPreset((p) => { p.components.find((e) => e.id === el.id)!.follow.tilt = v / 100; })} /></Field>}
                    {el.follow.source === "pen" && <Field label="Pressure push" hint="Moves down at full pressure"><NumberInput value={el.follow.pressure} min={-500} max={500} suffix="px" onChange={(v) => editPreset((p) => { p.components.find((e) => e.id === el.id)!.follow.pressure = v; })} /></Field>}
                    <div className="field">
                      <span className="field-label">Invert</span>
                      <div className="row gap">
                        <label className="mini-check"><input type="checkbox" checked={el.follow.invertX} onChange={(e) => editPreset((p) => { p.components.find((x) => x.id === el.id)!.follow.invertX = e.target.checked; })} /> X</label>
                        <label className="mini-check"><input type="checkbox" checked={el.follow.invertY} onChange={(e) => editPreset((p) => { p.components.find((x) => x.id === el.id)!.follow.invertY = e.target.checked; })} /> Y</label>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}
            {!preset.components.length && <span className="hint">No components yet.</span>}
          </Card>
        </div>
      </div>
    </div>
  );
}
