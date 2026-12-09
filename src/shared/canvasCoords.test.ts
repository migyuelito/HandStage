import { describe, expect, it } from "vitest";
import { canvasPoint, flipY, fromEditor, rulerStep, toEditor } from "./canvasCoords";

describe("canvas coordinates", () => {
  const canvas = { width: 1000, height: 560 };

  it("the centre of a 1000 × 560 canvas reads 500, 280 at any display size or position", () => {
    for (const stage of [
      { left: 0, top: 0, width: 1000, height: 560 }, // 100 %
      { left: 237, top: 91, width: 500, height: 280 }, // fitted at 50 %, offset in the window
      { left: -400, top: -120, width: 2500, height: 1400 }, // zoomed in, scrolled
    ]) {
      const p = canvasPoint(stage.left + stage.width / 2, stage.top + stage.height / 2, stage, canvas);
      expect(p.x).toBeCloseTo(500, 6);
      expect(p.y).toBeCloseTo(280, 6);
    }
  });

  it("origin is the top-left corner; outside the canvas goes negative / past the size", () => {
    const stage = { left: 100, top: 50, width: 500, height: 280 };
    expect(canvasPoint(100, 50, stage, canvas)).toEqual({ x: 0, y: 0 });
    expect(canvasPoint(600, 330, stage, canvas)).toEqual({ x: 1000, y: 560 });
    expect(canvasPoint(90, 40, stage, canvas)).toEqual({ x: -20, y: -20 });
  });

  it("ruler labels stay readable at every zoom", () => {
    expect(rulerStep(1)).toEqual({ major: 100, minor: 20 });
    expect(rulerStep(0.5)).toEqual({ major: 200, minor: 40 });
    expect(rulerStep(0.25)).toEqual({ major: 250, minor: 50 });
    expect(rulerStep(4)).toEqual({ major: 20, minor: 4 });
    for (const k of [0.05, 0.13, 0.7, 1.9, 8]) expect(rulerStep(k).major * k).toBeGreaterThanOrEqual(60);
  });

  it("editor coordinates: centre (0,0), +X right, +Y up, on any canvas size", () => {
    expect(toEditor(500, 280, canvas)).toEqual({ x: 0, y: 0 });
    expect(toEditor(1000, 280, canvas)).toEqual({ x: 500, y: 0 }); // right edge
    expect(toEditor(0, 280, canvas)).toEqual({ x: -500, y: 0 }); // left edge
    expect(toEditor(500, 0, canvas)).toEqual({ x: 0, y: 280 }); // top edge
    expect(toEditor(500, 560, canvas)).toEqual({ x: 0, y: -280 }); // bottom edge
    const hd = { width: 1920, height: 1080 };
    expect(toEditor(960, 540, hd)).toEqual({ x: 0, y: 0 });
    for (const [x, y] of [[0, 0], [123.5, 77], [1920, 1080]]) {
      const e = toEditor(x, y, hd), back = fromEditor(e.x, e.y, hd);
      expect(back.x).toBeCloseTo(x, 9); expect(back.y).toBeCloseTo(y, 9); // stored values round-trip exactly
    }
    expect(flipY(flipY(12))).toBe(12);
    expect(Object.is(flipY(0), 0)).toBe(true); // no "-0" in inputs
  });
});
