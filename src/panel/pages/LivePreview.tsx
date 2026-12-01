import { useEffect, useMemo, useRef, useState } from "react";
import { MousePointer2, RotateCcw, Zap, ChevronUp, ChevronDown } from "lucide-react";
import type { Renderer } from "../../shared/renderer";
import type { InputEvent, MouseButton } from "../../shared/types";
import { Card, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { VirtualKeyboard } from "../components/VirtualKeyboard";
import { onLiveInput, useStore } from "../store";
import { keyLabel } from "../../shared/keys";

export function LivePreview() {
  const { preset, screen, settings } = useStore();
  const [renderer, setRenderer] = useState<Renderer | null>(null);
  const [live, setLive] = useState(true);
  const [checker, setChecker] = useState(true);
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [buttons, setButtons] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<string[]>([]);
  const [lastEvent, setLastEvent] = useState("");

  const mapped = useMemo(() => {
    const s = new Set<string>();
    for (const m of preset?.mappings ?? []) {
      if (m.trigger.type === "key") s.add(m.trigger.key);
      if (m.trigger.type === "combo") m.trigger.keys.forEach((k) => s.add(k));
      if (m.trigger.type === "group") preset?.groups.find((g) => g.id === (m.trigger as any).groupId)?.keys.forEach((k) => s.add(k));
    }
    return s;
  }, [preset]);

  // Mirror live input into the on-screen keyboard.
  useEffect(() => {
    if (!live) return;
    return onLiveInput((ev) => {
      if (ev.type === "key") {
        setHeld((h) => { const n = new Set(h); ev.down ? n.add(ev.code) : n.delete(ev.code); return n; });
        setLastEvent(`${keyLabel(ev.code)} ${ev.down ? "pressed" : "released"}`);
      } else if (ev.type === "mouse") {
        setButtons((h) => { const n = new Set(h); ev.down ? n.add(ev.button) : n.delete(ev.button); return n; });
        setLastEvent(`${ev.button} mouse ${ev.down ? "pressed" : "released"}`);
      } else if (ev.type === "wheel") setLastEvent(`scroll ${ev.dir}`);
      else if (ev.type === "any" && ev.down) setLastEvent("unmapped key (anonymous)");
      else if (ev.type === "reset") { setHeld(new Set()); setButtons(new Set()); }
    });
  }, [live]);

  // Active mapping list, refreshed ~8×/s.
  useEffect(() => {
    if (!renderer) return;
    const t = window.setInterval(() => {
      const ids = renderer.engine.activeMappingIds();
      setActive(preset?.mappings.filter((m) => ids.has(m.id)).map((m) => m.name) ?? []);
    }, 120);
    return () => clearInterval(t);
  }, [renderer, preset]);

  const sim = (ev: InputEvent) => renderer?.input(ev);
  const press = (code: string, down: boolean) => {
    sim({ type: "key", code, down });
    setHeld((h) => { const n = new Set(h); down ? n.add(code) : n.delete(code); return n; });
  };
  const click = (button: MouseButton, down: boolean) => {
    sim({ type: "mouse", button, down });
    setButtons((h) => { const n = new Set(h); down ? n.add(button) : n.delete(button); return n; });
  };

  if (!preset || !settings) return null;
  const manual = preset.mappings.filter((m) => m.trigger.type === "manual");

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>Live Preview</h1>
          <p className="sub">Exactly what OBS shows. Use the simulator to test your art without touching your real keyboard or mouse.</p>
        </div>
        <div className="row gap">
          <Toggle label="Real input" checked={live} onChange={setLive} />
          <Toggle label="Transparency grid" checked={checker} onChange={setChecker} />
        </div>
      </div>

      <div className="preview-layout">
        <Preview live={live} checker={checker} className="big-preview" onRenderer={setRenderer}>
          {!settings.overlayVisible && <div className="preview-badge warn">Overlay is hidden in OBS</div>}
          {settings.trackingPaused && <div className="preview-badge warn" style={{ top: 44 }}>Tracking paused</div>}
        </Preview>

        <div className="col">
          <Card title="Active right now">
            <div className="active-list">
              {active.length === 0 ? <span className="hint">Idle</span> : active.map((n, i) => <span key={i} className="tag on">{n}</span>)}
            </div>
            <div className="hint mt">{lastEvent ? `Last input: ${lastEvent}` : "Press a mapped key or click to see it here."}</div>
          </Card>
          <Card title="Simulated mouse">
            <div className="mouse-sim">
              <div className="mouse-buttons">
                {(["left", "middle", "right"] as MouseButton[]).map((b) => (
                  <button key={b} className={`mbtn ${buttons.has(b) ? "on" : ""}`}
                    onPointerDown={(e) => { (e.target as HTMLElement).setPointerCapture(e.pointerId); click(b, true); }}
                    onPointerUp={() => click(b, false)}>{b}</button>
                ))}
              </div>
              <div className="row gap">
                <button className="btn small" onClick={() => sim({ type: "wheel", dir: "up" })}><ChevronUp size={14} /> Scroll up</button>
                <button className="btn small" onClick={() => sim({ type: "wheel", dir: "down" })}><ChevronDown size={14} /> Scroll down</button>
              </div>
              <CursorPad screen={screen} onMove={(x, y) => sim({ type: "pos", x, y })} />
            </div>
          </Card>
          <Card title="Custom animations">
            <div className="chip-toggles">
              {manual.length === 0 && <span className="hint">No manual-trigger mappings.</span>}
              {manual.map((m) => <button key={m.id} className="chip-toggle action" onClick={() => sim({ type: "trigger", id: m.id })}><Zap size={13} /> {m.name}</button>)}
            </div>
            <button className="btn ghost small mt" onClick={() => { sim({ type: "reset" }); setHeld(new Set()); setButtons(new Set()); }}><RotateCcw size={14} /> Reset preview</button>
          </Card>
        </div>
      </div>

      <Card title="Simulated keyboard" actions={<span className="hint">Hold keys with the mouse. Highlighted outline = mapped key.</span>}>
        <VirtualKeyboard compact active={held} mapped={mapped} onPress={press} />
      </Card>
    </div>
  );
}

function CursorPad({ screen, onMove }: { screen: { x: number; y: number; w: number; h: number }; onMove: (x: number, y: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [dot, setDot] = useState<{ x: number; y: number } | null>(null);
  const move = (e: React.PointerEvent) => {
    if (!(e.buttons & 1) && e.type !== "pointerdown") return;
    const r = ref.current!.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setDot({ x: fx, y: fy });
    onMove(screen.x + fx * screen.w, screen.y + fy * screen.h);
  };
  return (
    <div className="cursor-pad" ref={ref} onPointerDown={(e) => { ref.current!.setPointerCapture(e.pointerId); move(e); }} onPointerMove={move}
      style={{ aspectRatio: `${screen.w} / ${screen.h}` }}>
      <span className="hint">Drag to move the simulated cursor</span>
      {dot && <MousePointer2 className="cursor-dot" size={16} style={{ left: `${dot.x * 100}%`, top: `${dot.y * 100}%` }} />}
    </div>
  );
}
