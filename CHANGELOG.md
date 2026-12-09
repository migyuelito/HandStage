# Changelog

What changed in each HandStage release. Installers are on the [Releases](https://github.com/migyuelito/HandStage/releases) page.

## [1.2.0] — 2026-12-08

A customizable workspace, a better Rig Editor, and a simulated depth (Z) axis so 2D parts can grow toward the viewer and shrink away.

Your presets, art and settings are kept, and nothing moves or changes size: older presets open with every part at Z 0 and each follow range split into equal left/right and up/down limits.

> [!NOTE]
> 1.1.0 and older ignore Z, perspective and the separate direction limits. If you open a preset saved by this version in 1.1.0 and save it, follow ranges fall back to the defaults and Z is lost. Use **Settings → Back up everything** first if you might go back.

### Added

- **Resizable panels**: drag the dividers between panels on the Rig Editor, Input Mapping, Art States, Hands & Zones, Animation Editor, Timing & Follow, Art Library and Live Preview pages, and the sidebar edge. Each panel scrolls on its own. Double-click a divider to restore that panel.
- **Workspace layout is remembered** on this PC, separately from presets: panel sizes, hidden panels and Rig Editor view options (grid, snap, guides, transparency, anchors). **Settings → Reset workspace layout** restores the defaults.
- **Rig Editor panel buttons**: show or hide the Components/Poses panel and the Properties panel, or maximize the canvas.
- **Drag-and-drop in the component tree**: drop a part on the top or bottom edge of a row to draw it in front of or behind that part, or on the middle to attach it. Parts keep their place on the canvas, their bindings, mappings and animations. Moves into a part's own children are refused.
- **Depth (Z)** for every part and group, in the Rig Editor's Properties: a Z value, slider, ± buttons and Reset, plus perspective settings (strength, neutral depth, min/max size, perspective or linear curve). Children move and scale with their parent's depth plus their own Z. Z never changes which parts draw in front.
- **Six direction limits in Timing & Follow**: −X / +X, −Y / +Y and −Z / +Z for each part, so movement can be lopsided. Child parts can have their own follow settings ("Show every part").
- **Depth input** for following parts: cursor up/down, cursor left/right or pen pressure (with Invert), smoothed like X/Y. HandStage has no depth sensor; Z always comes from an input you choose.

### Changed

- **Editor coordinates**: (0, 0) is the canvas centre (where the red guides cross), +X is right and +Y is up, in the Rig Editor, the canvas readout and rulers, and the Hands, Poses, Animation Editor and Input Mapping Y fields. Presets are stored as before, so nothing moves.
- **Locked parts** stay visible but no longer catch clicks on the canvas, so you can select and drag the parts underneath them. Their properties are read-only until unlocked.

## [1.1.0] — 2026-12-03

Three additions to make rigs easier to organise and position, and hand movement look more natural: folders in Input Mapping, an Animation Travel Lock for routed hands, and a pixel ruler with live coordinates on every canvas.

Your presets, art and settings are kept. Older presets open with no folders and with the Travel Lock on.

> [!NOTE]
> 1.0.x ignores the new folder and Travel Lock settings. If you open a 1.1.0 preset in 1.0.x and save it, those settings are lost (your mappings are not). Use **Settings → Back up everything** first if you might go back.

### Added

- **Folders in Input Mapping**:
  - **New folder** next to New mapping. Folders can be renamed (double-click the name), nested, reordered, collapsed, and show how many mappings they hold.
  - Drag a mapping onto a folder to move it in, or onto **Unorganised** to take it out. Drag a folder onto the top or bottom edge of another to reorder it, or onto its middle to nest it. The mapping editor also has a **Folder** dropdown.
  - Searching or filtering opens the matching folders and hides empty ones.
  - Deleting a folder moves its mappings and subfolders up one level; it never deletes mappings.
  - Folders only organise the list. A mapping's trigger, target, animation, priority, behaviour and key group never change. Folders are shared by all views and saved with the preset.
- **Animation Travel Lock** (Hands & Zones → **Suppress interaction animations during travel**, on by default):
  - While a routed hand travels between anchors (or waits out a rule's start delay), the press, click, key and other animations on that hand wait. The hand keeps moving smoothly.
  - When it arrives, an input that's still held starts its animation. One released on the way never plays, and a new input that sends the hand elsewhere makes the animations wait for the new destination.
  - It follows the hand's real arrival, not a timer, so it works with any travel time.
  - "Hand moving to…" mappings still play during travel, so they can be used as a travel pose. The keyboard and mouse parts themselves still react at once.
  - Each routing rule can override it: **Interaction animations on the way** → use the setting, always wait, or always play.
- **Pixel ruler and live coordinates** on the Rig Editor, Live Preview, Hands & Zones, Input Mapping and Animation Editor canvases:
  - The bar in the bottom-right corner shows the cursor's position in canvas pixels (origin: top-left), whatever the window size or scroll position.
  - Copy `X: …, Y: …`, X only or Y only, or press **C** while hovering the canvas.
  - Toggle a **ruler** along the canvas edges (the canvas moves aside so it's never covered) and a **crosshair** that follows the cursor. Neither gets in the way of selecting or dragging parts.
- Hand cards show whether the hand is **At** an anchor or **Travelling to** it.

### Changed

- With the Travel Lock on, a tap shorter than a rule's start delay no longer shows a press animation while the hand stays where it is. Set that rule to **Play while travelling** for the old behaviour.
- Hand routing is now worked out before mappings in each frame, so "hand moving / at" mappings react one frame sooner.

## [1.0.1] — 2026-12-02

A refinement update based on testing 1.0: anchors you fully control, several bindings per part, image-only rotation and flips, a consistent "across the desk" view, and Rig Editor controls that move the way the arrows point.

Your presets, art and settings are kept and upgraded automatically when you open them, and every anchor stays exactly where it was.

> [!NOTE]
> Presets saved by 1.0.1 use a newer format (4) that 1.0.0 can't fully read. If you might go back to 1.0.0, use **Settings → Back up everything** first.

### Added

- **Anchors you control** (Hands & Zones):
  - Attach each anchor to a part (the keyboard, the mouse, a tablet…), one of that part's attachment points, the hand's own Rig Editor position, or a fixed spot on the canvas. An anchor on a part follows it when you move it or swap its art.
  - Edit X, Y, rotation and scale as numbers.
  - **Automatic** placement puts an anchor right on its target, and **Reset to automatic** puts it back there.
  - **Preview** shows the hand at an anchor in the test preview only.
  - Anchors appear as **draggable pins in the Rig Editor**, and the preview's hand follows the pin while you drag. An **Anchors** toggle hides them.
- **Several device bindings per part** (Rig Editor → Device bindings):
  - Add as many as you like. Each one has its own trigger (key, combo, key group, any key, mouse button, wheel, pen…), behaviour (while held, play once, toggle), effect (move the art, swap art, overlay, added motion, a pose or an animation), priority, transition, easing, release frame and on/off switch.
  - Bindings are edited in a dialog that uses the same editor as Input Mapping.
  - A notice appears when entries share a priority. A summary lists the Input Mappings, poses, animations and hand routing that also change the part.
- **Image orientation per part**: Image rotation, flip left ↔ right and flip upside down. They turn only the picture, so child parts, anchors and movement stay as they are. Pressed art, glows and themes turn the same way.
- **"Faces" option** for the Keyboard…, Mouse… and Tablet… builders and the Hand template: *Across the desk* or *Over the shoulder*.
- **Hand template: Right or Left hand.** A left hand is the right hand mirrored, so poses work on both.
- **Changelog** (this file).

### Changed

- **The default view is "across the desk"**: the viewer faces you, mirrored like a webcam, so your arms come in from the top and the space bar and mouse buttons face the viewer.
  - This applies to the sample preset, the builders and the hand template.
  - The sample's keyboard and mouse art are flipped, the mouse moves the right way vertically, the left paw rests over A/S/D, and the reach movements match.
  - Existing presets are not changed. The new sample appears on a fresh install or after **Settings → Reset to defaults** (which backs everything up first).
- **The component list works like a layer panel.**
  - The front-most part is at the top, so **↑ moves a part up and draws it on top**.
  - **Attach to the part above** and **Detach** follow the rows you see.
  - Buttons are disabled when there's nowhere to move.
- **Arrow keys move the selected part on screen** in the arrow's direction, whatever its parent's rotation or mirroring.
- The X/Y fields of child parts now say "in the parent's space".
- **New hands' Home anchor follows the hand's Rig Editor position.**
- **Mouse ↔ keyboard setup** puts the Keyboard anchor on your keyboard part (over the zone's keys on key-by-key keyboards), no longer 300 px to the left of the hand.
- On Hands & Zones, **"Show" is replaced by "Preview"**, because Show overwrote the part's layout position.
- **"Set from layout"** now stores rotation and scale relative to the part's saved home pose.
- **Routed hands stay at their Rig Editor position while you edit**, so the art and the selection box line up.
- Mirror (⇋ next to Scale) is now explained as mirroring the part *and* everything attached to it.

### Fixed

- The ↑/↓ buttons in the Components panel moved parts the opposite way.
- Arrow-key nudges went the wrong way under rotated or mirrored parents.
- Anchors from the Mouse ↔ keyboard setup could land somewhere unrelated, and changing a hand's part silently moved its anchors.
- Rotating a routed hand in the Rig Editor was overridden by its anchors.
- Selection boxes lagged one step behind edits to pivot and art.
- The Art Library's "used by" list missed the pressed art of bound parts.
- Rig health now reports and repairs anchors on deleted parts and broken bindings.
- Deleting a pose or animation also removes the bindings that used it.

### Privacy

Unchanged in principle: a key is identified only if something you set up uses it. That now includes part bindings, using the same rule as Input Mappings. Every other key stays an anonymous "a key was pressed".

## [1.0.0] — 2026-12-01

First release.

- **Keyboard and mouse tracking**:
  - layered states, key groups, combos, any key;
  - mouse buttons including side buttons, scroll, and cursor follow.
- **Rig Editor**: a tree of parts with pivots and attachment points, poses, a hand template, keyframe animations, frame sequences, sprite sheets, GIF and WebP, themes, views and presets.
- **Hands that move between devices**: keyboard zones, anchors and routing rules.
- **Keyboard, mouse and drawing-tablet builders.**
- **Windows Ink pen support**: hover, touch, pressure, tilt and buttons. Not yet tested on a physical tablet.
- **OBS Browser Source overlay** that updates live without refreshing.
- Stream-safe mode, tray controls, global hotkeys and an emergency stop.
- Local only: no accounts, no telemetry.

[1.1.0]: https://github.com/migyuelito/HandStage/releases/tag/v1.1.0
[1.0.1]: https://github.com/migyuelito/HandStage/releases/tag/v1.0.1
[1.0.0]: https://github.com/migyuelito/HandStage/releases/tag/v1.0.0
