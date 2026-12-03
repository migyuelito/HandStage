//! Commands invoked by the control panel (React) through Tauri IPC.

use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;

use serde_json::{json, Value};
use tauri::State;
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;

use crate::state::{new_id, now_secs, valid_id, Settings, Shared};

type CmdResult<T> = Result<T, String>;

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

const IMAGE_EXTS: &[&str] = &["png", "webp", "gif", "svg", "jpg", "jpeg", "apng"];

// ---------------------------------------------------------------- bootstrap

#[tauri::command]
pub fn get_bootstrap(state: State<Shared>) -> Value {
    json!({
        "settings": *state.settings.read(),
        "preset": *state.preset.read(),
        "library": *state.library.read(),
        "presets": state.list_presets(),
        "port": state.port.load(Ordering::SeqCst),
        "status": state.status(),
    })
}

#[tauri::command]
pub fn get_status(state: State<Shared>) -> Value {
    state.status()
}

#[tauri::command]
pub fn get_diagnostics(state: State<Shared>) -> Value {
    json!({ "status": state.status(), "log": state.diagnostics.lock().iter().cloned().collect::<Vec<_>>() })
}

// ---------------------------------------------------------------- settings

#[tauri::command]
pub fn patch_settings(state: State<Shared>, patch: Value) -> CmdResult<Value> {
    let mut current = serde_json::to_value(&*state.settings.read()).map_err(err)?;
    let Some(obj) = patch.as_object() else { return Err("Invalid settings".into()) };
    for (k, v) in obj {
        if k == "token" {
            continue; // only regenerate_token may change it
        }
        current[k] = v.clone();
    }
    let mut next: Settings = serde_json::from_value(current).map_err(|e| format!("Invalid settings: {e}"))?;
    next.mouse_pos_hz = next.mouse_pos_hz.clamp(10, 240);
    if next.port < 1024 {
        return Err("Port must be between 1024 and 65535".into());
    }
    let pausing = next.tracking_paused && !state.settings.read().tracking_paused;
    let privacy_toggled = next.privacy_mode != state.settings.read().privacy_mode;
    *state.settings.write() = next;
    state.save_settings().map_err(err)?;
    state.rebuild_filter();
    if pausing || privacy_toggled {
        state.reset_inputs();
    }
    state.broadcast_config();
    Ok(serde_json::to_value(&*state.settings.read()).unwrap())
}

#[tauri::command]
pub fn regenerate_token(state: State<Shared>) -> CmdResult<String> {
    let t = crate::state::new_token();
    state.settings.write().token = t.clone();
    state.save_settings().map_err(err)?;
    Ok(t)
}

#[tauri::command]
pub fn set_hotkeys_suspended(state: State<Shared>, suspended: bool) {
    state.hotkeys_suspended.store(suspended, Ordering::SeqCst);
}

#[tauri::command]
pub fn perform_action(state: State<Shared>, action: String, arg: Option<String>) -> CmdResult<()> {
    crate::actions::perform(&state, &action, arg.as_deref()).map_err(err)
}

