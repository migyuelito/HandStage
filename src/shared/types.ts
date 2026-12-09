// Shared data model for the control panel, the live preview and the OBS overlay.
// Presets are stored as JSON files by the Rust backend; `schema.ts` fills in
// defaults so older or hand-edited presets always load.

export type MouseButton = "left" | "right" | "middle" | "x1" | "x2";
export type WheelDir = "up" | "down" | "left" | "right";
/** near: pen in range (hovering or touching) · hover: in range, not touching · contact: touching (optionally harder than minPressure). */
export type PenState = "near" | "hover" | "contact";
/** Pen buttons: barrel (side button), eraser (flipped pen / eraser end), tablet1…tablet14 (tablet express keys reported as HID buttons). */
export const PEN_BUTTONS = ["barrel", "eraser", "tablet1", "tablet2", "tablet3", "tablet4", "tablet5", "tablet6", "tablet7", "tablet8"] as const;

export type Trigger =
  | { type: "key"; key: string }
  | { type: "combo"; keys: string[] }
  | { type: "group"; groupId: string }
  | { type: "anyKey" }
  | { type: "mouse"; button: MouseButton }
  | { type: "wheel"; dir: WheelDir | "any" }
  | { type: "mouseAny" }
  | { type: "mouseMove" }
  /** Drawing tablet pen state; minPressure (0..1) only applies to "contact". */
  | { type: "pen"; state: PenState; minPressure: number }
  | { type: "penButton"; button: string }
  | { type: "manual" }
  /** Device routing: a hand travelling to ("moving") or resting at ("at") an anchor. */
  | { type: "hand"; handId: string; anchorId: string; state: "moving" | "at" };

export type Easing = "ease-out" | "linear" | "ease-in-out" | "overshoot";
/**
 * replace: highest priority wins the part's image + motion
 * overlay: extra image drawn on top
 * additive: motion added on top of whatever is showing (image unchanged)
 */
export type MappingMode = "replace" | "overlay" | "additive";
/** hold: active while the input is held · oneshot: plays for `duration` after a press · toggle: each press flips it */
export type MappingBehavior = "hold" | "oneshot" | "toggle";

export interface Mapping {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  /** The component this mapping changes (ignored when poseId is set). */
  componentId: string;
  /** Apply a whole pose (many parts at once) instead of one component. */
  poseId: string | null;
  /** Play an animation clip instead of changing one component. */
  clipId: string | null;
  /** Only active while this art set is selected (null = every art set). */
  artSetId: string | null;
  /** Image to show. null + replace = hide the layer (unless keepImage). */
  assetId: string | null;
  /** Keep the layer's current image and only apply the offset/rotation/scale. */
  keepImage: boolean;
  mode: MappingMode;
  behavior: MappingBehavior;
  /** ms: one-shot length, and minimum display time for very short taps/scrolls. */
  duration: number;
  priority: number;
  loop: boolean;
  offsetX: number;
  offsetY: number;
  rotate: number;
  scale: number;
  transitionMs: number;
  /** CSS easing used by the transition. */
  easing: Easing;
  /** Optional image shown briefly after a held input is released. */
  releaseAssetId: string | null;
  releaseMs: number;
  /** Organisational folder in the Input Mapping list (null = unorganised). Never changes behaviour. */
  folderId: string | null;
}

/** A folder in the Input Mapping list: organisation only, unrelated to key groups. */
export interface MappingFolder {
  id: string;
  name: string;
  /** Nesting (null = top level). */
  parentId: string | null;
  collapsed: boolean;
}

/** What drives a part's depth (Z) while it follows. Nothing here measures real depth: each maps an existing 2D input to Z. */
export type DepthSource = "none" | "cursorY" | "cursorX" | "penPressure";

export interface FollowSettings {
  enabled: boolean;
  /**
   * How far the part may move in each direction (px; Z in depth units), so
   * movement can be asymmetric. Directions are as seen on screen: -X left,
   * +X right, -Y down, +Y up, -Z away from the viewer, +Z toward it.
   * (Pre-v5 presets had one rangeX / rangeY used both ways.)
   */
  xNeg: number;
  xPos: number;
  yNeg: number;
  yPos: number;
  zNeg: number;
  zPos: number;
  zSource: DepthSource;
  invertZ: boolean;
  /** degrees of tilt at the horizontal extremes */
  rotate: number;
  invertX: boolean;
  invertY: boolean;
  /** What to follow: the mouse cursor, or the pen across the tablet surface (only while the pen is near). */
  source: "mouse" | "pen";
  /** Pen only: share of the pen's sideways tilt added as rotation (0 = none, 1 = the full angle). */
  tilt: number;
  /** Pen only: px pushed down at full pressure. */
  pressure: number;
}

