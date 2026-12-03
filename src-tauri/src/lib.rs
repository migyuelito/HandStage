//! HandStage — VTuber keyboard, mouse & hand input overlay.
//!
//! Architecture overview (see docs/ARCHITECTURE.md for detail):
//!   input/    Windows low-level hooks → privacy-filtered events + hotkeys
//!   server    127.0.0.1 HTTP + WebSocket server feeding the OBS overlay
//!   state     settings / presets / art library persistence + broadcasting
//!   actions   live toggles shared by hotkeys, tray menu and control panel
//!   commands  IPC commands used by the React control panel

mod actions;
mod commands;
mod input;
mod sample;
mod server;
mod state;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Manager, RunEvent, WindowEvent};

use state::{AppState, Shared};

fn show_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // A second launch just focuses the running instance (avoids two
        // servers/hook sets fighting over the same port).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .setup(|app| {
            let data_dir = app.path().app_data_dir().expect("no app data dir");
            let state: Shared = AppState::load(data_dir);
            let _ = state.app.set(app.handle().clone());
            if tauri::is_dev() {
                *state.dev_url.write() = app.config().build.dev_url.as_ref().map(|u| u.as_str().trim_end_matches('/').to_string());
            }
            app.manage(state.clone());

            tauri::async_runtime::spawn(server::run(state.clone()));
            input::start(state.clone());

            // Tray
            let show = MenuItem::with_id(app, "show", "Open control panel", true, None::<&str>)?;
            let overlay = MenuItem::with_id(app, "toggleOverlay", "Show / hide overlay", true, None::<&str>)?;
            let pause = MenuItem::with_id(app, "pauseTracking", "Pause / resume tracking", true, None::<&str>)?;
            let stop = MenuItem::with_id(app, "emergencyStop", "Emergency stop", true, None::<&str>)?;
            let safe = MenuItem::with_id(app, "toggleStreamSafe", "Stream-safe mode on / off", true, None::<&str>)?;
            let next_view = MenuItem::with_id(app, "nextView", "Next view", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit HandStage", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&show, &overlay, &pause, &stop, &next_view, &safe, &sep, &quit])?;
            let tray_state = state.clone();
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().expect("icon"))
                .tooltip("HandStage")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(move |app, ev| match ev.id().as_ref() {
                    "show" => show_main(app),
                    "quit" => app.exit(0),
                    action => {
                        let _ = actions::perform(&tray_state, action, None);
                    }
                })
                .on_tray_icon_event(|tray, ev| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                        show_main(tray.app_handle());
                    }
                })
                .build(app)?;

            let minimized = std::env::args().any(|a| a == "--minimized") || state.settings.read().start_minimized;
            if let Some(w) = app.get_webview_window("main") {
                if !minimized {
                    let _ = w.show();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<Shared>();
                if state.settings.read().close_to_tray {
                    api.prevent_close();
                    let _ = window.hide();
                } else {
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_bootstrap,
            commands::get_status,
            commands::get_diagnostics,
            commands::patch_settings,
            commands::regenerate_token,
            commands::set_hotkeys_suspended,
            commands::perform_action,
            commands::get_autostart,
            commands::set_autostart,
            commands::open_data_folder,
            commands::list_presets,
            commands::get_preset,
            commands::save_preset,
            commands::create_preset,
            commands::delete_preset,
            commands::set_active_preset,
            commands::export_preset,
            commands::import_preset,
            commands::import_assets,
            commands::import_frames,
            commands::replace_asset_files,
            commands::delete_assets,
            commands::save_library,
            commands::create_backup,
            commands::backup_before_update,
            commands::restore_backup,
            commands::factory_reset,
        ])
        .build(tauri::generate_context!())
        .expect("error while building HandStage");

    app.run(|_app, event| {
        if let RunEvent::Exit = event {
            // Guarantee the global hooks are removed when we quit.
            input::stop();
        }
    });
}
