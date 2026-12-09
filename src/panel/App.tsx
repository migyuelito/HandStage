import { useEffect } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  LayoutDashboard, MonitorPlay, Images, Workflow, Sparkles, Move, Layers, Keyboard, Radio, Settings as SettingsIcon,
  OctagonX, Play, Shapes, Hand, Clapperboard, Lock, LockOpen, Eye, EyeOff, ShieldCheck,
} from "lucide-react";
import { startPanel, useStore, type Page } from "./store";
import { api, errText } from "./api";
import { useWs } from "./workspace";
import { Dashboard } from "./pages/Dashboard";
import { LivePreview } from "./pages/LivePreview";
import { ArtLibrary } from "./pages/ArtLibrary";
import { MappingPage } from "./pages/Mapping";
import { StatesPage } from "./pages/States";
import { HandsPage } from "./pages/Hands";
import { AnimationEditor } from "./pages/AnimationEditor";
import { AnimationPage } from "./pages/Animation";
import { LayoutEditor } from "./pages/Layout";
import { PresetsPage } from "./pages/Presets";
import { HotkeysPage } from "./pages/Hotkeys";
import { ObsPage } from "./pages/Obs";
import { SettingsPage } from "./pages/Settings";

const NAV: { id: Page; label: string; icon: React.ReactNode }[] = [
  { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={18} /> },
  { id: "preview", label: "Live Preview", icon: <MonitorPlay size={18} /> },
  { id: "library", label: "Art Library", icon: <Images size={18} /> },
  { id: "states", label: "Art States", icon: <Shapes size={18} /> },
  { id: "mapping", label: "Input Mapping", icon: <Workflow size={18} /> },
  { id: "hands", label: "Hands & Zones", icon: <Hand size={18} /> },
  { id: "anim", label: "Animation Editor", icon: <Clapperboard size={18} /> },
  { id: "animation", label: "Timing & Follow", icon: <Sparkles size={18} /> },
  { id: "layout", label: "Rig Editor", icon: <Move size={18} /> },
  { id: "presets", label: "Presets", icon: <Layers size={18} /> },
  { id: "hotkeys", label: "Hotkeys", icon: <Keyboard size={18} /> },
  { id: "obs", label: "OBS Setup", icon: <Radio size={18} /> },
  { id: "settings", label: "Settings", icon: <SettingsIcon size={18} /> },
];

export default function App() {
  const { ready, page, setPage, settings, status, preset, toasts, dismiss, action, toast, refresh } = useStore();
  const [sidebarW, setSidebarW] = useWs("app.sidebar", 220);

  useEffect(() => {
    startPanel();
  }, []);

  // Drop image files anywhere to import them into the art library.
  useEffect(() => {
    let un: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(async (e) => {
        if (e.payload.type !== "drop" || !e.payload.paths.length) return;
        const paths = e.payload.paths;
        if (paths.length === 1 && /\.(hspreset|zip)$/i.test(paths[0])) {
          try {
            const r = await api.importPreset(paths[0]);
            toast(`Imported preset "${r.name}" (${r.assetsAdded} new images)`, "success");
            refresh();
          } catch (err) {
            toast(errText(err), "error");
          }
          return;
        }
        try {
          const r = await api.importAssets(paths);
          if (r.created.length) toast(`Imported ${r.created.length} image${r.created.length > 1 ? "s" : ""}`, "success");
          r.errors.forEach((er) => toast(er, "error"));
          await refresh();
          useStore.getState().setPage("library");
        } catch (err) {
          toast(errText(err), "error");
        }
      })
      .then((f) => (un = f));
    return () => un?.();
  }, [toast, refresh]);

  if (!ready || !settings || !preset) {
    return <div className="boot"><div className="logo-mark big" /> Loading HandStage…</div>;
  }

  const paused = settings.trackingPaused;
  const Page = {
    dashboard: Dashboard, preview: LivePreview, library: ArtLibrary, states: StatesPage, hands: HandsPage, anim: AnimationEditor, mapping: MappingPage, animation: AnimationPage,
    layout: LayoutEditor, presets: PresetsPage, hotkeys: HotkeysPage, obs: ObsPage, settings: SettingsPage,
  }[page];

  return (
    <div className="app" style={{ gridTemplateColumns: `${sidebarW}px 1fr` }}>
      <aside className="sidebar">
        <div className="sidebar-resize" title="Drag to resize the sidebar · double-click to restore" onDoubleClick={() => setSidebarW(220)}
          onPointerDown={(e) => {
            e.preventDefault();
            const el = e.currentTarget, x0 = e.clientX, w0 = sidebarW;
            el.setPointerCapture(e.pointerId);
            document.body.classList.add("resizing-x");
            const move = (ev: PointerEvent) => setSidebarW(Math.round(Math.max(64, Math.min(420, w0 + ev.clientX - x0))));
            const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); document.body.classList.remove("resizing-x"); };
            el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
          }} />
        <div className="brand"><div className="logo-mark" /> <span>HandStage</span></div>
        <nav>
          {NAV.map((n) => (
            <button key={n.id} className={`nav-item ${page === n.id ? "active" : ""}`} onClick={() => setPage(n.id)}>
              {n.icon}<span>{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="hint">v{status?.version ?? "1.2.0"} · offline · no telemetry</div>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="pills">
            <span className={`pill ${status?.hooksActive ? (paused ? "warn" : "ok") : "bad"}`}>
              <span className="dot" />{status?.hooksActive ? (paused ? "Tracking paused" : "Tracking live") : "Input hooks offline"}
            </span>
            <span className={`pill ${status?.overlayClients ? "ok" : "idle"}`}>
              <span className="dot" />{status?.overlayClients ? `OBS connected (${status.overlayClients})` : "OBS not connected"}
            </span>
            {settings.privacyMode && <span className="pill accent"><ShieldCheck size={13} /> Privacy mode</span>}
            <span className="pill idle">Preset: <b>{preset.name}</b></span>
            {preset.views.length > 1 && <span className="pill idle">View: <b>{preset.views.find((v) => v.id === preset.activeViewId)?.name}</b></span>}
          </div>
          <div className="top-actions">
            <button className={`btn ${settings.streamSafe ? "primary" : "ghost"}`} onClick={() => action("toggleStreamSafe")}
              title="Stream-safe mode locks rig and preset editing; live toggles, views, themes, presets, hotkeys and emergency stop keep working">
              {settings.streamSafe ? <Lock size={16} /> : <LockOpen size={16} />} {settings.streamSafe ? "Stream-safe" : "Editing"}
            </button>
            <button className="btn ghost" onClick={() => action("toggleOverlay")} title="Show / hide overlay in OBS">
              {settings.overlayVisible ? <Eye size={16} /> : <EyeOff size={16} />} {settings.overlayVisible ? "Overlay visible" : "Overlay hidden"}
            </button>
            {paused ? (
              <button className="btn primary" onClick={() => action("resumeTracking")}><Play size={16} /> Resume tracking</button>
            ) : (
              <button className="btn danger" onClick={() => action("emergencyStop")} title="Immediately stop all input tracking"><OctagonX size={16} /> Emergency stop</button>
            )}
          </div>
        </header>
        <div className="page"><Page /></div>
      </main>
      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>{t.text}</div>
        ))}
      </div>
    </div>
  );
}
