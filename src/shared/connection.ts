// WebSocket client used by both the OBS overlay and the control panel.
// Reconnects automatically with backoff and detects silent dead connections.

import type { InputEvent, ServerMessage } from "./types";

export type ConnState = "connecting" | "open" | "closed" | "unauthorized";

export interface ConnectionHandlers {
  onMessage: (m: ServerMessage) => void;
  onState?: (s: ConnState) => void;
}

export class Connection {
  private ws: WebSocket | null = null;
  private retry = 0;
  private timer: number | undefined;
  private ping: number | undefined;
  private lastSeen = 0;
  private stopped = false;
  constructor(private url: string, private h: ConnectionHandlers) {}

  start() {
    this.stopped = false;
    this.open();
  }

  private open() {
    if (this.stopped) return;
    this.h.onState?.("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.schedule();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      this.lastSeen = Date.now();
      this.h.onState?.("open");
      clearInterval(this.ping);
      this.ping = window.setInterval(() => {
        if (Date.now() - this.lastSeen > 15000) {
          ws.close(); // silent connection: force reconnect
          return;
        }
        if (ws.readyState === WebSocket.OPEN) ws.send("ping");
      }, 5000);
    };
    ws.onmessage = (e) => {
      this.lastSeen = Date.now();
      try {
        this.h.onMessage(JSON.parse(e.data));
      } catch {
        /* ignore malformed */
      }
    };
    ws.onclose = (e) => {
      clearInterval(this.ping);
      if (this.ws !== ws) return;
      this.ws = null;
      this.h.onState?.(e.code === 1008 ? "unauthorized" : "closed");
      this.schedule();
    };
    ws.onerror = () => {
      /* onclose follows */
    };
  }

  private schedule() {
    if (this.stopped) return;
    clearTimeout(this.timer);
    const delay = Math.min(5000, 300 * 2 ** this.retry++);
    this.timer = window.setTimeout(() => this.open(), delay);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.ws?.close();
    this.ws = null;
  }
}

/** Converts a server message into a renderer input event (or null). */
export function toInput(m: ServerMessage): InputEvent | null {
  switch (m.t) {
    case "k": return { type: "key", code: m.c, down: m.d === 1 };
    case "a": return { type: "any", down: m.d === 1, count: m.n };
    case "m": return { type: "mouse", button: m.b, down: m.d === 1 };
    case "w": return { type: "wheel", dir: m.dir };
    case "p": return { type: "pos", x: m.x, y: m.y };
    case "trigger": return { type: "trigger", id: m.id };
    case "hand": return { type: "hand", hand: m.hand, anchor: m.anchor };
    case "held": return { type: "held", keys: m.keys, buttons: m.buttons, any: m.any };
    case "reset": return { type: "reset" };
    case "x":
      if (m.dev !== "pen" || !m.s) return null; // unknown devices are ignored (newer server, older overlay)
      return { type: "pen", near: m.s.r === 1, contact: m.s.c === 1, pressure: m.s.p ?? 0, x: m.s.x, y: m.s.y, tiltX: m.s.tx ?? 0, tiltY: m.s.ty ?? 0, buttons: m.s.b ?? [] };
    default: return null;
  }
}
