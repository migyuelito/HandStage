//! First-run content: an original sample art pack and a demo preset that shows
//! off groups, per-key offsets, mouse buttons, scroll, cursor follow, manual
//! triggers and an alternate art set. Users can delete all of it.

use serde_json::{json, Value};

use crate::state::{new_id, AppState};

const ART: &[(&str, &str, &str, u32, u32, &[u8])] = &[
    ("sample-keyboard", "Keyboard", "Keyboard", 600, 240, include_bytes!("../sample/keyboard.svg")),
    ("sample-mouse-body", "Mouse", "Mouse", 240, 320, include_bytes!("../sample/mouse-body.svg")),
    ("sample-mouse-left", "Mouse left click glow", "Left-click state", 240, 320, include_bytes!("../sample/mouse-left.svg")),
    ("sample-mouse-right", "Mouse right click glow", "Right-click state", 240, 320, include_bytes!("../sample/mouse-right.svg")),
    ("sample-mouse-wheel", "Mouse wheel glow", "Scroll state", 240, 320, include_bytes!("../sample/mouse-wheel.svg")),
    ("sample-sparkle", "Sparkle effect", "Custom animations", 160, 160, include_bytes!("../sample/sparkle.svg")),
    ("sample-lp-idle-day", "Left paw idle (day)", "Left paw", 260, 330, include_bytes!("../sample/paw-left-idle-day.svg")),
    ("sample-lp-press-day", "Left paw press (day)", "Left paw", 260, 330, include_bytes!("../sample/paw-left-press-day.svg")),
    ("sample-rp-idle-day", "Right paw idle (day)", "Right paw", 240, 320, include_bytes!("../sample/paw-right-idle-day.svg")),
    ("sample-rp-click-day", "Right paw click (day)", "Right paw", 240, 320, include_bytes!("../sample/paw-right-click-day.svg")),
    ("sample-lp-idle-night", "Left paw idle (night)", "Left paw", 260, 330, include_bytes!("../sample/paw-left-idle-night.svg")),
    ("sample-lp-press-night", "Left paw press (night)", "Left paw", 260, 330, include_bytes!("../sample/paw-left-press-night.svg")),
    ("sample-rp-idle-night", "Right paw idle (night)", "Right paw", 240, 320, include_bytes!("../sample/paw-right-idle-night.svg")),
    ("sample-rp-click-night", "Right paw click (night)", "Right paw", 240, 320, include_bytes!("../sample/paw-right-click-night.svg")),
];

pub const DEFAULT_CATEGORIES: &[&str] = &[
    "Left hand", "Right hand", "Left paw", "Right paw", "Keyboard", "Mouse", "Mouse cursor", "Left-click state",
    "Right-click state", "Middle-click state", "Scroll state", "Idle state", "Hover state", "Pressed state",
    "Released state", "Effects", "Custom states", "Custom animations",
];

pub fn install(state: &AppState) {
    let mut assets = vec![];
    for (id, name, category, w, h, bytes) in ART {
        let dir = state.data_dir.join("assets").join(id);
        if std::fs::create_dir_all(&dir).is_ok() {
            let _ = std::fs::write(dir.join("image.svg"), bytes);
        }
        assets.push(json!({
            "id": id, "name": name, "category": category, "collection": "Sample Paws",
            "kind": "image", "files": ["image.svg"], "width": w, "height": h,
            "fps": 12, "loop": true, "cols": 1, "rows": 1, "frameCount": 1,
            "createdAt": crate::state::now_secs(),
        }));
    }
    *state.library.write() = json!({
        "assets": assets,
        "categories": DEFAULT_CATEGORIES,
        "collections": ["Sample Paws"],
    });
    let preset = sample_preset();
    let id = preset["id"].as_str().unwrap().to_string();
    let _ = state.write_preset(&preset);
    state.settings.write().active_preset_id = id;
    state.diag("info", "Installed the sample art pack and demo preset");
}

