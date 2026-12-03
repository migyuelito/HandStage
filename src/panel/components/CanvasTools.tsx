import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Crosshair, Ruler } from "lucide-react";
import { canvasPoint, rulerStep } from "../../shared/canvasCoords";
import { useStore } from "../store";

/** Ruler strip thickness (px); the preview content is inset by this when the ruler is on (see .preview.with-ruler). */
export const RULER = 20;

const PREFS_KEY = "hs.canvasTools";
type Prefs = { ruler: boolean; crosshair: boolean };
function loadPrefs(): Prefs {
  try { const o = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}"); return { ruler: o.ruler === true, crosshair: o.crosshair !== false }; } catch { return { ruler: false, crosshair: true }; }
}

/** Stage placement in the preview's own (padding-box) pixels. */
interface Fit { ox: number; oy: number; k: number }

/**
 * Pixel ruler, crosshair and live canvas coordinates for a Preview. Purely an
 * overlay: it only listens to pointer moves on the preview (never captures or
 * stops them), so selecting, dragging and resizing parts work as before.
 */
export function useCanvasTools(root: React.RefObject<HTMLDivElement | null>, stage: () => HTMLElement | null, canvas: { width: number; height: number } | null) {
  const toast = useStore((s) => s.toast);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [hover, setHover] = useState(false);
  const [fit, setFit] = useState<Fit | null>(null);
  const posRef = useRef(pos);
  posRef.current = pos;

  const setPref = (k: keyof Prefs, v: boolean) => setPrefs((p) => { const n = { ...p, [k]: v }; localStorage.setItem(PREFS_KEY, JSON.stringify(n)); return n; });

  const measure = useCallback(() => {
    const r = root.current, st = stage();
    if (!r || !st || !canvas) return;
    const rr = r.getBoundingClientRect(), sr = st.getBoundingClientRect();
    setFit({ ox: sr.left - rr.left - r.clientLeft, oy: sr.top - rr.top - r.clientTop, k: sr.width / canvas.width });
  }, [root, stage, canvas]);

  // re-measure after the renderer refits (its own ResizeObserver runs in the same frame)
  useEffect(() => {
    const r = root.current;
    if (!r) return;
    let raf = requestAnimationFrame(measure);
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); });
    ro.observe(r);
    for (const c of r.children) ro.observe(c);
    return () => { ro.disconnect(); cancelAnimationFrame(raf); };
  }, [root, measure, prefs.ruler]);

  const copy = useCallback((what: "xy" | "x" | "y") => {
    const p = posRef.current;
    if (!p) return;
    const x = Math.round(p.x), y = Math.round(p.y);
    const text = what === "xy" ? `X: ${x}, Y: ${y}` : String(what === "x" ? x : y);
    navigator.clipboard.writeText(text).then(() => toast(`Copied ${text}`, "success"), () => toast("Could not copy to the clipboard", "error"));
  }, [toast]);

  // C while hovering the canvas copies "X: …, Y: …"
  useEffect(() => {
    if (!hover) return;
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      if (e.key.toLowerCase() === "c") { e.preventDefault(); copy("xy"); }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [hover, copy]);

  const handlers = {
    onPointerMove: (e: React.PointerEvent) => {
      if ((e.target as Element).closest?.(".canvas-tools-bar")) { setHover(false); return; }
      const st = stage();
      if (!st || !canvas) return;
      setHover(true);
      setPos(canvasPoint(e.clientX, e.clientY, st.getBoundingClientRect(), canvas));
      measure();
    },
    onPointerLeave: () => setHover(false),
  };

  const overlay = canvas && fit ? (
    <>
      {prefs.ruler && <Rulers fit={fit} canvas={canvas} pos={hover ? pos : null} />}
      {prefs.crosshair && hover && pos && (
        <div className="canvas-crosshair" aria-hidden>
          <div className="ch-v" style={{ left: fit.ox + pos.x * fit.k }} />
          <div className="ch-h" style={{ top: fit.oy + pos.y * fit.k }} />
          <div className="ch-label" style={{ left: fit.ox + pos.x * fit.k + 12, top: fit.oy + pos.y * fit.k + 12 }}>{Math.round(pos.x)}, {Math.round(pos.y)}</div>
        </div>
      )}
      <div className="canvas-tools-bar" onPointerDown={(e) => e.stopPropagation()}>
        <span className={`ct-xy ${hover ? "" : "stale"}`} title={hover ? "Cursor position in canvas pixels (origin: top-left)" : "Last position over the canvas"}>
          X: <b>{pos ? Math.round(pos.x) : "–"}</b> Y: <b>{pos ? Math.round(pos.y) : "–"}</b> px
        </span>
        <button className="icon-btn small" disabled={!pos} title="Copy “X: …, Y: …” (or press C while hovering the canvas)" onClick={() => copy("xy")}><Copy size={13} /></button>
        <button className="icon-btn small ct-axis" disabled={!pos} title="Copy X only" onClick={() => copy("x")}>X</button>
        <button className="icon-btn small ct-axis" disabled={!pos} title="Copy Y only" onClick={() => copy("y")}>Y</button>
        <span className="ct-sep" />
        <button className={`icon-btn small ${prefs.ruler ? "on" : ""}`} title="Pixel ruler" onClick={() => setPref("ruler", !prefs.ruler)}><Ruler size={14} /></button>
        <button className={`icon-btn small ${prefs.crosshair ? "on" : ""}`} title="Crosshair following the cursor" onClick={() => setPref("crosshair", !prefs.crosshair)}><Crosshair size={14} /></button>
      </div>
    </>
  ) : null;

  return { handlers, overlay, ruler: prefs.ruler };
}

function Rulers({ fit, canvas, pos }: { fit: Fit; canvas: { width: number; height: number }; pos: { x: number; y: number } | null }) {
  const { major, minor } = rulerStep(fit.k);
  const ticks = (len: number) => {
    const out: { v: number; major: boolean }[] = [];
    for (let v = 0; v <= len; v += minor) out.push({ v, major: v % major === 0 });
    return out;
  };
  // strips start after the corner square; positions are in the preview's own pixels
  const x0 = fit.ox - RULER, y0 = fit.oy - RULER;
  return (
    <div className="canvas-rulers" aria-hidden>
      <svg className="ruler-h" height={RULER}>
        {ticks(canvas.width).map(({ v, major: M }) => {
          const x = x0 + v * fit.k;
          return <g key={v}><line x1={x} x2={x} y1={M ? 0 : RULER * 0.6} y2={RULER} />{M && <text x={x + 3} y={10}>{v}</text>}</g>;
        })}
        {pos && <line className="ruler-pos" x1={x0 + pos.x * fit.k} x2={x0 + pos.x * fit.k} y1={0} y2={RULER} />}
      </svg>
      <svg className="ruler-v" width={RULER}>
        {ticks(canvas.height).map(({ v, major: M }) => {
          const y = y0 + v * fit.k;
          return <g key={v}><line y1={y} y2={y} x1={M ? 0 : RULER * 0.6} x2={RULER} />{M && <text x={13} y={y + 3} textAnchor="end" transform={`rotate(-90 13 ${y + 3})`}>{v}</text>}</g>;
        })}
        {pos && <line className="ruler-pos" y1={y0 + pos.y * fit.k} y2={y0 + pos.y * fit.k} x1={0} x2={RULER} />}
      </svg>
      <div className="ruler-corner">px</div>
    </div>
  );
}
