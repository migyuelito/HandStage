# HandStage — Progress

Last updated: 2026-12-01 · **Refinement round, R6 (Integration testing): complete, awaiting review; R1–R5 approved.** R5 approved and committed (`3bc9e5e`).

## Refinement round (feedback on 1.0)
R1 investigation → R2 anchors → R3 orientation and transforms → R4 directional controls → R5 multiple device bindings → R6 integration testing. Root causes and the plan are in `HANDSTAGE_ROADMAP.md` → "Refinement round".

### R6 — Integration testing ✅
| Check | Result |
|---|---|
| Automated integration tests (`integration.test.ts`, 7): a streamer-style rig (generated keyboard + mouse facing across the desk, routed paw with anchors on those parts, image flip, four bindings on the paw) | keyboard ↔ mouse travel between part anchors while bindings keep working and the mouse never moves; simultaneous clicks / scroll / typing resolve predictably; nudging or moving the keyboard carries its anchor and a paw sitting there; art swaps, theme switch and canvas resize move nothing (themes swap binding art too); re-parenting / grouping / reordering keep anchors on screen; an old preset behaves the same before and after save → load; generated parts keep one press binding |
| Your real preset through the current code (one-off, read only) | format 2 → 4; 9 parts, 17 mappings, 0 bindings kept; both anchors resolve to exactly the canvas points the old version used; no rig problems; typing / clicking / scrolling / manual trigger / reset run without errors |
| Real app (dev build), **old-format** test preset (single `bind`, absolute anchors) + real keyboard/mouse input | J (bound the old way) and L (mapped) identified, M and Q anonymous; click and scroll broadcast |
| Real app, **new-format** test preset (anchors on parts, image flips, 4 bindings on 2 parts) | J and K (zone) and **M (used only by a part binding)** identified, Q anonymous; overlay page: paw travelled to the anchor on the keyboard part, (540, 420) at −8°, and back to the mouse-part anchor after a click; keyboard and mouse art drawn flipped; M sparkle, scroll motion, and one click firing two bindings on two parts |
| Real app, **your Sample Paws** preset | overlay converts it to format 4 with anchors unchanged; W, J, Q identified (used by your mappings/zones); W reach, left-side keys, right paw click and scroll mappings fired; no console errors |
| Data safety | backed up first; two test presets added and removed; settings restored; the dev runs' auto-backup rotations undone; data folder byte-for-byte identical afterwards |

**R6 notes:** OBS was not running, so OBS itself wasn't checked; the overlay page it loads was (same code). The real Tauri panel window wasn't driven (the browser panel checks used local mode). In the first input run the private test window may not have had focus, so four letters (j, m, l, q) may have gone to the window that had focus; later runs click into the test window first and refuse to type unless it has focus.

