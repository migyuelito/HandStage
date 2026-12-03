# HandStage — Architectural decisions

Format: **Decision** · Reasoning · Alternatives · Consequences. Status: *Proposed* until you approve the roadmap.

---

### D-001 · Rig logic stays in shared TypeScript; Rust stays input + files + server · *Accepted (existing)*
- **Why:** one engine drives both the OBS overlay and every preview, so they can't drift apart; it's unit-testable without Windows; the hook thread stays tiny.
- **Alternatives:** compute visual state in Rust and stream "what to draw" (adds latency and a second renderer; rejected).
- **Consequences:** Rust must still know *which keys may be identified* (D-007).

### D-002 · One generic Component tree replaces Element + Layer · *Accepted, implemented (Phase 1)*
- **Why:** the spec needs arbitrary depth (hand → finger → joint), attachment points, any number of parts, and typed parts (key, mouse button, finger). Element/Layer is fixed at two levels.
- **Alternatives:** (a) keep Element/Layer and add "sub-layers" (still fixed depth, two concepts to teach); (b) separate trees per device type (duplication).
- **Consequences:** schema v2, plus an automatic migration from v1 (D-003). `actions.rs` (toggleElement/toggleLayer/resetLayout), the Layout Editor, Art States, Mapping, Dashboard and the sample preset all move to component ids.

### D-003 · Lossless automatic v1 → v2 migration in `schema.ts` · *Accepted, implemented (Phase 1)*
- **Why:** you have presets and exported `.hspreset` files today; they must keep working, including imports of old files.
- **How:** Element → `group`; Layer → `sprite` child; `mapping.layerId` → component id (`elementId` kept as an alias for one release); canvas → one view "Main".
- **Consequences:** the migration is tested by golden-equivalence: the v1 sample renders identically after migration. Rust's `validate_preset` must accept both shapes.

### D-004 · Flat rendering with JS-computed world transforms · *Accepted, implemented (Phase 1)*
- **Refinement:** world transforms are position/rotation/scale composites (no shear) rather than full affine matrices, as in Spine/DragonBones "no shear" bones. Simpler inverse maths for reparenting and dragging. Mapping motion is tweened in JS because CSS transitions would lag behind parents that move every frame.
- **Why:** selective inheritance (position yes, rotation no), pivots and attachment points can't be expressed with nested DOM transforms. Flat rendering is also cheaper for 100+ key components.
- **Alternatives:** (a) nested DOM, which inherits everything (rejected); (b) Canvas2D/WebGL, which gives full control but means re-implementing GIF/WebP playback, SVG, and the cheap change-detection we already have (rejected for now; revisit if profiling demands it).
- **Consequences:** renderer rewrite of the element/layer half (sprites, frames and sheets are reused). Needs dirty-subtree tracking to stay cheap.

### D-005 · Mappings stay; Poses are added as multi-component targets · *Accepted, implemented (Phase 3)*
- **Implementation notes:** poses are per-view data (added to `VIEW_KEYS` in TS and Rust). A pose stores per-part deltas from the home pose, captured from the canvas ("Save as pose"), so artists pose visually instead of typing numbers. The engine expands pose mappings into per-part contributions at config time, so per-frame cost stays proportional to what targets each part. Blend modes: replace / overlay / additive.
- **Why:** mappings already work and are tested. A pose is "one trigger moves many parts" (finger curls), which a single-target mapping can't express.
- **Alternatives:** replace mappings with a node graph/state machine editor (powerful, but heavy to build and to learn).
- **Consequences:** mapping target = `{componentId}` | `{poseId}`. Blend modes `replace` | `additive` | `overlay`.

### D-016 · Routing ties follow the newest input event, not the newest activation · *Accepted (Phase 4)*
- **Why:** found in testing. With "most recent activation", a rule that never went inactive (its linger window still open) lost to a newer click, so typing right after clicking left the hand on the mouse. Users read "follow the newest input" as "the device I touched last".
- **Consequences:** each rule's recency is the time of its latest input event (key press/release in the zone, or click/scroll/move). A regression test covers the click → type sequence.

### D-006 · Keyboard zones are key groups with extra fields · *Accepted, implemented (Phase 4)*
- **Why:** a zone *is* a named set of keys. Two concepts with the same data would confuse users and duplicate editors.
- **How:** group gains optional `color` (exists), `handId`, `isZone`. The Zone editor is the visual (keyboard-canvas) editor for groups.
- **Consequences:** existing groups keep working; routing rules reference group ids.

