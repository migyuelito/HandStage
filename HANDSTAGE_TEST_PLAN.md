# HandStage — Test plan

## Existing coverage
| Suite | Count | Covers |
|---|---|---|
| `src/shared/engine.test.ts` (Vitest) | 19 | idle; multi-key fallback; priority vs recency; groups; combos; one-shot; toggle; click minimum; wheel pulse; overlays stack; themes; release frame; manual trigger; reset; W+A+Shift+click; cursor dead zone; pins; easing; pose toggle |
| `src-tauri` `cargo test --lib` | 11 | scan-code map; vk fallback; hotkey normalisation; image sniffing; natural frame sort; referenced assets; sample install + privacy filter; import validation; `.hspreset` round-trip; backup/restore/corruption; frame-list validation |
| End-to-end (scripted) | — | injected keys/mouse → WebSocket; privacy (unmapped = anonymous); hotkeys; emergency stop; overlay reconnect; server security; single instance (docs/TEST_REPORT.md) |

**Gaps today:** no renderer DOM tests, no UI component tests, no protocol contract test.

## Rules for every phase
- New logic lands with tests in the same change (engine/routing in Vitest with fake time; Rust in `cargo test`).
- Existing 30 tests must stay green; an e2e smoke run (inject Shift → overlay reacts; hotkey toggles) is repeated at the end of each phase.
- Renderer changes get a DOM test (jsdom/happy-dom) comparing sprite transforms within tolerance.

## New tests by phase

### P0 · Foundation
- `schema.v2.test.ts`: normalise defaults/clamps; reject cycles in `parentId` (a cycle → reparent to root + warning).
- `migrate.test.ts`: v1 sample → v2 has the same component count, ids and mapping targets; **golden**: resolved sprites (asset + world transform) for 10 input scenarios equal the v1 results.
- `transform.test.ts`: position-only inheritance; rotation off; scale off; opacity off; pivot rotation; attach point offset + rotation; 3-level chain; reparent preserves world transform.
- Renderer DOM test: the flat renderer places sprites at the expected matrices; hidden subtree → no nodes updated.
- Rust: `rebuild_filter` gathers keys from mappings, zone groups referenced by hands, and `bind:key` components in all views; actions toggle by component id in v2; `validate_preset` accepts v1 and v2.
- Perf: 150 components, 300 mappings, 10 held keys → `render()` under 2 ms (benchmark test, logged, not CI-gated).

### P1 · Component editor
Undo/redo of every operation; group/ungroup keeps world transforms; drag of a locked component is a no-op; stream-safe blocks editor mutations but allows `toggleElement`/`switchView`.

### P2 · Views
Switch preserves held keys; hands reset to the new view's home anchors; duplicate is deep (editing the copy leaves the original unchanged); `switchView` via hotkey changes OBS (e2e).

### P3 · Poses & fingers
Three fingers posed at once by three keys; releasing one restores only that finger; additive + replace on the same component; pose preview pin.

### P4 · Routing (spec §8–10, each one test with fake time)
1. Right-zone key → hand tweens mouse→keyboard after `delay`, over `duration`.
2. The mouse component's transform is unchanged throughout; mouse buttons still animate.
3. Mouse click while on keyboard → return per rule.
4. Simultaneous keyboard + mouse → policy (`latest` / `keyboard` / `mouse`).
5. Keys held during a transition stay applied to fingers after arrival.
6. Keys released during a transition → no stuck pose.
7. Interruption mid-tween retargets from the current interpolated transform (no jump > 1 px).
8. Two zones active at once (two hands) → each hand independent.
9. Inactivity timeout returns home.
10. Manual override holds against automatic rules until cleared.
11. reset / emergency stop / pause / preset change / view change / reconnect (`held` snapshot) → every hand at a valid anchor.
12. Rust: zone keys identified only when the zone is used by a hand rule.

