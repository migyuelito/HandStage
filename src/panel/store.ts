// Control panel state. The Rust backend is the source of truth: every edit is
// sent to it (debounced for presets) and it re-broadcasts to OBS instantly.
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api, errText, type Status } from "./api";
import { normalizeLibrary, normalizePreset } from "../shared/schema";
import type { Asset, InputEvent, Library, Preset, ScreenRect, Settings } from "../shared/types";
import { Connection, toInput, type ConnState } from "../shared/connection";
import { assetUrl } from "../shared/renderer";

export type Page =
  | "dashboard" | "preview" | "library" | "states" | "hands" | "anim" | "mapping" | "animation" | "layout"
  | "presets" | "hotkeys" | "obs" | "settings";

export interface Toast { id: number; kind: "info" | "error" | "success"; text: string }

interface State {
  ready: boolean;
  page: Page;
  settings: Settings | null;
  preset: Preset | null;
  library: Library;
  presets: { id: string; name: string }[];
  status: Status | null;
  port: number;
  conn: ConnState;
  screen: ScreenRect;
  toasts: Toast[];
  /** Mapping the Input Mapping page should open with (set by other pages). */
  focusMapping: string | null;
  setPage: (p: Page) => void;
  toast: (text: string, kind?: Toast["kind"]) => void;
  dismiss: (id: number) => void;
  refresh: () => Promise<void>;
  patchSettings: (patch: Partial<Settings>) => Promise<void>;
  /** Mutates a copy of the active preset, updates UI immediately, saves debounced. */
  editPreset: (fn: (p: Preset) => void, opts?: { immediate?: boolean }) => void;
  /** Saves any debounced preset edit right now. */
  flushSave: () => Promise<void>;
  /** Makes another view of the active preset live (panel, OBS, everywhere). */
  switchView: (viewId: string) => Promise<void>;
  /** Replaces the active preset (undo/redo, advanced editor). */
  setPreset: (p: Preset) => void;
  saveLibrary: (lib: Library) => Promise<void>;
  action: (action: string, arg?: string | null) => Promise<void>;
}

let saveTimer: number | undefined;
let lastSafeToast = 0;
/** Stream-safe mode blocks rig/preset edits from the panel (live controls go through Rust actions and keep working). */
function blockedByStreamSafe(): boolean {
  if (!useStore.getState().settings?.streamSafe) return false;
  if (Date.now() - lastSafeToast > 3000) {
    lastSafeToast = Date.now();
    useStore.getState().toast("Stream-safe mode is on: editing is locked. Turn it off in the top bar to edit.", "info");
  }
  return true;
}
// Local edits newer than the last completed save must not be overwritten by
// a refresh that carries an older copy of the preset.
let localVersion = 0;
let savedVersion = 0;
const hasUnsaved = () => localVersion !== savedVersion;
let toastId = 1;

// ---- live input bus (panel WebSocket → preview renderers) ----
type InputListener = (ev: InputEvent) => void;
const inputListeners = new Set<InputListener>();
export function onLiveInput(fn: InputListener) {
  inputListeners.add(fn);
  return () => {
    inputListeners.delete(fn);
  };
}
export function emitLocalInput(ev: InputEvent) {
  inputListeners.forEach((l) => l(ev));
}

