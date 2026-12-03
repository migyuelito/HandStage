//! Application state, persistence and live broadcasting.
//!
//! Files live in `%APPDATA%\com.handstage.app\`:
//!   settings.json        global settings (tracking toggles, hotkeys, privacy, server)
//!   library.json         artwork metadata (the images live in assets/<id>/)
//!   presets/<id>.json    one file per preset (mappings, layout, layers, art sets)
//!   backups/             automatic + manual backups
//!
//! Presets and the library are kept as `serde_json::Value`; the TypeScript side
//! owns the full schema and normalises it. Rust only reads the few fields it
//! needs (mapping triggers, element ids, art set ids) and validates structure.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU16, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use parking_lot::{Mutex, RwLock};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::sync::broadcast;

pub const DEFAULT_PORT: u16 = 47913;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Hotkey {
    pub id: String,
    /// Normalised key names (modifiers as Control/Shift/Alt/Meta).
    pub keys: Vec<String>,
    pub action: String,
    #[serde(default)]
    pub arg: Option<String>,
    #[serde(default = "yes")]
    pub enabled: bool,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub port: u16,
    pub token: String,
    pub active_preset_id: String,
    pub tracking_paused: bool,
    pub keyboard_enabled: bool,
    pub mouse_buttons_enabled: bool,
    pub mouse_move_enabled: bool,
    pub scroll_enabled: bool,
    pub overlay_visible: bool,
    pub animations_enabled: bool,
    /// Privacy mode: key identities never leave the input engine; the overlay
    /// only receives anonymous "a key is pressed" pulses.
    pub privacy_mode: bool,
    /// Stream-safe mode: the control panel blocks rig/preset editing; live controls keep working.
    pub stream_safe: bool,
    /// Track pen / drawing tablet input (Raw Input digitizer).
    pub pen_enabled: bool,
    /// While the pen is near the tablet, ignore mouse button presses and cursor movement
    /// (Windows turns pen taps into clicks and moves the cursor with the pen).
    pub pen_mutes_mouse: bool,
    pub excluded_keys: Vec<String>,
    /// While every key of one of these combos is held, keyboard output is muted.
    pub excluded_combos: Vec<Vec<String>>,
    pub hotkeys: Vec<Hotkey>,
    pub mouse_pos_hz: u32,
    pub start_minimized: bool,
    pub close_to_tray: bool,
    pub ui_theme: String,
    /// Automatic update checks (D-024): "ask" (ask once), "on" (at most daily) or "off".
    pub update_check: String,
    /// Unix seconds of the last automatic update check.
    pub last_update_check: u64,
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            port: DEFAULT_PORT,
            token: new_token(),
            active_preset_id: String::new(),
            tracking_paused: false,
            keyboard_enabled: true,
            mouse_buttons_enabled: true,
            mouse_move_enabled: true,
            scroll_enabled: true,
            overlay_visible: true,
            animations_enabled: true,
            privacy_mode: false,
            stream_safe: false,
            pen_enabled: true,
            pen_mutes_mouse: true,
            excluded_keys: vec![],
            excluded_combos: vec![],
            hotkeys: vec![
                hk(&["Control", "Shift", "F9"], "toggleOverlay", None),
                hk(&["Control", "Shift", "F10"], "pauseTracking", None),
                hk(&["Control", "Shift", "F12"], "emergencyStop", None),
                hk(&["Control", "Shift", "F11"], "nextArtSet", None),
                hk(&["Control", "Shift", "F8"], "nextPreset", None),
            ],
            mouse_pos_hz: 60,
            start_minimized: false,
            close_to_tray: true,
            ui_theme: "dark".into(),
            update_check: "ask".into(),
            last_update_check: 0,
        }
    }
}

fn hk(keys: &[&str], action: &str, arg: Option<&str>) -> Hotkey {
    Hotkey {
        id: new_id(),
        keys: keys.iter().map(|s| s.to_string()).collect(),
        action: action.into(),
        arg: arg.map(|s| s.into()),
        enabled: true,
    }
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()[..12].to_string()
}

