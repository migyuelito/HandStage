# HandStage

**A VTuber keyboard, mouse & hand input overlay for OBS — powered by your own artwork.**

HandStage watches your keyboard and mouse (globally, even while a game or drawing app is focused) and animates *your* art in a transparent overlay that OBS captures with a Browser Source. Paws, human hands, robot claws, tentacles, a floating keyboard: any art style works, because you import the images and decide what each input shows.

It is separate from your VTuber model. It does not need a webcam, face tracking, or changes to your existing model software.

---

## Highlights

- **Global input**: keys, combinations, key groups, mouse buttons (including side buttons), scroll, and cursor movement.
- **Your art, no editor lock-in**: PNG, WebP, GIF, SVG and JPG files, frame sequences, and sprite sheets. Drag and drop to import.
- **Flexible mapping**: *when* (a key, combo, group, any key, mouse button, scroll, movement, or a manual trigger) → *show* (an image on any part of your rig) → *how* (replace or overlay; hold, play once, or toggle), plus priority, offset, rotation, scale, transition, and a release frame.
- **Layered states**: holding W + A + Shift + left click shows the right combination. Releasing one key falls back to whatever is still held, never wrongly back to idle.
- **Live control**: show/hide, art sets, presets, per-part visibility toggles, custom animations, and emergency stop. Use the Dashboard, the tray, or global hotkeys; OBS updates instantly with no refresh.
- **Component rigs**: build a rig from any number of parts in a tree (hand → finger → joint, mouse → buttons, keyboard → keys). Each part has position, rotation, separate X/Y scale, opacity, pivot, visibility and lock, and chooses which of its parent's movements it follows. Attachment points let parts snap onto named spots of their parent. Edited visually in the **Rig Editor** with drag/scale/rotate handles, drag-and-drop tree, grouping, undo/redo and rig lock. Old presets upgrade automatically.
- **Animation editor**: keyframe animations for any parts (fingers, hands, keys, the mouse, groups) on a timeline with per-key easing, opacity and image swaps. Loop them, run them as idle animations, or trigger them from keys, combos, mouse, hand routing or hotkeys. Animations add their motion on top of everything else, so several can play at once; override mode lets the highest priority win per part. Saved poses can be dropped onto the timeline to build pose sequences.
- **Drawing tablets** (Windows Ink pens): a stylus that follows your pen across a drawn tablet, leans with its tilt and dips with pressure; triggers for hovering, touching (with pressure levels), the pen side button, eraser and tablet buttons; pen grip poses; hands that move to the tablet when you pick up the pen. See [docs/TABLETS.md](docs/TABLETS.md) for device compatibility (no physical tablet tested yet).
- **Keyboard and mouse rigs**: keep a single keyboard/mouse image, or build them from parts. Any part can be bound to a key, a mouse button (or any button, for lighting) or the wheel, with its own press animation, pressed/release art or glow, all without writing mappings. Generators build a full keyboard (or just a zone, like WASD) of individual keys with labels, and a mouse with body, buttons, wheel, side buttons and lighting.
- **Hands that move between devices**: define your own keyboard zones on an on-screen keyboard, give a hand named resting places (on the mouse, on the keyboard…) and rules ("when the right zone is used, go to the keyboard"). The hand glides over with configurable delay, travel time, easing, priority and return timer; the mouse stays put and keeps reacting. Manual overrides by hotkey.
- **Poses and fingers**: pose parts on the canvas and save the arrangement as a named pose (e.g. "index finger pressing"). Map keys, groups, mouse buttons or manual triggers to poses; several keys held at once each drive their own fingers. An optional hand template builds a palm with chained finger joints. "Add motion on top" stacks small motions over whatever is showing.
- **Multiple views**: keep independent rigs per preset (top-down, front-facing, custom), each with its own art, parts, positions, mappings and canvas. Switch live from the Dashboard, the Rig Editor or a hotkey, with an instant cut or a cross-fade. Held keys carry over.
- **Art States board**: every part's idle art and states on one screen. Swap art inline, set priorities, toggle layers, and pin any state into the preview without pressing a key. One click adds an alternate hand, mouse or keyboard pose.
- **Frame sequence editor**: play and scrub frames, reorder, duplicate (to hold a frame longer), remove, reverse, ping-pong.
- **Themes**: complete alternate artwork (Day/Night/outfits) that swaps any image without touching mappings, with live switching from the Dashboard or hotkeys.
- **Transitions**: per-state duration and easing (smooth, linear, in-out, bouncy overshoot), plus a global animation speed.
- **Visual layout editor**: drag, scale, rotate, align, lock, grid and snapping, undo/redo, any canvas size.
- **Presets and themes**: switch whole setups live. Export a `.hspreset` that bundles its artwork to share with others.
- **Stream-safe mode**: one click (top bar, tray or hotkey) locks editing during a stream so nothing gets moved by accident; hotkeys, views, presets, themes and emergency stop keep working.
- **Rig repair**: Settings → Diagnostics lists broken references (left behind after deleting parts, poses, animations or zones) and repairs them in one click. Missing artwork is reported, never removed.
- **Private by design**: not a keylogger (see [Privacy](#privacy)).
- **Lightweight**: about 0% CPU when idle. Only changed DOM nodes update, and animation frames only run while something is animating.

## Quick start

1. Install HandStage (see [docs/INSTALL.md](docs/INSTALL.md)) and launch it.
2. The **Sample Paws** preset is loaded, so press keys or click to watch the Dashboard preview react.
3. Go to **OBS Setup**, click **Copy**, and add a **Browser** source in OBS with that URL and the shown width and height.
4. Import your own art in the **Art Library**, build your rig in the **Rig Editor**, and wire it up in **Input Mapping**.

Guides:

| Guide | What's in it |
|---|---|
| [docs/INSTALL.md](docs/INSTALL.md) | Installing, building from source, permissions |
| [docs/OBS.md](docs/OBS.md) | Adding the overlay to OBS |
| [docs/ARTWORK.md](docs/ARTWORK.md) | Preparing and mapping your artwork |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | Fixes for common problems |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it works inside |
| [docs/LIMITATIONS.md](docs/LIMITATIONS.md) | Known limitations |
| [docs/TEST_REPORT.md](docs/TEST_REPORT.md) | What was tested and how |

## Privacy

HandStage is a **visual input tracker, not a keylogger**.

- It never records typed text, keystroke history, or clipboard contents. Only the set of *currently held* keys exists, in memory.
- A key's identity reaches the overlay **only if one of your mappings uses it**. Every other key becomes an anonymous "a key was pressed" pulse.
- **Privacy mode** makes every key anonymous. **Excluded keys** and **mute combos** (e.g. hold Ctrl+Alt) silence tracking completely.
- **Emergency stop** (Ctrl+Shift+F12 by default) halts all tracking instantly.
- Nothing leaves your PC. The overlay server listens on `127.0.0.1` only, requires a private token, and rejects foreign `Host` headers. There are no accounts, analytics, telemetry, or cloud services.
- Pen input is a live state only (near, touching, pressure, tilt, buttons, position on the tablet), never recorded. Privacy mode leaves the pen position out.
- Global hooks are removed when HandStage exits.

## Default hotkeys

| Keys | Action |
|---|---|
| Ctrl+Shift+F9 | Show / hide overlay |
| Ctrl+Shift+F10 | Pause / resume tracking |
| Ctrl+Shift+F12 | Emergency stop |
| Ctrl+Shift+F11 | Next art set |
| Ctrl+Shift+F8 | Next preset |

All of these can be changed or added to on the **Hotkeys** page.

## Tech stack

Tauri 2 (Rust) · React 19 + TypeScript · Vite · axum (local HTTP/WebSocket) · Windows low-level hooks via `windows-sys`.

## Development

```powershell
npm install
npm run tauri dev      # run with hot reload
npx vitest run         # engine unit tests
cd src-tauri; cargo test --lib   # Rust unit + integration tests
npm run tauri build    # release exe + installers
```

Requirements: Node 20+, Rust (stable, MSVC toolchain), Visual Studio Build Tools with the C++ workload, and WebView2 (preinstalled on Windows 10/11).