#[tauri::command]
pub fn get_autostart(app: tauri::AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
pub fn set_autostart(app: tauri::AppHandle, enabled: bool) -> CmdResult<()> {
    let m = app.autolaunch();
    if enabled { m.enable() } else { m.disable() }.map_err(err)
}

#[tauri::command]
pub fn open_data_folder(app: tauri::AppHandle, state: State<Shared>, sub: Option<String>) -> CmdResult<()> {
    let mut p = state.data_dir.clone();
    if let Some(s) = sub.filter(|s| valid_id(s)) {
        p = p.join(s);
    }
    app.opener().open_path(p.to_string_lossy(), None::<&str>).map_err(err)
}

// ---------------------------------------------------------------- presets

#[tauri::command]
pub fn list_presets(state: State<Shared>) -> Value {
    Value::Array(state.list_presets())
}

#[tauri::command]
pub fn get_preset(state: State<Shared>, id: String) -> CmdResult<Value> {
    state.read_preset(&id).ok_or_else(|| "Preset not found".into())
}

#[tauri::command]
pub fn save_preset(state: State<Shared>, preset: Value) -> CmdResult<()> {
    validate_preset(&preset)?;
    state.write_preset(&preset).map_err(err)?;
    if preset["id"] == state.active_preset_id().as_str() {
        *state.preset.write() = preset;
        state.rebuild_filter();
        state.broadcast_config();
    }
    Ok(())
}

fn validate_preset(p: &Value) -> CmdResult<()> {
    if !p.is_object() {
        return Err("Preset must be an object".into());
    }
    if !valid_id(p["id"].as_str().unwrap_or("")) {
        return Err("Preset id is invalid".into());
    }
    if p["name"].as_str().map(|s| s.trim().is_empty()).unwrap_or(true) {
        return Err("Preset name is required".into());
    }
    for key in ["mappings", "groups", "artSets"] {
        if !p[key].is_array() {
            return Err(format!("Preset field '{key}' must be a list"));
        }
    }
    // v2 rigs use "components"; v1 presets ("elements") are migrated by the UI on load.
    if !p["components"].is_array() && !p["elements"].is_array() {
        return Err("Preset needs a 'components' list".into());
    }
    Ok(())
}

#[tauri::command]
pub fn create_preset(state: State<Shared>, name: String, copy_from: Option<String>) -> CmdResult<Value> {
    create_preset_impl(&state, name, copy_from)
}

pub fn create_preset_impl(state: &Shared, name: String, copy_from: Option<String>) -> CmdResult<Value> {
    let mut p = match copy_from {
        Some(id) => state.read_preset(&id).ok_or("Preset to copy not found")?,
        None => crate::sample::blank_preset(&name),
    };
    p["id"] = json!(new_id());
    p["name"] = json!(name.trim());
    state.write_preset(&p).map_err(err)?;
    Ok(p)
}

#[tauri::command]
pub fn delete_preset(state: State<Shared>, id: String) -> CmdResult<()> {
    delete_preset_impl(&state, id)
}

pub fn delete_preset_impl(state: &Shared, id: String) -> CmdResult<()> {
    let presets = state.list_presets();
    if presets.len() <= 1 {
        return Err("You need at least one preset".into());
    }
    if !valid_id(&id) {
        return Err("Invalid preset".into());
    }
    let path = state.preset_path(&id);
    // Move to backups instead of hard-deleting.
    let trash = state.data_dir.join("backups").join(format!("deleted-preset-{id}-{}.json", now_secs()));
    fs::rename(&path, &trash).map_err(err)?;
    if state.active_preset_id() == id {
        let next = state.list_presets()[0]["id"].as_str().unwrap_or_default().to_string();
        state.activate_preset(&next).map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
pub fn set_active_preset(state: State<Shared>, id: String) -> CmdResult<()> {
    state.activate_preset(&id).map_err(err)
}

/// Collects every asset id referenced anywhere inside a preset.
fn referenced_assets(preset: &Value, library: &Value) -> HashSet<String> {
    let ids: HashSet<String> = library["assets"].as_array().into_iter().flatten().filter_map(|a| a["id"].as_str().map(String::from)).collect();
    let mut found = HashSet::new();
    fn walk(v: &Value, ids: &HashSet<String>, found: &mut HashSet<String>) {
        match v {
            Value::String(s) if ids.contains(s) => {
                found.insert(s.clone());
            }
            Value::Array(a) => a.iter().for_each(|x| walk(x, ids, found)),
            Value::Object(o) => o.iter().for_each(|(k, x)| {
                if ids.contains(k) {
                    found.insert(k.clone()); // art-set swap tables use asset ids as keys
                }
                walk(x, ids, found)
            }),
            _ => {}
        }
    }
    walk(preset, &ids, &mut found);
    found
}

#[tauri::command]
pub fn export_preset(state: State<Shared>, id: String, dest: String, include_art: bool) -> CmdResult<()> {
    export_preset_impl(&state, id, dest, include_art)
}

pub fn export_preset_impl(state: &Shared, id: String, dest: String, include_art: bool) -> CmdResult<()> {
    let preset = state.read_preset(&id).ok_or("Preset not found")?;
    let library = state.library.read().clone();
    let file = fs::File::create(&dest).map_err(err)?;
    let mut zip = zip::ZipWriter::new(file);
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    zip.start_file("manifest.json", opts).map_err(err)?;
    zip.write_all(json!({ "format": "handstage-preset", "version": 1, "app": env!("CARGO_PKG_VERSION"), "includesArt": include_art }).to_string().as_bytes()).map_err(err)?;
    zip.start_file("preset.json", opts).map_err(err)?;
    zip.write_all(serde_json::to_string_pretty(&preset).map_err(err)?.as_bytes()).map_err(err)?;
    if include_art {
        let refs = referenced_assets(&preset, &library);
        let assets: Vec<Value> = library["assets"].as_array().into_iter().flatten().filter(|a| refs.contains(a["id"].as_str().unwrap_or(""))).cloned().collect();
        zip.start_file("assets.json", opts).map_err(err)?;
        zip.write_all(serde_json::to_string_pretty(&assets).map_err(err)?.as_bytes()).map_err(err)?;
        for a in &assets {
            let aid = a["id"].as_str().unwrap_or_default();
            for f in a["files"].as_array().into_iter().flatten().filter_map(|f| f.as_str()) {
                let src = state.data_dir.join("assets").join(aid).join(f);
                if let Ok(bytes) = fs::read(&src) {
                    zip.start_file(format!("art/{aid}/{f}"), opts).map_err(err)?;
                    zip.write_all(&bytes).map_err(err)?;
                }
            }
        }
    }
    zip.finish().map_err(err)?;
    Ok(())
}

#[tauri::command]
pub fn import_preset(state: State<Shared>, path: String) -> CmdResult<Value> {
    import_preset_impl(&state, path)
}

pub fn import_preset_impl(state: &Shared, path: String) -> CmdResult<Value> {
    let p = PathBuf::from(&path);
    let (mut preset, assets, mut archive) = if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("json")).unwrap_or(false) {
        let v: Value = serde_json::from_str(&fs::read_to_string(&p).map_err(err)?).map_err(|e| format!("Not a valid preset file: {e}"))?;
        (v, vec![], None)
    } else {
        let file = fs::File::open(&p).map_err(err)?;
        let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("Not a valid preset package: {e}"))?;
        let preset: Value = read_zip_json(&mut zip, "preset.json")?.ok_or("Package has no preset.json")?;
        let assets: Vec<Value> = read_zip_json(&mut zip, "assets.json")?.and_then(|v: Value| v.as_array().cloned()).unwrap_or_default();
        (preset, assets, Some(zip))
    };
    // Accept presets missing optional arrays, but require the core shape.
    for key in ["mappings", "groups", "artSets"] {
        if !preset[key].is_array() {
            preset[key] = json!([]);
        }
    }
    if !preset["components"].is_array() && !preset["elements"].is_array() {
        preset["components"] = json!([]);
    }
    if preset["name"].as_str().map(|s| s.is_empty()).unwrap_or(true) {
        preset["name"] = json!("Imported preset");
    }
    let id = preset["id"].as_str().unwrap_or("").to_string();
    if !valid_id(&id) || state.preset_path(&id).exists() {
        preset["id"] = json!(new_id());
        if valid_id(&id) {
            preset["name"] = json!(format!("{} (imported)", preset["name"].as_str().unwrap_or("Preset")));
        }
    }
    validate_preset(&preset)?;

    let mut added = 0;
    if let Some(zip) = archive.as_mut() {
        let mut lib = state.library.write();
        let existing: HashSet<String> = lib["assets"].as_array().into_iter().flatten().filter_map(|a| a["id"].as_str().map(String::from)).collect();
        for a in assets {
            let aid = a["id"].as_str().unwrap_or("").to_string();
            if !valid_id(&aid) || existing.contains(&aid) {
                continue;
            }
            let dir = state.data_dir.join("assets").join(&aid);
            fs::create_dir_all(&dir).map_err(err)?;
            for f in a["files"].as_array().into_iter().flatten().filter_map(|f| f.as_str()) {
                if f.contains('/') || f.contains('\\') || f.contains("..") {
                    continue;
                }
                if let Ok(mut entry) = zip.by_name(&format!("art/{aid}/{f}")) {
                    let mut buf = vec![];
                    entry.read_to_end(&mut buf).map_err(err)?;
                    fs::write(dir.join(f), buf).map_err(err)?;
                }
            }
            if let Some(arr) = lib["assets"].as_array_mut() {
                arr.push(a);
                added += 1;
            }
        }
    }
    if added > 0 {
        state.save_library().map_err(err)?;
    }
    state.write_preset(&preset).map_err(err)?;
    state.broadcast_config();
    Ok(json!({ "id": preset["id"], "name": preset["name"], "assetsAdded": added }))
}

fn read_zip_json<R: Read + std::io::Seek>(zip: &mut zip::ZipArchive<R>, name: &str) -> CmdResult<Option<Value>> {
    match zip.by_name(name) {
        Ok(mut f) => {
            let mut s = String::new();
            f.read_to_string(&mut s).map_err(err)?;
            Ok(Some(serde_json::from_str(&s).map_err(|e| format!("{name} is invalid: {e}"))?))
        }
        Err(_) => Ok(None),
    }
}

// ---------------------------------------------------------------- art library

fn sniff_image(bytes: &[u8], ext: &str) -> bool {
    match ext {
        "png" | "apng" => bytes.starts_with(b"\x89PNG\r\n\x1a\n"),
        "gif" => bytes.starts_with(b"GIF8"),
        "webp" => bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP",
        "jpg" | "jpeg" => bytes.starts_with(&[0xFF, 0xD8]),
        "svg" => {
            let head = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]).to_lowercase();
            head.contains("<svg")
        }
        _ => false,
    }
}

