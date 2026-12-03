// DEVELOPMENT ONLY — never included in production builds (guarded by
// import.meta.env.DEV in main.tsx). Lets the control panel render in an ordinary
// browser for UI work: open http://localhost:1420/?token=<overlay token> while
// HandStage is running. Live data (preset, library, input) comes from the real
// app's WebSocket; edits are kept in memory only.

export function installDevMock() {
  const params = new URLSearchParams(location.search);
  const token = params.get("token") ?? "";
  const port = Number(params.get("port") ?? 47913);
  let config: any = null;
  const ready = params.has("local")
    // ?local: read public/hs-preset.json + hs-library.json instead of the live app
    ? Promise.all([fetch("/hs-preset.json").then((r) => r.json()), fetch("/hs-library.json").then((r) => r.json())]).then(([preset, library]) => { config = { preset, library }; })
    : new Promise<void>((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel&token=${token}`);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === "config") { config = m; resolve(); ws.close(); }
    };
  });
  let settings: any = {
    port, token, activePresetId: "", trackingPaused: false, keyboardEnabled: true, mouseButtonsEnabled: true,
    mouseMoveEnabled: true, scrollEnabled: true, overlayVisible: true, animationsEnabled: true, privacyMode: false,
    excludedKeys: [], excludedCombos: [], mousePosHz: 60, startMinimized: false, closeToTray: true, uiTheme: "dark", updateCheck: "ask", lastUpdateCheck: 0,
    hotkeys: [
      { id: "a", keys: ["Control", "Shift", "F9"], action: "toggleOverlay", enabled: true },
      { id: "b", keys: ["Control", "Shift", "F12"], action: "emergencyStop", enabled: true },
      { id: "c", keys: ["KeyQ"], action: "switchArtSet", arg: null, enabled: true },
    ],
  };
  const status = () => ({ hooksActive: true, hookError: null, serverError: null, port, configuredPort: port, overlayClients: 1, panelClients: 1, relevantKeyCount: 40, dataDir: "(dev mock)", version: "dev" });
  (window as any).__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main", windowLabel: "main" } },
    transformCallback: () => Math.floor(Math.random() * 1e9),
    unregisterCallback: () => {},
    invoke: async (cmd: string, args: any) => {
      await ready;
      switch (cmd) {
        case "get_bootstrap":
          return { settings: { ...settings, activePresetId: config.preset.id }, preset: config.preset, library: config.library, presets: [{ id: config.preset.id, name: config.preset.name }, { id: "x", name: "Another preset" }], port, status: status() };
        case "get_status": return status();
        case "get_diagnostics": return { status: status(), log: [{ time: Date.now() / 1000, level: "info", message: "Dev mock diagnostics" }] };
        case "patch_settings": settings = { ...settings, ...args.patch }; return settings;
        case "list_presets": return [{ id: config.preset.id, name: config.preset.name }];
        case "save_preset": config.preset = args.preset; return null;
        case "get_autostart": return false;
        default: return null;
      }
    },
  };
}
