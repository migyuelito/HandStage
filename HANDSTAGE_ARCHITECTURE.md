# HandStage — Architecture (existing → proposed)

Audit date: 2026-11-30 · Codebase at commit `a50938f` (~7,000 lines: Rust ~2,600, TypeScript ~4,400).

---

## 1. Existing architecture (as built)

```
Windows LL hooks ─▶ Rust input processor ─▶ tokio broadcast ─▶ axum 127.0.0.1:47913
 (input/hook.rs)    (input/mod.rs)                              /overlay /ws /art
                     • scan code → physical key name
                     • hotkeys → actions.rs (edits preset JSON)
                     • privacy filter (relevant keys from preset)
Rust state.rs: settings.json, library.json, presets/<id>.json (Value), backups
Rust commands.rs: IPC for the panel (presets, art import, packaging, backups)
                                   │ WebSocket (JSON messages)
             ┌─────────────────────┴──────────────────────┐
     OBS overlay (overlay.html)              Control panel (React, Tauri webview)
             └── shared/renderer.ts + shared/engine.ts ───┘  (same code in both)
```

### 1.1 Input (Rust)
- `hook.rs`: `WH_KEYBOARD_LL` + `WH_MOUSE_LL` on a dedicated thread. Callbacks copy integers into a channel and always call `CallNextHookEx`, so input is never blocked. Cursor position goes into atomics.
- `RawEvent` = `Key {vk, scan, extended, down}` | `Button {button, down}` | `Wheel {delta, horizontal}`. **Keyboard and mouse only.**
- `mod.rs` processor: de-duplicates auto-repeat, matches hotkeys, privacy filter, repairs stuck keys (`GetAsyncKeyState` every 250 ms). The mouse sampler sends position at N Hz, only on change.
- **Privacy filter coupling:** `state.rs::rebuild_filter` walks `preset.mappings[].trigger` and only understands the `key`, `combo` and `group` trigger types. Any key not found there is sent anonymously. ⚠ Every new feature that needs a key's identity (zones, routing, key-bound components) **must** be added here, or it will silently receive nothing.

### 1.2 Protocol (WebSocket, JSON)
`config` (settings subset, screen rect, preset, library) · `held` snapshot · `k` key · `a` anonymous key · `m` mouse button · `w` wheel · `p` cursor position · `trigger` manual · `reset` · `pong`. One-way, server → client. Token auth plus a Host-header check.

### 1.3 Data model (TypeScript owns the schema: `shared/types.ts` + `schema.ts`, schemaVersion 1)
```
Preset
 ├ canvas {width,height}
 ├ elements[]            ← fixed 2 levels: Element → Layer[]
 │   Element: x,y,scale(uniform),rotation,opacity,flipX,locked,visible,home,follow
 │   Layer:   assetId(idle), offsetX/Y, scale(uniform), rotation, visible
 ├ mappings[]            trigger → (elementId, layerId) + asset, mode replace|overlay,
 │                       behavior hold|oneshot|toggle, priority, offset/rotate/scale,
 │                       transitionMs, easing, release frame, artSetId
 ├ groups[]              named key sets
 ├ artSets[] ("Themes")  asset swap tables
 ├ animation {speed} · mouse {timing, smoothing, sensitivity, deadzone, bounds}
Library: assets[] (image | frames | spritesheet), categories, collections
Settings (Rust struct): toggles, privacy, hotkeys, port/token, startup
```

### 1.4 Rendering (`shared/renderer.ts`)
- DOM: `stage → element div (CSS transform) → layer div → sprites (img/div)`. **Nesting is real DOM nesting**, so children inherit *everything* from parents (no selective inheritance, no pivots, no scaleX/Y).
- Change-detected DOM writes; `requestAnimationFrame` only while something animates (≈0% CPU when idle).
- `engine.resolveLayer` scans **all mappings for every layer, every frame**: O(layers × mappings). Fine today (~5 × 16); not fine for 100+ key components.
- Cursor follow is per element (range nudge, smoothing).

### 1.5 Engine (`shared/engine.ts`)
Held sets → per-mapping runtime (rising/falling edges) → per-layer resolution (replace = highest priority, then most recent; overlays stack) → theme swap. Pins (preview only). There is **no notion of hands, devices, zones, poses or views.**