fn layer(id: &str, name: &str, asset: Option<&str>) -> Value {
    json!({ "id": id, "name": name, "visible": true, "assetId": asset, "offsetX": 0, "offsetY": 0, "scale": 1, "rotation": 0 })
}

fn element(id: &str, name: &str, x: f64, y: f64, layers: Vec<Value>, follow: bool) -> Value {
    json!({
        "id": id, "name": name, "visible": true, "locked": false, "x": x, "y": y, "scale": 1, "rotation": 0,
        "opacity": 1, "flipX": false, "home": { "x": x, "y": y, "scale": 1, "rotation": 0 },
        "follow": { "enabled": follow, "rangeX": 45, "rangeY": 28, "rotate": 0, "invertX": false, "invertY": false },
        "layers": layers,
    })
}

#[allow(clippy::too_many_arguments)]
fn mapping(name: &str, trigger: Value, el: &str, layer: &str, asset: Option<&str>, mode: &str, behavior: &str, priority: i32, offset: (i32, i32), duration: u32) -> Value {
    json!({
        "id": new_id(), "name": name, "enabled": true, "trigger": trigger, "elementId": el, "layerId": layer,
        "artSetId": null, "assetId": asset, "keepImage": asset.is_none() && mode == "replace" && offset != (0, 0),
        "mode": mode, "behavior": behavior, "duration": duration, "priority": priority, "loop": true,
        "offsetX": offset.0, "offsetY": offset.1, "rotate": 0, "scale": 1, "transitionMs": 50,
        "releaseAssetId": null, "releaseMs": 120,
    })
}

