// Shared data model for the control panel, the live preview and the OBS overlay.
// Presets are stored as JSON files by the Rust backend; `schema.ts` fills in
// defaults so older or hand-edited presets always load.

export type MouseButton = "left" | "right" | "middle" | "x1" | "x2";
export type WheelDir = "up" | "down" | "left" | "right";

export type Trigger =
  | { type: "key"; key: string }
  | { type: "combo"; keys: string[] }
  | { type: "group"; groupId: string }
  | { type: "anyKey" }
  | { type: "mouse"; button: MouseButton }
  | { type: "wheel"; dir: WheelDir }
  | { type: "mouseMove" }
  | { type: "manual" };

export type Easing = "ease-out" | "linear" | "ease-in-out" | "overshoot";
export type MappingMode = "replace" | "overlay";
/** hold: active while the input is held · oneshot: plays for `duration` after a press · toggle: each press flips it */
export type MappingBehavior = "hold" | "oneshot" | "toggle";

export interface Mapping {
  id: string;
  name: string;
  enabled: boolean;
  trigger: Trigger;
  elementId: string;
  layerId: string;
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
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  assetId: string | null;
  offsetX: number;
  offsetY: number;
  scale: number;
  rotation: number;
}

export interface FollowSettings {
  enabled: boolean;
  rangeX: number;
  rangeY: number;
  /** degrees of tilt at the horizontal extremes */
  rotate: number;
  invertX: boolean;
  invertY: boolean;
}

export interface ElementDef {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  flipX: boolean;
  home: { x: number; y: number; scale: number; rotation: number };
  follow: FollowSettings;
  layers: Layer[];
}

export interface KeyGroup {
  id: string;
  name: string;
  color: string;
  keys: string[];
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

export interface Preset {
  id: string;
  name: string;
  schemaVersion: number;
  canvas: { width: number; height: number };
  artSets: ArtSet[];
  activeArtSetId: string;
  elements: ElementDef[];
  groups: KeyGroup[];
  mappings: Mapping[];
  animation: { speed: number };
  mouse: MouseConfig;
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
  | { t: "reset" }
  | { t: "pong" };

/** Input fed to the renderer (from the server or the simulator). */
export type InputEvent =
  | { type: "key"; code: string; down: boolean }
  | { type: "any"; down: boolean; count: number }
  | { type: "mouse"; button: MouseButton; down: boolean }
  | { type: "wheel"; dir: WheelDir }
  | { type: "pos"; x: number; y: number }
  | { type: "trigger"; id: string }
  | { type: "held"; keys: string[]; buttons: string[]; any: number }
  | { type: "reset" };
