// Screen ↔ canvas maths for the editor's pixel ruler and coordinate readout.
// Everything works from the stage's on-screen rectangle (getBoundingClientRect),
// which already includes the fit scale, the panel's position, scrolling and
// any CSS zoom, so the numbers are canvas pixels whatever the display size.

export interface ScreenRect { left: number; top: number; width: number; height: number }

/** Canvas pixel under a client (mouse) position; origin = the canvas's top-left corner. */
export function canvasPoint(clientX: number, clientY: number, stage: ScreenRect, canvas: { width: number; height: number }) {
  return {
    x: ((clientX - stage.left) / (stage.width || 1)) * canvas.width,
    y: ((clientY - stage.top) / (stage.height || 1)) * canvas.height,
  };
}

const STEPS = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/** Labelled ruler interval (canvas px) so labels sit at least `minPx` screen pixels apart at scale `k`. */
export function rulerStep(k: number, minPx = 60): { major: number; minor: number } {
  const major = STEPS.find((s) => s * k >= minPx) ?? STEPS[STEPS.length - 1];
  return { major, minor: major % 5 === 0 ? major / 5 : major / 2 };
}

/**
 * Editor coordinates: the canvas centre is (0, 0), +X is right and +Y is UP.
 * Saved presets keep the original convention (top-left origin, +Y down), so
 * nothing moves and every older preset and overlay works unchanged; the
 * editors convert only what they show and what you type.
 */
type Size = { width: number; height: number };
/** Stored canvas pixel → editor coordinates. */
export const toEditor = (x: number, y: number, c: Size) => ({ x: x - c.width / 2, y: c.height / 2 - y });
/** Editor coordinates → stored canvas pixel. */
export const fromEditor = (x: number, y: number, c: Size) => ({ x: x + c.width / 2, y: c.height / 2 - y });
/** Offsets in a part's own space (child positions, pivots, motion): only Y flips. Its own inverse. */
export const flipY = (y: number) => (y === 0 ? 0 : -y);
