import { describe, expect, it } from "vitest";
import { computeSnapAndGuides } from "./snapping";
import type { FixtureInstance } from "./types";

function makeFixture(
  id: string,
  symbol: FixtureInstance["symbol"],
  x: number,
  y: number,
  extra: Partial<FixtureInstance> = {},
): FixtureInstance {
  return {
    id,
    typeId: `type-${symbol}`,
    model: `Model ${symbol}`,
    wattage: 15,
    finish: "White",
    cct: "3000K",
    color: "#f59e0b",
    symbol,
    x,
    y,
    ...extra,
  };
}

describe("Smart Alignment Guides & Magnetic Snapping (Phase 8D)", () => {
  // downlight: halfWidth = 14, halfHeight = 14
  // spot: halfWidth = 9, halfHeight = 9
  // batten: halfWidth = 14, halfHeight = 5 (or 5, 14 if rotated 90)

  it("snaps center-to-center vertically and horizontally (center-x and center-y)", () => {
    const staticFixtures = [
      makeFixture("fx_target", "downlight", 200, 300),
    ];

    // Moving point is at (203, 297), within 8px tolerance
    const result = computeSnapAndGuides({
      movingPoint: { x: 203, y: 297 },
      movingSymbol: "downlight",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
      snapEnabled: true,
    });

    expect(result.snappedX).toBe(true);
    expect(result.snappedY).toBe(true);
    expect(result.point.x).toBe(200);
    expect(result.point.y).toBe(300);
    expect(result.snapDelta).toEqual({ dx: -3, dy: 3 });

    expect(result.guides).toHaveLength(2);
    const guideX = result.guides.find((g) => g.axis === "x");
    const guideY = result.guides.find((g) => g.axis === "y");

    expect(guideX).toBeDefined();
    expect(guideX?.type).toBe("center-x");
    expect(guideX?.coordinate).toBe(200);
    expect(guideX?.x1).toBe(200);
    expect(guideX?.x2).toBe(200);

    expect(guideY).toBeDefined();
    expect(guideY?.type).toBe("center-y");
    expect(guideY?.coordinate).toBe(300);
    expect(guideY?.y1).toBe(300);
    expect(guideY?.y2).toBe(300);
  });

  it("snaps left edge to left edge across different fixture symbols", () => {
    // Target downlight at x = 200 => left edge = 200 - 14 = 186
    const staticFixtures = [
      makeFixture("fx_target", "downlight", 200, 300),
    ];

    // Moving a spot (halfWidth = 9) near left alignment:
    // When left edge aligns to 186, moving center should be 186 + 9 = 195.
    // Unconstrained center is 197 (left edge at 188, distance to 186 is 2 <= 8).
    const result = computeSnapAndGuides({
      movingPoint: { x: 197, y: 500 },
      movingSymbol: "spot",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
    });

    expect(result.snappedX).toBe(true);
    expect(result.point.x).toBe(195);
    // Spot left edge: 195 - 9 = 186
    expect(result.point.x - 9).toBe(186);

    const guide = result.guides.find((g) => g.axis === "x");
    expect(guide).toBeDefined();
    expect(guide?.type).toBe("left");
    expect(guide?.coordinate).toBe(186);
  });

  it("snaps right edge to right edge across different fixture symbols", () => {
    // Target downlight at x = 200 => right edge = 200 + 14 = 214
    const staticFixtures = [
      makeFixture("fx_target", "downlight", 200, 300),
    ];

    // Moving a spot (halfWidth = 9):
    // When right edge aligns to 214, moving center should be 214 - 9 = 205.
    // Current center is 207 (right edge at 216, distance is 2 <= 8).
    const result = computeSnapAndGuides({
      movingPoint: { x: 207, y: 500 },
      movingSymbol: "spot",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
    });

    expect(result.snappedX).toBe(true);
    expect(result.point.x).toBe(205);
    // Spot right edge: 205 + 9 = 214
    expect(result.point.x + 9).toBe(214);

    const guide = result.guides.find((g) => g.axis === "x");
    expect(guide?.type).toBe("right");
    expect(guide?.coordinate).toBe(214);
  });

  it("snaps top edge to top edge across different fixture symbols", () => {
    // Target downlight at y = 300 => top edge = 300 - 14 = 286
    const staticFixtures = [
      makeFixture("fx_target", "downlight", 100, 300),
    ];

    // Moving a batten (halfHeight = 5):
    // When top edge aligns to 286, moving center should be 286 + 5 = 291.
    // Current center is 293 (top edge at 288, distance is 2 <= 8).
    const result = computeSnapAndGuides({
      movingPoint: { x: 500, y: 293 },
      movingSymbol: "batten",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
    });

    expect(result.snappedY).toBe(true);
    expect(result.point.y).toBe(291);
    // Batten top edge: 291 - 5 = 286
    expect(result.point.y - 5).toBe(286);

    const guide = result.guides.find((g) => g.axis === "y");
    expect(guide?.type).toBe("top");
    expect(guide?.coordinate).toBe(286);
  });

  it("snaps bottom edge to bottom edge across different fixture symbols", () => {
    // Target downlight at y = 300 => bottom edge = 300 + 14 = 314
    const staticFixtures = [
      makeFixture("fx_target", "downlight", 100, 300),
    ];

    // Moving a batten (halfHeight = 5):
    // When bottom edge aligns to 314, moving center should be 314 - 5 = 309.
    // Current center is 307 (bottom edge at 312, distance is 2 <= 8).
    const result = computeSnapAndGuides({
      movingPoint: { x: 500, y: 307 },
      movingSymbol: "batten",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
    });

    expect(result.snappedY).toBe(true);
    expect(result.point.y).toBe(309);
    // Batten bottom edge: 309 + 5 = 314
    expect(result.point.y + 5).toBe(314);

    const guide = result.guides.find((g) => g.axis === "y");
    expect(guide?.type).toBe("bottom");
    expect(guide?.coordinate).toBe(314);
  });

  it("accounts for 90-degree rotated fixture dimensions", () => {
    // Target batten rotated 90deg at (200, 200). Normal batten is 28x10.
    // Rotated 90deg, width is 10 (halfWidth: 5) and height is 28 (halfHeight: 14).
    // Target bounds: left 195, right 205, top 186, bottom 214.
    const staticFixtures = [
      makeFixture("fx_target", "batten", 200, 200, { rotation: 90 } as Partial<FixtureInstance>),
    ];

    // Moving downlight (halfWidth: 14, halfHeight: 14) near left edge (195):
    // Desired center: 195 + 14 = 209.
    const result = computeSnapAndGuides({
      movingPoint: { x: 211, y: 500 },
      movingSymbol: "downlight",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
    });

    expect(result.snappedX).toBe(true);
    expect(result.point.x).toBe(209);
    expect(result.point.x - 14).toBe(195);
  });

  it("scales snap tolerance correctly with planPerPixel zoom levels", () => {
    const staticFixtures = [
      makeFixture("fx_target", "downlight", 100, 100),
    ];

    // Case 1: Zoomed in (planPerPixel = 0.5):
    // Screen tolerance 8px = 4 plan units.
    // Moving point at 105 (delta = 5) is OUTSIDE tolerance.
    const zoomedIn = computeSnapAndGuides({
      movingPoint: { x: 105, y: 300 },
      movingSymbol: "downlight",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 0.5,
    });
    expect(zoomedIn.snappedX).toBe(false);

    // Case 2: Zoomed out (planPerPixel = 2.0):
    // Screen tolerance 8px = 16 plan units.
    // Moving point at 110 (delta = 10) is INSIDE tolerance.
    const zoomedOut = computeSnapAndGuides({
      movingPoint: { x: 110, y: 300 },
      movingSymbol: "downlight",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 2.0,
    });
    expect(zoomedOut.snappedX).toBe(true);
    expect(zoomedOut.point.x).toBe(100);
  });

  it("prioritizes the nearest valid alignment guide", () => {
    // Two static fixtures: fx_1 at x=100 and fx_2 at x=106
    const staticFixtures = [
      makeFixture("fx_1", "downlight", 100, 100),
      makeFixture("fx_2", "downlight", 106, 100),
    ];

    // Moving point is at x=105. Delta to fx_2 is 1, delta to fx_1 is 5.
    // fx_2 should be prioritized.
    const result = computeSnapAndGuides({
      movingPoint: { x: 105, y: 300 },
      movingSymbol: "downlight",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
    });

    expect(result.snappedX).toBe(true);
    expect(result.point.x).toBe(106);
    expect(result.guides[0].coordinate).toBe(106);
  });

  it("excludes the moving fixture and any ignored selection IDs", () => {
    const staticFixtures = [
      makeFixture("fx_moving", "downlight", 100, 100),
      makeFixture("fx_other_selected", "spot", 150, 150),
      makeFixture("fx_static", "batten", 300, 300),
    ];

    // Moving point near fx_moving (x=102). But fx_moving and fx_other_selected are in ignoreIds.
    const result = computeSnapAndGuides({
      movingPoint: { x: 102, y: 152 },
      movingSymbol: "downlight",
      staticFixtures,
      ignoreIds: new Set(["fx_moving", "fx_other_selected"]),
      toleranceScreenPx: 8,
      planPerPixel: 1,
    });

    // Should NOT snap to fx_moving or fx_other_selected
    expect(result.snappedX).toBe(false);
    expect(result.snappedY).toBe(false);
    expect(result.guides).toHaveLength(0);
  });

  it("keeps point unconstrained when snapEnabled is false but still produces guides", () => {
    const staticFixtures = [
      makeFixture("fx_target", "downlight", 200, 200),
    ];

    const result = computeSnapAndGuides({
      movingPoint: { x: 202, y: 200 },
      movingSymbol: "downlight",
      staticFixtures,
      toleranceScreenPx: 8,
      planPerPixel: 1,
      snapEnabled: false,
    });

    // Coordinates are unconstrained
    expect(result.snappedX).toBe(false);
    expect(result.point.x).toBe(202);
    expect(result.point.y).toBe(200);

    // Guide line is still detected and emitted for visual feedback
    expect(result.guides.length).toBeGreaterThan(0);
    expect(result.guides.find((g) => g.coordinate === 200)).toBeDefined();
  });
});