fn read_image(path: &Path) -> CmdResult<(Vec<u8>, String)> {
    let ext = path.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase()).unwrap_or_default();
    if !IMAGE_EXTS.contains(&ext.as_str()) {
        return Err(format!("{}: unsupported format. Use PNG, WebP, GIF, SVG or JPG.", file_label(path)));
    }
    let bytes = fs::read(path).map_err(|e| format!("{}: {e}", file_label(path)))?;
    if bytes.len() > 64 * 1024 * 1024 {
        return Err(format!("{}: file is larger than 64 MB", file_label(path)));
    }
    if !sniff_image(&bytes, &ext) {
        return Err(format!("{}: the file content is not a valid {} image", file_label(path), ext.to_uppercase()));
    }
    Ok((bytes, ext))
}

fn file_label(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| p.display().to_string())
}

fn stem(p: &Path) -> String {
    p.file_stem().map(|n| n.to_string_lossy().replace(['_', '-'], " ")).unwrap_or_else(|| "Untitled".into())
}

fn asset_record(id: &str, name: &str, category: &str, collection: &str, kind: &str, files: Vec<String>) -> Value {
    json!({
        "id": id, "name": name, "category": category, "collection": collection, "kind": kind, "files": files,
        "width": 0, "height": 0, "fps": 12, "loop": true, "cols": 1, "rows": 1, "frameCount": 1, "createdAt": now_secs(),
    })
}

