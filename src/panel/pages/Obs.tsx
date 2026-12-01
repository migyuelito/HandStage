import { useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Copy, ExternalLink, RefreshCw, CheckCircle2, CircleDashed, AlertTriangle } from "lucide-react";
import { api } from "../api";
import { Card, ConfirmButton } from "../components/ui";
import { overlayUrl, useStore } from "../store";

export function ObsPage() {
  const { settings, status, port, preset, toast, refresh } = useStore();
  const [shown, setShown] = useState(false);
  if (!settings || !preset) return null;
  const url = overlayUrl(port, settings.token);
  const masked = url.replace(settings.token, "•".repeat(12));
  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast("Copied to clipboard", "success"); } catch { toast("Copy failed — select the text and press Ctrl+C", "error"); }
  };

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>OBS Setup</h1>
          <p className="sub">HandStage serves a transparent overlay page from this PC only. OBS shows it with a Browser Source. No internet needed.</p>
        </div>
      </div>

      <div className="obs-layout">
        <div className="col">
          <Card title="1 · Your overlay URL">
            <div className="url-box">
              <code>{shown ? url : masked}</code>
              <button className="btn small" onClick={() => setShown((s) => !s)}>{shown ? "Hide" : "Show"}</button>
              <button className="btn small primary" onClick={() => copy(url)}><Copy size={14} /> Copy</button>
            </div>
            <p className="hint">The URL contains a private token so other programs on your PC can't read your input. Treat it like a stream key — don't show it on stream.</p>
            <div className="row gap">
              <button className="btn small" onClick={() => openUrl(url + "&debug")}><ExternalLink size={14} /> Test in browser</button>
              <ConfirmButton className="btn small ghost" confirmText="Old URL stops working — confirm" onConfirm={async () => { await api.regenerateToken(); await refresh(); toast("New token created. Update the URL in OBS.", "success"); }}><RefreshCw size={14} /> New token</ConfirmButton>
            </div>
          </Card>

          <Card title="2 · Add it to OBS">
            <ol className="steps">
              <li>In OBS, under <b>Sources</b>, click <b>+</b> → <b>Browser</b>. Name it “HandStage”.</li>
              <li>Paste the URL into <b>URL</b> (untick “Local file”).</li>
              <li>Set <b>Width</b> to <b>{preset.canvas.width}</b> and <b>Height</b> to <b>{preset.canvas.height}</b> (your canvas size).</li>
              <li>Leave <b>Custom CSS</b> as default — the background is already transparent.</li>
              <li>Tick <b>Shutdown source when not visible</b> only if you want it to stop when hidden (it reconnects automatically).</li>
              <li>Click <b>OK</b>. Position and crop it like any other source.</li>
            </ol>
            <button className="btn small" onClick={() => copy(`${preset.canvas.width}x${preset.canvas.height}`)}><Copy size={14} /> Copy size</button>
          </Card>

          <Card title="3 · Check the connection">
            <div className="check-list">
              <Check ok={!!status?.port} label={status?.port ? `Overlay server running on port ${status.port}` : "Overlay server is not running"} />
              <Check ok={!!status?.overlayClients} pending={!status?.overlayClients} label={status?.overlayClients ? `${status.overlayClients} overlay connected (OBS or browser)` : "Waiting for OBS to connect…"} />
              <Check ok={!!status?.hooksActive} label={status?.hooksActive ? "Keyboard and mouse hooks active" : "Input hooks offline — see Settings → Diagnostics"} />
              <Check ok={settings.overlayVisible} label={settings.overlayVisible ? "Overlay visible" : "Overlay is hidden (toggle it on the Dashboard)"} />
            </div>
            {status?.serverError && <div className="banner warn small"><AlertTriangle size={14} /> {status.serverError}</div>}
          </Card>
        </div>

        <div className="col">
          <Card title="Troubleshooting">
            <details open>
              <summary>The source is blank / nothing shows</summary>
              <ul>
                <li>Make sure HandStage is running (check the tray icon) and step 3 shows “overlay connected”.</li>
                <li>Copy the URL again — a new token or port invalidates old URLs.</li>
                <li>Click <b>Test in browser</b>. If it works there but not in OBS, right-click the source → <b>Properties</b> → <b>Refresh cache of current page</b>.</li>
                <li>Check the preset actually has visible components with artwork (Rig Editor).</li>
              </ul>
            </details>
            <details>
              <summary>The background isn't transparent</summary>
              <ul>
                <li>Remove any custom CSS that sets a background, or reset it to OBS's default: <code>body {"{"} background-color: rgba(0, 0, 0, 0); margin: 0px auto; overflow: hidden; {"}"}</code></li>
                <li>Make sure you added a <b>Browser</b> source, not Window Capture.</li>
              </ul>
            </details>
            <details>
              <summary>The art is cropped or tiny</summary>
              <ul>
                <li>Set the Browser Source width/height to the canvas size ({preset.canvas.width}×{preset.canvas.height}). The overlay scales to fit, keeping its aspect ratio.</li>
              </ul>
            </details>
            <details>
              <summary>Keys don't react while a game is focused</summary>
              <ul>
                <li>If the game runs as Administrator, Windows blocks input from reaching non-admin apps. Run HandStage as Administrator too (right-click → Run as administrator).</li>
                <li>Some anti-cheat systems block global input hooks entirely; HandStage can't work around that.</li>
                <li>Only keys used in your mappings are tracked — check Input Mapping.</li>
              </ul>
            </details>
            <details>
              <summary>“Port was busy” warning</summary>
              <ul>
                <li>Another program uses port {settings.port}. HandStage picked the next free port for this session. Choose a different fixed port in Settings → Overlay, restart HandStage, and update the OBS URL.</li>
              </ul>
            </details>
            <details>
              <summary>The overlay disconnects</summary>
              <ul>
                <li>It reconnects automatically within a few seconds, so no OBS refresh is needed. If it keeps dropping, check Settings → Diagnostics.</li>
              </ul>
            </details>
          </Card>
        </div>
      </div>
    </div>
  );
}

function Check({ ok, pending, label }: { ok: boolean; pending?: boolean; label: string }) {
  return (
    <div className={`check ${ok ? "ok" : pending ? "pending" : "bad"}`}>
      {ok ? <CheckCircle2 size={17} /> : pending ? <CircleDashed size={17} /> : <AlertTriangle size={17} />}
      <span>{label}</span>
    </div>
  );
}
