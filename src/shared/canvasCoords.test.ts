import { describe, expect, it } from "vitest";
import { canvasPoint, rulerStep } from "./canvasCoords";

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
});
