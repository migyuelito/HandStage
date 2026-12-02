# HandStage — Roadmap

**Vision.** A modular visual input puppet for VTubers: your own artwork, built as rigs of any complexity (whole-hand images up to individual finger joints, individual keys, mouse buttons), in multiple views (top-down, front, custom), animated by real keyboard/mouse input, with hands that move between devices, and later drawing tablets. It stays independent of the main VTuber model, offline, private, lightweight, and live-editable without restarting the app or refreshing OBS.

The full specification (sections 1–24 of the brief) remains the design direction. Nothing below removes a requirement; items are only *sequenced*.

Legend: ✅ done · 🟡 partial · ⬜ not started · 🔒 needs approval

---

## Dependency graph

```
P0 Rig foundation (schema v2, migration, matrices, flat renderer, index)
 ├─▶ P1 Component editor + tree + stream-safe mode
 │    ├─▶ P3 Poses & individual fingers
 │    ├─▶ P5 Device components (keys, mouse buttons, double-click)
 │    └─▶ P6 Keyframe animation editor
 ├─▶ P2 Views (multi-view rigs, live switch, transitions)
 └─▶ P4 Zones + hand routing + state machines + mouse↔keyboard transition
        (needs P1 for hand/mouse as separate components, P0 privacy hook)
P7 Presets/export for rigs (mostly free after P0–P4; zone import/export)
P8 Drawing and tablet input (Raw Input digitizer, pen triggers, drawing rigs)
P9 QA, OBS verification, performance pass, docs
```
**Why P0 first:** every later feature addresses *components*. Building views, poses or routing on Element/Layer and migrating later would mean writing every editor twice.

---

## Phases, milestones and acceptance criteria

### P0 · Rig foundation ✅ (Phase 1, 2026-11-30)
| # | Milestone | Acceptance |
|---|---|---|
| 0.1 | Schema v2 types + `normalizePreset` v2 | Unit tests: defaults, clamping, unknown fields dropped |
| 0.2 | v1 → v2 migration | Golden test: the migrated sample has identical resolved sprites/transforms to v1; v1 `.hspreset` imports work |
| 0.3 | 2D matrix world transforms, pivots, selective inheritance, attach points | Unit tests for each inheritance flag, pivot rotation, 3-level chains |
| 0.4 | Flat renderer on world matrices; mapping index (D-014) | Sample renders identically (DOM sprite positions within 0.5 px); idle overlay still ~0% CPU |
| 0.5 | Rust: accept v2 presets; actions use component ids; privacy filter reads v2 (D-007) | Rust tests: filter keys from mappings + zones + bound keys; toggle actions on v2 |
| 0.6 | Split the sample: mouse and right paw become separate trees | Mouse visible and unaffected when the paw moves |
**Exit:** all existing features still work in the panel and OBS; 0 regressions in existing tests. ✅ Met: see HANDSTAGE_TEST_PLAN.md › Phase 1 results.

*Note:* 0.4's DOM equivalence was verified by rendering the same preset in the old and new renderer (0 px difference) instead of a jsdom test, so no jsdom dependency was added.

### P1 · Component editor 🟡 (core done in Phase 1; stream-safe mode, context menus, simple/advanced, pivot handle, multi-select pending)
Component tree (add/remove/rename/duplicate/group/ungroup/reparent by drag/reorder/lock/hide), property panel (x, y, rotation, scaleX/Y, opacity, pivot, anchor, z, blend, inherit flags, attach point, type, custom props), canvas drag/scale/rotate/pivot handles, snapping & align, undo/redo, rig lock, **stream-safe mode**, context menus, simple/advanced toggle.
*Acceptance:* every operation is undoable; reparent keeps world position; locked parts can't be dragged; stream-safe disables editing but not live toggles.

### P2 · Views ✅ (Phase 2, 2026-11-30)
View manager (create, rename, duplicate, delete custom, set kinds), per-view canvas/components/mappings/poses/hands, `switchView`/`nextView` actions + hotkeys + tray, cut/fade transition, held input survives switches.
*Acceptance:* switching views in OBS needs no refresh; a view duplicated then edited does not alter the original.

### P3 · Poses & individual fingers ✅ (Phase 3, 2026-11-30)
Pose editor (capture the current component transforms into a named pose, duplicate, reuse, preview), mappings can target poses, `additive` blend, finger template (palm + 5 fingers × N joints with attach points) as an optional generator.
*Acceptance:* W+E+R held → three fingers each in their own pose at once; releasing E only resets E's finger.

### P4 · Zones, routing, hand state machines ✅ (Phase 4, 2026-11-30)
Visual zone editor on the keyboard canvas (multi-select, colour, hand), import/export zones, anchors per view, routing rules (trigger zone/mouse/custom, delay, duration, easing, return delay/condition, priorities, simultaneous policy, auto/manual), hand state machine with interruption retargeting and recovery, manual override actions/hotkeys, default "right hand mouse ↔ right keyboard zone" template.
*Acceptance (from spec §8–10, all as automated tests):* the mouse stays visible and stationary when the hand leaves; mouse clicks during a transition still animate the mouse; right-zone keys move the hand; idle/mouse activity returns it; interruption mid-tween never snaps; reset/emergency stop/pause/preset change/view change/reconnect leave every hand at a valid anchor.

### P5 · Device components ✅ (Phase 5, 2026-11-30)
"Generate keyboard" (key components bound to physical codes, layout-independent), per-key art/label/colour/pressed state; mouse rig template (body, buttons, wheel, side buttons, lighting); double-click trigger; mouse idle animation; mouse reacts with no hand present.
*Acceptance:* 104-key rig with no mappings shows per-key presses; frame time under 2 ms with 10 keys held.

