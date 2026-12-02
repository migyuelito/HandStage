# Preparing and mapping your artwork

HandStage never requires a particular art style or a fixed number of images. One image per part is enough to start; add more states whenever you like.

## 1. Draw

| Tip | Why |
|---|---|
| **Transparent PNG** (or WebP) | Clean edges over your stream. JPG has no transparency. |
| **Same canvas size for every state of one part** (e.g. all left-hand images 600×600) | Parts and state swaps line up perfectly with no offsets to fiddle with. |
| **Centre the art the same way in every state** | A part's origin is the image centre (move it with **Pivot X/Y** to rotate around a wrist or knuckle instead). |
| **Draw at the size you'll display, or larger** | Downscaling stays crisp; upscaling blurs. |
| **Any orientation is fine** | If an image faces the wrong way, use **Image rotation** and the **flip** buttons (Rig Editor → Properties). They turn only the image, around its centre; the part, its children, anchors and movement stay as they are, and every image the part shows (pressed art, glows, themes) turns the same way. **Mirror** (⇋ next to Scale) is different: it mirrors the part *and* everything attached to it, e.g. to turn a right hand into a left hand. |
| **SVG is fine** | Scales without blur. Scripts inside SVGs never run (they're shown as images). |

### Animation options
- **Animated GIF / animated WebP / APNG**: imported as a single image; they play on their own.
- **Frame sequence**: export `walk1.png, walk2.png … walk10.png`, then use **Art Library → Import frame animation**. Frames are sorted naturally (2 before 10). Set the FPS and loop options.
- **Sprite sheet**: import the sheet as an image, then set **Type → Sprite sheet**, plus columns, rows, and frame count. Frames read left→right, top→bottom.

## 2. Suggested sets (all optional)

| Element | Typical images |
|---|---|
| Left hand / paw | idle, pressing (generic), optionally per-key poses (W, A, S, D, Space, Shift) |
| Right hand on mouse | idle, left-click, right-click |
| Mouse | body, left-glow, right-glow, wheel-glow (overlays) |
| Keyboard | base, optional key-glow overlay |
| Effects | sparkles, hearts, sweat drops (one-shot animations) |

## 3. Build it in HandStage

1. **Art Library**: drag your files in. Give them names and categories (categories are just labels and are optional).
2. **Rig Editor → Add** a component for each thing on screen (Left hand, Mouse…), then **add child parts** as deep as your art needs: *Hand → Palm → Index finger → Tip*, *Mouse → Body, Left button, Wheel*. Give each part its **artwork** (or none, for a pure group).
   - Drag on the canvas to move, use the corner handle to scale and the top handle to rotate. **Arrow keys** nudge the selected part on screen (Shift = 10 px), whichever way its parent is turned. Drag a part in the tree onto another part to attach it; it keeps its place on screen.
   - The tree works like a layer panel: parts **higher in the list are drawn on top** (children always draw over their parent). ↑ / ↓ move a part up or down, **Attach to the part above** puts it inside the part shown above it, **Detach** moves it out one level (just above its old parent).
   - **Follow parent** toggles choose whether a part inherits its parent's position, rotation, scale and opacity independently (e.g. a sleeve that moves with the hand but never rotates).
   - **Attachment points** are named spots on a part (a knuckle, a wrist); children can **Attach to** them.
   - **Pivot X/Y** sets what a part rotates around. **Lock** parts (or the whole rig) to avoid accidental edits. Ctrl+Z / Ctrl+Y undo and redo.
   - Click **Save as home** when you're happy.
3. **Input Mapping → Key groups**: e.g. "Left-hand keys" (use the templates).
4. **Input Mapping → New mapping**:
   - *When*: a key, combo, group, any key, mouse button, scroll, mouse movement, or manual trigger.
   - *Show*: a component + artwork. **Replace** swaps the part's image; **Overlay** draws on top (great for glows and effects). Moving a part with offset/rotate/scale also moves everything attached to it.
   - *Behaviour*: **While held**, **Play once** (with a duration; 0 = the animation's length), or **Toggle**.
   - **Priority** decides who wins when several replace-mappings target the same part. A specific key (e.g. W, priority 20) beats its group (priority 10).
   - **Offset / rotate / scale** move the art while active (e.g. the hand reaches toward W). **Keep current image** animates the existing art without swapping it.
   - **On release**: an optional short "lifting off" frame.
5. Test it with the **Live Preview** simulator, or press real keys and watch active mappings glow in the mapping list.

## 4. Art States board, poses and previewing

**Art States** shows every part of your rig, with its idle art and every state that can change it.
- Click a thumbnail to swap art; edit the name and priority inline; toggle a state on or off; hide or show parts (live in OBS).
- 📌 **Pin** a state to see it in the preview with no keyboard or mouse input. Pin several to check how they combine. Pins never reach OBS.
- **+ Pose** adds an *alternate pose* for that part: a manual-trigger toggle state with high priority. Fire it with the ⚡ button, the Dashboard, or a hotkey (**Hotkeys → Trigger custom animation**). Use it for alternate hand poses (peace sign, waving), mouse poses, or alternate keyboard art.
- **Duplicate** a state to make a variant.
- ✎ opens the full editor (easing, offsets, release frame…).

## 5. Frame sequence editor

Select a frame-sequence asset in the Art Library to play and scrub it, reorder frames, **duplicate** a frame (shows it twice as long, which is how you set per-frame timing), remove frames, **Reverse**, or **Ping-pong** (appends the frames backwards for a smooth back-and-forth loop). Changes apply live everywhere the animation is used.

## 6. Themes (complete alternate artwork)

**Presets → Themes** creates themes like *Day / Night / Winter*. For each image used in the preset, choose a replacement. Mappings stay the same, and HandStage swaps images on the fly. Switch with a Dashboard button or the **Next art set** hotkey. A mapping can also be limited to one theme. Themes live inside the preset, so exporting a preset exports its themes and (with **Include artwork**) all their images.

## 7. Poses and individual fingers

You can animate a whole-hand image, or build a hand from separate parts (palm, fingers, joints) and pose them.

- **Hand template** (Rig Editor → Poses → Hand template) adds a palm and fingers made of chained joints. Each joint rotates around its base and is attached to the tip of the one before it, so bending one joint swings the rest of the finger. Give each part your own artwork. It's optional: any rig works with poses.
- **Make a pose:** move, rotate or scale parts on the canvas (curl the index finger), then click **Save current layout as pose**. The pose remembers how each part differs from its **home** pose, and the rig snaps back home. Click **Save as home** first if you changed the resting layout.
- **Edit a pose:** ✎ puts the rig into the pose; adjust it, then **Save pose** (or **Cancel**). Expand a pose to fine-tune each part's values, swap a part's art while posed, or remove a part.
- **Use a pose:** in Input Mapping set **Target → A pose**. Map W to "Index pressing", E to "Middle pressing"… Holding several keys poses several fingers at once; releasing one only relaxes that finger. Priority still decides per part when two poses move the same finger.
- **Add motion on top** (mapping mode) adds an offset/rotation/scale over whatever the part shows, e.g. a small tap on a finger that is already posed.

## 8. Animations (Animation Editor)

- **New** creates an animation. **+ Add part track** picks the parts it moves (a finger, a joint, the whole hand group, a key, the mouse…). Moving a group also moves everything attached to it.
- **Click a track lane** to add a keyframe at that time, then set its motion: move, rotate, scale, opacity, and optionally swap or hide the image from that key on. Each key eases in from the previous one (smooth, smooth stop, linear, bouncy). Drag keys to retime them; click the ruler to scrub.
- **Insert pose at playhead** drops a saved pose onto the timeline (one key per posed part), so a sequence of poses becomes an animation. **Rest keys** returns every part to rest at the playhead.
- **Loop**, **Idle animation** (plays all the time: breathing, bobbing, blinking), **Duration** and **Blending** (add on top, or override where the highest priority wins per part) are per animation.
- **Play** previews it in the editor only; OBS isn't affected.
- **Assign to input…** creates a mapping that plays it: then pick a key, combo, group, mouse button, wheel, manual/hotkey or **Hand routing** trigger (e.g. "Right paw is moving to Keyboard"). Behaviour: *Play once* (Duration 0 = the animation's length), *While held* (loops, or holds the last frame), *Toggle*. The mapping's transition fades the animation in and out.

Animations add their motion on top of mappings, poses, routing and each other, so pressing several keys plays several animations at once.

## 9. Keyboard and mouse made of parts

A single keyboard or mouse image keeps working. For a livelier rig:

**Which way it faces.** The builders, the hand template and the sample default to **across the desk**: the viewer faces you, mirrored like a webcam, so your arms come in from the top, your left hand is on the left, and the space bar and mouse buttons point at the viewer (pushing the mouse away from you moves it down the screen). Pick **over the shoulder** in the **Faces** dropdown if your hands come in from the bottom. Draw device art as seen from your chair; the across-the-desk builders flip it for you.

- **Rig Editor → Keyboard…** builds one part per physical key: the main block, plus optional navigation and numpad, or **only a zone/group** (e.g. a WASD pad, keeping its layout). Choose keycap art (stretched to each key), optional pressed keycap art and body art. Without keycap art, keys are drawn as simple keycaps with labels, so it works with no art at all.
- **Rig Editor → Mouse…** builds a body plus parts for the left, right and middle buttons, the wheel, both side buttons and lighting. Give each button a glow image: it appears over the body while that button is pressed. Lighting shows while any button is held.
- **Any part can have bindings** (property panel → **Device bindings → + Binding**), as many as you like: e.g. a paw with *left click → click art*, *right click → another pose*, *wheel → a little scroll motion*, *any key → a sparkle overlay*. Each binding has its own trigger (key, combo, key group, any key, mouse button, wheel, pen…), behaviour (while held / play once / toggle), effect (keep the art and move it, swap art, overlay, added motion, a pose or an animation), priority, transition, easing, optional release frame, and an on/off switch. When several are active, the highest priority wins; between equal priorities the newest input wins (the panel points out ties); added motion stacks and overlays show alongside. The list also shows the Input Mappings, poses, animations and hand routing that change the part. Bindings travel with the part when you duplicate it.
- **Labels** (property panel → **Label**) put text on a part (key legends), either as text over your art or as a drawn keycap.
- Generated parts are ordinary parts: move, restyle, re-bind or delete any of them.

## 10. Hands that move between devices (Hands & Zones)

The mouse and the hand should be **separate parts** (the sample preset already does this). Then:

1. **Keyboard zones:** on **Hands & Zones**, create zones and click keys to add them (quick-fill "Left half" / "Right half"). Zones are physical keys, so they work with any layout, and you can share them via Import / export.
2. **Add routed hand:** pick the hand part (e.g. "Right paw"). Its **Home** anchor is the part's position in the Rig Editor (move the part there and home moves with it).
3. **Mouse ↔ keyboard setup** (one click) adds a "Keyboard" anchor on your keyboard part (over the zone's keys if the keyboard is built key by key), a "Right half" zone and two rules: *zone used → go to Keyboard*, *mouse used → go back to the mouse*.
4. **Place anchors:** each anchor is **attached to** something: the hand's own Rig Editor position, a part (the keyboard, the mouse, a tablet…), one of that part's attachment points, or a fixed canvas spot. An anchor on a part follows it when you move it or swap its art. Choosing a part puts the anchor right on it (**Automatic**); fine-tune with X / Y / rotation / scale, or drag its round pin in the **Rig Editor** (the preview's hand follows the pin). **Reset to automatic** puts it back on its target. **Preview** shows the hand there in the test preview only.
5. **Tune rules:** priority (higher wins), **Delay** (ignore quick taps), **Linger** (stays active after the input stops), **Travel time**, easing. When nothing is active the hand returns home after **Return home after** (0 = stay).
6. **Test** with the simulated keyboard and mouse beside the editor, or for real while another app is focused.

Equal-priority rules follow whichever device you used most recently. **Go** buttons and the hotkeys "Send a hand to an anchor…" / "Hand back to automatic…" override the rules live (in OBS too). Emergency stop, reset, and preset or view changes send hands home.

## 11. Views (top-down, front-facing, custom)

A preset can hold several **views**. Each one is a separate rig: its own parts, artwork, positions, mappings and canvas size. HandStage never flips or re-uses one view's art to make another.

- **Rig Editor → Views** shows every view. **New view** starts an empty rig; **Duplicate** copies the live view as a starting point to re-draw for another angle.
- Editors (Rig Editor, Input Mapping, Art States) always edit the **live** view. Click a view to make it live, then edit it.
- Switch live from the Dashboard, the view chips, or a hotkey (**Next view** / **Switch to view…**). Choose an instant cut or a cross-fade. Keys you're holding keep working in the new view.
- Themes, key groups, mouse calibration and hotkeys are shared by all views of a preset.
- Each view can have its own canvas size; set your OBS source to the largest one, or keep the views the same size.

## 12. Sharing

**Presets → Export** creates a `.hspreset` file. With **Include artwork** on, every image the preset uses is packed inside. Anyone can import it via **Presets → Import**, or by dragging the file onto the window.

## Replacing art later

Select an image in the Art Library and click **Replace file**. Every mapping that uses it updates instantly, including in OBS.
