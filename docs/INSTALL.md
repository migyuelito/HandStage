# Installing HandStage

## Install the packaged app

After building (or from a release), you will find:

| File | Use |
|---|---|
| `src-tauri/target/release/bundle/nsis/HandStage_1.0.0_x64-setup.exe` | **Recommended.** Per-user installer with no admin rights needed. Adds Start-menu shortcuts and an uninstaller. |
| `src-tauri/target/release/bundle/msi/HandStage_1.0.0_x64_en-US.msi` | MSI installer (for managed or IT installs). |
| `src-tauri/target/release/handstage.exe` | Standalone executable. Runs without installing (WebView2 must be present, as it is on Windows 10/11). |

Run the installer, then start **HandStage** from the Start menu. A tray icon appears; closing the window keeps HandStage running in the tray (you can change this in Settings). Use **Quit HandStage** in the tray menu to exit fully.

### Windows SmartScreen / Smart App Control
The build is not code-signed, so Windows SmartScreen may show "Windows protected your PC". Click **More info → Run anyway**. On PCs with **Smart App Control** enabled, unsigned apps are blocked entirely. Either turn Smart App Control off, or sign the build with a trusted code-signing certificate.

## Permissions

HandStage needs **no special permissions**. It uses standard Windows low-level input hooks (`WH_KEYBOARD_LL` / `WH_MOUSE_LL`), which any normal app may install. It observes input and passes everything through unchanged, never blocking or altering it.

- **Games running as Administrator**: Windows does not deliver input from elevated windows to non-elevated apps. If HandStage does not react inside such a game, run HandStage as Administrator as well.
- **Anti-cheat**: some anti-cheat systems block or flag global input hooks. HandStage cannot bypass that, and won't try.
- **Firewall**: the overlay server binds to `127.0.0.1` only, so Windows Firewall should not prompt. If it does, you can safely deny network access, because loopback still works.

## Where your data lives

`%APPDATA%\com.handstage.app\` contains:

```
settings.json        global settings, hotkeys, privacy options
library.json         artwork metadata
assets\<id>\         your imported images (copies; your originals are untouched)
presets\<id>.json    one file per preset
backups\             automatic backups (last 5 starts), manual backups, deleted presets
```

Open it from **Settings → Open data folder**. Uninstalling does not delete this folder, so your art and presets survive reinstalls.

## Building from source

Prerequisites: Node.js 20+, Rust (stable MSVC toolchain via rustup), Visual Studio 2022 Build Tools with **Desktop development with C++**, and WebView2.

```powershell
npm install
npm run tauri build
```

The output goes to `src-tauri\target\release\bundle\`.