### 1.6 Panel
Pages: Dashboard, Live Preview (simulator), Art Library (+ frame editor), Art States, Input Mapping, Animation, Layout Editor (element/layer, drag/scale/rotate, undo/redo, snap), Presets (+ Themes), Hotkeys, OBS Setup, Settings (+ diagnostics). State lives in a Zustand store with versioned debounced saves.

### 1.7 Actions (`actions.rs`)
Hotkey, tray and panel actions. `toggleElement`, `toggleLayer` and `resetLayout` **edit preset JSON by `elements[].layers[]` path**, so they're coupled to schema v1.

---

## 2. Proposed architecture

> **Status (Phase 8):** the input abstraction (§2.8) is implemented for pens: `RawEvent::Pen` from a Raw Input digitizer thread (`input/pen.rs`), the `t:"x"` channel, engine pen state, `pen`/`penButton` triggers and bindings, `pen` routing rule, pen follow, tablet generator and pen grip poses. See `docs/TABLETS.md`.
>
> **Status (R6):** no architectural change; the refinement round (R1–R6) is complete and integration-tested (`integration.test.ts`, real-app run).
>
> **Status (R5):** `Component.bindings` replaces `bind` + `press`: any number of full mappings per part, generated as `bind:<part>:<binding>` and resolved with Input Mappings (D-023); schema v4 migrates old single bindings; the Rust filter reads binding triggers.
>
> **Status (R4):** the Rig Editor tree lists siblings front-most first (`treeRows`, display only); attach/detach follow the displayed rows; arrow nudges are screen-space (`rigOps.nudge`, D-022).
>
> **Status (R3):** image-only orientation per part (`artRotation`, `artFlipX`, `artFlipY`, D-020) applied last in `cssTransform`; the Rig Editor preview holds routed hands at rest (`Renderer.holdHands`); generated rigs and the sample face across the desk by default (`Facing`, D-021).
>
> **Status (R2):** anchors (§2.4) are placed relative to the hand's own position, a part / attachment point, or the canvas, and resolved against the rig at rest (`anchorPoint` / `anchorPoses` in `hands.ts`, D-019). Schema v3 migrates old anchors losslessly. The Rig Editor shows draggable anchor pins.
>
> **Status (Phase 7):** streaming polish: `Settings.streamSafe` panel lock (D-012), tray view/stream-safe items, overlay resets held state on disconnect, renderer clears motion on rig change and skips drawing while hidden, `src/shared/rigHealth.ts` (dangling-reference report + repair). Verified in real OBS 33.0.3.
>
> **Status (Phase 6):** clips (§2.6) are implemented: `src/shared/clips.ts` (sampling, editing, pose baking), engine playback with fades and add/override blending, renderer integration (motion, opacity, image keys), `hand` trigger, Animation Editor page.
>
> **Status (Phase 5):** device components (§2.5) are implemented: `Component.bind` (key / mouse button or any / wheel), `press` state (keep+move / swap / overlay, release frame, priority) turned into generated mappings (D-017); `label` (text or drawn keycap); keyboard and mouse generators in `src/shared/devices.ts`.
>
> **Status (Phase 4):** routing (§2.4) is implemented: zones = key groups with `zone: true`; per-view `hands` (anchors, rules, return timer, tie-break) in `VIEW_KEYS`; `HandController` state machines inside the engine; renderer applies routed poses to the hand's root part; Rust filter identifies keys used by routing rules; `handGoTo`/`handAuto` overrides.
>
> **Status (Phase 3):** poses (§2.3) are implemented: per-view `poses`, mapping `poseId` targets, additive blending, capture-from-canvas editing and a hand template. Bound key/mouse components, routing and clips are still proposals.
>
> **Status (Phase 2):** views are implemented with the storage rule of D-015 (live rig at the top level, others in `views[]`), plus cut/cross-fade transitions and held input carried across switches.
>
> **Status:** §2.1 (component model, minus views), §2.2 (transforms and attachment) and the mapping index are **implemented** as of Phase 1. Views (§2.7), poses (§2.3), routing (§2.4), device components (§2.5), clips (§2.6), the device channel (§2.8) and stream-safe mode (§2.9) are still proposals. Implementation notes: no shear in world transforms; attachment points carry position only; `Preset.components` lives at preset level until views move it into `views[]`.