### D-007 · Every key-identity consumer registers with the Rust privacy filter · *Accepted; routing rules registered (Phase 4)*
- **Why:** `rebuild_filter` currently only reads `key`/`combo`/`group` mapping triggers. Zones used by routing and key-bound components would otherwise receive no key identities (a silent bug), or we'd have to send all keys (a privacy regression).
- **How:** Rust collects keys from mapping triggers + groups referenced by hand rules + `bind.kind == "key"` components, across all views of the active preset. One function with one test.
- **Consequences:** a privacy statement update ("keys used by zones/keys on your keyboard rig are identified"). Generating a full keyboard rig means all its keys are identified, so the UI must say so.

### D-008 · Hand routing is a per-hand state machine in the engine, tweening between anchors · *Accepted, implemented (Phase 4)*
- **Implementation notes:** `src/shared/hands.ts`. Anchors belong to the hand; since R2 they are placed relative to a target (D-019). Overrides are broadcast by Rust (`handGoTo` / `handAuto`) to every overlay, because the state machines run in the overlays/previews. Interpolation is clamped so a backwards clock can never extrapolate.
- **Why:** routing must survive overlapping inputs, interruptions and resets without snapping or getting stuck. A small explicit state machine is testable with fake time.
- **Alternatives:** implement routing as high-priority mappings with offsets (no memory of where the hand is, no interruption handling).
- **Consequences:** `Engine` gains a `hands` module and `busy()` accounts for tweens. Every reset path calls `hands.recover()`.

### D-023 · A part has a list of bindings, each a full mapping · *Accepted, implemented (R5); supersedes the single `bind` of D-017*
- **Why:** one `bind` + `press` per part couldn't express "left click → click art, right click → other art, wheel → scroll motion, typing → overlay, modifiers → pose" on one paw.
- **How:** `Component.bindings: Mapping[]` (componentId always the part). The engine turns each into `bind:<part>:<binding>` (D-017 still holds: generated mappings, one code path), so conflicts follow the existing rules. The panel edits them with the same `MappingEditor` as Input Mappings. Rust identifies keys from binding triggers like mapping triggers (D-007).
- **Alternatives:** a list of the old `{bind, press}` pairs (no poses, animations, behaviours, groups or combos); moving bindings into Input Mappings (a generated keyboard would flood that page with 100+ entries and lose the "travels with the part" property).
- **Consequences:** schema v4; the old single binding migrates to the first entry with id `main`; `DeviceBind` / `PressState` remain only to read old presets.

### D-022 · The component tree lists front-most parts first; arrow keys move parts on screen · *Accepted, implemented (R4)*
- **Why:** the tree showed siblings in drawing order (back-most first), so "Move up (draw on top)" moved the row down. Arrow nudges changed the parent-space X/Y, so under a rotated or mirrored parent they went the wrong way, unlike canvas dragging.
- **How:** `treeRows` walks the tree with siblings reversed (display only; `Preset.components` order is still draw order, nothing migrates). `indent` attaches to the sibling shown above (the next one in draw order) as its back-most child so the row stays put; `outdent` keeps placing the part right in front of its old parent (it keeps drawing over it, so it shows just above it). `nudge` converts a screen delta with `localFromWorld`, like dragging.
- **Alternatives:** keep the list in draw order and swap what ↑/↓ do (↑ would then mean "draw behind", the opposite of every art app).
- **Consequences:** numeric X/Y stay in the parent's space (labelled so); anchor X/Y stay in their target's space (R2).

### D-020 · Image orientation is separate from the rig transform · *Accepted, implemented (R3)*
- **Why:** a part's rotation did two jobs: how its art faces and how the rig is posed. Turning a part to fix its art also turned its children, attachment points and movement directions.
- **How:** `Component.artRotation`, `artFlipX`, `artFlipY` are applied last in `cssTransform`, around the image's own centre (`translate(-pivot) rotate scale(±1) translate(-50%)`). Nothing in `worldOf`, anchors, attachment points or mappings reads them. Labels turn with the art (`artScreenRotation`, which reverses under a mirrored world) but are never flipped, so text stays readable.
- **Alternatives:** an orientation per *asset* in the library (every part using an image would agree, but one image used two ways would need a copy); an extra hidden child per part (doubles the tree).
- **Consequences:** a 90° turn on a part with different X/Y scale skews the image (it is still an exact affine transform) while the editor box stays a rectangle.

### D-021 · Generated rigs face "across the desk" by default · *Accepted (R3, user's choice)*
- **Convention:** the viewer faces you across the desk, mirrored like a webcam: arms come in from the top, your left hand is on the left, the space bar and mouse buttons point at the viewer, pushing the mouse or pen away from you moves it down the screen. The hand template is a right hand (fingers along local −Y, thumb on −X); left = scale X −1, across = scale Y −1.
- **Why:** the sample mixed views (paws from the top, keyboard and reach movements as seen from behind), so the paws never matched the devices.
- **Consequences:** `Facing = "across" | "behind"` on the keyboard, mouse and tablet builders and the hand template; the old layout is "behind". Existing presets are not changed.

