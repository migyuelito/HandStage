# Architecture

```
┌──────────────── HandStage process (Tauri 2) ─────────────────┐
│  input-hook thread ── WH_KEYBOARD_LL / WH_MOUSE_LL           │
│     (copies scan code / button into a channel; never blocks) │
│        ▼                                                     │
│  input-processor thread                                      │
│    • scan code → physical key name (KeyA, ShiftLeft, …)      │
│    • held-set de-duplication (ignores auto-repeat)           │
│    • global hotkey matching  → actions.rs                    │
│    • privacy filter (relevant keys / anon / excluded / pause)│
│    • stuck-key repair (GetAsyncKeyState every 250 ms)        │
│  mouse-sampler thread (cursor position at N Hz, only on move)│
│        ▼                                                     │
│  tokio broadcast ──▶ axum server on 127.0.0.1:47913          │
│                       /overlay   /ws   /art/<id>/<file>      │
│  state.rs   settings, library, presets (JSON in %APPDATA%)   │
│  commands.rs IPC for the control panel                       │
│  WebView: React control panel ── IPC + /ws (role=panel)      │
└──────────────────────────────────────────────────────────────┘
                 ▲ ws://127.0.0.1:47913/ws?token=…
           OBS Browser Source (overlay.html)
```

## Why this design

- **Tauri + Rust** keeps the app small (one exe of a few MB, no bundled Chromium) and gives direct, safe access to Win32 hooks.
- **Low-level hooks** work regardless of which window is focused, need no admin rights and no driver, and pass input through untouched.
- **Physical key names** (`KeyboardEvent.code` style) make mappings layout-independent, and the panel captures keys with ordinary DOM events using identical names.
- **One renderer, two hosts**: `src/shared/renderer.ts` drives both the OBS overlay and every preview in the panel, so the panel shows exactly what OBS shows.
- **Local WebSocket** fits OBS's Browser Source model, supports any number of overlays, and reconnects automatically.

## Key press data flow

1. The hook copies `(vk, scan, extended, down)` into a channel and returns immediately.
2. The processor maps it to `KeyW`. If it was already held (auto-repeat), it stops here.
3. It checks hotkeys against the normalised held set.
4. Filter: paused / keyboard off / excluded / mute-combo → drop. Privacy mode, or a key no mapping uses → `{"t":"a"}` (anonymous pulse). Otherwise `{"t":"k","c":"KeyW","d":1}`.
5. The broadcast goes to all WebSocket clients; nothing is stored.
6. In the overlay, `Engine` updates its held set, detects rising/falling edges per mapping, and `Renderer` touches only the sprites whose image, transform, or frame changed.

## Visual state resolution (`src/shared/engine.ts`)

For each component:
- **Replace** mappings that are active compete: highest priority wins, and ties go to the most recently activated. A finished hold with a release image shows during its release window.
- **Overlay** mappings are drawn on top, all at once, sorted by priority, fading with their transition.
- Nothing active → the component's idle image.

Since Phase 1 the rig is a component tree (schema v2): world transforms are computed in `src/shared/rig.ts` and every part is drawn flat under the stage. See HANDSTAGE_ARCHITECTURE.md for the full rig design.
- The art set swap table is applied last.

Behaviours: *hold* (with minimum display times for clicks and scroll), *oneshot* (fixed duration, or the animation length), *toggle*. Scroll ticks and manual triggers are impulses.

## Persistence & safety
- Atomic writes (temp file + rename). Corrupted JSON is moved aside, never deleted, and reported in Diagnostics.
- Automatic JSON backup on every start (last 5 kept). Deleted presets go to `backups/`.
- `schema.ts` normalises every preset/library (defaults, clamping); Rust validates structure and ids.
- Asset ids and file names are validated before touching the filesystem; zip imports are guarded against path traversal. Image content is sniffed, not just the extension.

## Performance
- When idle: no timers or animation frames run in the overlay.
- `requestAnimationFrame` runs only while frames, timed states, or cursor smoothing are active.
- DOM writes only on change; CSS transforms are GPU-composited.
- Cursor position is throttled to the configured rate and only sent when it changed.
