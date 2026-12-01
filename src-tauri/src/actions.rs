//! Live actions shared by global hotkeys, the tray menu and the control panel.
//! Every action takes effect immediately in OBS (config is re-broadcast).

use serde_json::Value;

use crate::state::Shared;

pub fn perform(state: &Shared, action: &str, arg: Option<&str>) -> anyhow::Result<()> {
    let mut settings_changed = true;
    match action {
        "toggleOverlay" => flip(state, |s| &mut s.overlay_visible),
        "showOverlay" => state.settings.write().overlay_visible = true,
        "hideOverlay" => state.settings.write().overlay_visible = false,
        "pauseTracking" => {
            let paused = {
                let mut s = state.settings.write();
                s.tracking_paused = !s.tracking_paused;
                s.tracking_paused
            };
            if paused {
                state.reset_inputs();
            }
        }
        "resumeTracking" => state.settings.write().tracking_paused = false,
        "emergencyStop" => {
            state.settings.write().tracking_paused = true;
            state.reset_inputs();
        }
        "toggleKeyboard" => flip(state, |s| &mut s.keyboard_enabled),
        "toggleMouse" => {
            let mut s = state.settings.write();
            let on = !(s.mouse_buttons_enabled || s.mouse_move_enabled || s.scroll_enabled);
            s.mouse_buttons_enabled = on;
            s.mouse_move_enabled = on;
            s.scroll_enabled = on;
        }
        "toggleAnimations" => flip(state, |s| &mut s.animations_enabled),
        "toggleStreamSafe" => flip(state, |s| &mut s.stream_safe),
        "togglePrivacy" => {
            flip(state, |s| &mut s.privacy_mode);
            state.reset_inputs();
        }
        "nextPreset" | "switchPreset" => {
            let presets = state.list_presets();
            if presets.is_empty() {
                return Ok(());
            }
            let target = if action == "switchPreset" {
                arg.map(|s| s.to_string()).ok_or_else(|| anyhow::anyhow!("No preset chosen"))?
            } else {
                let cur = state.active_preset_id();
                let i = presets.iter().position(|p| p["id"] == cur.as_str()).map(|i| (i + 1) % presets.len()).unwrap_or(0);
                presets[i]["id"].as_str().unwrap_or_default().to_string()
            };
            state.activate_preset(&target)?;
            return Ok(());
        }
        "nextArtSet" | "switchArtSet" => {
            settings_changed = false;
            edit_preset(state, |p| {
                let sets: Vec<String> = p["artSets"].as_array().map(|a| a.iter().filter_map(|s| s["id"].as_str().map(String::from)).collect()).unwrap_or_default();
                if sets.is_empty() {
                    return;
                }
                let next = if action == "switchArtSet" {
                    match arg {
                        Some(a) if sets.iter().any(|s| s == a) => a.to_string(),
                        _ => return,
                    }
                } else {
                    let cur = p["activeArtSetId"].as_str().unwrap_or("");
                    let i = sets.iter().position(|s| s == cur).map(|i| (i + 1) % sets.len()).unwrap_or(0);
                    sets[i].clone()
                };
                p["activeArtSetId"] = Value::String(next);
            })?;
        }
        // "toggleLayer" is the v1 name; its arg was "elementId/layerId", and v2
        // component ids equal the old layer ids, so the last segment is the id.
        "toggleElement" | "toggleComponent" | "toggleLayer" => {
            settings_changed = false;
            let a = arg.ok_or_else(|| anyhow::anyhow!("No component chosen"))?;
            let id = a.rsplit('/').next().unwrap_or(a).to_string();
            edit_preset(state, |p| toggle_visible(p, &id))?;
        }
        "nextView" | "switchView" => {
            settings_changed = false;
            let target = {
                let p = state.preset.read();
                let ids: Vec<String> = p["views"].as_array().into_iter().flatten().filter_map(|v| v["id"].as_str().map(String::from)).collect();
                if action == "switchView" {
                    arg.map(String::from).ok_or_else(|| anyhow::anyhow!("No view chosen"))?
                } else {
                    let cur = p["activeViewId"].as_str().unwrap_or("");
                    match ids.iter().position(|v| v == cur) {
                        Some(i) if !ids.is_empty() => ids[(i + 1) % ids.len()].clone(),
                        _ => return Ok(()),
                    }
                }
            };
            // No reset: held keys carry over so the new view shows them at once.
            edit_preset(state, |p| { switch_view(p, &target); })?;
        }
        // Manual hand override: arg "handId/anchorId". The state machines live in
        // every overlay/preview, so the override is broadcast, not stored.
        "handGoTo" => {
            let a = arg.ok_or_else(|| anyhow::anyhow!("No hand position chosen"))?;
            let (hand, anchor) = a.split_once('/').ok_or_else(|| anyhow::anyhow!("Bad hand position"))?;
            state.broadcast_raw(&serde_json::json!({ "t": "hand", "hand": hand, "anchor": anchor }).to_string());
            return Ok(());
        }
        "handAuto" => {
            let hand = arg.ok_or_else(|| anyhow::anyhow!("No hand chosen"))?;
            state.broadcast_raw(&serde_json::json!({ "t": "hand", "hand": hand, "anchor": null }).to_string());
            return Ok(());
        }
        "trigger" => {
            let id = arg.ok_or_else(|| anyhow::anyhow!("No animation chosen"))?;
            state.broadcast_raw(&serde_json::json!({ "t": "trigger", "id": id }).to_string());
            return Ok(());
        }
        "resetStates" => {
            state.reset_inputs();
            return Ok(());
        }
        "resetLayout" => {
            settings_changed = false;
            edit_preset(state, reset_to_home)?;
        }
        other => anyhow::bail!("Unknown action '{other}'"),
    }
    if settings_changed {
        state.save_settings()?;
    }
    state.rebuild_filter();
    state.broadcast_config();
    Ok(())
}

