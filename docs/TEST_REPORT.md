# Test report — HandStage 1.0.0

Test date: 2026-11-30 · Windows 11 Pro (build 26300) · Intel i9-13900K · Node 26.13 · Rust 1.100 · Tauri 2.13

> Later phases: see `HANDSTAGE_TEST_PLAN.md` (Phase 7 includes the real OBS Studio 33.0.3 verification).

## Summary

| Area | Result | How it was verified |
|---|---|---|
| Rust unit + integration tests | **10/10 pass** | `cargo test --lib` |
| Visual-state engine tests | **16/16 pass** | `npx vitest run` |
| TypeScript type check | **pass** | `npx tsc --noEmit` |
| Release build + installers | **pass** | `npm run tauri build` → NSIS 2.0 MB, MSI 2.9 MB, exe 6.1 MB |
| Global keyboard hook | **pass** | Synthetic key events injected with `keybd_event` while another app was focused; received by a WebSocket client acting as OBS |
| Global mouse hook (buttons, wheel, position) | **pass** | Injected wheel and move events, plus real mouse use during tests |
| Privacy filter | **pass** | Mapped key (Left Shift) sent with identity; unmapped keys (F15, F9) arrived only as anonymous `{"t":"a"}` pulses |
| Global hotkeys | **pass** | Ctrl+Shift+F9 hid/showed the overlay; Ctrl+Shift+F11 switched art set Day→Night→Day; persisted to disk |
| Emergency stop / resume | **pass** | After Ctrl+Shift+F12, an injected Shift produced no events; Ctrl+Shift+F10 resumed; key-ups for keys held at stop still delivered (no stuck states) |
| Overlay rendering (OBS page) | **pass** | Loaded in a browser: transparent background, sample art correct; holding Shift showed the pressed paw at its offset, live |
| Live art-set switch in overlay | **pass** | Paws changed to Night artwork without a reload |
| Overlay auto-reconnect | **pass** | App killed → overlay showed "closed"; app restarted → "connected" again with no refresh |
| Production overlay serving | **pass** | `/overlay` served from the embedded bundle (200 text/html), JS bundle 200; non-asset paths 404 |
| Server security | **pass** | Bound to 127.0.0.1 only (netstat); bad WebSocket token → close code 1008; `Host: evil.com` → 403; path traversal in `/art` → 400 |
| Single instance | **pass** | Second launch → still one process |
| Automatic backups | **pass** | `backups/auto-<time>` created on each start |
| Shutdown | **pass** | Killing the process removed the listener; hooks are process-bound and are also explicitly removed on normal exit (`RunEvent::Exit`) |
| Idle resource use | **pass** | Main process ~33 MB working set; ~2% of one core over 10 s while forwarding live mouse movement |
| Control panel UI | **pass (visual)** | Every page rendered against live app data in a browser via the dev-only IPC shim: Dashboard, Live Preview, Art Library, Input Mapping (editor + live highlight of active mappings during a real held key), Animation, Layout Editor (selection, handles, properties), Presets (art-set swap table), Hotkeys (conflict / single-key warnings), OBS Setup, Settings. No console errors. |

## Automated test details

**Engine (`src/shared/engine.test.ts`)**: idle state; releasing one of two held keys falls back to the other (not idle); priority beats recency; group active while any member is held; combos need all keys; one-shot outlives a short tap; toggle; minimum click display time; scroll pulse duration; overlays stack without replacing; art-set swaps for idle and mapped states; release frame; manual triggers; reset clears everything; W+A+Shift+click simultaneously; cursor dead zone and clamping.

**Rust**: scan code → physical key names (incl. extended keys, numpad vs arrows); vk fallback; hotkey modifier normalisation; image sniffing rejects mislabelled files; natural frame ordering; referenced-asset discovery including art-set swap keys; first-run sample install and relevant-key filter; import validation (good PNG accepted, fake PNG and .txt rejected); frame-sequence import; replace keeps the id but changes the file name; delete removes files; `.hspreset` export with artwork → import into a fresh profile (14 images restored, id collision handled); backup → delete → restore; cannot delete the last preset; corrupted `settings.json` is moved aside, defaults load, and an error is logged.