/// Imports each file as its own asset. Returns created assets and per-file errors.
#[tauri::command]
pub fn import_assets(state: State<Shared>, paths: Vec<String>, category: Option<String>, collection: Option<String>) -> Value {
    import_assets_impl(&state, paths, category, collection)
}

pub fn import_assets_impl(state: &Shared, paths: Vec<String>, category: Option<String>, collection: Option<String>) -> Value {
    let mut created = vec![];
    let mut errors = vec![];
    for p in paths {
        let path = PathBuf::from(&p);
        match read_image(&path) {
            Ok((bytes, ext)) => {
                let id = new_id();
                let dir = state.data_dir.join("assets").join(&id);
                let file = format!("image.{ext}");
                if let Err(e) = fs::create_dir_all(&dir).and_then(|_| fs::write(dir.join(&file), &bytes)) {
                    errors.push(format!("{}: {e}", file_label(&path)));
                    continue;
                }
                created.push(asset_record(&id, &stem(&path), category.as_deref().unwrap_or(""), collection.as_deref().unwrap_or(""), "image", vec![file]));
            }
            Err(e) => errors.push(e),
        }
    }
    if !created.is_empty() {
        if let Some(arr) = state.library.write()["assets"].as_array_mut() {
            arr.extend(created.iter().cloned());
        }
        if let Err(e) = state.save_library() {
            errors.push(e.to_string());
        }
        state.broadcast_config();
    }
    json!({ "created": created, "errors": errors })
}

fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    // Sort "frame2" before "frame10".
    let key = |s: &str| {
        let digits: String = s.chars().rev().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit()).collect::<String>().chars().rev().collect();
        (s.trim_end_matches(|c: char| !c.is_ascii_digit()).trim_end_matches(|c: char| c.is_ascii_digit()).to_lowercase(), digits.parse::<u64>().unwrap_or(0), s.to_lowercase())
    };
    key(a).cmp(&key(b))
}

fn write_frames(dir: &Path, paths: &[String]) -> CmdResult<Vec<String>> {
    let mut sorted: Vec<&String> = paths.iter().collect();
    sorted.sort_by(|a, b| natural_cmp(&file_label(Path::new(a)), &file_label(Path::new(b))));
    let mut files = vec![];
    for (i, p) in sorted.iter().enumerate() {
        let (bytes, ext) = read_image(Path::new(p))?;
        // Timestamped names so OBS never shows cached frames after a replace.
        let name = format!("frame-{}-{i:04}.{ext}", now_secs());
        fs::write(dir.join(&name), bytes).map_err(err)?;
        files.push(name);
    }
    Ok(files)
}

/// Imports several images as ONE animated asset (a frame sequence).
#[tauri::command]
pub fn import_frames(state: State<Shared>, paths: Vec<String>, name: String, category: Option<String>, collection: Option<String>, fps: Option<f64>) -> CmdResult<Value> {
    import_frames_impl(&state, paths, name, category, collection, fps)
}

pub fn import_frames_impl(state: &Shared, paths: Vec<String>, name: String, category: Option<String>, collection: Option<String>, fps: Option<f64>) -> CmdResult<Value> {
    if paths.is_empty() {
        return Err("Choose at least one frame".into());
    }
    let id = new_id();
    let dir = state.data_dir.join("assets").join(&id);
    fs::create_dir_all(&dir).map_err(err)?;
    let files = match write_frames(&dir, &paths) {
        Ok(f) => f,
        Err(e) => {
            let _ = fs::remove_dir_all(&dir);
            return Err(e);
        }
    };
    let mut rec = asset_record(&id, &name, category.as_deref().unwrap_or(""), collection.as_deref().unwrap_or(""), "frames", files.clone());
    rec["frameCount"] = json!(files.len());
    rec["fps"] = json!(fps.unwrap_or(12.0));
    if let Some(arr) = state.library.write()["assets"].as_array_mut() {
        arr.push(rec.clone());
    }
    state.save_library().map_err(err)?;
    state.broadcast_config();
    Ok(rec)
}

/// Replaces the image(s) behind an asset while keeping its id, so every
/// mapping that uses it updates instantly (live, even in OBS).
#[tauri::command]
pub fn replace_asset_files(state: State<Shared>, id: String, paths: Vec<String>) -> CmdResult<Value> {
    replace_asset_files_impl(&state, id, paths)
}