fn flip(state: &Shared, f: impl FnOnce(&mut crate::state::Settings) -> &mut bool) {
    let mut s = state.settings.write();
    let b = f(&mut s);
    *b = !*b;
}

/// Keys of a preset that belong to a view's rig. Must match `VIEW_KEYS` in src/shared/types.ts.
const VIEW_KEYS: [&str; 6] = ["components", "mappings", "canvas", "poses", "hands", "clips"];

/// Makes `target` the active view: the current top-level rig is stored in the
/// current view's entry and the target's stored rig moves to the top level.
/// Returns false (and changes nothing) if the view doesn't exist or is active.
pub fn switch_view(p: &mut Value, target: &str) -> bool {
    let cur = p["activeViewId"].as_str().unwrap_or("").to_string();
    let Some(views) = p["views"].as_array() else { return false };
    if cur == target || !views.iter().any(|v| v["id"] == target) || !views.iter().any(|v| v["id"] == cur.as_str()) {
        return false;
    }
    let cur_canvas = p["canvas"].clone();
    let stash: Vec<(&str, Value)> = VIEW_KEYS.iter().map(|k| (*k, p[*k].take())).collect();
    let views = p["views"].as_array_mut().unwrap();
    let mut incoming = vec![];
    for v in views.iter_mut() {
        if v["id"] == target {
            for k in VIEW_KEYS {
                incoming.push((k, v.as_object_mut().and_then(|o| o.remove(k)).unwrap_or(Value::Null)));
            }
        }
    }
    for v in views.iter_mut() {
        if v["id"] == cur.as_str() {
            for (k, val) in &stash {
                v[*k] = val.clone();
            }
        }
    }
    for (k, val) in incoming {
        // A never-used view has no stored rig yet: empty parts, same canvas size.
        p[k] = match (k, val) {
            (_, v) if !v.is_null() => v,
            ("canvas", _) => cur_canvas.clone(),
            _ => Value::Array(vec![]),
        };
    }
    p["activeViewId"] = Value::String(target.to_string());
    true
}

/// Flips `visible` on the component (v2) or element/layer (v1) with this id.
fn toggle_visible(p: &mut Value, id: &str) {
    let flip = |o: &mut Value| {
        if o["id"] == id {
            let v = o["visible"] != false;
            o["visible"] = Value::Bool(!v);
        }
    };
    p["components"].as_array_mut().into_iter().flatten().for_each(flip);
    for el in p["elements"].as_array_mut().into_iter().flatten() {
        flip(el);
        el["layers"].as_array_mut().into_iter().flatten().for_each(flip);
    }
}