export const useStore = create<State>((set, get) => ({
  ready: false,
  page: "dashboard",
  settings: null,
  preset: null,
  library: { assets: [], categories: [], collections: [] },
  presets: [],
  status: null,
  port: 0,
  conn: "connecting",
  screen: { x: 0, y: 0, w: 1920, h: 1080 },
  toasts: [],
  focusMapping: null,

  setPage: (page) => set({ page }),

  toast: (text, kind = "info") => {
    const id = toastId++;
    set({ toasts: [...get().toasts, { id, kind, text }] });
    window.setTimeout(() => get().dismiss(id), kind === "error" ? 7000 : 3500);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),

  refresh: async () => {
    try {
      const b = await api.bootstrap();
      const library = normalizeLibrary(b.library);
      set({
        ready: true,
        settings: b.settings,
        library,
        presets: b.presets,
        status: b.status,
        port: b.port || get().port,
        ...(hasUnsaved() ? {} : { preset: normalizePreset(b.preset) }),
      });
      measureMissingDimensions(library, b.port || get().port);
    } catch (e) {
      get().toast(`Could not load configuration: ${errText(e)}`, "error");
    }
  },

  patchSettings: async (patch) => {
    const prev = get().settings;
    if (prev) set({ settings: { ...prev, ...patch } });
    try {
      const s = await api.patchSettings(patch);
      set({ settings: s });
    } catch (e) {
      set({ settings: prev });
      get().toast(errText(e), "error");
    }
  },

  editPreset: (fn, opts) => {
    const cur = get().preset;
    if (!cur || blockedByStreamSafe()) return;
    const next = structuredClone(cur);
    fn(next);
    set({ preset: next });
    localVersion++;
    clearTimeout(saveTimer);
    const doSave = async () => {
      const p = get().preset;
      const v = localVersion;
      if (!p) return;
      try {
        await api.savePreset(p);
        if (p.name !== cur.name) set({ presets: await api.listPresets() });
      } catch (e) {
        get().toast(`Save failed: ${errText(e)}`, "error");
      } finally {
        savedVersion = Math.max(savedVersion, v);
      }
    };
    if (opts?.immediate) doSave();
    else saveTimer = window.setTimeout(doSave, 180);
  },

  flushSave: async () => {
    const p = get().preset;
    if (!p || !hasUnsaved()) return;
    clearTimeout(saveTimer);
    const v = localVersion;
    try {
      await api.savePreset(p);
    } catch (e) {
      get().toast(`Save failed: ${errText(e)}`, "error");
    } finally {
      savedVersion = Math.max(savedVersion, v);
    }
  },

  switchView: async (viewId) => {
    // Save pending edits first so the Rust-side swap starts from the latest rig.
    await get().flushSave();
    await get().action("switchView", viewId);
  },

  setPreset: (p) => {
    if (blockedByStreamSafe()) return;
    set({ preset: p });
    const v = ++localVersion;
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      try {
        await api.savePreset(p);
      } catch (e) {
        get().toast(`Save failed: ${errText(e)}`, "error");
      } finally {
        savedVersion = Math.max(savedVersion, v);
      }
    }, 120);
  },

  saveLibrary: async (lib) => {
    set({ library: lib });
    try {
      await api.saveLibrary(lib);
    } catch (e) {
      get().toast(`Could not save library: ${errText(e)}`, "error");
    }
  },

  action: async (action, arg) => {
    try {
      await api.action(action, arg);
    } catch (e) {
      get().toast(errText(e), "error");
    }
  },
}));

/** Asset width/height are measured in the browser after import/replace. */
const measuring = new Set<string>();
function measureMissingDimensions(lib: Library, port: number) {
  const todo = lib.assets.filter((a) => (!a.width || !a.height) && a.files.length && !measuring.has(a.id + a.files[0]));
  if (!todo.length || !port) return;
  const base = `http://127.0.0.1:${port}`;
  Promise.all(
    todo.map(
      (a) =>
        new Promise<Asset | null>((resolve) => {
          measuring.add(a.id + a.files[0]);
          const img = new Image();
          img.onload = () => resolve({ ...a, width: img.naturalWidth || 100, height: img.naturalHeight || 100 });
          img.onerror = () => resolve(null);
          img.src = assetUrl(base, a);
        }),
    ),
  ).then((results) => {
    const done = results.filter(Boolean) as Asset[];
    if (!done.length) return;
    const cur = useStore.getState().library;
    const lib2 = { ...cur, assets: cur.assets.map((a) => done.find((d) => d.id === a.id) ?? a) };
    useStore.getState().saveLibrary(lib2);
  });
}

// ---- startup wiring ----
let started = false;
export async function startPanel() {
  if (started) return;
  started = true;
  const st = useStore.getState();
  await st.refresh();
  // Rust tells us whenever config changes (hotkeys, tray, other edits).
  listen("config-changed", () => {
    clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => useStore.getState().refresh(), 60);
  });
  listen("status-changed", async () => useStore.setState({ status: await api.status() }));
  window.setInterval(async () => {
    try {
      useStore.setState({ status: await api.status() });
    } catch { /* ignore */ }
  }, 3000);

  // Live input stream, same channel OBS uses.
  const connect = () => {
    const { port, settings } = useStore.getState();
    if (!port || !settings) {
      window.setTimeout(connect, 500);
      return;
    }
    const conn = new Connection(`ws://127.0.0.1:${port}/ws?role=panel&token=${encodeURIComponent(settings.token)}`, {
      onState: (s) => useStore.setState({ conn: s }),
      onMessage: (m) => {
        if (m.t === "config") useStore.setState({ screen: m.screen });
        const ev = toInput(m);
        if (ev) emitLocalInput(ev);
      },
    });
    conn.start();
  };
  connect();
}
let refreshTimer: number | undefined;

export function overlayUrl(port: number, token: string) {
  return `http://127.0.0.1:${port}/overlay?token=${token}`;
}

export const artBase = (port: number) => `http://127.0.0.1:${port}`;