pub fn replace_asset_files_impl(state: &Shared, id: String, paths: Vec<String>) -> CmdResult<Value> {
    if !valid_id(&id) || paths.is_empty() {
        return Err("Invalid request".into());
    }
    let dir = state.data_dir.join("assets").join(&id);
    let staging = state.data_dir.join("assets").join(format!("{id}-staging"));
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(err)?;
    let kind_frames = {
        let lib = state.library.read();
        lib["assets"].as_array().into_iter().flatten().find(|a| a["id"] == id.as_str()).map(|a| a["kind"] == "frames").ok_or("Asset not found")?
    };
    let result = if kind_frames || paths.len() > 1 {
        write_frames(&staging, &paths)
    } else {
        read_image(Path::new(&paths[0])).and_then(|(bytes, ext)| {
            // Unique name so OBS/browser caches never show the old image.
            let name = format!("image-{}.{ext}", now_secs());
            fs::write(staging.join(&name), bytes).map_err(err)?;
            Ok(vec![name])
        })
    };
    let files = match result {
        Ok(f) => f,
        Err(e) => {
            let _ = fs::remove_dir_all(&staging);
            return Err(e);
        }
    };
    let _ = fs::remove_dir_all(&dir);
    fs::rename(&staging, &dir).map_err(err)?;
    let updated = {
        let mut lib = state.library.write();
        let a = lib["assets"].as_array_mut().and_then(|arr| arr.iter_mut().find(|a| a["id"] == id.as_str())).ok_or("Asset not found")?;
        a["files"] = json!(files);
        if files.len() > 1 {
            a["kind"] = json!("frames");
            a["frameCount"] = json!(files.len());
        }
        a["width"] = json!(0);
        a["height"] = json!(0);
        a.clone()
    };
    state.save_library().map_err(err)?;
    state.broadcast_config();
    Ok(updated)
}

#[tauri::command]
pub fn delete_assets(state: State<Shared>, ids: Vec<String>) -> CmdResult<()> {
    delete_assets_impl(&state, ids)
}

pub fn delete_assets_impl(state: &Shared, ids: Vec<String>) -> CmdResult<()> {
    {
        let mut lib = state.library.write();
        if let Some(arr) = lib["assets"].as_array_mut() {
            arr.retain(|a| !ids.iter().any(|i| a["id"] == i.as_str()));
        }
    }
    for id in ids.iter().filter(|i| valid_id(i)) {
        let _ = fs::remove_dir_all(state.data_dir.join("assets").join(id));
    }
    state.save_library().map_err(err)?;
    state.broadcast_config();
    Ok(())
}

/// True if `files` is a non-empty list of plain file names that all exist in assets/<id>/.
// shortcut: frames removed from the list stay on disk (harmless, allows undo), cleaned only on Replace/Delete.
fn files_exist(data_dir: &Path, id: &str, files: &Value) -> bool {
    let Some(list) = files.as_array().filter(|l| !l.is_empty() && l.len() <= 10_000) else { return false };
    valid_id(id)
        && list.iter().all(|f| {
            f.as_str().is_some_and(|s| !s.is_empty() && !s.contains(['/', '\\']) && !s.contains("..") && data_dir.join("assets").join(id).join(s).is_file())
        })
}

/// Saves library metadata (names, categories, collections, animation settings).
#[tauri::command]
pub fn save_library(state: State<Shared>, library: Value) -> CmdResult<()> {
    let Some(new_assets) = library["assets"].as_array() else { return Err("Invalid library".into()) };
    // File lists may be reordered / trimmed / repeated (frame editor), but only
    // using files that already exist in that asset's folder.
    let merged = {
        let cur = state.library.read();
        let cur_assets = cur["assets"].as_array().cloned().unwrap_or_default();
        let mut out = vec![];
        for a in new_assets {
            if let Some(existing) = cur_assets.iter().find(|c| c["id"] == a["id"]) {
                let mut m = a.clone();
                if !files_exist(&state.data_dir, a["id"].as_str().unwrap_or(""), &a["files"]) {
                    m["files"] = existing["files"].clone();
                }
                out.push(m);
            }
        }
        json!({
            "assets": out,
            "categories": library["categories"].as_array().cloned().unwrap_or_default(),
            "collections": library["collections"].as_array().cloned().unwrap_or_default(),
        })
    };
    *state.library.write() = merged;
    state.save_library().map_err(err)?;
    state.broadcast_config();
    Ok(())
}

// ---------------------------------------------------------------- backups

fn add_dir_to_zip(zip: &mut zip::ZipWriter<fs::File>, base: &Path, rel: &str, opts: zip::write::SimpleFileOptions) -> anyhow::Result<()> {
    let dir = base.join(rel);
    if !dir.exists() {
        return Ok(());
    }
    for e in fs::read_dir(&dir)?.flatten() {
        let name = format!("{rel}/{}", e.file_name().to_string_lossy());
        if e.path().is_dir() {
            add_dir_to_zip(zip, base, &name, opts)?;
        } else {
            zip.start_file(&name, opts)?;
            zip.write_all(&fs::read(e.path())?)?;
        }
    }
    Ok(())
}

