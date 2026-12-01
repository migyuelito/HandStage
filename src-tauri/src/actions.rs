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
        "toggleElement" => {
            settings_changed = false;
            let id = arg.ok_or_else(|| anyhow::anyhow!("No element chosen"))?.to_string();
            edit_preset(state, |p| {
                for el in p["elements"].as_array_mut().into_iter().flatten() {
                    if el["id"] == id.as_str() {
                        let v = el["visible"] != false;
                        el["visible"] = Value::Bool(!v);
                    }
                }
            })?;
        }
        "toggleLayer" => {
            settings_changed = false;
            let a = arg.ok_or_else(|| anyhow::anyhow!("No layer chosen"))?;
            let (eid, lid) = a.split_once('/').ok_or_else(|| anyhow::anyhow!("Bad layer reference"))?;
            edit_preset(state, |p| {
                for el in p["elements"].as_array_mut().into_iter().flatten() {
                    if el["id"] == eid {
                        for l in el["layers"].as_array_mut().into_iter().flatten() {
                            if l["id"] == lid {
                                let v = l["visible"] != false;
                                l["visible"] = Value::Bool(!v);
                            }
                        }
                    }
                }
            })?;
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
            edit_preset(state, |p| {
                for el in p["elements"].as_array_mut().into_iter().flatten() {
                    let home = el["home"].clone();
                    if home.is_object() {
                        for k in ["x", "y", "scale", "rotation"] {
                            if home[k].is_number() {
                                el[k] = home[k].clone();
                            }
                        }
                    }
                }
            })?;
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

fn edit_preset(state: &Shared, f: impl FnOnce(&mut Value)) -> anyhow::Result<()> {
    let snapshot = {
        let mut p = state.preset.write();
        f(&mut p);
        p.clone()
    };
    state.write_preset(&snapshot)
}
