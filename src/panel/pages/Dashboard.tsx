import { Keyboard, Mouse, Radio, Layers, Palette, Eye, OctagonX, Play, Zap, RotateCcw } from "lucide-react";
import { api } from "../api";
import { Card, Toggle } from "../components/ui";
import { Preview } from "../components/Preview";
import { ViewSwitcher } from "../components/ViewManager";
import { useStore } from "../store";

export function Dashboard() {
  const { settings, preset, presets, status, patchSettings, action, setPage, toast, refresh } = useStore();
  if (!settings || !preset) return null;
  const artSet = preset.artSets.find((a) => a.id === preset.activeArtSetId);
  const manual = preset.mappings.filter((m) => m.trigger.type === "manual");
  const mouseOn = settings.mouseButtonsEnabled || settings.mouseMoveEnabled || settings.scrollEnabled;

  return (
    <div className="dash">
      <div className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p className="sub">Everything you need while live. Changes reach OBS instantly.</p>
        </div>
      </div>

      <div className="stat-grid">
        <Stat icon={<Zap />} label="Tracking" value={!status?.hooksActive ? "Offline" : settings.trackingPaused ? "Paused" : "Live"} tone={!status?.hooksActive ? "bad" : settings.trackingPaused ? "warn" : "ok"} />
        <Stat icon={<Keyboard />} label="Keyboard" value={settings.keyboardEnabled ? (settings.privacyMode ? "Anonymous" : "On") : "Off"} tone={settings.keyboardEnabled ? "ok" : "idle"} />
        <Stat icon={<Mouse />} label="Mouse" value={mouseOn ? "On" : "Off"} tone={mouseOn ? "ok" : "idle"} />
        <Stat icon={<Radio />} label="OBS overlay" value={status?.overlayClients ? `${status.overlayClients} connected` : "Not connected"} tone={status?.overlayClients ? "ok" : "idle"} onClick={() => setPage("obs")} />
        <Stat icon={<Layers />} label="Preset" value={preset.name} onClick={() => setPage("presets")} />
        <Stat icon={<Palette />} label="Theme" value={artSet?.name ?? "—"} />
        <Stat icon={<Eye />} label="Overlay" value={settings.overlayVisible ? "Visible" : "Hidden"} tone={settings.overlayVisible ? "ok" : "warn"} />
      </div>

      <div className="dash-grid">
        <div className="col">
          <Card className={`emergency ${settings.trackingPaused ? "paused" : ""}`}>
            {settings.trackingPaused ? (
              <>
                <div><h3>Tracking is paused</h3><p className="hint">No keyboard or mouse input reaches the overlay. Hotkeys still work.</p></div>
                <button className="btn primary big" onClick={() => action("resumeTracking")}><Play size={18} /> Resume tracking</button>
              </>
            ) : (
              <>
                <div><h3>Emergency stop</h3><p className="hint">Instantly stops all input tracking and resets the overlay to idle. Default hotkey Ctrl+Shift+F12.</p></div>
                <button className="btn danger big" onClick={() => action("emergencyStop")}><OctagonX size={18} /> Stop everything</button>
              </>
            )}
          </Card>

          <Card title="Quick toggles">
            <div className="toggle-list">
              <Toggle label="Show overlay in OBS" checked={settings.overlayVisible} onChange={(v) => patchSettings({ overlayVisible: v })} />
              <Toggle label="Keyboard tracking" checked={settings.keyboardEnabled} onChange={(v) => patchSettings({ keyboardEnabled: v })} />
              <Toggle label="Mouse clicks" checked={settings.mouseButtonsEnabled} onChange={(v) => patchSettings({ mouseButtonsEnabled: v })} />
              <Toggle label="Mouse movement" checked={settings.mouseMoveEnabled} onChange={(v) => patchSettings({ mouseMoveEnabled: v })} />
              <Toggle label="Scroll wheel" checked={settings.scrollEnabled} onChange={(v) => patchSettings({ scrollEnabled: v })} />
              <Toggle label="Animations" hint="Frame animations and transitions" checked={settings.animationsEnabled} onChange={(v) => patchSettings({ animationsEnabled: v })} />
              <Toggle label="Privacy mode" hint="Key identities never leave the input engine" checked={settings.privacyMode} onChange={(v) => patchSettings({ privacyMode: v })} />
            </div>
          </Card>
        </div>

        <div className="col">
          <Card title="Live view" actions={<button className="btn ghost small" onClick={() => setPage("preview")}>Open preview</button>}>
            <Preview className="dash-preview" />
          </Card>

          <Card title="Components" actions={<button className="btn ghost small" onClick={() => action("resetStates")} title="Clear stuck states"><RotateCcw size={14} /> Reset states</button>}>
            {preset.components.length === 0 && <p className="hint">No components yet. Add some in the Rig Editor.</p>}
            {preset.components.filter((c) => !c.parentId).map((root) => {
              const kids = preset.components.filter((c) => c.parentId === root.id);
              return (
                <div key={root.id} className="chip-toggles">
                  <button className={`chip-toggle ${root.visible ? "on" : ""}`} onClick={() => action("toggleElement", root.id)}>{root.name}</button>
                  {kids.length > 1 && kids.map((k) => (
                    <button key={k.id} className={`chip-toggle small ${k.visible ? "on" : ""}`} title="Toggle part" onClick={() => action("toggleElement", k.id)}>{k.name}</button>
                  ))}
                </div>
              );
            })}
          </Card>
        </div>

        <div className="col">
          <Card title="Preset">
            <select
              className="full"
              value={preset.id}
              onChange={async (e) => {
                try { await api.setActivePreset(e.target.value); await refresh(); } catch (err) { toast(String(err), "error"); }
              }}
            >
              {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Card>
          <Card title="View">
            <ViewSwitcher />
          </Card>
          <Card title="Theme">
            <div className="chip-toggles">
              {preset.artSets.map((a) => (
                <button key={a.id} className={`chip-toggle ${a.id === preset.activeArtSetId ? "on" : ""}`} onClick={() => action("switchArtSet", a.id)}>{a.name}</button>
              ))}
            </div>
          </Card>
          <Card title="Trigger animations">
            {manual.length === 0 && <p className="hint">Create a mapping with the “Manual / hotkey” trigger to get buttons here.</p>}
            <div className="chip-toggles">
              {manual.map((m) => (
                <button key={m.id} className="chip-toggle action" onClick={() => action("trigger", m.id)}><Zap size={13} /> {m.name}</button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Stat({ icon, label, value, tone = "idle", onClick }: { icon: React.ReactNode; label: string; value: string; tone?: string; onClick?: () => void }) {
  return (
    <button className={`stat ${tone} ${onClick ? "clickable" : ""}`} onClick={onClick} disabled={!onClick}>
      <span className="stat-icon">{icon}</span>
      <span className="stat-text"><span className="stat-label">{label}</span><span className="stat-value">{value}</span></span>
    </button>
  );
}