pub fn make_backup(state: &Shared, label: &str) -> anyhow::Result<PathBuf> {
    let path = state.data_dir.join("backups").join(format!("handstage-{label}-{}.zip", now_secs()));
    let mut zip = zip::ZipWriter::new(fs::File::create(&path)?);
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for f in ["settings.json", "library.json"] {
        if let Ok(bytes) = fs::read(state.data_dir.join(f)) {
            zip.start_file(f, opts)?;
            zip.write_all(&bytes)?;
        }
    }
    add_dir_to_zip(&mut zip, &state.data_dir, "presets", opts)?;
    add_dir_to_zip(&mut zip, &state.data_dir, "assets", opts)?;
    zip.finish()?;
    Ok(path)
}

#[tauri::command]
pub fn create_backup(state: State<Shared>, dest: Option<String>) -> CmdResult<String> {
    let path = make_backup(&state, "backup").map_err(err)?;
    if let Some(d) = dest {
        fs::copy(&path, &d).map_err(err)?;
        return Ok(d);
    }
    Ok(path.to_string_lossy().to_string())
}

/// Called by the panel right before an in-app update installs (D-024).
#[tauri::command]
pub fn backup_before_update(state: State<Shared>) -> CmdResult<String> {
    make_backup(&state, "before-update").map(|p| p.to_string_lossy().to_string()).map_err(err)
}

/// Restores a backup zip. The current state is backed up first.
#[tauri::command]
pub fn restore_backup(state: State<Shared>, path: String) -> CmdResult<()> {
    restore_backup_impl(&state, path)
}

pub fn restore_backup_impl(state: &Shared, path: String) -> CmdResult<()> {
    let file = fs::File::open(&path).map_err(err)?;
    let mut zip = zip::ZipArchive::new(file).map_err(|e| format!("Not a valid backup: {e}"))?;
    if zip.by_name("settings.json").is_err() && zip.by_name("library.json").is_err() {
        return Err("This zip does not look like a HandStage backup".into());
    }
    make_backup(&state, "before-restore").map_err(err)?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(err)?;
        let Some(rel) = entry.enclosed_name() else { continue }; // zip-slip guard
        let rel_s = rel.to_string_lossy().replace('\\', "/");
        let allowed = rel_s == "settings.json" || rel_s == "library.json" || rel_s.starts_with("presets/") || rel_s.starts_with("assets/");
        if !allowed || entry.is_dir() {
            continue;
        }
        let out = state.data_dir.join(&rel);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(err)?;
        }
        let mut buf = vec![];
        entry.read_to_end(&mut buf).map_err(err)?;
        fs::write(out, buf).map_err(err)?;
    }
    reload(&state)
}

/// Factory reset: backs everything up, then reinstalls defaults + sample pack.
#[tauri::command]
pub fn factory_reset(state: State<Shared>) -> CmdResult<()> {
    factory_reset_impl(&state)
}

pub fn factory_reset_impl(state: &Shared) -> CmdResult<()> {
    make_backup(&state, "before-reset").map_err(err)?;
    let _ = fs::remove_file(state.data_dir.join("library.json"));
    let _ = fs::remove_dir_all(state.data_dir.join("presets"));
    let _ = fs::remove_dir_all(state.data_dir.join("assets"));
    let _ = fs::create_dir_all(state.data_dir.join("presets"));
    let _ = fs::create_dir_all(state.data_dir.join("assets"));
    let (port, token) = {
        let s = state.settings.read();
        (s.port, s.token.clone())
    };
    *state.settings.write() = Settings { port, token, ..Settings::default() };
    crate::sample::install(&state);
    state.save_library().map_err(err)?;
    reload(&state)
}

/// Re-reads everything from disk (keeps the running port + token so OBS stays connected).
fn reload(state: &Shared) -> CmdResult<()> {
    let (port, token) = {
        let s = state.settings.read();
        (s.port, s.token.clone())
    };
    if let Some(v) = state.read_json(&state.data_dir.join("settings.json")) {
        if let Ok(mut s) = serde_json::from_value::<Settings>(v) {
            s.port = port;
            s.token = token;
            *state.settings.write() = s;
        }
    }
    if let Some(lib) = state.read_json(&state.data_dir.join("library.json")).filter(|v| v.is_object()) {
        *state.library.write() = lib;
    }
    let presets = state.list_presets();
    if presets.is_empty() {
        let p = crate::sample::blank_preset("My First Preset");
        state.write_preset(&p).map_err(err)?;
    }
    let mut id = state.active_preset_id();
    if state.read_preset(&id).is_none() {
        id = state.list_presets()[0]["id"].as_str().unwrap_or_default().to_string();
    }
    state.save_settings().map_err(err)?;
    state.activate_preset(&id).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn natural_sort_orders_frames() {
        let mut v = vec!["walk10.png", "walk2.png", "walk1.png"];
        v.sort_by(|a, b| natural_cmp(a, b));
        assert_eq!(v, vec!["walk1.png", "walk2.png", "walk10.png"]);
    }

    #[test]
    fn sniffing_rejects_mislabelled_files() {
        assert!(sniff_image(b"\x89PNG\r\n\x1a\nrest", "png"));
        assert!(!sniff_image(b"hello", "png"));
        assert!(sniff_image(b"<?xml version='1.0'?><svg></svg>", "svg"));
        assert!(sniff_image(b"RIFF\0\0\0\0WEBPVP8 ", "webp"));
    }

    #[test]
    fn finds_referenced_assets_including_swap_keys() {
        let lib = json!({ "assets": [{ "id": "a1" }, { "id": "a2" }, { "id": "a3" }] });
        let preset = json!({ "elements": [{ "layers": [{ "assetId": "a1" }] }], "artSets": [{ "swaps": { "a2": "a3" } }] });
        let r = referenced_assets(&preset, &lib);
        assert_eq!(r.len(), 3);
    }
}

