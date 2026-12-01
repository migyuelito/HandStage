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