pub fn sample_preset() -> Value {
    let left_keys = [
        "Escape", "Backquote", "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Tab", "KeyQ", "KeyW", "KeyE", "KeyR",
        "KeyT", "CapsLock", "KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "ShiftLeft", "KeyZ", "KeyX", "KeyC", "KeyV", "KeyB",
        "ControlLeft", "AltLeft", "Space",
    ];
    let right_keys = [
        "Digit6", "Digit7", "Digit8", "Digit9", "Digit0", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP", "KeyH", "KeyJ", "KeyK",
        "KeyL", "KeyN", "KeyM", "Enter", "Backspace", "ShiftRight", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    ];
    let lp = "sample-lp-press-day";
    let k = |code: &str| json!({ "type": "key", "key": code });
    let mut mappings = vec![
        mapping("Left paw – any left-side key", json!({ "type": "group", "groupId": "grp-left" }), "el-left", "ly-left-paw", Some(lp), "replace", "hold", 10, (0, 0), 120),
        mapping("W reach", k("KeyW"), "el-left", "ly-left-paw", Some(lp), "replace", "hold", 20, (14, -34), 120),
        mapping("A reach", k("KeyA"), "el-left", "ly-left-paw", Some(lp), "replace", "hold", 20, (-30, -6), 120),
        mapping("S press", k("KeyS"), "el-left", "ly-left-paw", Some(lp), "replace", "hold", 20, (6, -2), 120),
        mapping("D reach", k("KeyD"), "el-left", "ly-left-paw", Some(lp), "replace", "hold", 20, (40, -4), 120),
        mapping("Space slam", k("Space"), "el-left", "ly-left-paw", Some(lp), "replace", "hold", 15, (70, 40), 120),
        mapping("Shift tuck", k("ShiftLeft"), "el-left", "ly-left-paw", Some(lp), "replace", "hold", 18, (-46, 18), 120),
        mapping("Right paw click", json!({ "type": "mouse", "button": "left" }), "el-mouse", "ly-paw", Some("sample-rp-click-day"), "replace", "hold", 10, (0, 0), 120),
        mapping("Right paw right-click", json!({ "type": "mouse", "button": "right" }), "el-mouse", "ly-paw", Some("sample-rp-click-day"), "replace", "hold", 10, (8, 0), 120),
        mapping("Left button glow", json!({ "type": "mouse", "button": "left" }), "el-mouse", "ly-mouse", Some("sample-mouse-left"), "overlay", "hold", 10, (0, 0), 120),
        mapping("Right button glow", json!({ "type": "mouse", "button": "right" }), "el-mouse", "ly-mouse", Some("sample-mouse-right"), "overlay", "hold", 10, (0, 0), 120),
        mapping("Middle button glow", json!({ "type": "mouse", "button": "middle" }), "el-mouse", "ly-mouse", Some("sample-mouse-wheel"), "overlay", "hold", 10, (0, 0), 120),
        mapping("Scroll up", json!({ "type": "wheel", "dir": "up" }), "el-mouse", "ly-mouse", Some("sample-mouse-wheel"), "overlay", "oneshot", 10, (0, 0), 260),
        mapping("Scroll down", json!({ "type": "wheel", "dir": "down" }), "el-mouse", "ly-mouse", Some("sample-mouse-wheel"), "overlay", "oneshot", 10, (0, 0), 260),
        mapping("Keyboard bounce (right-side keys)", json!({ "type": "group", "groupId": "grp-right" }), "el-keyboard", "ly-keyboard", None, "replace", "hold", 5, (0, 3), 120),
        mapping("Sparkle!", json!({ "type": "manual" }), "el-fx", "ly-fx", Some("sample-sparkle"), "overlay", "oneshot", 10, (0, 0), 700),
    ];
    // The sparkle should grow while it plays.
    if let Some(m) = mappings.last_mut() {
        m["scale"] = json!(1.3);
        m["transitionMs"] = json!(250);
    }
    json!({
        "id": "sample-paws",
        "name": "Sample Paws",
        "schemaVersion": 1,
        "canvas": { "width": 1000, "height": 560 },
        "artSets": [
            { "id": "day", "name": "Day", "swaps": {} },
            { "id": "night", "name": "Night", "swaps": {
                "sample-lp-idle-day": "sample-lp-idle-night",
                "sample-lp-press-day": "sample-lp-press-night",
                "sample-rp-idle-day": "sample-rp-idle-night",
                "sample-rp-click-day": "sample-rp-click-night"
            } }
        ],
        "activeArtSetId": "day",
        "elements": [
            element("el-keyboard", "Keyboard", 390.0, 420.0, vec![layer("ly-keyboard", "Keyboard", Some("sample-keyboard"))], false),
            element("el-mouse", "Mouse + right paw", 800.0, 380.0, vec![
                layer("ly-mouse", "Mouse", Some("sample-mouse-body")),
                layer("ly-paw", "Right paw", Some("sample-rp-idle-day")),
            ], true),
            element("el-left", "Left paw", 300.0, 250.0, vec![layer("ly-left-paw", "Left paw", Some("sample-lp-idle-day"))], false),
            element("el-fx", "Effects", 520.0, 150.0, vec![layer("ly-fx", "Sparkle", None)], false),
        ],
        "groups": [
            { "id": "grp-left", "name": "Left-hand keys", "color": "#7C6CF2", "keys": left_keys },
            { "id": "grp-right", "name": "Right-hand keys", "color": "#FFB86B", "keys": right_keys },
        ],
        "mappings": mappings,
        "animation": { "speed": 1 },
        "mouse": { "clickMs": 120, "scrollMs": 260, "idleMs": 300, "smoothing": 0.3, "sensitivity": 1, "deadzone": 0.01,
                   "bounds": { "auto": true, "x": 0, "y": 0, "w": 1920, "h": 1080 } },
    })
}

pub fn blank_preset(name: &str) -> Value {
    json!({
        "id": new_id(),
        "name": name,
        "schemaVersion": 1,
        "canvas": { "width": 1280, "height": 720 },
        "artSets": [{ "id": "default", "name": "Default", "swaps": {} }],
        "activeArtSetId": "default",
        "elements": [],
        "groups": [],
        "mappings": [],
        "animation": { "speed": 1 },
        "mouse": { "clickMs": 120, "scrollMs": 260, "idleMs": 300, "smoothing": 0.3, "sensitivity": 1, "deadzone": 0.01,
                   "bounds": { "auto": true, "x": 0, "y": 0, "w": 1920, "h": 1080 } },
    })
}