export interface AttachPoint {
  id: string;
  name: string;
  /** Position in the component local space (px from its origin). */
  x: number;
  y: number;
}

/**
 * How simulated depth (Z) changes a part's apparent size. At `neutral` depth
 * the part keeps its own scale; closer (higher Z) grows it, farther shrinks it,
 * never beyond [minScale, maxScale]. Depth never changes the drawing order.
 */
export interface DepthSettings {
  /** Z at which the part shows at its own scale. */
  neutral: number;
  /** 0 = Z never changes size, 1 = normal perspective, 2 = twice as dramatic. */
  strength: number;
  minScale: number;
  maxScale: number;
  /** perspective: like a real camera (grows faster as it nears) · linear: even steps. */
  curve: "perspective" | "linear";
}

/** Which parts of the parent world transform a component follows. */
export interface Inherit {
  position: boolean;
  rotation: boolean;
  scale: boolean;
  opacity: boolean;
}

/** Pre-R5 single binding (read only to migrate old presets into Component.bindings). */
export type DeviceBind =
  | { kind: "key"; code: string }
  | { kind: "mouse"; button: MouseButton | "any" }
  | { kind: "wheel"; dir: WheelDir | "any" }
  | { kind: "pen"; state: PenState; minPressure: number }
  | { kind: "penButton"; button: string };

/** Pre-R5 press state of the single binding (read only to migrate old presets). */
export interface PressState {
  /** Image while pressed (ignored when keepImage). */
  assetId: string | null;
  keepImage: boolean;
  /** "replace" swaps the part's image; "overlay" draws on top (glows, lighting). */
  mode: "replace" | "overlay";
  dx: number;
  dy: number;
  rotation: number;
  scale: number;
  transitionMs: number;
  easing: Easing;
  /** Optional frame shown after release. */
  releaseAssetId: string | null;
  releaseMs: number;
  /** Your own mappings with higher priority win over the built-in press state. */
  priority: number;
}

/**
 * Which way generated rigs face (the camera convention).
 * across: the viewer faces you across the desk, mirrored like a webcam: your
 *   arms come in from the top, your left hand is on the left, the space bar
 *   and the mouse buttons point at the viewer (bottom of the screen).
 * behind: seen over your shoulder: arms come in from the bottom, the space bar
 *   and the mouse buttons point away (top of the screen).
 */
export type Facing = "across" | "behind";

/** Text drawn on a part (key legends). "keycap" also draws a simple key shape when the part has no art. */
export interface PartLabel {
  text: string;
  color: string;
  size: number;
  style: "text" | "keycap";
  width: number;
  height: number;
}

/**
 * One node of a rig. Components form a tree through `parentId`, of any depth
 * (hand → finger → joint). Siblings are ordered by their position in
 * `Preset.components`: later siblings draw on top, children draw above parents.
 */
export interface Component {
  id: string;
  name: string;
  /** Free-form role: "group", "sprite", "hand", "finger", "key", "mouse"… (labels only for now). */
  type: string;
  parentId: string | null;
  /** Attach to one of the parent attachment points (null = parent origin). */
  attachTo: string | null;
  visible: boolean;
  locked: boolean;
  /** Idle artwork (groups usually have none). */
  assetId: string | null;
  x: number;
  y: number;
  /** Simulated depth (+ toward the viewer). Local: added to the parent's depth when it follows the parent's position. */
  z: number;
  depth: DepthSettings;
  rotation: number;
  scaleX: number;
  scaleY: number;
  opacity: number;
  /** Rotation / scale origin, px from the artwork centre in local space. */
  pivotX: number;
  pivotY: number;
  /**
   * How the image itself is turned / flipped around its own centre. Only the
   * drawing changes: children, attachment points, anchors, routing and motion
   * keep using the part's own transform, so art drawn in any orientation can
   * be fixed here without touching the rig. Applies to every image the part
   * shows (pressed art, overlays, art-set swaps).
   */
  artRotation: number;
  artFlipX: boolean;
  artFlipY: boolean;
  inherit: Inherit;
  attachPoints: AttachPoint[];
  home: { x: number; y: number; rotation: number; scaleX: number; scaleY: number };
  follow: FollowSettings;
  /**
   * The part's own reactions to inputs (R5): any number, each a full mapping
   * (trigger, hold / one-shot / toggle, art / movement / pose / animation,
   * priority, transition, easing, release frame, on/off) whose componentId is
   * always this part. They travel with the part (duplicate, export, delete)
   * and resolve together with Input Mappings by the usual rules.
   */
  bindings: Mapping[];
  label: PartLabel | null;
}

