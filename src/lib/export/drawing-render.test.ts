import { describe, expect, it } from "vitest";
import { aspectFit } from "@/lib/export/drawing-render";

describe("Drawing Render & Layout Transformations (Phase 4)", () => {
  it("fits landscape plan into wider container preserving aspect ratio", () => {
    const content = { width: 1920, height: 1080 }; // 16:9
    const container = { x: 10, y: 10, width: 800, height: 600 }; // 4:3

    const fit = aspectFit(content, container);

    // Should scale to width = 800, height = 800 * (1080 / 1920) = 450
    expect(fit.width).toBe(800);
    expect(fit.height).toBe(450);
    expect(fit.x).toBe(10);
    // Centered vertically in height 600: 10 + (600 - 450) / 2 = 85
    expect(fit.y).toBe(85);
    expect(fit.scale).toBeCloseTo(800 / 1920, 5);
  });

  it("fits tall portrait plan into landscape container preserving aspect ratio", () => {
    const content = { width: 800, height: 1600 }; // 1:2
    const container = { x: 0, y: 0, width: 1000, height: 500 };

    const fit = aspectFit(content, container);

    // Height constrained to 500: width = 500 * (800 / 1600) = 250
    expect(fit.height).toBe(500);
    expect(fit.width).toBe(250);
    // Centered horizontally: (1000 - 250) / 2 = 375
    expect(fit.x).toBe(375);
    expect(fit.y).toBe(0);
    expect(fit.scale).toBeCloseTo(500 / 1600, 5);
  });

  it("handles zero or non-positive content size without crashing", () => {
    const fit = aspectFit({ width: 0, height: 0 }, { x: 0, y: 0, width: 100, height: 100 });
    expect(fit.scale).toBeGreaterThan(0);
    expect(Number.isFinite(fit.width)).toBe(true);
    expect(Number.isFinite(fit.height)).toBe(true);
  });
});