/// Copies each component's (or v1 element's) saved home pose back onto it.
fn reset_to_home(p: &mut Value) {
    let restore = |o: &mut Value| {
        let home = o["home"].clone();
        for k in ["x", "y", "rotation", "scaleX", "scaleY", "scale"] {
            if home[k].is_number() {
                o[k] = home[k].clone();
            }
        }
    };
    p["components"].as_array_mut().into_iter().flatten().for_each(restore);
    p["elements"].as_array_mut().into_iter().flatten().for_each(restore);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn toggles_components_and_legacy_layers() {
        let mut v2 = json!({ "components": [{ "id": "hand", "visible": true }, { "id": "finger" }] });
        toggle_visible(&mut v2, "finger");
        assert_eq!(v2["components"][1]["visible"], false);
        assert_eq!(v2["components"][0]["visible"], true);
        let mut v1 = json!({ "elements": [{ "id": "el", "layers": [{ "id": "ly", "visible": true }] }] });
        toggle_visible(&mut v1, "ly");
        assert_eq!(v1["elements"][0]["layers"][0]["visible"], false);
    }

    fn two_views() -> Value {
        json!({
            "activeViewId": "top",
            "views": [{ "id": "top", "name": "Top", "kind": "top" },
                      { "id": "front", "name": "Front", "kind": "front", "canvas": { "width": 1920, "height": 1080 },
                        "components": [{ "id": "f-hand" }], "mappings": [{ "id": "fm", "trigger": { "type": "key", "key": "KeyF" } }],
                        "poses": [{ "id": "front-pose" }], "hands": [{ "id": "front-hand" }], "clips": [{ "id": "front-clip" }] }],
            "canvas": { "width": 1000, "height": 560 },
            "components": [{ "id": "t-hand" }],
            "mappings": [{ "id": "tm", "trigger": { "type": "key", "key": "KeyT" } }],
            "poses": [{ "id": "top-pose" }],
            "hands": [{ "id": "top-hand" }],
            "clips": [{ "id": "top-clip" }],
        })
    }

    #[test]
    fn switch_view_swaps_rigs_and_back_is_identity() {
        let original = two_views();
        let mut p = original.clone();
        assert!(switch_view(&mut p, "front"));
        assert_eq!(p["activeViewId"], "front");
        assert_eq!(p["components"][0]["id"], "f-hand");
        assert_eq!(p["canvas"]["width"], 1920);
        assert_eq!(p["poses"][0]["id"], "front-pose", "poses travel with their view");
        assert!(p["views"][1].get("components").is_none(), "active view keeps no stored copy");
        assert_eq!(p["views"][0]["components"][0]["id"], "t-hand");
        assert!(switch_view(&mut p, "top"));
        // round trip: same rig data back on top, front stored again
        assert_eq!(p["components"], original["components"]);
        assert_eq!(p["mappings"], original["mappings"]);
        assert_eq!(p["canvas"], original["canvas"]);
        assert_eq!(p["poses"], original["poses"]);
        assert_eq!(p["hands"], original["hands"], "hands travel with their view");
        assert_eq!(p["clips"], original["clips"], "animations travel with their view");
        assert_eq!(p["views"][1]["components"][0]["id"], "f-hand");
    }

    #[test]
    fn switch_view_rejects_unknown_or_active_targets() {
        let mut p = two_views();
        assert!(!switch_view(&mut p, "nope"));
        assert!(!switch_view(&mut p, "top"));
        assert_eq!(p, two_views());
    }

    #[test]
    fn empty_view_gets_empty_rig_and_keeps_canvas() {
        let mut p = two_views();
        p["views"].as_array_mut().unwrap().push(json!({ "id": "new", "name": "New", "kind": "custom" }));
        assert!(switch_view(&mut p, "new"));
        assert_eq!(p["components"], json!([]));
        assert_eq!(p["canvas"]["width"], 1000);
    }

    #[test]
    fn reset_restores_home_pose() {
        let mut p = json!({ "components": [{ "id": "a", "x": 50, "scaleX": 3, "home": { "x": 10, "scaleX": 1 } }] });
        reset_to_home(&mut p);
        assert_eq!(p["components"][0]["x"], 10);
        assert_eq!(p["components"][0]["scaleX"], 1);
    }
}

fn edit_preset(state: &Shared, f: impl FnOnce(&mut Value)) -> anyhow::Result<()> {
    let snapshot = {
        let mut p = state.preset.write();
        f(&mut p);
        p.clone()
    };
    state.write_preset(&snapshot)
}
