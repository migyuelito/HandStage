import { Fragment, useEffect, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { FolderOpen, Archive, RotateCcw, ShieldCheck, Plus, X, Copy, RefreshCw, AlertTriangle, Download } from "lucide-react";
import { useUpdates } from "../updates";
import { api, errText, type DiagEntry, type Status } from "../api";
import { Card, ConfirmButton, Field, KeyChip, KeyCapture, NumberInput, Toggle } from "../components/ui";
import { useStore } from "../store";
import { comboLabel } from "../../shared/keys";
import { repairRig, rigProblems } from "../../shared/rigHealth";

export function SettingsPage() {
  const { settings, patchSettings, toast, refresh, preset, library, editPreset } = useStore();
  const [autostart, setAutostart] = useState(false);
  const [newExcl, setNewExcl] = useState<string[]>([]);
  const [newCombo, setNewCombo] = useState<string[]>([]);
  const [port, setPort] = useState(settings?.port ?? 47913);
  const [diag, setDiag] = useState<{ status: Status; log: DiagEntry[] } | null>(null);

  const upd = useUpdates();
  const loadDiag = () => api.diagnostics().then(setDiag).catch(() => {});
  useEffect(() => {
    api.getAutostart().then(setAutostart).catch(() => {});
    loadDiag();
  }, []);

  if (!settings || !preset) return null;
  const problems = rigProblems(preset, library);

  return (
    <div>
      <div className="page-head">
        <div><h1>Settings</h1><p className="sub">Everything is stored locally on this PC. HandStage only goes online to check for updates, and only if you allow it.</p></div>
      </div>
      <div className="settings-grid">
        <Card title="Input tracking">
          <div className="toggle-list">
            <Toggle label="Keyboard" checked={settings.keyboardEnabled} onChange={(v) => patchSettings({ keyboardEnabled: v })} />
            <Toggle label="Mouse buttons" checked={settings.mouseButtonsEnabled} onChange={(v) => patchSettings({ mouseButtonsEnabled: v })} />
            <Toggle label="Mouse movement / position" checked={settings.mouseMoveEnabled} onChange={(v) => patchSettings({ mouseMoveEnabled: v })} />
            <Toggle label="Scroll wheel" checked={settings.scrollEnabled} onChange={(v) => patchSettings({ scrollEnabled: v })} />
            <Toggle label="Pen / drawing tablet" hint="Pen proximity, contact, pressure, tilt, pen and tablet buttons (Windows Ink-compatible tablets)." checked={settings.penEnabled ?? true} onChange={(v) => patchSettings({ penEnabled: v })} />
            <Toggle label="Pen mutes the mouse" hint="While the pen is near the tablet, ignore the clicks and cursor movement Windows makes from it, so the mouse rig stays still while you draw." checked={settings.penMutesMouse ?? true} onChange={(v) => patchSettings({ penMutesMouse: v })} />
            <Toggle label="Pause all tracking" checked={settings.trackingPaused} onChange={(v) => patchSettings({ trackingPaused: v })} />
            <Toggle label="Stream-safe mode" hint="Locks rig and preset editing so nothing moves by accident on stream. Live toggles, views, themes, presets, hand overrides, hotkeys and emergency stop keep working." checked={!!settings.streamSafe} onChange={(v) => patchSettings({ streamSafe: v })} />
          </div>
        </Card>

        <Card title={<><ShieldCheck size={16} /> Privacy</>}>
          <div className="privacy-box">
            <strong>HandStage is a visual tracker, not a keylogger.</strong>
            <ul>
              <li>No typed text, keystroke history or clipboard is ever recorded or saved.</li>
              <li>Only the keys your mappings use are passed to the overlay; every other key is anonymous.</li>
              <li>Nothing leaves this PC. The overlay server only accepts local connections with your private token.</li>
              <li>Tracking stops completely when HandStage exits.</li>
            </ul>
          </div>
          <Toggle label="Privacy mode" hint="Even mapped keys become anonymous “a key was pressed” pulses. Use while typing passwords or private messages." checked={settings.privacyMode} onChange={(v) => patchSettings({ privacyMode: v })} />
          <Field label="Never track these keys">
            <div className="chip-list">
              {settings.excludedKeys.map((k) => <KeyChip key={k} code={k} onRemove={() => patchSettings({ excludedKeys: settings.excludedKeys.filter((x) => x !== k) })} />)}
              {!settings.excludedKeys.length && <span className="hint">None</span>}
            </div>
            <div className="row gap mt">
              <KeyCapture value={newExcl} onChange={setNewExcl} placeholder="Click, press a key" />
              <button className="btn small" disabled={!newExcl.length} onClick={() => { patchSettings({ excludedKeys: [...new Set([...settings.excludedKeys, ...newExcl])] }); setNewExcl([]); }}><Plus size={14} /> Exclude</button>
            </div>
          </Field>
          <Field label="Mute keyboard while these combinations are held" hint="e.g. hold Ctrl+Alt to type privately without the overlay reacting.">
            <div className="chip-list">
              {settings.excludedCombos.map((c, i) => <span key={i} className="tag">{comboLabel(c)}<button onClick={() => patchSettings({ excludedCombos: settings.excludedCombos.filter((_, j) => j !== i) })}><X size={11} /></button></span>)}
              {!settings.excludedCombos.length && <span className="hint">None</span>}
            </div>
            <div className="row gap mt">
              <KeyCapture mode="hotkey" value={newCombo} onChange={setNewCombo} placeholder="Click, press combo" />
              <button className="btn small" disabled={!newCombo.length} onClick={() => { patchSettings({ excludedCombos: [...settings.excludedCombos, newCombo] }); setNewCombo([]); }}><Plus size={14} /> Add</button>
            </div>
          </Field>
        </Card>

        <Card title="Overlay server">
          <Field label="Port" hint={`Currently running on ${diag?.status.port ?? "?"}. Changing the port takes effect after restarting HandStage; update the OBS URL afterwards.`}>
            <div className="row gap">
              <NumberInput value={port} min={1024} max={65535} onChange={(v) => setPort(Math.round(v))} width={120} />
              <button className="btn small" disabled={port === settings.port} onClick={() => patchSettings({ port }).then(() => toast("Saved. Restart HandStage to use the new port.", "success"))}>Save port</button>
            </div>
          </Field>
          <Field label="Cursor update rate" hint="Mouse position messages per second (CPU vs smoothness)">
            <NumberInput value={settings.mousePosHz} min={10} max={240} suffix="Hz" onChange={(v) => patchSettings({ mousePosHz: Math.round(v) })} width={120} />
          </Field>
        </Card>

        <Card title="Startup & window">
          <div className="toggle-list">
            <Toggle label="Launch HandStage when Windows starts" checked={autostart} onChange={async (v) => { try { await api.setAutostart(v); setAutostart(v); } catch (e) { toast(errText(e), "error"); } }} />
            <Toggle label="Start minimized to tray" checked={settings.startMinimized} onChange={(v) => patchSettings({ startMinimized: v })} />
            <Toggle label="Closing the window keeps HandStage running in the tray" hint="Quit from the tray icon menu." checked={settings.closeToTray} onChange={(v) => patchSettings({ closeToTray: v })} />
          </div>
        </Card>

        <Card title="Updates">
          <p className="hint">You have HandStage <b>{diag?.status.version ?? "…"}</b>. Updates come from the official GitHub releases and are signature-checked before they install. Nothing installs without you clicking Update now.</p>
          <Toggle label="Check for updates automatically" hint="Once a day at startup. The check sends only your IP address and HandStage version to GitHub."
            checked={settings.updateCheck === "on"} onChange={(v) => patchSettings({ updateCheck: v ? "on" : "off" })} />
          <div className="row gap wrap">
            <button className="btn" disabled={upd.phase === "checking" || upd.phase === "downloading"} onClick={() => void upd.checkNow()}>
              <RefreshCw size={15} /> {upd.phase === "checking" ? "Checking…" : "Check for updates"}
            </button>
            {upd.phase === "available" && upd.update && <button className="btn primary" onClick={() => void upd.install()}><Download size={15} /> Update to {upd.update.version}</button>}
            <span className="hint">
              {upd.phase === "none" && "You're up to date."}
              {upd.phase === "available" && upd.update && `Version ${upd.update.version} is available.`}
              {upd.phase === "downloading" && "Downloading…"}
              {upd.phase === "error" && `Couldn't check for updates: ${upd.error}`}
              {upd.phase === "idle" && settings.lastUpdateCheck > 0 && `Last automatic check: ${new Date(settings.lastUpdateCheck * 1000).toLocaleString()}`}
            </span>
          </div>
        </Card>

        <Card title="Files & backups">
          <p className="hint">A backup is made automatically every time HandStage starts (last 5 kept). Deleted presets are moved to the backups folder.</p>
          <div className="row gap wrap">
            <button className="btn" onClick={() => api.openDataFolder()}><FolderOpen size={15} /> Open data folder</button>
            <button className="btn" onClick={async () => {
              const dest = await save({ defaultPath: `HandStage-backup.zip`, filters: [{ name: "Zip", extensions: ["zip"] }] });
              if (!dest) return;
              try { const p = await api.createBackup(dest); toast(`Backup saved: ${p}`, "success"); } catch (e) { toast(errText(e), "error"); }
            }}><Archive size={15} /> Back up everything…</button>
            <button className="btn" onClick={async () => {
              const p = await open({ multiple: false, filters: [{ name: "Zip", extensions: ["zip"] }] });
              if (!p) return;
              try { await api.restoreBackup(p as string); await refresh(); toast("Backup restored", "success"); } catch (e) { toast(errText(e), "error"); }
            }}><RotateCcw size={15} /> Restore backup…</button>
            <ConfirmButton className="btn danger" confirmText="Everything resets (a backup is made first). Confirm?" onConfirm={async () => {
              try { await api.factoryReset(); await refresh(); toast("Restored factory defaults. Your old setup is in the backups folder.", "success"); } catch (e) { toast(errText(e), "error"); }
            }}>Reset to defaults</ConfirmButton>
          </div>
        </Card>

        <Card title="Diagnostics" actions={<>
          <button className="btn small" onClick={loadDiag}><RefreshCw size={14} /> Refresh</button>
          <button className="btn small" onClick={() => diag && navigator.clipboard.writeText(JSON.stringify({ ...diag, status: { ...diag.status, dataDir: "<redacted>" } }, null, 2)).then(() => toast("Copied (no personal data included)", "success"))}><Copy size={14} /> Copy report</button>
        </>} className="wide">
          {diag && (
            <div className="diag-grid">
              <span>Input hooks</span><b className={diag.status.hooksActive ? "ok-t" : "bad-t"}>{diag.status.hooksActive ? "Active" : "Inactive"}</b>
              <span>Overlay server</span><b className={diag.status.port ? "ok-t" : "bad-t"}>{diag.status.port ? `127.0.0.1:${diag.status.port}` : "Not running"}</b>
              <span>Connected overlays</span><b>{diag.status.overlayClients}</b>
              <span>Pen / tablet</span><b className={diag.status.penActive ? "ok-t" : "bad-t"}>{diag.status.penActive ? (diag.status.penDevices?.length ? `${diag.status.penDevices.length} device(s) seen` : "Listening (no pen used yet)") : "Unavailable"}</b>
              {diag.status.penDevices?.map((d) => <Fragment key={d}><span className="hint">Pen device</span><b className="mono small">{d}</b></Fragment>)}
              <span>Tracked key identities</span><b>{diag.status.relevantKeyCount} (from your mappings)</b>
              <span>Version</span><b>{diag.status.version}</b>
              <span>Data folder</span><b className="mono">{diag.status.dataDir}</b>
            </div>
          )}
          {diag?.status.hookError && <div className="banner bad small"><AlertTriangle size={14} /> {diag.status.hookError}</div>}
          {problems.length > 0 ? (
            <div className="banner warn small col">
              <b>Rig health: {problems.length} issue(s) in the live view</b>
              {problems.map((p, i) => <span key={i}>• {p}</span>)}
              <button className="btn small mt" onClick={() => { let n = 0; editPreset((p) => { n = repairRig(p); }, { immediate: true }); window.setTimeout(() => toast(n ? `Repaired ${n} broken reference(s)` : "Nothing to repair (missing art must be re-imported)", n ? "success" : "info"), 50); }}>Repair broken references</button>
              <span className="hint">Repair removes references to deleted parts, poses, animations, zones and anchors. Missing art is only reported.</span>
            </div>
          ) : <div className="banner info small">Rig health: no problems found in the live view.</div>}
          <div className="log">
            {diag?.log.slice().reverse().map((l, i) => (
              <div key={i} className={`log-line ${l.level}`}><span className="mono">{new Date(l.time * 1000).toLocaleTimeString()}</span><span className="lvl">{l.level}</span><span>{l.message}</span></div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
