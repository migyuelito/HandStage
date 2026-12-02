# Changelog

What changed in each HandStage release. Installers are on the [Releases](https://github.com/migyuelito/HandStage/releases) page.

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

[1.0.1]: https://github.com/migyuelito/HandStage/releases/tag/v1.0.1
[1.0.0]: https://github.com/migyuelito/HandStage/releases/tag/v1.0.0
