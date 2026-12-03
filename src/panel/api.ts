// Thin typed wrappers around the Rust commands.
import { invoke } from "@tauri-apps/api/core";
import type { Asset, Library, Preset, Settings } from "../shared/types";

export interface Status {
  hooksActive: boolean;
  hookError: string | null;
  serverError: string | null;
  port: number;
  configuredPort: number;
  overlayClients: number;
  panelClients: number;
  relevantKeyCount: number;
  penActive: boolean;
  penDevices: string[];
  dataDir: string;
  version: string;
}

export interface Bootstrap {
  settings: Settings;
  preset: unknown;
  library: unknown;
  presets: { id: string; name: string }[];
  port: number;
  status: Status;
}

export interface DiagEntry { time: number; level: string; message: string }

export const api = {
  bootstrap: () => invoke<Bootstrap>("get_bootstrap"),
  status: () => invoke<Status>("get_status"),
  diagnostics: () => invoke<{ status: Status; log: DiagEntry[] }>("get_diagnostics"),
  patchSettings: (patch: Partial<Settings>) => invoke<Settings>("patch_settings", { patch }),
  regenerateToken: () => invoke<string>("regenerate_token"),
  setHotkeysSuspended: (suspended: boolean) => invoke<void>("set_hotkeys_suspended", { suspended }),
  action: (action: string, arg?: string | null) => invoke<void>("perform_action", { action, arg: arg ?? null }),
  getAutostart: () => invoke<boolean>("get_autostart"),
  setAutostart: (enabled: boolean) => invoke<void>("set_autostart", { enabled }),
  openDataFolder: (sub?: string) => invoke<void>("open_data_folder", { sub: sub ?? null }),
  listPresets: () => invoke<{ id: string; name: string }[]>("list_presets"),
  getPreset: (id: string) => invoke<unknown>("get_preset", { id }),
  savePreset: (preset: Preset) => invoke<void>("save_preset", { preset }),
  createPreset: (name: string, copyFrom?: string) => invoke<Preset>("create_preset", { name, copyFrom: copyFrom ?? null }),
  deletePreset: (id: string) => invoke<void>("delete_preset", { id }),
  setActivePreset: (id: string) => invoke<void>("set_active_preset", { id }),
  exportPreset: (id: string, dest: string, includeArt: boolean) => invoke<void>("export_preset", { id, dest, includeArt }),
  importPreset: (path: string) => invoke<{ id: string; name: string; assetsAdded: number }>("import_preset", { path }),
  importAssets: (paths: string[], category?: string, collection?: string) =>
    invoke<{ created: Asset[]; errors: string[] }>("import_assets", { paths, category: category ?? null, collection: collection ?? null }),
  importFrames: (paths: string[], name: string, category?: string, collection?: string, fps?: number) =>
    invoke<Asset>("import_frames", { paths, name, category: category ?? null, collection: collection ?? null, fps: fps ?? null }),
  replaceAssetFiles: (id: string, paths: string[]) => invoke<Asset>("replace_asset_files", { id, paths }),
  deleteAssets: (ids: string[]) => invoke<void>("delete_assets", { ids }),
  saveLibrary: (library: Library) => invoke<void>("save_library", { library }),
  backupBeforeUpdate: () => invoke<string>("backup_before_update"),
  createBackup: (dest?: string) => invoke<string>("create_backup", { dest: dest ?? null }),
  restoreBackup: (path: string) => invoke<void>("restore_backup", { path }),
  factoryReset: () => invoke<void>("factory_reset"),
};

export const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : JSON.stringify(e));