### P5 · Device components
Generated keyboard: 1 component per layout key, bound codes; key press with zero mappings shows the pressed override; double-click window (detected inside it, not outside); mouse reacts with the hand hidden.

### P6 · Animation
Clip interpolation at t=0, mid and end for each easing; loop wrap; priority interruption; preview == overlay (same engine path).

### P7 · Presets
v2 preset with views/poses/zones/hands/clips → export with art → import into a fresh profile → deep-equal (except ids on collision); zone-only export/import.

### P8 · Device abstraction
A synthetic `{t:"x",dev:"pen"}` event maps to `InputState.devices`; a `device` trigger with a `pressure > 0.4` condition fires; unknown devices are ignored safely; old overlays ignore `x` messages.

### P9 · Release
Full run of all suites; e2e smoke; OBS check (real OBS if installed, otherwise Chromium); idle CPU < 3% of one core; memory stable over 30 minutes of synthetic input.

## Phase 1 results (2026-11-30)

| Check | Result |
|---|---|
| `npx vitest run` | **41/41 pass** (engine 19 ported to component ids; rig 15 new: tree order, cycle repair, depth, every inherit flag, hidden parents, attach points, mirroring, world↔local round-trip, pivot, migration incl. golden position, v2 untouched, no zero scale; rig operations 7 new: reparent keeps pose + refuses cycles, group/ungroup keep poses, duplicate subtree, delete subtree + mappings, reorder/indent/outdent, inherited lock + lock all, 150-part solve < 2 ms) |
| `cargo test --lib` | **13/13 pass** (+2: toggle components & legacy layers, reset to home) |
| `tsc --noEmit`, production build + installers | pass |
| **Old vs new renderer** on your real v1 preset (the previous commit's code in a git worktree vs the new code, same viewport, animations off) | **0 px difference** in 7 scenarios: idle; W held (offset); W+Shift+left click (overlay + replace); release W (fallback to Shift); reset; cursor at top-left; cursor at bottom-right |
| Rig Editor e2e (browser, dev shim) | tree shows the migrated rig; detaching the right paw keeps its on-screen box identical; adding an attachment point shows the marker and appears in the child's "Attach to"; add child, group, undo, redo; canvas drag moves; a locked parent blocks dragging its child; two undos restore the position |
| Page sweep | all 11 pages render; mapping rows/editor and Art States show component paths; no JS errors |
| Desktop app e2e (hotkeys injected while another app was focused) | legacy `toggleLayer` on the v1 preset hid/restored the paw; next-preset switched live to a v2 preset; `toggleElement` on v2 hid the right-paw tree while the **mouse stayed visible**; the overlay served by the real server reflected each change live, with no refresh |
| Not verified | native file dialogs, tray menu, installing the new installer (your installed copy is still the previous version) |

## Phase 2 results (2026-11-30)

| Check | Result |
|---|---|
| `npx vitest run` | **48/48 pass** (+7 views: default view for old presets, empty independent new views, deep duplicate leaves the original unchanged, can't delete the active/last view, stored views survive save→load, invalid active id falls back, held input carries into the new view's mappings) |
| `cargo test --lib` | **17/17 pass** (+4: switch swaps rigs and back is identity, unknown/active targets change nothing, never-used view gets an empty rig with the same canvas, privacy filter identifies only the live view's keys) |
| `tsc`, release build + installers | pass |
| Desktop e2e (dev build, test preset with Top-down + Front views, hotkeys injected while another app was focused) | holding Shift, Ctrl+Shift+F6 (Next view) switched to **Front** live: the server kept Shift held (no reset), the overlay showed only the front rig with the front view's Shift pose active, and a cross-fade ghost appeared and was removed within 1 s; Ctrl+Shift+F7 (Switch to view: top) switched back; Ctrl was anonymous in the front view (not mapped there), confirming per-view privacy |
| View Manager UI (browser, dev shim) | chips show kind, part count and live state; Duplicate copies 10 parts; New view is empty; Delete (confirm) removes an inactive view; the live view has no delete; top bar pill, Dashboard switcher and hotkey actions present |
| Not verified | switching from the panel button inside the native window (it calls the same Rust action the hotkey test exercised), tray menu |

## Phase 3 results (2026-11-30)

| Check | Result |
|---|---|
| `npx vitest run` | **57/57 pass** (+9 poses: W+E+R pose three fingers at once; releasing E resets only the middle finger; a multi-part pose with higher priority overrides per part and falls back to the still-held pose; additive stacks on idle and on a pose; problems flagged for missing poses/parts; capture stores only what moved and returns home; apply → adjust → update keeps image choices; duplicate independent, delete removes the pose's mappings; hand template chains joints so bending joint 1 swings the finger. Plus: deleting parts prunes pose entries; duplicating a view copies its poses) |
| `cargo test --lib` | **17/17 pass** (view swap now also carries poses, checked both ways) |
| `tsc`, release build + installers | pass |
| Pose workflow in the UI (browser, dev shim) | hand template added 17 parts; rotating Index 1 enabled "Save current layout as pose (1 part moved)"; saving created the pose and returned the finger to 0°; Edit put it back to 40°; changing to 60° and saving stored rotation 60 and returned home; a new mapping with Target → A pose shows the pose picker, hides artwork/offset fields, lists "Add motion on top"; the mapping list and Art States (new "Pose states" card) show the pose; no JS errors |
| Renderer check (real renderer + engine, test page) | hand template with curl poses on W/E/R: holding all three put each fingertip at 90° (3 joints × 30° through the chain) while the pinky stayed at 0°; releasing E returned only the middle finger; reset returned all |
| Not verified | desktop app run with real key presses (the input path is unchanged since Phase 2 and was e2e-tested then; pose logic is pure TypeScript and covered above) |

## Phase 4 results (2026-11-30)

| Spec scenario (§8–10) | Covered by | Result |
|---|---|---|
| Right-zone key → hand moves to the keyboard after the delay, over the duration | unit (fake time) + live preview | pass: no movement inside the 80 ms delay; arrived at the keyboard anchor |
| Mouse stays visible and stationary while the hand leaves | engine test + live preview | pass: mouse at (800, 380) throughout; never gets a routed pose |
| Mouse keeps responding while the hand is away | engine test + live preview | pass: click glow shown while the hand was on the keyboard |
| Mouse activity while the hand is on the keyboard → return | unit + live preview | pass |
| Simultaneous keyboard + mouse; priorities; tie-break | unit (3 tests) + live preview | pass; tie-break by newest input event (D-016, found and fixed during testing) |
| Quick taps shorter than the delay | unit | pass: hand stays |
| Keys released / held during a transition | unit | pass: the move finishes, then the return timer runs |
| Interrupted transition retargets without a jump | unit + live preview | pass: < 20 px change between frames in the unit test; 1 px in the preview |
| Inactivity return, return disabled (0) | unit | pass |
| Manual override holds against rules, automatic resumes | unit + engine message test + live preview | pass |
| Reset / emergency stop / pause → home; view or preset change starts at home; same-view edits keep position | unit + engine tests | pass |
| Missing anchors, disabled rules, hands without anchors | unit | pass |
| Idle with hands at home costs no frames | engine test | pass |
| Routing keys identified, others stay anonymous | Rust test | pass (zone + key rules in; unused groups and disabled rules out) |
| Hands travel with their view | Rust view-swap test | pass |
| Editing helpers + one-click setup route end to end | unit | pass |
| UI flow (browser, dev shim): add hand, one-click setup, zone tinting, anchors, rules, test panel | live preview | pass |
| Totals | | **76/76 TS, 18/18 Rust**, tsc clean, app + frontend build |
| Not verified | desktop run with real hooks (your release build was running for your own testing, so it wasn't replaced); release installer not rebuilt for the same reason | — |

## Phase 5 results (2026-11-30)

| Check | Result |
|---|---|
| `npx vitest run` | **88/88 pass** (+12 devices: bound key press state with no mappings; pressed art + release frame; simultaneous keys + mouse button + wheel + any-button lighting; own mapping overrides the built-in press; one generated mapping per bound part; keyboard generator counts/bindings/drawn keycaps; layout kept and centred; zone/group subset (WASD pad); keycap stretching + readable labels + body; mouse generator parts/bindings/placeholders; mouse independent of a routed hand; responsiveness with a 104-key + mouse rig) |
| `cargo test --lib` | **19/19 pass** (+1: keys bound to parts are identified, nothing else added) |
| `tsc`, app + frontend build | pass |
| UI (browser, dev shim) | "Keyboard…" with navigation + numpad built 104 bound keys; "Mouse…" built 8 parts; 112 labels rendered; holding W + A + Left Shift + left click + a scroll tick lit exactly W, A, L Shift, the left button, the wheel and lighting; all cleared on release; the property panel shows binding (A key / W / keep art, move Y 3) and label; no JS errors |
| Responsiveness (real DOM, 124 parts) | input → rendered: median 0.2 ms, p95 0.3 ms, max 1.3 ms over 150 events |
| Not verified | desktop run with real hooks (your release build was running for your testing); release exe/installer not rebuilt for the same reason |

## Phase 6 results (2026-11-30)

| Check | Result |
|---|---|
| `npx vitest run` | **102/102 pass** (+14 clips: sampling from rest / eased keys / held last key; stepped image keys; loop vs clamp; per-key easing; idle clips always play and loop; one-shot plays once for the clip length; two keys play two finger animations at once; held combo loops and stacks with the idle clip; fade in/out frozen at the stop frame; override priority per part with additive still stacking; clips coexist with mappings on the same part; hand routing "moving to" trigger starts and stops a clip; editor preview frozen at a time; editing helpers: key replace, pose sequence baking, rest keys, duplicate, delete with mappings) |
| `cargo test --lib` | **19/19 pass** (view swap now also carries clips) |
| `tsc`, app + frontend build | pass |
| UI (browser, dev shim) | new animation; part track added with a rest key; clicking the lane added a key at 500 ms; editing rotate 30 / move −20 showed in the preview frozen at the playhead (rotate 30°, y 380→360); playback from 0 measured 0→1→6→19→28→30° over 0.5 s then held; "Assign to input…" opened Input Mapping with the animation target |
| Not verified | desktop run with real hooks and release rebuild (your release build was running for your testing) |

## Phase 7 results (2026-11-30)

| Check | Result |
|---|---|
| `npx vitest run` | **106/106 pass** (+4 rig health: finds every dangling reference; repair is exact (10 fixes), leaves a clean rig and is idempotent; the engine survives a broken rig; reset clears keys, buttons, toggles, one-shots, clips and hand overrides) |
| `cargo test --lib` | **19/19 pass** |
| `tsc`, frontend + release build | pass |
| Desktop, real hooks (release build, window hidden, input injected with `keybd_event`/`mouse_event`, WebSocket client as observer) | 60 random overlapping key/mouse/wheel events processed with no errors; emergency stop with Shift held → `reset` + paused, resume → unpaused; preset switch with Shift held → `reset` + new rig; view switch top → front (4 parts) → top (10 parts); final held set empty (no stuck keys); stream-safe hotkey flipped the saved setting false → true → false |
| **Real OBS** (OBS Studio 33.0.3, obs-websocket 5.7.6; Browser Source 1000×560 over a magenta colour source in a temporary scene collection, frames taken with `GetSourceScreenshot`) | overlay renders with a **transparent background** (magenta visible around the art); holding Shift moved the left paw live; Ctrl+Shift+F9 hid it (only magenta) and showed it again, no refresh; Ctrl+Shift+F8 + F6 switched to a 2-part front view, where Shift swapped the paw art and moved it up; switching back restored the full rig; killing HandStage with Shift held → paw returned home, last rig kept on screen; relaunch → reconnected and input worked again. Test collection removed and OBS WebSocket settings restored afterwards |
| Not verified | performance inside OBS (frame time not measured there); multi-monitor/high-DPI OBS canvases; installer rebuild |

## Phase 8 results (2026-12-01)

| Check | Result |
|---|---|
| `npx vitest run` | **116/116 pass** (+10 pen: protocol message → input; privacy-mode message without position; unknown devices ignored; near / hover / contact / pressure tiers; pen and tablet buttons (also with the pen away); last position kept and reset clears the pen; keyboard + mouse + pen mappings active together; generated tablet parts react through bindings; pen grip poses applied while near / touching; pen routing rule with newest-input tie-break; schema defaults and round-trip) |
| `cargo test --lib` | **25/25 pass** (+6 pen: discrete changes immediate / motion throttled / flush timer; identical reports suppressed and quiet device leaves after 1 s; resync after reset; message format and privacy; HID value scaling (signed tilt, physical units, fallback, pressure); button names) |
| `tsc`, frontend + release build | pass |
| Probe: Windows synthetic pen → Raw Input | `InjectSyntheticPointerInput` (PT_PEN) produces Raw Input HID reports from "Microsoft HID RID 000D_0002" with preparsed data; `HidP_*` decoded pressure 300→700, tilt 20/-10, in-range, tip, barrel |
| **Desktop e2e, release build** (synthetic pen on a private topmost test window; WebSocket client as observer) | hover → `enter` + throttled `move`; touch → `down` (p 0.195); 12 drawing reports → pressure 0.26→0.96, tilt X 21→32; barrel → `button` [barrel] and back; lift → `up`; inverted pen → [eraser]; out of range → `leave`; a single report then silence → `leave` after 1.008 s. A mouse click while the pen was near produced **no** `m` message and no cursor messages; after `leave` the same click gave `m left 1/0` and cursor messages resumed |
| Overlay (built-in browser, live app, tablet test preset) | injected pen states move the stylus across the drawing area, lean it with tilt, light the drawing area (near), nib (contact), barrel and express key 1; "Hard stroke" (≥ 70 %) active at 90 % pressure; real synthetic-pen run observed in the overlay engine: near, touch with pressure 0.2→1.0, barrel, eraser, away |
| Panel UI (dev build connected to the live app) | Simulated pen pad: hover → near, press → contact at the slider pressure (60 %), leave → away; Settings shows the pen toggles; Rig Editor "Tablet…" dialog opens (and dialogs now render above the canvas) |
| Keyboard / mouse regression on the new build | mapped Left Shift → `k ShiftLeft 1/0`; unmapped F15 → anonymous `a`; mouse click → `m left` |
| Not verified | any **physical** tablet or pen; tablet express keys over HID (synthetic pens have none); Settings → Diagnostics pen device list in the real app window (the browser dev mock has no pen fields) |

## R6 results: integration (2026-12-01)

| Check | Result |
|---|---|
| `npx vitest run` | **164/164 pass** (+7 in `integration.test.ts`: keyboard ↔ mouse travel between part anchors with bindings active and the mouse static; simultaneous clicks, scroll and typing; nudged/moved keyboard carries its anchor and the paw on it; art swap + theme + canvas resize change nothing, theme swaps binding art; re-parent / group / reorder keep anchor positions; old preset behaves the same across save → load; generated parts keep one press binding) |
| `cargo test --lib` | 27/27 pass |
| Your preset (one-off script through the current code) | format 2 → 4, 9 parts / 17 mappings / 0 bindings, anchors at exactly the old canvas points (1100, 630) and (800, 590), no rig problems, input sequence without errors |
| Real app (dev build) + WebSocket observer + real input into a private test window | **old-format preset:** `k KeyJ` (old `bind`), `k KeyL` (mapping), M/Q anonymous, `m left`, `w down`. **New-format preset:** `k KeyJ`, `k KeyK` (zone), `k KeyM` (binding only), Q anonymous. **Your preset:** `k KeyW`, `k KeyJ`, `k KeyQ` |
| Overlay page (built-in browser, same code as the OBS Browser Source) | new-format preset: schema 4, anchors on parts, 4 binding mappings; real J → paw to (540, 420) at −8° (anchor on the keyboard part), click → back to the mouse part; 2 flipped sprites; bindings fired: M sparkle, scroll, click (paw) + glow (mouse body) together. Your preset: converted to schema 4, mappings fired, no console errors |
| Data safety | byte-for-byte identical afterwards (test presets removed, settings and auto-backups restored) |
| Not verified | OBS itself (not running); the Tauri panel window; physical tablets (unchanged from Phase 8) |

## R5 results: multiple device bindings (2026-12-01)

| Check | Result |
|---|---|
| `npx vitest run` | **157/157 pass** (+11 in `bindings.test.ts`, the feature request's right paw: own art/transition/easing per binding; equal priority → newest wins and falls back on release; higher priority wins regardless of order; added scroll motion stacks; typing overlay independent; modifier pose moves other parts; disabled binding inert; toggle and one-shot per binding; a binding plays an animation; bindings vs Input Mappings by priority; label lights for any binding; unique ids after duplicating; save → load keeps bindings; tie notice; pose/animation delete cascade; rig repair; generator defaults). The old device tests now load the **old single-binding format** and pass unchanged in meaning (migration) |
| `cargo test --lib` | **27/27 pass** (+1: part bindings identify their keys for key / combo / group triggers; a disabled binding adds nothing; the old `bind` test still passes) |
| `tsc`, frontend build | pass |
| Rig Editor (browser, local mode with a copy of your preset; nothing saved) | Right paw: "None yet" + "Also changes this part: Right paw click, Right paw right-click"; **+ Binding** opened the dialog with the part fixed; set Left mouse button, priority 10 → row "Left mouse button · priority 10" and a notice listing it with your two priority-10 mappings; add → 2 rows; switch off → dimmed; delete → 1 row; generated key W: one binding "W · moves, scales · priority 0", pressing W lit it and sank it (3 px, 94 %); no console errors |
| Data safety | only a copy of your preset was read; your data folder is byte-for-byte unchanged |
| Not verified | the real app window and OBS (R6 integration) |

## R4 results: directional controls (2026-12-01)

| Check | Result |
|---|---|
| `npx vitest run` | **146/146 pass** (+5 in `rigOps.test.ts`: tree lists front-most first with parents above children; ↑ moves the row up and draws on top, ↓ the opposite; attach indents in place under the row above and keeps the world pose; detach lands right above the old parent and keeps drawing over it; arrow nudges move exactly (dx, dy) on screen under parents turned 180°, mirrored, rotated+scaled, and rotated+mirrored+scaled). Updated: the old indent/outdent test for the new "part above" rule |
| `tsc --noEmit` | pass |
| Rig Editor (browser, panel in local mode with a copy of your preset; nothing saved) | tree order Effects › Sparkle, Left paw, Mouse + right paw › Right paw, Mouse, Keyboard (front to back); on the bottom row ↑ is enabled and ↓ / Detach disabled; ↑ then ↓ moved Keyboard one row up and back; Attach on Left paw put it under Effects in the same row; Detach put it back just above Effects; with "Mouse + right paw" turned 180°, → moved Mouse right on screen (local X −1) and Shift+↑ moved it up 10 px (local Y +10); no console errors |
| Data safety | only a copy of your preset was read; your data folder is byte-for-byte unchanged |
| Not verified | the left/right reversal from the original report (no screenshots; attach/detach were correct in code) |

## R3 results: orientation and transforms (2026-12-01)

| Check | Result |
|---|---|
| `npx vitest run` | **141/141 pass** (+9 in `orientation.test.ts`: art turn/flip CSS order and overlay; art fields never change worlds of children/attachment points; mirrored parts turn their image the other way; schema defaults and round trip; grandchild position and axis match matrix composition for rotated/scaled/mirrored parents with an attachment point; routed hand held at rest in the editor but moved by a pin preview; mouse/tablet across vs behind; hand template right/left × across/behind (thumb side, finger direction)). Updated: keyboard layout test now checks both views; template geometry test pinned to "behind"; pen grip pose names ("Right hand: …") |
| `cargo test --lib` | **26/26 pass** (+1: the sample faces across the desk: keyboard/mouse art flipped, mouse follow inverted, W reach down, Space reach up, paw art untouched) |
| `tsc`, frontend build | pass |
| Sample (dev build, panel in local mode with the new sample) | idle: space bar and mouse buttons towards the viewer, right paw's toes on the mouse buttons, left paw over A/S/D; W held → paw one row down; Space + left click → paw up to the space bar and the bottom-left (left) button glows |
| Rig Editor (browser) | Image rotation / flips shown for parts with art; ↻ turned the keyboard art 90° and the selection box followed at once (after the box-lag fix); a routed paw stayed at its Rig Editor pose while a zone key sent its controller to the keyboard |
| Builders (browser) | Keyboard… default "Across the desk": Space above S, W below S; Hand template default Right / Across → "Right hand", scale (1, −1) |
| Data safety | user data compared byte for byte with the backup afterwards (two auto-backup rotations from the dev runs undone); temporary mock files removed |
| Not verified | the real app window (Tauri webview); OBS itself; routing animation in the hidden browser pane (frames pause there; stepping the engine with explicit times shows the paw reaching the keyboard) |

## R2 results: anchor system (2026-12-01)

| Check | Result |
|---|---|
| `npx vitest run` | **132/132 pass** (+16 in `anchors.test.ts`: old anchors keep their exact pose for a top-level hand with its own rotation/scale, a hand on an attachment point of a rotated mirrored parent, a hand that doesn't inherit position, and the Sample Paws "hand part switched" case; home follows the Rig Editor and rotation/scale are relative; anchors follow a moved/rotated/scaled part; attachment point as base; art swap and canvas resize change nothing; switching the hand part keeps part/canvas anchors; pin drag lands exactly under rotated/mirrored/scaled targets; choosing a part / reset to automatic; deleted target falls back and is repaired; editing the current anchor moves the hand at once; keyboard setup finds the keyboard group, sits over the zone's keys on a key-by-key keyboard, falls back beside the hand) |
| `tsc --noEmit` | pass |
| Real preset (dev build, browser panel + overlay page) | your Sample Paws preset loads as schema v3 with its anchors unchanged (attached to "Mouse + right paw" at 300/250 and 0/210); overlay engine gets the same anchors; no console errors |
| Hands page (browser) | "Attached to" lists parts (the hand's own part and its children excluded); choosing Keyboard put the anchor at 0/0 on it; Preview moved the test preview's part to the keyboard centre (canvas 390, 420) |
| Rig Editor pins (browser) | pins drawn for both anchors; dragging the Keyboard pin stored −180/60 relative to the keyboard and the routed part followed; changing the keyboard's X by +60 moved the anchor and the routed part by exactly 60 |
| Data safety | user data backed up first; files compared byte for byte afterwards (the dev run's auto-backup rotation was undone) |
| Not verified | the real app window (Tauri webview) UI; OBS itself (the overlay page was checked in the browser) |

## Acceptance criteria per phase

Defined in `HANDSTAGE_ROADMAP.md`; a phase is done only when its listed tests exist and pass, and the previous suites stay green.