export interface KeyGroup {
  id: string;
  name: string;
  color: string;
  keys: string[];
  /** Shown in the keyboard zone editor and usable by hand routing rules. */
  zone: boolean;
}

/**
 * A named place a hand can rest. It is placed relative to something, so it
 * stays put when other things change:
 * - "rest": the hand part's own Rig Editor position (x/y add to its X/Y);
 * - "part": a rig part or one of its attachment points (x/y in that part's
 *   own space, like a child part), so it follows the part around;
 * - "canvas": a fixed canvas position (x/y in canvas px).
 * Rotation adds to, and scale multiplies, the hand part's Rig Editor pose.
 * Zero offsets = the automatic placement ("on the target").
 */
export interface Anchor {
  id: string;
  name: string;
  on: "rest" | "part" | "canvas";
  /** on "part": the part, and optionally one of its attachment points. */
  partId: string | null;
  pointId: string | null;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
}

export type RouteWhen =
  | { type: "zone"; groupId: string }
  | { type: "key"; key: string }
  | { type: "mouse" }
  /** While the pen is near the tablet. */
  | { type: "pen" };

/** "When this input is active, move the hand to that anchor." */
export interface RouteRule {
  id: string;
  name: string;
  enabled: boolean;
  when: RouteWhen;
  anchorId: string;
  /** Higher wins when several rules want the hand at once. */
  priority: number;
  /** The input must stay active this long before the hand starts moving (ignores quick taps). */
  delayMs: number;
  /** Rule keeps counting as active this long after the input stops. */
  holdMs: number;
  durationMs: number;
  easing: Easing;
  /** Hold the hand's interaction animations while it travels for this rule: follow the preset setting, or always / never. */
  travelLock: "inherit" | "on" | "off";
}

/** A hand that moves between devices / zones. Belongs to a view. */
export interface HandDef {
  id: string;
  name: string;
  /** The hand's root part; it is moved, everything attached to it follows. */
  componentId: string;
  anchors: Anchor[];
  homeAnchorId: string;
  rules: RouteRule[];
  /** Go home after this long with no active rule (0 = stay where it is). */
  returnAfterMs: number;
  returnDurationMs: number;
  /** When rules tie on priority: follow the most recent input, or keep the current target. */
  tieBreak: "latest" | "stay";
}

export interface ArtSet {
  id: string;
  name: string;
  /** assetId -> replacement assetId while this set is active */
  swaps: Record<string, string>;
}

export interface MouseConfig {
  clickMs: number;
  scrollMs: number;
  idleMs: number;
  smoothing: number;
  sensitivity: number;
  deadzone: number;
  bounds: { auto: boolean; x: number; y: number; w: number; h: number };
}

/** How one part looks in a pose, relative to its home (rest) pose. */
export interface PoseEntry {
  componentId: string;
  dx: number;
  dy: number;
  rotation: number;
  scale: number;
  /** Image to show; ignored when keepImage is true. */
  assetId: string | null;
  keepImage: boolean;
}

/** A named arrangement of several parts (e.g. "Index finger pressing"). */
export interface Pose {
  id: string;
  name: string;
  entries: PoseEntry[];
}

/** One keyframe: motion (relative to the part's state) at a time, eased in from the previous key. */
export interface ClipKey {
  t: number;
  dx: number;
  dy: number;
  rotation: number;
  scale: number;
  opacity: number;
  /** Swap the part's image from this key on (null = hide, undefined = no change). */
  assetId?: string | null;
  easing: Easing;
}

export interface ClipTrack {
  componentId: string;
  keys: ClipKey[];
}

/** A timed animation of any number of parts. */
export interface Clip {
  id: string;
  name: string;
  durationMs: number;
  loop: boolean;
  /** Idle animations play all the time (breathing, bobbing, blinking). */
  idle: boolean;
  /** add: motion stacks with everything else · override: highest-priority override clip wins per part. */
  blend: "add" | "override";
  priority: number;
  tracks: ClipTrack[];
}

export type ViewKind = "top" | "front" | "custom";

/**
 * A view is an independent rig (its own components, mappings and canvas).
 * The ACTIVE view's rig lives at the top level of the preset (components,
 * mappings, canvas); every other view keeps its rig inside its entry here.
 * Switching view swaps the two, so each rig exists exactly once.
 */
export interface View {
  id: string;
  name: string;
  /** Label only; views never derive art from one another. */
  kind: ViewKind;
  /** Stored rig of an inactive view (absent on the active view). */
  canvas?: { width: number; height: number };
  components?: Component[];
  mappings?: Mapping[];
  poses?: Pose[];
  hands?: HandDef[];
  clips?: Clip[];
}