pub fn new_token() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

pub fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// Only simple ids are allowed in file names / URLs.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagEntry {
    pub time: u64,
    pub level: String,
    pub message: String,
}

/// Derived from settings + active preset whenever either changes. Read by the
/// input processor on every event, so it is kept small and cheap to query.
#[derive(Default)]
pub struct InputFilter {
    /// Keys referenced by the active preset. Only these identities are ever sent.
    pub relevant: HashSet<String>,
    pub excluded: HashSet<String>,
    pub excluded_combos: Vec<Vec<String>>,
}

/// Snapshot of what is currently held (relevant keys only), so overlays that
/// (re)connect mid-press start in the correct state. Never persisted.
#[derive(Default)]
pub struct HeldState {
    pub keys: HashSet<String>,
    pub buttons: HashSet<String>,
    pub any: usize,
}

pub struct AppState {
    pub data_dir: PathBuf,
    pub settings: RwLock<Settings>,
    pub preset: RwLock<Value>,
    pub library: RwLock<Value>,
    pub filter: RwLock<InputFilter>,
    pub held: Mutex<HeldState>,
    /// Raw Input paths of pen/tablet devices seen this session (for Settings → Diagnostics).
    pub pen_devices: Arc<RwLock<Vec<String>>>,
    /// Set when the overlays were reset; the pen processor then resends the current pen state.
    pub pen_resync: AtomicBool,
    pub tx: broadcast::Sender<Arc<str>>,
    pub port: AtomicU16,
    pub overlay_clients: AtomicUsize,
    pub panel_clients: AtomicUsize,
    pub hotkeys_suspended: AtomicBool,
    pub hook_error: RwLock<Option<String>>,
    pub server_error: RwLock<Option<String>>,
    pub diagnostics: Mutex<VecDeque<DiagEntry>>,
    pub dev_url: RwLock<Option<String>>,
    pub app: std::sync::OnceLock<tauri::AppHandle>,
}

pub type Shared = Arc<AppState>;

impl AppState {
    pub fn load(data_dir: PathBuf) -> Shared {
        let _ = fs::create_dir_all(data_dir.join("presets"));
        let _ = fs::create_dir_all(data_dir.join("assets"));
        let _ = fs::create_dir_all(data_dir.join("backups"));
        let (tx, _) = broadcast::channel(2048);
        let state = Arc::new(AppState {
            data_dir: data_dir.clone(),
            settings: RwLock::new(Settings::default()),
            preset: RwLock::new(Value::Null),
            library: RwLock::new(Value::Null),
            filter: RwLock::new(InputFilter::default()),
            held: Mutex::new(HeldState::default()),
            pen_devices: Arc::new(RwLock::new(Vec::new())),
            pen_resync: AtomicBool::new(false),
            tx,
            port: AtomicU16::new(0),
            overlay_clients: AtomicUsize::new(0),
            panel_clients: AtomicUsize::new(0),
            hotkeys_suspended: AtomicBool::new(false),
            hook_error: RwLock::new(None),
            server_error: RwLock::new(None),
            diagnostics: Mutex::new(VecDeque::new()),
            dev_url: RwLock::new(None),
            app: std::sync::OnceLock::new(),
        });

        state.auto_backup();

        let first_run = !data_dir.join("library.json").exists();
        // Settings
        let settings_path = data_dir.join("settings.json");
        let mut settings = match state.read_json(&settings_path) {
            Some(v) => serde_json::from_value::<Settings>(v).unwrap_or_else(|e| {
                state.diag("error", format!("settings.json was invalid ({e}); defaults restored"));
                Settings::default()
            }),
            None => Settings::default(),
        };
        if settings.token.len() < 16 {
            settings.token = new_token();
        }
        if settings.port == 0 {
            settings.port = DEFAULT_PORT;
        }
        settings.mouse_pos_hz = settings.mouse_pos_hz.clamp(10, 240);

        // Library
        let library = state
            .read_json(&data_dir.join("library.json"))
            .filter(|v| v.is_object())
            .unwrap_or_else(|| json!({ "assets": [], "categories": [], "collections": [] }));
        *state.library.write() = library;

        if first_run {
            crate::sample::install(&state);
        }

        // Active preset
        let mut presets = state.list_presets();
        if presets.is_empty() {
            let p = crate::sample::blank_preset("My First Preset");
            let _ = state.write_preset(&p);
            presets = state.list_presets();
        }
        let active_exists = presets.iter().any(|p| p["id"] == settings.active_preset_id.as_str());
        if !active_exists {
            settings.active_preset_id = presets[0]["id"].as_str().unwrap_or_default().to_string();
        }
        let preset = state.read_preset(&settings.active_preset_id).unwrap_or_else(|| crate::sample::blank_preset("Recovered Preset"));
        *state.preset.write() = preset;
        *state.settings.write() = settings;
        let _ = state.save_settings();
        let _ = state.save_library();
        state.rebuild_filter();
        state
    }