### D-019 · Anchors are placed relative to a target, resolved against the rig at rest · *Accepted, implemented (R2)*
- **Why:** anchors stored the hand part's absolute local pose with no record of the space it was in. Changing the hand part, its parent or the device layout left them pointing at unrelated places, and the anchor's rotation/scale silently replaced the hand's own.
- **How:** `Anchor { on: "rest" | "part" | "canvas", partId, pointId, x, y, rotation, scaleX, scaleY }`. "rest" offsets add to the hand part's own X/Y; "part" offsets are in the part's own space from its origin or an attachment point (like a child part); "canvas" is fixed. Rotation adds to, and scale multiplies, the hand part's Rig Editor pose. `anchorPoses` converts them to the hand's parent space with `localFromWorld` using rest worlds, once per config change, so a part bouncing under input never drags the hand. Zero offsets = automatic placement. A missing part falls back to the hand's own position.
- **Migration (schema v3):** an anchor without `on` becomes "part" on the hand's parent (with its attachment point) at the same offsets, or "canvas" for top-level hands and hands that don't inherit position; rotation/scale become relative. Every old anchor resolves to the same pose (tests).
- **Alternatives:** world-axis offsets from the target (simpler numbers, but anchors wouldn't follow a scaled or mirrored device); keeping absolute anchors and adding a target id (keeps the rotation override problem).
- **Consequences:** `normalizeHand` needs the view's components. "Show" (which wrote anchors into the layout) is replaced by a preview-only button. "Set from layout" stores rotation/scale relative to the part's saved home pose.

### D-015 · The active view's rig stays at the preset top level · *Accepted, implemented (Phase 2)*
- **Decision:** the live view's `components`, `mappings` and `canvas` stay at the top level of the preset; inactive views store theirs inside their `views[]` entry. Switching (Rust `switch_view`) swaps the two, so each rig exists exactly once on disk.
- **Why:** the engine, renderer, every editor, the Rust privacy filter and the actions keep working unchanged; the privacy filter automatically identifies only the live view's keys.
- **Alternatives:** (a) `views[i].components` for all views with an active pointer (every reader would change: dozens of call sites in TS and Rust); (b) in-memory projection with shared references (clever, fragile on save).
- **Consequences:** `VIEW_KEYS` (TS) and `VIEW_KEYS` (Rust) must list the same keys; future per-view data (poses, hands, anchors) is added to both lists. Editors edit the live view only.

### D-009 · Views are separate rigs inside one preset · *Accepted, implemented (Phase 2)*
- **Why:** the spec requires different art, structure, mappings and routing per view, switchable live.
- **Alternatives:** views as separate presets (switching would reset themes/held state and duplicate groups/themes; rejected).
- **Consequences:** `views[]` holds components, mappings, poses, hands and anchors. Groups/zones, themes, mouse calibration and hotkeys stay preset-wide. Per-view canvas size, so the OBS source size can differ per view (documented).

### D-017 · Device bindings are generated mappings · *Accepted (Phase 5); since R5 a part has several (D-023)*
- **Decision:** a part's `bind` + `press` state is turned into an ordinary mapping (`bind:<partId>`) when the preset loads.
- **Why:** bound parts then get everything mappings already have (hold/one-shot, release frames, transitions, overlays, themes, pins, priorities against your own mappings) with no second code path. A 104-key keyboard needs no stored mappings.
- **Consequences:** `Engine.mappings` = stored + generated. Rust identifies keys bound to parts (D-007). Labels render as separate DOM nodes above each part.

### D-010 · Tablet input: Raw Input HID digitizer first, Wintab second · *Accepted, Raw Input implemented (Phase 8)*
- **Implementation notes:** `src-tauri/src/input/pen.rs`. Message-only window, `RegisterRawInputDevices` (0x0D/0x02 Pen, 0x0D/0x01 Digitizer, INPUTSINK + DEVNOTIFY), reports decoded with `HidP_GetUsages`/`HidP_GetUsageValue` on the device's preparsed data. Verified with Windows' synthetic pen device (it emits real HID digitizer reports); no physical tablet tested. Wintab stays future work.
- **Findings:**
  - `WM_POINTER` / Windows Ink / RealTimeStylus give rich pen data **only for our own windows**, so they're unusable for tracking a pen used in Krita/Photoshop.
  - **Raw Input** with `RIDEV_INPUTSINK` on HID usage page `0x0D` (Digitizer) is global and exposes tip, barrel, in-range, pressure, tilt and twist for most Windows Ink-compliant tablets. It needs per-device HID report parsing (`HidP_GetUsageValue`).
  - **Wintab** (`wintab32.dll` from Wacom/XP-Pen/Huion drivers) is the most compatible for pressure/tilt across apps and has a global context option, but it's vendor-dependent and some drivers allow only one consumer.
  - The existing LL mouse hook already sees pen *movement* as mouse movement; `GetMessageExtraInfo() & 0xFFFFFF00 == 0xFF515700` marks pen/touch-originated events, so a cheap "pen is in use" signal is available with no new API.
- **Consequences:** design the protocol and `RawEvent` extension now (D-011); implement no tablet code in this phase.

### D-011 · Generic device event channel in the protocol · *Accepted, implemented (Phase 8)*
- **Implementation notes:** the pen sends its full state each time (`s:{r,c,p,x,y,tx,ty,b}`), not deltas, so a dropped message can't leave a stuck state; `ev` names the change for debugging. The engine keeps a pen-specific state (no generic `devices` map until a second device exists).
- **Why:** add pens/touch/MIDI later without changing the hot keyboard/mouse messages or the engine shape.
- **How:** `{t:"x", dev, id, ev, v:{…}}` + engine `InputState.devices`.
- **Consequences:** old overlays ignore unknown messages (already true: `toInput` returns null).

### D-018 · The pen mutes mouse clicks and cursor moves while it is near · *Accepted (Phase 8)*
- **Why:** Windows turns pen taps into left clicks and moves the cursor with the pen, so the mouse rig would click and slide while you draw.
- **How:** a `PEN_NEAR` flag (pen near + `penEnabled` + `penMutesMouse` + not paused) makes the processor drop mouse button *presses* and the sampler skip position broadcasts. Releases always pass, so a real mouse button can't stick. Setting: "Pen mutes the mouse" (default on).

### D-012 · Stream-safe mode is a panel-side lock, not a server feature · *Accepted, implemented (Phase 7)*
- **Implementation notes:** `Settings.streamSafe` (Rust + TS). The panel store's `editPreset`/`setPreset` refuse while it is on and show a toast. Live controls go through Rust actions, so they keep working. Toggle: top bar, Settings, hotkey action `toggleStreamSafe`, tray.
- **Why:** it protects against accidental edits in the UI; the overlay is already read-only.
- **Consequences:** a setting + one context flag the editors check; live toggles stay enabled.

### D-013 · Keyframe clips for transform animation, alongside image frames · *Accepted, implemented (Phase 6)*
- **Implementation notes:** clips are per-view (`VIEW_KEYS` in TS + Rust). A track per part holds keys of additive motion (dx, dy, rotation, scale, opacity, optional stepped image). Mappings target a clip with `clipId`; the engine computes the playing clips each frame (idle, triggered, fading out, editor preview) and each part asks `clipDelta`. Blend "add" sums weighted motion; "override" picks the highest priority per part. Pose sequences are baked into keys. A new `hand` trigger (moving to / at an anchor) lets routing start animations.
- **Why:** the spec asks for animation without image frames (finger taps, wiggles, idle bobbing).
- **Consequences:** a small timeline editor; clips play through the same resolver as states (priority-aware).

### D-014 · Per-target mapping index · *Accepted, implemented (Phase 1)*
- **Why:** current per-frame cost is O(layers × mappings); key rigs make that 100 × 100+.
- **Consequences:** an index is built in `setPreset`; resolution touches only contributions for that component.

### D-024 · In-app updates: ask once before checking automatically · *Accepted (1.2.0 plan, 2026-12-03)*
- **Why:** an update check is the app's first contact with the internet (GitHub sees the IP address and version), and HandStage promises "offline, no telemetry".
- **How:** `Settings.updateCheck` = `"ask" | "on" | "off"` (default `"ask"`). The first start asks once and remembers the answer; "on" checks at most once a day; **Settings → Check for updates** always works. Updates never install by themselves, and the banner stays hidden in stream-safe mode.

### D-025 · Update signing key: password manager plus an offline backup · *Accepted (1.2.0 plan, 2026-12-03)*
- **Why:** every update must be signed. A lost key stops updates for everyone (they would have to reinstall by hand); a leaked key would let someone sign a fake update.
- **How:** the private key and its password stay off the repo and off any CI. The public key is committed in `tauri.conf.json`. The release script reads the key from `TAURI_SIGNING_PRIVATE_KEY(_PATH)` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

### D-026 · Releases are built locally with a script, then uploaded by hand · *Accepted (1.2.0 plan, 2026-12-03)*
- **Why:** this is closest to today's process and needs no CI secrets. GitHub Actions can come later.
- **How:** `scripts/release.mjs` checks that the version and changelog agree, runs a signed `tauri build`, and writes `latest.json`. The installer, its `.sig` and `latest.json` are attached to the GitHub release. The updater reads `releases/latest/download/latest.json`.