/// End-to-end tests of the file workflows against a throwaway data folder.
#[cfg(test)]
mod integration {
    use super::*;
    use crate::state::AppState;

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("handstage-test-{tag}-{}", new_id()));
        fs::create_dir_all(&d).unwrap();
        d
    }
    const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";

    #[test]
    fn first_run_installs_sample_pack() {
        let st = AppState::load(tmp("first"));
        assert_eq!(st.library.read()["assets"].as_array().unwrap().len(), 14);
        assert_eq!(st.active_preset_id(), "sample-paws");
        // Mapped keys are tracked by identity; unmapped keys are not.
        let f = st.filter.read();
        assert!(f.relevant.contains("KeyW") && f.relevant.contains("ShiftLeft"));
        assert!(!f.relevant.contains("F15") && !f.relevant.contains("Numpad5"));
    }

    #[test]
    fn import_validates_files_and_frames_sort_naturally() {
        let st = AppState::load(tmp("import"));
        let src = tmp("src");
        fs::write(src.join("good.png"), PNG).unwrap();
        fs::write(src.join("fake.png"), b"not an image").unwrap();
        fs::write(src.join("notes.txt"), b"hello").unwrap();
        let p = |n: &str| src.join(n).to_string_lossy().to_string();
        let r = import_assets_impl(&st, vec![p("good.png"), p("fake.png"), p("notes.txt")], Some("Left hand".into()), None);
        assert_eq!(r["created"].as_array().unwrap().len(), 1);
        assert_eq!(r["errors"].as_array().unwrap().len(), 2);
        let id = r["created"][0]["id"].as_str().unwrap().to_string();
        assert!(st.data_dir.join("assets").join(&id).join("image.png").exists());

        for n in ["walk10.png", "walk2.png", "walk1.png"] {
            fs::write(src.join(n), PNG).unwrap();
        }
        let a = import_frames_impl(&st, vec![p("walk10.png"), p("walk2.png"), p("walk1.png")], "Walk".into(), None, None, Some(8.0)).unwrap();
        assert_eq!(a["kind"], "frames");
        assert_eq!(a["frameCount"], 3);

        // Replace keeps the id but changes the file name (cache busting).
        let before = st.library.read()["assets"].as_array().unwrap().iter().find(|x| x["id"] == id.as_str()).unwrap()["files"].clone();
        let after = replace_asset_files_impl(&st, id.clone(), vec![p("good.png")]).unwrap();
        assert_ne!(before, after["files"]);
        delete_assets_impl(&st, vec![id.clone()]).unwrap();
        assert!(!st.data_dir.join("assets").join(&id).exists());
    }

    #[test]
    fn preset_package_round_trip_carries_artwork() {
        let a = AppState::load(tmp("exp"));
        let pkg = tmp("pkg").join("paws.hspreset");
        export_preset_impl(&a, "sample-paws".into(), pkg.to_string_lossy().to_string(), true).unwrap();

        let b = AppState::load(tmp("imp"));
        let ids: Vec<String> = b.library.read()["assets"].as_array().unwrap().iter().map(|x| x["id"].as_str().unwrap().to_string()).collect();
        delete_assets_impl(&b, ids).unwrap();
        let r = import_preset_impl(&b, pkg.to_string_lossy().to_string()).unwrap();
        assert_eq!(r["assetsAdded"], 14);
        assert_ne!(r["id"], "sample-paws"); // id collision -> new id
        assert!(b.data_dir.join("assets/sample-keyboard/image.svg").exists());
        assert_eq!(b.list_presets().len(), 2);
    }

    #[test]
    fn backup_restore_and_corruption_recovery() {
        let dir = tmp("bk");
        let st = AppState::load(dir.clone());
        let copy = create_preset_impl(&st, "Second".into(), Some("sample-paws".into())).unwrap();
        let backup = make_backup(&st, "test").unwrap();
        delete_preset_impl(&st, copy["id"].as_str().unwrap().into()).unwrap();
        assert_eq!(st.list_presets().len(), 1);
        assert!(delete_preset_impl(&st, "sample-paws".into()).is_err(), "cannot delete the last preset");
        restore_backup_impl(&st, backup.to_string_lossy().to_string()).unwrap();
        assert_eq!(st.list_presets().len(), 2);

        // Corrupt settings: moved aside, defaults used, app still loads.
        drop(st);
        fs::write(dir.join("settings.json"), b"{ this is not json").unwrap();
        let st2 = AppState::load(dir.clone());
        assert!(st2.settings.read().token.len() >= 16);
        let corrupt = fs::read_dir(&dir).unwrap().flatten().any(|e| e.file_name().to_string_lossy().contains("corrupt"));
        assert!(corrupt);
        assert!(st2.diagnostics.lock().iter().any(|d| d.level == "error"));
    }
    #[test]
    fn frame_list_edits_only_accept_existing_files() {
        let st = AppState::load(tmp("frames"));
        let dir = &st.data_dir;
        assert!(files_exist(dir, "sample-keyboard", &json!(["image.svg", "image.svg"]))); // repeat = hold frame longer
        assert!(!files_exist(dir, "sample-keyboard", &json!([])));
        assert!(!files_exist(dir, "sample-keyboard", &json!(["missing.png"])));
        assert!(!files_exist(dir, "sample-keyboard", &json!(["../../settings.json"])));
        assert!(!files_exist(dir, "../x", &json!(["image.svg"])));
    }
    #[test]
    fn privacy_filter_follows_the_active_view() {
        let st = AppState::load(tmp("views"));
        *st.preset.write() = json!({
            "activeViewId": "top", "groups": [],
            "views": [{ "id": "top" }, { "id": "front", "components": [], "mappings": [{ "trigger": { "type": "key", "key": "KeyF" } }] }],
            "components": [], "mappings": [{ "trigger": { "type": "key", "key": "KeyT" } }],
        });
        st.rebuild_filter();
        assert!(st.filter.read().relevant.contains("KeyT"));
        assert!(!st.filter.read().relevant.contains("KeyF"), "inactive view keys stay anonymous");
        assert!(crate::actions::switch_view(&mut st.preset.write(), "front"));
        st.rebuild_filter();
        assert!(st.filter.read().relevant.contains("KeyF"));
        assert!(!st.filter.read().relevant.contains("KeyT"));
    }
    #[test]
    fn routing_rules_add_only_their_zone_keys() {
        let st = AppState::load(tmp("routing"));
        *st.preset.write() = json!({
            "groups": [{ "id": "right", "keys": ["KeyJ", "KeyK"] }, { "id": "unused", "keys": ["KeyQ"] }],
            "mappings": [],
            "hands": [{ "id": "rh", "rules": [
                { "enabled": true, "when": { "type": "zone", "groupId": "right" } },
                { "enabled": true, "when": { "type": "key", "key": "Enter" } },
                { "enabled": false, "when": { "type": "key", "key": "Tab" } },
                { "enabled": true, "when": { "type": "mouse" } }
            ] }],
        });
        st.rebuild_filter();
        let f = st.filter.read();
        for k in ["KeyJ", "KeyK", "Enter"] {
            assert!(f.relevant.contains(k), "{k} should be identified");
        }
        for k in ["KeyQ", "Tab"] {
            assert!(!f.relevant.contains(k), "{k} must stay anonymous");
        }
    }
    #[test]
    fn bound_key_parts_are_identified_others_stay_anonymous() {
        let st = AppState::load(tmp("bound"));
        *st.preset.write() = json!({
            "groups": [], "mappings": [],
            "components": [
                { "id": "k-w", "bind": { "kind": "key", "code": "KeyW" } },
                { "id": "lmb", "bind": { "kind": "mouse", "button": "left" } },
                { "id": "body" }
            ],
        });
        st.rebuild_filter();
        let f = st.filter.read();
        assert!(f.relevant.contains("KeyW"));
        assert_eq!(f.relevant.len(), 1, "only bound keys are added");
    }
    #[test]
    fn part_bindings_identify_their_keys() {
        let st = AppState::load(tmp("bindings"));
        *st.preset.write() = json!({
            "groups": [{ "id": "g", "keys": ["KeyJ", "KeyK"] }], "mappings": [],
            "components": [
                { "id": "paw", "bindings": [
                    { "trigger": { "type": "key", "key": "Space" } },
                    { "trigger": { "type": "combo", "keys": ["ShiftLeft", "KeyA"] } },
                    { "trigger": { "type": "group", "groupId": "g" } },
                    { "trigger": { "type": "key", "key": "KeyZ" }, "enabled": false },
                    { "trigger": { "type": "mouse", "button": "left" } }
                ] },
                { "id": "body" }
            ],
        });
        st.rebuild_filter();
        let f = st.filter.read();
        for k in ["Space", "ShiftLeft", "KeyA", "KeyJ", "KeyK"] {
            assert!(f.relevant.contains(k), "{k} should be identified");
        }
        assert!(!f.relevant.contains("KeyZ"), "a disabled binding identifies nothing");
        assert_eq!(f.relevant.len(), 5);
    }
}