Guiding rule: **Rust stays a dumb, private, fast input source. All rig logic lives in TypeScript** (`shared/`), so the OBS overlay and the preview stay identical and unit-testable without Windows.

```
                 ┌─────────────── shared/ (pure TS, no DOM except renderer) ───────────────┐
input events ──▶ │ InputState ──▶ Rules/Mappings ──▶ Hand state machines (routing) ──▶      │
(keys, buttons,  │                    │                     │                              │
 wheel, pos,     │                    ▼                     ▼                              │
 future: pen)    │              Pose/State resolver ──▶ Component overrides ──▶ World      │
                 │              (priority + blend)        (per component)       transforms │
                 └──────────────────────────────────────────────────────────▶ renderer ──┘
                                                                               flat DOM
```

### 2.1 Rig data model (schemaVersion 2; v3 since R2 changes anchors only, D-019)
```
Preset
 ├ views[]                      ← NEW: independent rigs (top-down, front, custom)
 │   View { id, name, kind: "top"|"front"|"custom", canvas{w,h},
 │          components[] (flat list, parentId links → tree),
 │          mappings[], poses[], hands[], anchors[] }
 ├ activeViewId, viewTransition {type: cut|fade, ms}
 ├ groups[]  (key groups AND keyboard zones; see D-006)
 ├ artSets[] (Themes), animation, mouse         (unchanged, preset-wide)
```

**Component** (replaces Element *and* Layer; any depth):
```
id, name, type: "group"|"sprite"|"hand"|"finger"|"key"|"mouseButton"|"device"|"custom",
parentId | null, order (z within parent), visible, locked,
assetId (idle art, optional; groups may have none),
transform { x, y, rotation, scaleX, scaleY, opacity },
pivot { x, y }       (rotation/scale origin, in px relative to the art centre)
artRotation, artFlipX, artFlipY   (R3: turns/flips only the drawn image, around its centre; D-020)
inherit { position, rotation, scale, opacity }   (each boolean, default true)
attach  { pointId? } (optional named attachment point on the parent)
attachPoints[] { id, name, x, y, rotation }      (points children can attach to)
bind?   { kind: "key", code } | { kind: "mouse", button } | { kind: "wheel" }
        → built-in pressed state without needing a mapping per key
follow? (existing cursor-follow, now per component)
blend   "normal" | "add" | "multiply" | "screen"  (CSS mix-blend-mode)
props   { [k]: string|number|boolean }            (custom properties)
```
Schema v1 → v2 migration (lossless, automatic): each Element → `group` component; each Layer → `sprite` child; mappings retarget `layerId` → component id; canvas → single view "Main (top-down)".

### 2.2 Transforms & attachment
- World transform = parent world ∘ (attach point) ∘ local, computed with 2D affine matrices in JS.
- Selective inheritance: when `inherit.rotation = false`, the child uses the parent's world position but its own absolute rotation (and likewise for scale and opacity).
- **Rendering becomes flat**: every visible component is one absolutely positioned node under the stage, with `transform: matrix(a,b,c,d,e,f)` and an explicit `z-index` from tree order. This is the only way to get selective inheritance and pivots in the DOM, and it is cheaper than deep nesting.
- Matrices are only recomputed for dirty subtrees (a moved parent marks its descendants).

### 2.3 States, poses and blending
- **Mapping** (existing, kept): trigger → target component → asset/transform delta.
- **Pose** (new): named set of per-component overrides `{componentId, assetId?, dx, dy, rotation, scaleX, scaleY, opacity}`. Mappings can target a pose instead of a single component, which is how one key curls three finger joints.
- Per-component resolution: collect active contributions →
  - `replace` contributions: highest priority wins (as today);
  - `additive` contributions: transform deltas summed (so a finger press can stack on a hand move);
  - overlays stack as today.
- Simultaneous finger states fall out naturally: different fingers are different components, each resolved independently.
- **Index** mappings by target component at config time, so per-frame cost is O(active contributions), not O(components × mappings).

