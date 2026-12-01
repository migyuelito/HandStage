// OBS Browser Source entry point. Renders ONLY the tracker — no UI.
import { Connection, toInput } from "../shared/connection";
import { injectRendererCss, Renderer } from "../shared/renderer";
import { normalizeLibrary, normalizePreset } from "../shared/schema";

injectRendererCss();
const params = new URLSearchParams(location.search);
const token = params.get("token") ?? "";
// In development the page is served by Vite and told where the app server is.
const server = params.get("server") ?? location.host;
const artBase = params.get("server") ? `http://${server}` : "";
const debug = params.has("debug");

const root = document.getElementById("root")!;
const status = document.getElementById("status")!;
const renderer = new Renderer(root, { artBase });
if (debug) (window as any).__hs = renderer; // ?debug only: lets tests inspect the live renderer

function show(msg: string | null) {
  status.textContent = msg ?? "";
  status.style.display = msg && (debug || !token || msg.includes("token")) ? "block" : "none";
}

if (!token) show("HandStage: this overlay URL is missing its token. Copy the full URL from the OBS Setup page.");

const conn = new Connection(`ws://${server}/ws?role=overlay&token=${encodeURIComponent(token)}`, {
  onState: (s) => {
    // Lost the app: drop every held state so nothing stays "pressed" on stream.
    // The server resends the held keys when the connection comes back.
    if (s === "closed" || s === "unauthorized") renderer.input({ type: "reset" });
    if (s === "open") show(debug ? "connected" : null);
    else if (s === "unauthorized") show("HandStage: invalid overlay token. Copy the URL again from the OBS Setup page.");
    else show(debug ? `HandStage: ${s}…` : null);
  },
  onMessage: (m) => {
    if (m.t === "config") {
      renderer.setConfig(normalizePreset(m.preset), normalizeLibrary(m.library), m.settings, m.screen);
      return;
    }
    const ev = toInput(m);
    if (ev) renderer.input(ev);
  },
});
if (token) conn.start();
