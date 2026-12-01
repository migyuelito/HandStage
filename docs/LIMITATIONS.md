# Known limitations

| Area | Limitation | Workaround / notes |
|---|---|---|
| Platform | Windows 10/11 only. The input engine is Windows-specific (`src-tauri/src/input/hook.rs`). | Everything else is cross-platform; macOS/Linux need a new hook backend behind the same `RawEvent` interface. |
| Elevated apps | Windows blocks input from Administrator windows reaching non-admin apps (UIPI). | Run HandStage as Administrator when playing elevated games. |
| Anti-cheat | Some anti-cheat systems block or flag global low-level hooks. | Not bypassable by design. |
| Hotkeys | Global hotkeys are observed, not consumed, so the keys still reach the focused app. | Use combinations unused elsewhere (Ctrl+Shift+F-keys). Risky choices get warnings. |
| Key capture | Some keys never reach the panel's key capture (Win+L, Ctrl+Alt+Del, sometimes PrintScreen). | Use the on-screen keyboard picker next to every key field. |
| Port change | Takes effect after restarting HandStage. | Shown in Settings. |
| Code signing | Builds are unsigned, so SmartScreen warns, and Smart App Control blocks them. | Sign with your own certificate for distribution. |
| GIF/WebP timing | Animated GIF/WebP use the browser's own timing; animation speed and "Play once" restarts don't affect them. | Use frame sequences or sprite sheets for full control. |
| Transitions | Image swaps are instant; transitions animate position, rotation, scale and overlay fades (no cross-fade between replaced images). | Use an overlay mapping with a transition for a fade-in. |
| Mouse follow | Elements are nudged within a range (or roam the canvas with a large range); there is no arm/IK rigging. | Layered art plus offsets gives arm-like motion. |
| Frame timing | Frames play at a fixed FPS per animation; there is no per-frame millisecond field. | Duplicate a frame to hold it longer (frame editor). |
| Frame edits | Frames removed in the frame editor stay on disk until the asset is replaced or deleted. | Harmless; it keeps undo simple. |
| Pinned states | Pins on the Art States page only affect that preview. | By design; use a Pose + ⚡ or a hotkey to show a pose on stream. |
| Simulator | The Live Preview simulator affects only the preview, never OBS. | By design, so tests never appear on stream. |
| Tracking area | One calibration rectangle per preset. | Choose your main monitor or tablet area. |
| Native-window UI testing | The control panel was visually tested in a browser against the live app (dev shim); native file dialogs and drag-and-drop were not driven automatically. | See TEST_REPORT.md. |