    // ---------- diagnostics ----------
    pub fn diag(&self, level: &str, message: impl Into<String>) {
        let message = message.into();
        eprintln!("[{level}] {message}");
        let mut d = self.diagnostics.lock();
        d.push_back(DiagEntry { time: now_secs(), level: level.into(), message });
        while d.len() > 200 {
            d.pop_front();
        }
    }

    // ---------- json io ----------
    /// Reads JSON. A corrupted file is moved aside (never deleted) and reported.
    pub fn read_json(&self, path: &Path) -> Option<Value> {
        let text = fs::read_to_string(path).ok()?;
        match serde_json::from_str::<Value>(&text) {
            Ok(v) => Some(v),
            Err(e) => {
                let aside = path.with_extension(format!("corrupt-{}.json", now_secs()));
                let _ = fs::rename(path, &aside);
                self.diag(
                    "error",
                    format!("{} was corrupted ({e}). It was moved to {} and defaults were used.", path.display(), aside.display()),
                );
                None
            }
        }
    }

    /// Atomic write: temp file + rename, so a crash never leaves half a file.
    pub fn write_json(&self, path: &Path, value: &Value) -> anyhow::Result<()> {
        let tmp = path.with_extension("tmp");
        fs::write(&tmp, serde_json::to_vec_pretty(value)?)?;
        fs::rename(&tmp, path)?;
        Ok(())
    }

    pub fn save_settings(&self) -> anyhow::Result<()> {
        let v = serde_json::to_value(&*self.settings.read())?;
        self.write_json(&self.data_dir.join("settings.json"), &v)
    }

    pub fn save_library(&self) -> anyhow::Result<()> {
        let v = self.library.read().clone();
        self.write_json(&self.data_dir.join("library.json"), &v)
    }

    // ---------- presets ----------
    pub fn preset_path(&self, id: &str) -> PathBuf {
        self.data_dir.join("presets").join(format!("{id}.json"))
    }

    pub fn list_presets(&self) -> Vec<Value> {
        let mut out = vec![];
        if let Ok(rd) = fs::read_dir(self.data_dir.join("presets")) {
            for e in rd.flatten() {
                let p = e.path();
                if p.extension().and_then(|s| s.to_str()) != Some("json") {
                    continue;
                }
                if let Some(v) = self.read_json(&p) {
                    if let (Some(id), Some(name)) = (v["id"].as_str(), v["name"].as_str()) {
                        if valid_id(id) {
                            out.push(json!({ "id": id, "name": name }));
                        }
                    }
                }
            }
        }
        out.sort_by(|a, b| a["name"].as_str().unwrap_or("").to_lowercase().cmp(&b["name"].as_str().unwrap_or("").to_lowercase()));
        out
    }