export interface ViewTransition {
  type: "cut" | "fade";
  ms: number;
}

/** Preset keys that belong to a view's rig (swapped on view change). */
export const VIEW_KEYS = ["components", "mappings", "canvas", "poses", "hands", "clips"] as const;

export interface Preset {
  id: string;
  name: string;
  schemaVersion: number;
  views: View[];
  activeViewId: string;
  viewTransition: ViewTransition;
  /** Canvas of the active view. */
  canvas: { width: number; height: number };
  artSets: ArtSet[];
  activeArtSetId: string;
  /** Components of the active view (flat list, tree via parentId). */
  components: Component[];
  groups: KeyGroup[];
  mappings: Mapping[];
  /** Poses of the active view. */
  poses: Pose[];
  /** Hands of the active view (device routing). */
  hands: HandDef[];
  /** Animation clips of the active view. */
  clips: Clip[];
  /** travelLock: hold a routed hand's interaction animations (press, click…) until it arrives at its anchor. */
  animation: { speed: number; travelLock: boolean };
  mouse: MouseConfig;
  /** Input Mapping folders (shared by every view; organisation only). */
  mappingFolders: MappingFolder[];
}

export type AssetKind = "image" | "frames" | "spritesheet";

export interface Asset {
  id: string;
  name: string;
  category: string;
  collection: string;
  kind: AssetKind;
  files: string[];
  width: number;
  height: number;
  fps: number;
  loop: boolean;
  cols: number;
  rows: number;
  frameCount: number;
  createdAt: number;
}

export interface Library {
  assets: Asset[];
  categories: string[];
  collections: string[];
}

export interface Hotkey {
  id: string;
  keys: string[];
  action: string;
  arg?: string | null;
  enabled: boolean;
}

export interface Settings {
  port: number;
  token: string;
  activePresetId: string;
  trackingPaused: boolean;
  keyboardEnabled: boolean;
  mouseButtonsEnabled: boolean;
  mouseMoveEnabled: boolean;
  scrollEnabled: boolean;
  overlayVisible: boolean;
  animationsEnabled: boolean;
  privacyMode: boolean;
  streamSafe: boolean;
  penEnabled: boolean;
  penMutesMouse: boolean;
  excludedKeys: string[];
  excludedCombos: string[][];
  hotkeys: Hotkey[];
  mousePosHz: number;
  startMinimized: boolean;
  closeToTray: boolean;
  uiTheme: string;
}

/** Subset of settings the overlay needs (sent over the WebSocket). */
export interface LiveSettings {
  overlayVisible: boolean;
  animationsEnabled: boolean;
  trackingPaused: boolean;
  keyboardEnabled: boolean;
  mouseButtonsEnabled: boolean;
  mouseMoveEnabled: boolean;
  scrollEnabled: boolean;
  privacyMode: boolean;
}

export interface ScreenRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Messages from the HandStage server. */
export type ServerMessage =
  | { t: "config"; settings: LiveSettings; screen: ScreenRect; preset: Preset; library: Library }
  | { t: "held"; keys: string[]; buttons: string[]; any: number }
  | { t: "k"; c: string; d: 0 | 1; n: number }
  | { t: "a"; d: 0 | 1; n: number }
  | { t: "m"; b: MouseButton; d: 0 | 1 }
  | { t: "w"; dir: WheelDir }
  | { t: "p"; x: number; y: number }
  | { t: "trigger"; id: string }
  | { t: "hand"; hand: string; anchor: string | null }
  | { t: "reset" }
  | { t: "pong" }
  /** Generic device channel (D-011). Pen: full state each time; x/y absent in privacy mode. */
  | { t: "x"; dev: "pen"; ev: string; s: { r: 0 | 1; c: 0 | 1; p: number; x?: number; y?: number; tx: number; ty: number; b: string[] } };

/** Pen state as the engine sees it (x/y 0..1 across the tablet, tilt in degrees). */
export interface PenInput { near: boolean; contact: boolean; pressure: number; x?: number; y?: number; tiltX: number; tiltY: number; buttons: string[] }

/** Input fed to the renderer (from the server or the simulator). */
export type InputEvent =
  | { type: "key"; code: string; down: boolean }
  | { type: "any"; down: boolean; count: number }
  | { type: "mouse"; button: MouseButton; down: boolean }
  | { type: "wheel"; dir: WheelDir }
  | { type: "pos"; x: number; y: number }
  | { type: "trigger"; id: string }
  | { type: "held"; keys: string[]; buttons: string[]; any: number }
  /** Manual hand override (anchor) or back to automatic routing (null). */
  | { type: "hand"; hand: string; anchor: string | null }
  | ({ type: "pen" } & PenInput)
  | { type: "reset" };
