# Known limitations

| Area | Limitation | Workaround / notes |
|---|---|---|
| Platform | Windows 10/11 only. The input engine is Windows-specific (`src-tauri/src/input/hook.rs`). | Everything else is cross-platform; macOS/Linux need a new hook backend behind the same `RawEvent` interface. |
| Elevated apps | Windows blocks input from Administrator windows reaching non-admin apps (UIPI). | Run HandStage as Administrator when playing elevated games. |
| Anti-cheat | Some anti-cheat systems block or flag global low-level hooks. | Not bypassable by design. |
| Hotkeys | Global hotkeys are observed, not consumed, so the keys still reach the focused app. | Use combinations unused elsewhere (Ctrl+Shift+F-keys). Risky choices get warnings. |
| Key capture | Some keys never reach the panel's key capture (Win+L, Ctrl+Alt+Del, sometimes PrintScreen). | Use the on-screen keyboard picker next to every key field. |
| Own window focus | While a HandStage window has keyboard focus, its keyboard hook sees no keys, so global hotkeys and tracking pause (mouse is unaffected). | Click another window, or minimize HandStage to the tray, while streaming. |
| Disconnect | If HandStage closes, the OBS overlay keeps the last rig at rest (held keys released) until it reconnects. | Automatic reconnect within a few seconds. |
| Stream-safe mode | Locks editing in the panel only; hotkeys, tray and Dashboard live controls still change what is shown. | By design (D-012). |
| Drawing tablets | Raw Input (Windows Ink) only; no physical tablet tested yet; Wintab-only drivers, twist, touch rings, touch and multiple pens are not supported. | Turn on Windows Ink in the tablet driver. Details in docs/TABLETS.md. |
| Pen and mouse | While the pen is near, mouse clicks and cursor movement are ignored (Windows makes them from the pen). | Turn off Settings → "Pen mutes the mouse" to use both at once. |
| Port change | Takes effect after restarting HandStage. | Shown in Settings. |
| Code signing | Builds are unsigned, so SmartScreen warns, and Smart App Control blocks them. | Sign with your own certificate for distribution. |
| GIF/WebP timing | Animated GIF/WebP use the browser's own timing; animation speed and "Play once" restarts don't affect them. | Use frame sequences or sprite sheets for full control. |
| Transitions | Image swaps are instant; transitions animate position, rotation, scale and overlay fades (no cross-fade between replaced images). | Use an overlay mapping with a transition for a fade-in. |
| Mouse follow | Elements are nudged within a range (or roam the canvas with a large range); there is no arm/IK rigging. | Layered art plus offsets gives arm-like motion. |
| Frame timing | Frames play at a fixed FPS per animation; there is no per-frame millisecond field. | Duplicate a frame to hold it longer (frame editor). |
| Frame edits | Frames removed in the frame editor stay on disk until the asset is replaced or deleted. | Harmless; it keeps undo simple. |
| Pinned states | Pins on the Art States page only affect that preview. | By design; use a Pose + ⚡ or a hotkey to show a pose on stream. |
| Own-window keyboard | While HandStage's own control panel window has focus, its keyboard hook doesn't see keystrokes, so global hotkeys and key tracking pause until another window is focused. (Found in Phase 1 testing; this behaviour predates it.) | Click into your game/app before pressing hotkeys; mouse tracking is unaffected. |
| Rig transforms | Parent transforms combine as position/rotation/scale without shear (like most 2D rigging tools); a child of a non-uniformly scaled, rotated parent won't skew. Attachment points carry position only, not rotation. | Use separate scale on the child, or rotate the child itself. |
| Image rotation | A 90° **Image rotation** on a part with different X and Y scale skews the image; the Rig Editor box stays a rectangle. | Use equal X/Y scale on turned images. |
| Rig editor | No pivot drag handle yet (pivot is numeric); no context menus or simple/advanced toggle yet; art-less groups show their box only once selected (pick them in the tree). | Planned for the rest of the component editor work. |
| Views | Editors edit the live view only (switch to edit another). Hotkeys that target a part or a manual animation act on the live view; duplicated views keep ids, so they work in both. The tray menu has no view switcher yet (use hotkeys or the Dashboard). | Duplicate views to keep ids shared. |
| View canvas sizes | Views can have different canvas sizes, but an OBS Browser Source has one size; the overlay scales each view to fit. | Keep views the same size, or size the source for the largest. |
| Poses | Pose values are relative to each part's home pose, so changing the home pose later shifts every pose with it. A pose part scales uniformly (one scale value). | Save the home pose before building poses. |
| Pose blending | Two replace-mode poses on the same part don't mix: the higher priority wins for that part. | Use "Add motion on top" for motions that should stack. |
| Hand routing | Overrides are live-only (not saved); after an app restart hands start at home on automatic. A routed hand's cursor-follow pauses while it is away from home; if the hand part's PARENT follows the cursor, the hand still drifts with it. | Route a part whose parents don't follow the cursor (the sample does this). |
| Routing privacy | Keys in zones used by routing rules are identified by the input engine (like mapped keys); with "Right half" that is half the keyboard. | Use smaller zones, or Privacy mode while typing private text. |
| Device parts | Keycap art is stretched to each key size (design it to stretch, or use 9-slice-friendly shapes). Labels use the part's smaller scale so text never distorts. The keyboard generator uses one standard layout for positions; physical keys are layout-independent, but ISO/JIS-specific keys must be added by hand. | Move or add keys in the Rig Editor after generating. |
| Bound keys privacy | Every key bound to a part (a full generated keyboard = every key) is identified by the input engine, like mapped keys. | Build only the keys you show (e.g. a zone), or use Privacy mode. |
| Animations | Keyframes hold motion relative to the part's current state (they don't set absolute positions). Image keys switch instantly (no cross-fade). A "while held" animation that doesn't loop holds its last frame until released. Idle animations keep the overlay rendering every frame while they exist (still cheap). | Use loop for continuous motion; delete or disable idle animations you don't need. |
| Simulator | The Live Preview simulator affects only the preview, never OBS. | By design, so tests never appear on stream. |
| Tracking area | One calibration rectangle per preset. | Choose your main monitor or tablet area. |
| Native-window UI testing | The control panel was visually tested in a browser against the live app (dev shim); native file dialogs and drag-and-drop were not driven automatically. | See TEST_REPORT.md. |