### R5 — Multiple device bindings ✅ (approved, `3bc9e5e`)
| Item | Where | Verified by |
|---|---|---|
| `Component.bind` + `press` (one slot) → `Component.bindings: Mapping[]`: any number per part, each a full mapping (any trigger incl. key groups, any key, combos, pen; hold / one-shot / toggle; art, overlay, added motion, pose or animation; priority; transition; easing; release frame; theme; on/off) whose target is always its part (D-023) | `types.ts` | unit tests |
| Lossless migration (schema v4): an old single binding becomes the first entry and behaves exactly as before (hold; the wheel plays for the preset's scroll time; priority, art, motion, transition, easing, release frame kept). Fixed id `main` so every overlay converts it alike | `schema.ts` (`legacyBinding`, `SCHEMA_VERSION`) | unit tests (the old device tests now load the old format) |
| Engine: each binding is one generated mapping `bind:<part>:<binding>`, resolved with Input Mappings by the same rules (replace: highest priority wins, ties → newest input; additive stacks; overlays independent); label lights while any binding of the part is active | `engine.ts` (`bindMappings`, `bindActive`) | unit tests |
| Rust privacy filter: keys named by part bindings (key, combo, group) are identified; disabled bindings add nothing; old `bind` still read until the preset is re-saved | `state.rs` (`rebuild_filter`) | Rust unit test |
| Rig Editor: "Device bindings" list (on/off, what it reacts to, what it does, behaviour, priority, edit, delete), **+ Binding**, editing in a dialog that reuses the Input Mapping editor (target fixed to the part); a key legend that showed the old key follows a new key; "Also changes this part" lists Input Mappings (click to open), poses, animations, idle animations, hand routing and follow; a notice when entries share a priority | `BindingList.tsx`, `Mapping.tsx` (`MappingEditor` `ownPart`), `styles.css` | browser |
| Generators (keyboard, mouse, tablet) create bindings (`pressBinding`) | `devices.ts` | unit tests |
| Deleting a pose or animation also removes bindings that used it; rig health reports and repairs broken bindings; the Art Library lists art used by bindings (pressed art used to be missing there) | `poses.ts`, `clips.ts`, `rigHealth.ts`, `ArtLibrary.tsx` | unit tests |

**R5 notes:** your preset has no part bindings (its reactions are Input Mappings), so nothing in it changes. Input Mappings stay as they are; bindings are the part-owned kind (they travel with the part when you duplicate, export or delete it).

### R4 — Directional controls ✅ (approved, `7c5c7eb`)
| Item | Where | Verified by |
|---|---|---|
| Cause of "↑ moves down": the tree listed parts in drawing order (back-most first) while ↑ means "draw on top". The tree now lists siblings **front-most first** like a layer panel (parents still above their children); ↑ moves the row up *and* draws it on top, ↓ the opposite. No data change: only the list order | `rig.ts` (`treeRows`), `Layout.tsx` | unit test + browser |
| **Attach to the part above** now uses the part shown above (the sibling drawn just in front) and keeps the row in place (it becomes that part's back-most child); **Detach** lands just above its old parent and keeps drawing over it | `rigOps.indent` / `outdent` | unit tests + browser |
| Tree buttons are disabled when there is nothing to move to (top / bottom row, no part above, top level) | `Layout.tsx` | browser |
| Cause of reversed arrow keys: nudges changed the parent-space X/Y, so under a rotated or mirrored parent they went the wrong way. **Arrow keys now move the part on screen** (like dragging), under any parent | `rigOps.nudge`, `Layout.tsx` | unit test (rotated, mirrored, scaled parents) + browser |
| X / Y fields of a child part say "in the parent's space" | `Layout.tsx` | browser |
| Checked other directional controls: Art Library frame arrows (◀ earlier, ▶ later) match their strip; anchor pins (R2) and canvas dragging were already screen-space | — | code review |

**R4 notes:** the ←/→ tree buttons (attach / detach) were not reversed in code, and the screenshots never arrived, so if you saw a left/right reversal somewhere else, tell me where. Draw order of existing rigs is unchanged; only the list is shown the other way up.

### R3 — Orientation and transforms ✅ (approved, `159f798`)
| Item | Where | Verified by |
|---|---|---|
| Image-only orientation per part: **Image rotation** and **flip left↔right / upside down**, around the image's own centre. Children, attachment points, anchors, routing and motion ignore it; it applies to every image the part shows (pressed art, glows, art-set swaps); labels turn with it but are never mirrored (D-020) | `types.ts`, `schema.ts`, `rig.ts` (`cssTransform`, `artScreenRotation`), `renderer.ts`, Rig Editor → Properties | unit tests + browser |
| "Mirror horizontally" is now explained as mirroring the part *and* its children (rig), next to the image-only flips | `Layout.tsx` | browser |
| Rig Editor preview keeps routed hands at their Rig Editor pose (art and selection box line up); an anchor-pin preview still moves them; cursor follow treats them as home | `engine.handPose/handAway(…, holdAtRest)`, `Renderer.holdHands` | unit test + browser |
| Fix (pre-existing): editor boxes lagged one render behind property edits (pivot, art); they now use the editor's own rig | `renderer.componentBox(id, worlds, rig)` | browser |
| Default view **across the desk** (D-021), with an **over the shoulder** option: keyboard builder puts the space bar at the top; mouse builder puts the buttons at the bottom (and flips buttons-up art); tablet builder inverts the stylus's vertical follow | `devices.ts`, `FacingField` in the builders | unit tests + browser |
| Hand template: **Right / Left** hand (left = mirrored right) and **Faces** (across the desk = fingers point at the viewer) | `poses.addHandTemplate`, PoseEditor | unit test + browser |
| Sample preset faces across the desk: keyboard and mouse art flipped upside down (space bar and buttons towards the viewer), mouse follow inverted vertically, left paw rests over A/S/D, reach movements reversed vertically (W reaches down a row, Space reaches up) | `src-tauri/src/sample.rs` | Rust unit test + browser (idle, W, Space + click) |
| Transform propagation checked against matrix composition (rotated, scaled, mirrored parents, attachment points) | `orientation.test.ts` | unit test |

**R3 notes:** your own Sample Paws preset is unchanged: the new sample only applies to new installs or after **Settings → Reset to defaults** (which backs up everything first). Your keyboard art is turned 180°, which also swaps left and right; for the across-the-desk view, set its rotation back to 0 and use **flip upside down** instead (and flip the mouse art, and invert the mouse's vertical follow). Over-the-shoulder builders and templates are one dropdown away.

### R2 — Anchor system ✅ (approved, `1470e9c`)
| Item | Where | Verified by |
|---|---|---|
| Anchors are placed relative to a target: the hand's own Rig Editor position (`rest`), a part or one of its attachment points (`part`, offsets in the part's own space), or the canvas; rotation/scale are relative to the hand's Rig Editor pose (D-019) | `types.ts` (`Anchor`), `hands.ts` (`anchorPoint`, `anchorPoses`) | unit tests |
| Lossless migration (schema v3): old anchors become anchors on the hand's parent (or the canvas) at exactly the same place, including attachment points, rotated/mirrored parents and hands with their own rotation/scale | `schema.ts` (`normalizeAnchor`, `normalizeHand(h, components)`) | unit tests + the real Sample Paws preset in the panel and the overlay |
| Engine resolves anchors against the rig at rest on every config change; editing the anchor a hand is at moves it at once (and re-aims a move in progress) | `engine.ts`, `HandController.setPoses` | unit test + browser |
| Automatic placement: choosing a part puts the anchor on it; "Reset to automatic" clears offsets; the Mouse ↔ keyboard setup aims at the real keyboard part (over the zone's keys for key-by-key keyboards) instead of a fixed −300 px offset | `handOps.ts` (`setAnchorTarget`, `resetAnchor`, `findKeyboard`, `setupMouseKeyboard`) | unit tests |
| Hands page: per anchor "Attached to" (part or attachment point), numeric X / Y / rotation / scale, Automatic tag / Reset to automatic, Preview (test preview only). "Show" (it overwrote the part's layout position) is replaced by Preview; "Set from layout" and "Anchor from layout" stay | `Hands.tsx` | browser |
| Rig Editor: draggable anchor pins for every routed hand (home in blue), labelled; the preview's hand follows the pin while dragging; "Anchors" toggle | `Layout.tsx`, `styles.css`, `handOps.moveAnchorTo` | browser + unit test (pin lands exactly where dropped under rotated/mirrored/scaled targets) |
| New hands: "Home" sits on the hand's own Rig Editor position, so moving the hand in the Rig Editor moves home too | `handOps.addHand` | unit tests |
| Rig health: anchors on deleted parts / attachment points are reported and repaired (back to the hand's own position, where they already fall back to) | `rigHealth.ts` | unit test |

**R2 notes:** changing the canvas size never moved parts or anchors, and still doesn't (verified by test). "Set from layout" stores rotation and scale relative to the hand's saved home pose, so use **Reset layout** after it. Your Sample Paws preset routes the hand "Left paw" with the part **Mouse**; its anchors still point where they always did (partly off the canvas). Re-attach them on the Hands page if that wasn't intended. Nothing was changed in your data.

---

## Phase 8 (approved)
| Item | Where | Verified by |
|---|---|---|
| Pen backend: Raw Input HID digitizer (global, INPUTSINK), decoded with hid.dll `HidP_*`; proximity, contact, pressure, tilt X/Y, barrel, eraser/invert, tablet buttons (HID button page); device arrival/removal | `src-tauri/src/input/pen.rs` (`raw`) | desktop e2e with Windows' synthetic pen (real Raw Input path) |
| Pen tracker: discrete changes immediately, motion throttled to the cursor rate, 1 s quiet → leave, resync after overlay reset/connect | `pen.rs` (`PenTracker`), `input/mod.rs` | Rust unit tests + e2e |
| Pause / pen off → one neutral "away" state; privacy mode drops pen position | `input/mod.rs` | Rust unit test (message) |
| Pen mutes the mouse: while the pen is near, mouse presses and cursor broadcasts are ignored (releases always pass) | `input/mod.rs`, `state.rs` (`pen_mutes_mouse`) | e2e: click while near → nothing; after leave → `m left 1/0` |
| Protocol `t:"x", dev:"pen"` (full state per message), `toInput` | `types.ts`, `connection.ts` | unit tests |
| Engine: pen state; triggers `pen` (near / hover / contact + min pressure) and `penButton`; bindings `pen` / `penButton`; reset clears the pen | `engine.ts`, `schema.ts` | unit tests |
| Hand routing rule "pen is near the tablet" (newest-input tie-break includes the pen) | `hands.ts`, Hands page | unit test |
| Pen follow: a part tracks the pen across the tablet while near, leans with tilt, dips with pressure | `renderer.ts`, Timing & Follow page | overlay check in the browser |
| Drawing tablet generator (body, drawing area, express keys, stylus + pen, nib, barrel button) | `devices.ts` (`generateTablet`), Rig Editor → Tablet… | unit test + overlay check |
| Pen grip / pen pressing poses with mappings for template hands | `poses.ts` (`addPenGripPoses`), Poses → Pen grip | unit test |
| Panel: pen triggers + bindings, Settings toggles + pen device diagnostics, Live Preview simulated pen pad + real pen readout | `Mapping.tsx`, `DeviceTools.tsx`, `Settings.tsx`, `LivePreview.tsx` | UI check in the browser |
| Fix (pre-existing): dialogs rendered under the Rig Editor canvas; modals now use a portal | `ui.tsx` | UI check |

**Phase 8 known issues:** no physical tablet tested (none available); Wintab-only drivers, twist, touch rings and touch are not read; Windows' synthetic pen reports screen pixels in a 0–32767 range, so its normalized position is small (real tablets report across their area). Details in `docs/TABLETS.md`. No regressions: all earlier tests pass; keyboard and mouse verified on the new build.

---

## Phase 7 (approved)
| Item | Where | Verified by |
|---|---|---|
| Stream-safe mode: locks rig/preset editing in the panel (toast explains why); live toggles, views, themes, presets, hand overrides, hotkeys and emergency stop keep working. Top-bar button, Settings toggle, hotkey action and tray item | `state.rs`, `actions.rs` (`toggleStreamSafe`), `lib.rs` (tray), `store.ts`, `App.tsx`, `Settings.tsx`, `Hotkeys.tsx` | desktop e2e (hotkey flips the saved setting on/off) |
| Tray: "Next view" and "Stream-safe mode on / off" next to pause and emergency stop | `lib.rs` | build + manual |
| Overlay drops all held state when the app disconnects or the token is rejected (nothing stays "pressed" on stream); held keys are resent on reconnect | `overlay/main.ts` | **real OBS**: killed the app with Shift held, the paw returned home; after relaunch input worked again |
| View/preset switch clears every part's tween, offset and follow motion (no part left mid-animation in the new rig) | `renderer.ts` | desktop e2e, real OBS |
| Hidden overlay stops drawing (engine keeps running, so showing it again is exact) | `renderer.ts` | real OBS hide/show |
| Rig recovery: Diagnostics lists every dangling reference (mappings, poses, clip tracks, hands, rules, missing art) and **Repair broken references** removes only what can't work; missing artwork is reported, never removed | `rigHealth.ts`, `Settings.tsx` | `rigHealth.test.ts` |
| Emergency stop / reset clears keys, buttons, toggles, one-shots, clips and hand overrides | engine (existing), test added | unit test + desktop e2e |

**Phase 7 known issues:** A5 (HandStage's own focused window doesn't see keys) still applies; stream-safe mode guards the panel only (by design, D-012). No regressions: all earlier tests pass.

---

## Phase 6 (approved)
| Item | Where | Verified by |
|---|---|---|
| Clips: per-view keyframed animations of any parts (tracks), loop, idle, duration, add/override blending, priority | `types.ts` (`Clip`, `ClipTrack`, `ClipKey`), `schema.ts`, `VIEW_KEYS` (TS + Rust) | unit tests |
| Sampling: rest → eased keys → hold; per-key easing; opacity; stepped image keys | `clips.ts` | unit tests |
| Playback: idle, one-shot (clip length), while held (loop / hold last frame), toggle; fade in/out from the mapping's transition; simultaneous plays; override vs add blending | `engine.ts` (`updatePlays`, `clipDelta`) | unit tests |
| Renderer: clip motion added per part (children follow), opacity down the tree, image swaps | `renderer.ts` | UI playback measurement |
| Triggers: any existing trigger via mappings (`clipId` target) + new hand-routing trigger (moving to / at an anchor) | `types.ts`, `engine.ts`, `Mapping.tsx` | unit tests |
| Animation Editor: clip list/settings, part tracks, timeline (click to key, drag to retime, scrub), key editor, pose insertion (pose sequences), rest keys, preview play/pause/stop, assign to input, duplicate/delete | `AnimationEditor.tsx` | UI flow |
| Consistency: deleting parts prunes their tracks; duplicating a view copies its clips | `rigOps.ts`, `views.ts` | — |

**Phase 6 known issues:** keys are relative motion (not absolute positions); image keys switch instantly; idle animations keep the overlay rendering every frame. Release exe not rebuilt (your build was running). No regressions: all earlier tests pass.

---

## Phase 5 (approved)

## Phase 5 — completed ✅
| Item | Where | Verified by |
|---|---|---|
| Device bindings on any part: key, mouse button (incl. "any" for lighting), wheel (any or one direction) | `types.ts` (`DeviceBind`), `schema.ts` | unit tests |
| Press states: keep art + move / swap to pressed art / glow overlay, transition, easing, release frame, priority; generated as mappings (D-017) | `engine.ts` (`bindMappings`, `bindActive`) | unit tests |
| Labels: text or drawn keycap, follow press motion, light up while pressed, never distorted by stretched art | `renderer.ts` (`placeLabel`) | UI + timing tests |
| Keyboard generator: main / navigation / numpad blocks or only a zone/group, key size + gap, keycap / pressed / body art, labels | `devices.ts` (`generateKeyboard`) | unit tests + UI |
| Mouse generator: body, left/right/middle, wheel, side buttons, lighting; art as press glows; placeholders without art | `devices.ts` (`generateMouse`) | unit tests + UI |
| Rig Editor: Keyboard… / Mouse… dialogs; Device binding and Label sections; art-less keycaps selectable on the canvas | `DeviceTools.tsx`, `Layout.tsx` | UI |
| Mapping triggers: any mouse button, scroll in any direction | `types.ts`, `Mapping.tsx` | — |
| Rust: keys bound to parts are identified (privacy filter) | `state.rs` | Rust test |

**Phase 5 known issues:** keycap art stretches to key size; the generator uses one standard layout for positions; a full generated keyboard means every key is identified. Release exe/installer not rebuilt (your build was running). No regressions: all earlier tests pass.

---

## Phase 4 (approved)

## Phase 4 — completed ✅
| Item | Where | Verified by |
|---|---|---|
| Keyboard zones = key groups with `zone: true`; visual zone editor (click keys, colours, Left/Right-half quick fill, use an existing group, import/export via clipboard JSON) | `types.ts`, `Hands.tsx` (ZoneEditor) | UI flow |
| Hands per view: root part, anchors (captured from the layout), home, routing rules (zone / key / mouse → anchor, priority, delay, linger, travel time, easing), return-home timer, tie-break | `types.ts` (`HandDef`, `RouteRule`, `Anchor`), `schema.ts`, `VIEW_KEYS` (TS + Rust) | unit tests |
| Hand state machine: delay, smooth moves from the current position (interruptions), return timer, overrides, recovery, clamped interpolation | `src/shared/hands.ts` | 15 unit tests |
| Engine integration: key/mouse activity times, per-hand controllers kept across same-view edits and reset on view/preset change, reset sends hands home, cursor-follow pauses while away | `engine.ts`, `renderer.ts` | engine tests |
| Rust: privacy filter adds keys used by routing rules; `handGoTo` / `handAuto` overrides (hotkeys, Go buttons) | `state.rs`, `actions.rs` | Rust tests |
| Hands & Zones page: zone editor, hand cards (anchors, rules, return), one-click mouse ↔ keyboard setup, live target indicator, simulated keyboard/mouse test panel | `Hands.tsx`, `handOps.ts` | UI flow + unit test |
| Hotkey actions: send a hand to an anchor, hand back to automatic | `Hotkeys.tsx` | — |

**Found and fixed while testing:** typing right after a click left the hand on the mouse (tie-break used rule activation time); now the newest input event decides (D-016, regression test added). Interpolation could extrapolate if called with an earlier time; now clamped.

**Phase 4 known issues:** overrides are live-only; a routed hand still drifts if its parent follows the cursor; the release exe/installer were not rebuilt (your release build was running). No regressions: all earlier tests pass.

---

## Phase 3 (approved)

## Phase 3 — completed ✅
| Item | Where | Verified by |
|---|---|---|
| Pose model: named multi-part arrangements (per-part offset, rotation, scale, optional art swap), stored per view | `types.ts` (`Pose`, `PoseEntry`), `schema.ts`, `VIEW_KEYS` in TS + Rust | `poses.test.ts`, Rust view-swap test |
| Mappings can target a pose; engine expands poses into per-part contributions (simultaneous finger states, per-part priority) | `engine.ts` | `poses.test.ts` |
| New blend mode "Add motion on top" (additive) | `engine.ts`, mapping editor | `poses.test.ts` |
| Pose editing: save from canvas, edit on canvas → save/cancel, duplicate, rename, delete (with its mappings), per-part values and art | `poses.ts`, `PoseEditor.tsx` (in the Rig Editor) | unit tests + UI flow |
| Optional hand template (palm + 1–5 fingers × 1–4 chained joints via attachment points) | `poses.ts` (`addHandTemplate`) | unit test + UI flow |
| Mapping editor: Target → part or pose; mapping list and Art States show pose states | `Mapping.tsx`, `States.tsx` | UI flow |
| Consistency: deleting parts prunes pose entries; duplicating a view copies its poses | `rigOps.ts`, `views.ts` | unit tests |

**Phase 3 known issues:** pose values are relative to the home pose (changing home shifts poses); two replace-mode poses on one part don't mix (priority wins; use additive). No regressions: all earlier tests pass.

---

## Phase 2 (approved)

## Phase 2 — completed ✅
| Item | Where | Verified by |
|---|---|---|
| View model: independent rigs per preset (own components, mappings, canvas), kinds top / front / custom (labels only, no derived art) | `src/shared/types.ts` (`View`, `VIEW_KEYS`), `schema.ts` (`normalizeView`) | `views.test.ts` |
| Storage rule (D-015): live rig at the top level, inactive rigs in `views[]`; old presets get one default view automatically | `schema.ts`, `src-tauri/src/actions.rs` (`switch_view`) | TS + Rust tests |
| Create / duplicate (deep copy, ids kept) / rename / set kind / delete inactive views | `src/shared/views.ts`, `src/panel/components/ViewManager.tsx` | `views.test.ts`, browser UI test |
| Live switching: `switchView` / `nextView` actions (hotkeys, Dashboard, Rig Editor), no OBS refresh, held keys carry over, privacy filter follows the live view | `actions.rs`, `store.ts` (`switchView`, `flushSave`) | Rust tests, desktop e2e |
| View transitions: instant cut or cross-fade (configurable ms) | `renderer.ts` (`crossFade`) | desktop e2e (ghost appears and is removed) |
| UI: View Manager card in the Rig Editor, view switcher on the Dashboard, "View:" pill in the top bar, hotkey actions; undo history resets per view | `ViewManager.tsx`, `Layout.tsx`, `Dashboard.tsx`, `App.tsx`, `Hotkeys.tsx` | browser UI test |
| Sample preset declares its view ("Top-down") and uses a cross-fade | `sample.rs` | Rust tests |
| Overlay `?debug` exposes the live renderer for tests | `src/overlay/main.ts` | used by e2e |

**Phase 2 known issues:** editors edit the live view only; tray menu has no view switcher; switching from the panel button inside the native window was not driven directly (it calls the same Rust action the hotkey test exercised). No regressions found: all earlier tests pass.

---

## Phase 1 (approved)
Phase 1 covered roadmap P0 (rig foundation) plus the core of P1 (component editor). The P1 remainder is listed under "Deferred".

### Phase 1 — completed ✅
| Item | Where | Verified by |
|---|---|---|
| Component data model (any depth, any number of parts, typed, free-form type label) | `src/shared/types.ts` (`Component`) | schema + rig tests |
| Schema v2 + lossless automatic v1 → v2 migration (ids kept; collisions renamed; mappings retargeted; flip → negative scaleX) | `src/shared/schema.ts` (`migrateV1`, `normalizeComponent(s)`) | `rig.test.ts` migration suite incl. golden position test |
| Tree utilities: draw order, depth, descendants, cycle guard and repair, paths | `src/shared/rig.ts` | `rig.test.ts` |
| Transforms: position, rotation, separate scaleX/scaleY, opacity, visibility, pivot | `rig.ts` (`worldOf`, `computeWorlds`) | `rig.test.ts` |
| Selective inheritance (position / rotation / scale / opacity, each independent); hidden parent hides children; mirrored parents mirror child rotation | `rig.ts` | `rig.test.ts` |
| Attachment points (named, per component; children attach by id) | `rig.ts`, Rig Editor | `rig.test.ts`, editor e2e |
| World ↔ local conversion (reparent / group / drag keep the on-screen pose) | `rig.ts` (`localFromWorld`) | round-trip test, editor e2e |
| Flat renderer on world transforms, JS tweens (children stay glued to moving parents), hidden subtrees skip work | `src/shared/renderer.ts` | old-vs-new render comparison: **0 px difference in 7 scenarios** |
| Mapping index by target component (per-frame cost no longer O(parts × mappings)) | `src/shared/engine.ts` | engine tests; 150-part solve < 2 ms test |
| Editing operations: add, duplicate subtree, delete subtree (+ its mappings), reparent keeping pose, group, ungroup, reorder, indent/outdent, lock all, inherited lock | `src/shared/rigOps.ts` | `rigOps.test.ts` |
| **Rig Editor** (was Layout Editor): component tree with drag-and-drop reparenting, selection on tree or canvas, drag/scale/rotate handles, snapping/guides, centring, mirror, property panel (all transforms, pivot, opacity, type, artwork, follow-parent toggles, attach-to, attachment points), lock part / lock rig, hide/show, undo/redo, home pose | `src/panel/pages/Layout.tsx` | browser e2e (see TEST_PLAN results) |
| Save / load component configuration | presets (existing persistence) | unit + e2e |
| Rust: accepts v1 and v2 presets; actions toggle any component (legacy `toggleLayer` args still work); reset-to-home for v2 | `src-tauri/src/commands.rs`, `actions.rs` | Rust unit tests + hotkey e2e |
| Sample preset now v2, with **mouse and right paw as separate trees** (prerequisite for device routing) | `src-tauri/src/sample.rs` | e2e: hiding the paw keeps the mouse |
| All pages ported to components: Mapping (component picker + subtree filter), Art States, Art Library (usage / assign), Dashboard (part toggles), Hotkeys (component targets), Animation (cursor follow per part), Presets, Settings diagnostics | `src/panel/pages/*` | browser sweep, no JS errors |

## Deferred from the component editor (P1 remainder, not started)
~~Stream-safe mode~~ (done in Phase 7) · context menus · simple/advanced toggle · pivot drag handle on canvas · multi-select · copy/paste between presets.

## Not started (later phases, unchanged)
Rig export extras (P7).

## Bugs / issues
| # | Severity | Status | Issue |
|---|---|---|---|
| A1 | Latent | open (P4) | The Rust privacy filter only reads `key`/`combo`/`group` mapping triggers; new key consumers must register (D-007). |
| A2 | Low | open | No `.gitattributes`, so CRLF warnings on commit. |
| A3 | Perf | **fixed** | Per-frame mapping scan, now indexed by target. |
| A5 | Medium | open, **pre-existing** | While HandStage's own window has focus, its keyboard hook sees no keys, so global hotkeys don't fire. Found during Phase 1 e2e; mouse is unaffected. Documented in docs/LIMITATIONS.md. |
| A6 | Info | n/a | In a hidden browser pane, `requestAnimationFrame` pauses, so a test page can show stale art. Not a product bug (state is correct; OBS keeps rendering). |

## Regressions
None found. All 30 pre-existing tests pass unchanged in meaning (engine tests were ported to component ids). The renderer comparison against the previous commit matched to the pixel, and hotkeys, overlay connection and live config work end to end.

## Testing status
164 TypeScript tests (engine 19, rig 15, rig operations 12, views 7, poses 9, hands 19, devices 12, clips 14, rig health 4, pen 10, anchors 16, orientation 9, bindings 11, integration 7) · 27 Rust tests · release build OK · end-to-end results in `HANDSTAGE_TEST_PLAN.md`.

## Known limitations (new this phase)
Transforms compose without shear; attachment points carry position only (no rotation); art-less groups show their canvas box only when selected. Full list in docs/LIMITATIONS.md.