### 2.4 Hands, anchors, zones, routing
- **Anchor**: named place a hand rests (e.g. "On mouse", "Keyboard right"), attached to a target: `rest` (the hand part's own Rig Editor position), `part` (a part or one of its attachment points, offsets in that part's space) or `canvas`. Rotation/scale are relative to the hand part's Rig Editor pose. Resolved to the hand's parent space against rest worlds on every config change (D-019).
- **Hand**: `{ id, componentId (hand root), homeAnchor, rules[], idleReturn }`.
- **Routing rule**: `when <zone/group active | mouse activity | custom> → go to <anchor>`, with `delayMs`, `durationMs`, easing, priority, `returnAfterMs`, `returnTo`, `manualOverride`.
- **Keyboard zones** = key groups with optional `{ color, handId }` (D-006); edited visually on a keyboard canvas.
- **Hand state machine** (pure TS, one per hand):
  `AtAnchor(a)` → `Transitioning(from transform, to anchor, t0)` → `AtAnchor(b)` · `ManualOverride(anchor)`.
  - Inputs during a transition retarget **from the current interpolated transform** (no snapping).
  - Mouse activity and keyboard-zone activity both raise "demand" scores; the highest-priority demand wins; ties follow a configurable rule (`latest` | `keyboard` | `mouse`).
  - Recovery: `reset`, emergency stop, pause, preset/view change and reconnect all put every hand at its home anchor, instantly or by tween.
- **The mouse is a separate component tree.** It never moves with the hand; it always reacts to its own bindings.

### 2.5 Keyboard & mouse as components
- "Generate keyboard" tool: creates a `group` with one `key` component per physical key (from `shared/keys.ts` layout rows), each with `bind {kind:"key", code}`. Users may delete or restyle any key, or keep a single image.
- Mouse rig: body + `mouseButton` components bound to `left|right|middle|x1|x2` and a `wheel` component.
- Bound components have built-in *pressed* overrides (asset and/or transform), so a 104-key board needs no 104 mappings.
- Double-click detection: TS, time window (configurable), emitted as a derived trigger.

### 2.6 Animation
- Existing: frame sequences, sprite sheets, GIF/WebP, transitions with easing.
- New: **keyframe clips** `{ id, name, durationMs, loop, tracks: [{componentId, property, keys:[{t, value, easing}]}] }`, played by triggers like any state (priority-aware, previewable). Rendered by the same per-frame resolver; no image frames required.

### 2.7 Views
- One active view per preset; `switchView` (and `nextView`) actions over IPC/hotkeys/tray.
- Overlay transition: cut or cross-fade (the old and new view stages briefly co-exist).
- Engine runtime state (held keys) survives a view switch; hand state machines reset to the new view's home anchors.

### 2.8 Input abstraction (future drawing input)
- **Protocol**: keep the compact messages for keyboard/mouse (hot path), and add one generic message for every other device:
  `{ "t":"x", "dev":"pen", "id":"pen0", "ev":"move|down|up|hover|leave|button", "v": { x, y, pressure, tiltX, tiltY, twist, buttons } }`.
- **Engine**: `InputState` gets a per-device map of channel values. Triggers gain `{ type: "device", dev, ev, cond? }` (e.g. `pressure > 0.4`). Mappings and hand rules can target devices (a "tablet" anchor).
- **Rust**: `RawEvent` gains a `Device { … }` variant fed by future backends behind a trait (`InputBackend::start(tx)`). Keyboard and mouse hooks are just the first backend.
- **Windows options** (investigated; see DECISIONS D-010): Raw Input HID digitizer (global, gives pressure/tilt), Wintab (vendor drivers, very compatible), and `WM_POINTER`/Windows Ink (only for our own windows, so it can't be used for global tracking). The LL mouse hook already sees pen movement as mouse movement (tagged via `GetMessageExtraInfo`).

### 2.9 Editing vs streaming mode
A `streamSafe` setting (panel only). When it's on, the layout, rig and component editors are read-only and canvas dragging is disabled; live toggles (visibility, views, themes, poses, emergency stop) stay available.

### 2.10 System boundaries (unchanged principles)
- Rust: OS input, hotkeys, privacy filter, files, server. Never interprets rigs beyond ids and the keys to track.
- TS shared: schema, migration, engine, routing, renderer, with no Tauri imports.
- Panel: editors only; writes the preset, Rust broadcasts it, and the overlay re-renders.
- OBS: a dumb client; reconnects; never needs a refresh for config changes.