    pub fn read_preset(&self, id: &str) -> Option<Value> {
        if !valid_id(id) {
            return None;
        }
        self.read_json(&self.preset_path(id)).filter(|v| v.is_object())
    }

    pub fn write_preset(&self, preset: &Value) -> anyhow::Result<()> {
        let id = preset["id"].as_str().unwrap_or_default();
        if !valid_id(id) {
            anyhow::bail!("Preset has an invalid id");
        }
        if !preset["name"].is_string() {
            anyhow::bail!("Preset needs a name");
        }
        self.write_json(&self.preset_path(id), preset)
    }

    pub fn active_preset_id(&self) -> String {
        self.settings.read().active_preset_id.clone()
    }

    pub fn activate_preset(&self, id: &str) -> anyhow::Result<()> {
        let p = self.read_preset(id).ok_or_else(|| anyhow::anyhow!("Preset not found"))?;
        *self.preset.write() = p;
        self.settings.write().active_preset_id = id.to_string();
        self.save_settings()?;
        self.rebuild_filter();
        self.pen_resync.store(true, Ordering::SeqCst);
        self.broadcast_raw(r#"{"t":"reset"}"#);
        self.broadcast_config();
        Ok(())
    }

    // ---------- live data ----------
    pub fn rebuild_filter(&self) {
        let preset = self.preset.read();
        let settings = self.settings.read();
        let mut relevant = HashSet::new();
        let mut groups: HashMap<&str, Vec<&str>> = HashMap::new();
        if let Some(gs) = preset["groups"].as_array() {
            for g in gs {
                let keys = g["keys"].as_array().map(|a| a.iter().filter_map(|k| k.as_str()).collect()).unwrap_or_default();
                groups.insert(g["id"].as_str().unwrap_or(""), keys);
            }
        }
        // Input Mappings and part bindings (R5: every part can have several,
        // each shaped like a mapping) identify the keys their triggers name.
        let bindings = preset["components"].as_array().into_iter().flatten().flat_map(|c| c["bindings"].as_array().into_iter().flatten());
        for m in preset["mappings"].as_array().into_iter().flatten().chain(bindings) {
            if m["enabled"] == false {
                continue;
            }
            let t = &m["trigger"];
            match t["type"].as_str() {
                Some("key") => {
                    if let Some(k) = t["key"].as_str() {
                        relevant.insert(k.to_string());
                    }
                }
                Some("combo") => {
                    for k in t["keys"].as_array().into_iter().flatten().filter_map(|k| k.as_str()) {
                        relevant.insert(k.to_string());
                    }
                }
                Some("group") => {
                    if let Some(keys) = groups.get(t["groupId"].as_str().unwrap_or("")) {
                        relevant.extend(keys.iter().map(|s| s.to_string()));
                    }
                }
                _ => {}
            }
        }
        // Hand routing rules of the live view need the identities of their
        // zone/key keys too (D-007); nothing else is added.
        for hand in preset["hands"].as_array().into_iter().flatten() {
            for rule in hand["rules"].as_array().into_iter().flatten() {
                if rule["enabled"] == false {
                    continue;
                }
                let w = &rule["when"];
                match w["type"].as_str() {
                    Some("key") => {
                        if let Some(k) = w["key"].as_str() {
                            relevant.insert(k.to_string());
                        }
                    }
                    Some("zone") => {
                        if let Some(keys) = groups.get(w["groupId"].as_str().unwrap_or("")) {
                            relevant.extend(keys.iter().map(|s| s.to_string()));
                        }
                    }
                    _ => {}
                }
            }
        }
        // Presets saved before R5: parts with one `bind` (until the panel re-saves them).
        for c in preset["components"].as_array().into_iter().flatten() {
            if c["bind"]["kind"] == "key" {
                if let Some(k) = c["bind"]["code"].as_str() {
                    relevant.insert(k.to_string());
                }
            }
        }
        let mut f = self.filter.write();
        f.relevant = relevant;
        f.excluded = settings.excluded_keys.iter().cloned().collect();
        f.excluded_combos = settings.excluded_combos.clone();
    }

    pub fn broadcast_raw(&self, s: &str) {
        let _ = self.tx.send(Arc::from(s));
    }

    pub fn config_message(&self) -> String {
        let s = self.settings.read();
        let (sx, sy, sw, sh) = crate::input::screen_rect();
        json!({
            "t": "config",
            "settings": {
                "overlayVisible": s.overlay_visible,
                "animationsEnabled": s.animations_enabled,
                "trackingPaused": s.tracking_paused,
                "keyboardEnabled": s.keyboard_enabled,
                "mouseButtonsEnabled": s.mouse_buttons_enabled,
                "mouseMoveEnabled": s.mouse_move_enabled,
                "scrollEnabled": s.scroll_enabled,
                "privacyMode": s.privacy_mode,
            },
            "screen": { "x": sx, "y": sy, "w": sw, "h": sh },
            "preset": *self.preset.read(),
            "library": *self.library.read(),
        })
        .to_string()
    }

    pub fn held_message(&self) -> String {
        let h = self.held.lock();
        json!({ "t": "held", "keys": h.keys, "buttons": h.buttons, "any": h.any }).to_string()
    }

    pub fn broadcast_config(&self) {
        let msg = self.config_message();
        self.broadcast_raw(&msg);
        if let Some(app) = self.app.get() {
            use tauri::Emitter;
            let _ = app.emit("config-changed", ());
        }
    }

    /// Clears held state everywhere (used on pause / preset switch).
    pub fn reset_inputs(&self) {
        *self.held.lock() = HeldState::default();
        self.pen_resync.store(true, Ordering::SeqCst);
        self.broadcast_raw(r#"{"t":"reset"}"#);
    }

    // ---------- backups ----------
    /// Copies the JSON config into backups/auto-<time>/ on each start; keeps 5.
    fn auto_backup(&self) {
        let src_settings = self.data_dir.join("settings.json");
        if !src_settings.exists() {
            return;
        }
        let dir = self.data_dir.join("backups").join(format!("auto-{}", now_secs()));
        if fs::create_dir_all(dir.join("presets")).is_err() {
            return;
        }
        let _ = fs::copy(&src_settings, dir.join("settings.json"));
        let _ = fs::copy(self.data_dir.join("library.json"), dir.join("library.json"));
        if let Ok(rd) = fs::read_dir(self.data_dir.join("presets")) {
            for e in rd.flatten() {
                let _ = fs::copy(e.path(), dir.join("presets").join(e.file_name()));
            }
        }
        let mut autos: Vec<PathBuf> = fs::read_dir(self.data_dir.join("backups"))
            .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_dir() && p.file_name().unwrap().to_string_lossy().starts_with("auto-")).collect())
            .unwrap_or_default();
        autos.sort();
        while autos.len() > 5 {
            let _ = fs::remove_dir_all(autos.remove(0));
        }
    }

    pub fn status(&self) -> Value {
        let s = self.settings.read();
        json!({
            "hooksActive": crate::input::hooks_active(),
            "hookError": *self.hook_error.read(),
            "serverError": *self.server_error.read(),
            "port": self.port.load(Ordering::Relaxed),
            "configuredPort": s.port,
            "overlayClients": self.overlay_clients.load(Ordering::Relaxed),
            "panelClients": self.panel_clients.load(Ordering::Relaxed),
            "relevantKeyCount": self.filter.read().relevant.len(),
            "penActive": crate::input::pen_active(),
            "penDevices": *self.pen_devices.read(),
            "dataDir": self.data_dir.to_string_lossy(),
            "version": env!("CARGO_PKG_VERSION"),
        })
    }
}
