// In-app updates (D-024): checks GitHub Releases through the Tauri updater,
// which verifies the installer's signature before anything runs. Nothing
// installs by itself; automatic checks only happen if the user said yes.
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { create } from "zustand";
import { api, errText } from "./api";
import { useStore } from "./store";

const DAY_S = 24 * 60 * 60;

type Phase = "idle" | "checking" | "none" | "available" | "downloading" | "error";

interface UpdateState {
  phase: Phase;
  update: Update | null;
  /** 0..1 while downloading (null when the size is unknown). */
  progress: number | null;
  error: string;
  /** "Later" hides the banner until the next start or manual check. */
  dismissed: boolean;
  checkNow: () => Promise<void>;
  install: () => Promise<void>;
  dismiss: () => void;
}

export const useUpdates = create<UpdateState>((set, get) => ({
  phase: "idle",
  update: null,
  progress: null,
  error: "",
  dismissed: false,
  checkNow: async () => {
    if (get().phase === "checking" || get().phase === "downloading") return;
    set({ phase: "checking", error: "", dismissed: false });
    try {
      const update = await check();
      set({ update, phase: update ? "available" : "none" });
    } catch (e) {
      set({ phase: "error", error: errText(e) });
    }
  },
  install: async () => {
    const { update } = get();
    if (!update) return;
    set({ phase: "downloading", progress: 0, error: "" });
    try {
      await api.backupBeforeUpdate();
      let total = 0, done = 0;
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") total = ev.data.contentLength ?? 0;
        else if (ev.event === "Progress") { done += ev.data.chunkLength; set({ progress: total ? done / total : null }); }
      });
      // Windows: the installer closes HandStage itself and starts the new version.
      await relaunch();
    } catch (e) {
      set({ phase: "error", error: errText(e) });
    }
  },
  dismiss: () => set({ dismissed: true }),
}));

/** Startup: check at most once a day, only when automatic checks are on. */
export function autoCheckForUpdates() {
  const { settings, patchSettings } = useStore.getState();
  if (!settings || settings.updateCheck !== "on") return;
  const now = Math.floor(Date.now() / 1000);
  if (now - settings.lastUpdateCheck < DAY_S) return;
  void patchSettings({ lastUpdateCheck: now });
  void useUpdates.getState().checkNow();
}