## Second pass — advanced artwork & live states

| Feature | Result | How it was verified |
|---|---|---|
| Engine: pinned preview states | **pass** | Unit test (a pin shows without input; a higher-priority live input still wins). In the browser: pinning "D reach" rendered the pressed paw at +40/−4; pinning the click + glow states rendered both together |
| Engine: easing | **pass** | Unit test (easing reaches the sprite and is reused when returning to idle) |
| Manual toggle poses | **pass** | Unit test (each trigger flips the pose); "+ Pose" in the UI created a manual toggle state, auto-pinned, with a live ⚡ button |
| Art States board | **pass (visual)** | All 16 states + 5 idle cards listed per element/layer; inline art, priority, enable and layer toggles render |
| Frame editor | **pass** | In the browser: move later, duplicate, remove and ping-pong produced the expected frame orders. Rust test: file-list edits only accept existing plain file names in that asset's folder (rejects empty lists, missing files, `../` traversal, bad ids) |
| Themes rename | **pass** | UI labels only; the data format is unchanged, so existing presets load as before |
| Regression | **pass** | 19/19 engine tests, 11/11 Rust tests, `tsc` clean, release build + installers rebuilt |

Not verified in this pass: saving frame-editor changes through the native app (the dev shim doesn't persist; the Rust validator and merge path are unit-tested).

## Phase 1 — component & rig foundation
See HANDSTAGE_TEST_PLAN.md › Phase 1 results: 41 TS + 13 Rust tests, a pixel-identical old-vs-new render comparison, Rig Editor e2e, and hotkey-driven desktop e2e.

## Phase 2 — multi-view rigs
See HANDSTAGE_TEST_PLAN.md › Phase 2 results: 48 TS + 17 Rust tests, plus desktop e2e of hotkey view switching with a key held across the switch, the live overlay showing the new view's rig and pose, and the cross-fade.

## Phase 3 — poses and individual fingers
See HANDSTAGE_TEST_PLAN.md › Phase 3 results: 57 TS + 17 Rust tests, the pose workflow driven through the UI, and a renderer check of three fingers posed at once.

## Phase 4 — input engine and device routing
See HANDSTAGE_TEST_PLAN.md › Phase 4 results: 76 TS + 18 Rust tests (hand state machine with fake time, engine integration, editing helpers, privacy filter for routing keys) and a live preview run of the full routing flow.

## Phase 5 — keyboard and mouse component rigging
See HANDSTAGE_TEST_PLAN.md › Phase 5 results: 88 TS + 19 Rust tests, generators driven through the UI (104 keys + 8 mouse parts), simultaneous input, and input-to-render timing in a real DOM (median 0.2 ms with 124 parts).

## Phase 6 — advanced animation
See HANDSTAGE_TEST_PLAN.md › Phase 6 results: 102 TS + 19 Rust tests (sampling, one-shot/hold/loop/idle, simultaneous animations, fades, override vs add blending, coexistence with mappings, hand-routing triggers, editor preview, pose sequences) and the Animation Editor driven through the UI with a measured playback curve.

## Not verified automatically

These were implemented and compile and type-check, but were not driven end-to-end in the native window:

- Native file dialogs (Import images / frames / preset, Export, Backup, Restore) and window drag-and-drop. The underlying Rust commands *are* covered by the integration tests above.
- Tray menu clicks, close-to-tray, start minimized, launch on Windows startup.
- Running the NSIS / MSI installers. They were built successfully, but not installed on this machine to avoid changing the system.
- Behaviour inside elevated games or with anti-cheat (see LIMITATIONS.md).
- Inside OBS Studio itself (OBS isn't installed here). The overlay was tested in Chromium, which is the engine OBS Browser Source uses.

**Recommended manual checklist:** install the NSIS build; import a PNG by dragging it in; export and re-import a preset; add the URL to OBS; test the tray menu and the Ctrl+Shift+F9/F10/F11/F12 hotkeys while a game is focused.