### P6 · Animation editor ✅ (Phase 6, 2026-11-30)
Keyframe clips (tracks per component property, easing per key, loop/one-shot, priority, triggers), timeline UI with scrub/preview, export with presets. The existing frame editor is kept.
*Acceptance:* a clip runs identically in preview and OBS; interrupting a clip respects priority.

### P7 · Presets & export for rigs 🟡
Already ✅: portable `.hspreset` with packed art, relative asset ids, import/duplicate/rename/delete/switch live. Add: views, poses, zones, hands and clips covered by referenced-asset packing (automatic, since it walks all JSON); zone-only import/export; hotkeys optionally in the export.
*Acceptance:* round-trip test of a v2 preset with every feature on another profile.

### P8 · Drawing and tablet input ✅ (Phase 8, 2026-12-01)
Generic `t:"x"` device channel with the pen as its first device; Raw Input HID digitizer backend (proximity, contact, pressure, tilt, pen and tablet buttons); pen triggers, bindings, routing rule and pen follow; drawing tablet generator; pen grip poses; simulated pen in Live Preview. Wintab, twist, touch and vendor express keys deferred (`docs/TABLETS.md`).
*Acceptance:* a pen event drives a mapping (unit test) and synthetic Windows pen input reaches the overlay through Raw Input (desktop e2e). Physical tablets: untested.

### P9 · QA & release 🟡 (Phase 7, 2026-11-30)
Full test plan run, OBS verification (real OBS if available, otherwise Chromium), performance budget, docs, limitations, release build.
*Done in Phase 7:* real OBS 33.0.3 verification (transparency, live input, hide/show, preset + view switching, reconnect), stream-safe mode, rig repair, disconnect reset, hidden-overlay render skip, desktop stress run. *Left:* installer rebuild and release sign-off.

---

## Refinement round (feedback on 1.0, 2026-12-01)
Four issues found while testing 1.0. Done in small phases, each tested and approved before the next.

**R1 · Investigation ✅.** Root causes:
- Shared cause (issues 1, 2, part of 3): positions are stored in the parent's space with nothing saying which space; only canvas dragging converts screen movement. A routed hand had two competing transforms: its Rig Editor pose and the anchor, which replaced position, rotation and scale.
- Anchors: the Mouse ↔ keyboard setup placed "Keyboard" 300 px left of the hand, ignoring the keyboard; changing the hand part reinterpreted anchors in another space; "Show" overwrote the part's layout position; no drag, numbers, targets or on-canvas display.
- Orientation: one rotation serves both "how the art faces" and "how the rig is posed"; the anchor's rotation overrode a routed hand's rotation; the sample mixes camera views (paws from the top, keyboard and reach offsets as seen from behind).
- Directional controls: the tree's ↑/↓ move draw order but the list shows back-most first, so ↑ moves the row down; keyboard nudges change the parent-space X/Y, so they reverse under rotated or mirrored parents. ←/→ (attach / detach) behave correctly in code.
- Bindings: `Component.bind` is a single slot; the engine already resolves many mappings per part predictably.

**R2 · Anchor system ✅** (2026-12-01). Anchors relative to the hand's own position, a part / attachment point, or the canvas; lossless schema v3 migration; automatic placement + reset; numeric editing; draggable pins in the Rig Editor (D-019).
*Acceptance:* old anchors resolve to identical poses; anchors follow their part, ignore art swaps and canvas size; pins land where dropped under any target transform; a deleted target falls back and is repaired.

**R3 · Orientation and transforms ✅** (2026-12-01). Image-only rotation/flip per part (D-020); routed hands keep their Rig Editor rotation (R2) and stay at rest in the Rig Editor preview; default view **across the desk** chosen by the user (D-021) for the sample, the keyboard/mouse/tablet builders and the hand template (Right/Left, left = mirrored right), with an over-the-shoulder option.
*Acceptance:* image turns never move children or anchors; editor boxes match turned art; routed hands hold still in the editor; the sample's keyboard, mouse, follow and reach movements agree with arms coming in from the top; transforms match matrix composition.

**R4 · Directional controls ✅** (2026-12-01). The tree lists siblings front-most first so ↑ moves up and draws on top (D-022); attach / detach follow the rows you see; arrow nudges move in screen space under any parent.
*Acceptance:* ↑/↓ move the row and the draw order the same way; attach indents in place; detach lands above the old parent and keeps drawing over it; nudges move exactly the arrow's direction under rotated, mirrored and scaled parents.

**R5 · Multiple device bindings ✅** (2026-12-01). `Component.bindings`: any number of full mappings per part (D-023), schema v4 migration of single bindings, Rust key identities for bindings, Rig Editor list + dialog (reusing the mapping editor), priority-tie notice, "also changes this part" summary.
*Acceptance:* the feature request's right paw (click, right-click, scroll, typing overlay, modifier pose) works on one part with predictable conflicts; old single-binding presets behave as before; bindings survive save/load and duplication with unique ids.

**R6 · Integration testing ✅** (2026-12-01). Automated integration suite on a streamer-style rig; your preset checked through the current code; real app with old- and new-format test presets and real input (privacy filter, routing to part anchors, image flips, several bindings); overlay page checked. OBS itself not running, so not checked. **The refinement round is complete.**

---

## Progress tracking
See `HANDSTAGE_PROGRESS.md`. Each milestone moves ⬜ → 🟡 → ✅ only with its acceptance tests passing, recorded in `HANDSTAGE_TEST_PLAN.md`.
