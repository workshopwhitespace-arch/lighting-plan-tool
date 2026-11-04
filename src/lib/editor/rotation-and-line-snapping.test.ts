import { describe, it, expect } from "vitest";
import type { EditorDoc, FixtureInstance } from "@/lib/editor/types";
import type { AreaShape } from "@/lib/editor/area-types";
import {
  rotateFixtures,
  setFixturesRotation,
  getFixtureBounds,
} from "@/lib/editor/fixture-ops";
import {
  rotateAreaShape,
  setAreaShapeRotation,
} from "@/lib/editor/area-ops";
import { snapLineMove } from "@/lib/editor/line-snapping";

function makeFixture(id: string, x: number, y: number, rotation?: number): FixtureInstance {
  return {
    id,
    typeId: "cat_1",
    model: "AURA 7W",
    wattage: 7,
    finish: "White",
    cct: "3000K",
    color: "#F59E0B",
    symbol: "downlight",
    x,
    y,
    rotation,
  };
}

describe("Fixture Rotation Engine", () => {
  it("rotates a single fixture around its center preserving position and metadata", () => {
    const doc: EditorDoc = {
      fixtures: [makeFixture("fx_1", 100, 200, 0)],
    };

    const cw90 = rotateFixtures(doc, ["fx_1"], 90);
    expect(cw90.fixtures[0].rotation).toBe(90);
    expect(cw90.fixtures[0].x).toBe(100);
    expect(cw90.fixtures[0].y).toBe(200);
    expect(cw90.fixtures[0].model).toBe("AURA 7W");
    expect(cw90.fixtures[0].wattage).toBe(7);
    expect(cw90.fixtures[0].finish).toBe("White");
    expect(cw90.fixtures[0].cct).toBe("3000K");
    expect(cw90.fixtures[0].color).toBe("#F59E0B");

    // Rotate counter-clockwise from 90° by -90° back to 0°
    const back = rotateFixtures(cw90, ["fx_1"], -90);
    expect(back.fixtures[0].rotation).toBe(0);
    expect(back.fixtures[0].x).toBe(100);
    expect(back.fixtures[0].y).toBe(200);

    // Rotate CCW into negative angles wraps modulo 360 (e.g. 0 - 90 -> 270)
    const ccw = rotateFixtures(doc, ["fx_1"], -90);
    expect(ccw.fixtures[0].rotation).toBe(270);
  });

  it("rotates multiple selected fixtures independently around each fixture's own center", () => {
    const doc: EditorDoc = {
      fixtures: [
        makeFixture("fx_1", 50, 50, 0),
        makeFixture("fx_2", 150, 250, 45),
        makeFixture("fx_3", 300, 400, 180),
      ],
    };

    // Rotate all 3 by +90°
    const next = rotateFixtures(doc, ["fx_1", "fx_2", "fx_3"], 90);
    expect(next.fixtures[0].rotation).toBe(90);
    expect(next.fixtures[0].x).toBe(50);
    expect(next.fixtures[0].y).toBe(50);

    expect(next.fixtures[1].rotation).toBe(135);
    expect(next.fixtures[1].x).toBe(150);
    expect(next.fixtures[1].y).toBe(250);

    expect(next.fixtures[2].rotation).toBe(270);
    expect(next.fixtures[2].x).toBe(300);
    expect(next.fixtures[2].y).toBe(400);
  });

  it("sets absolute rotation angle directly", () => {
    const doc: EditorDoc = {
      fixtures: [makeFixture("fx_1", 100, 100, 45)],
    };

    const next = setFixturesRotation(doc, ["fx_1"], 180);
    expect(next.fixtures[0].rotation).toBe(180);
    expect(next.fixtures[0].x).toBe(100);
    expect(next.fixtures[0].y).toBe(100);

    // Angle wrapping for > 360
    const wrapped = setFixturesRotation(doc, ["fx_1"], 450);
    expect(wrapped.fixtures[0].rotation).toBe(90);
  });

  it("calculates fixture bounds accurately with rotation applied", () => {
    const f0 = makeFixture("fx_1", 100, 100, 0);
    const bounds0 = getFixtureBounds(f0);
    expect(bounds0.centerX).toBe(100);
    expect(bounds0.centerY).toBe(100);

    const f90 = makeFixture("fx_1", 100, 100, 90);
    const bounds90 = getFixtureBounds(f90);
    expect(bounds90.centerX).toBe(100);
    expect(bounds90.centerY).toBe(100);
  });
});

describe("Line & Area Shape Rotation", () => {
  it("rotates a line around its geometric midpoint rigidly preserving length", () => {
    // Horizontal line: (100, 100) -> (200, 100), length = 100, midpoint = (150, 100)
    const line: AreaShape = {
      id: "line_1",
      type: "line",
      x: 100,
      y: 100,
      width: 100,
      height: 0,
      points: [
        { x: 100, y: 100 },
        { x: 200, y: 100 },
      ],
      color: "#0284C7",
      opacity: 1,
      strokeWidth: 3,
    };
    const doc: EditorDoc = { fixtures: [], areas: [line] };

    // Rotate +90° clockwise
    const rotated = rotateAreaShape(doc, "line_1", 90);
    const rotatedLine = rotated.areas?.[0] as AreaShape;
    expect(rotatedLine).toBeDefined();
    expect(rotatedLine.points).toBeDefined();

    const [np1, np2] = rotatedLine.points!;
    // After +90° rotation around (150, 100), it should be vertical:
    // np1: (150, 50), np2: (150, 150)
    expect(np1.x).toBe(150);
    expect(np1.y).toBe(50);
    expect(np2.x).toBe(150);
    expect(np2.y).toBe(150);

    // Exact length preserved:
    const originalLen = Math.hypot(200 - 100, 100 - 100);
    const newLen = Math.hypot(np2.x - np1.x, np2.y - np1.y);
    expect(newLen).toBeCloseTo(originalLen, 5);

    // Stroke width, color, and opacity preserved:
    expect(rotatedLine.strokeWidth).toBe(3);
    expect(rotatedLine.color).toBe("#0284C7");
    expect(rotatedLine.opacity).toBe(1);
  });

  it("rotates a rectangle around its center swapping width and height", () => {
    // Rectangle: (100, 100), width = 60, height = 40, center = (130, 120)
    const rect: AreaShape = {
      id: "rect_1",
      type: "rectangle",
      x: 100,
      y: 100,
      width: 60,
      height: 40,
      color: "#F59E0B",
      opacity: 0.18,
    };
    const doc: EditorDoc = { fixtures: [], areas: [rect] };

    const rotated = rotateAreaShape(doc, "rect_1", 90);
    const r = rotated.areas?.[0] as AreaShape;
    expect(r.width).toBe(40);
    expect(r.height).toBe(60);
    // Center must remain (130, 120):
    expect(r.x + r.width / 2).toBe(130);
    expect(r.y + r.height / 2).toBe(120);
    expect(r.rotation).toBe(90);
  });

  it("sets line rotation angle to 0° (horizontal) or 90° (vertical) directly", () => {
    const line: AreaShape = {
      id: "line_1",
      type: "line",
      x: 100,
      y: 100,
      width: 50,
      height: 50,
      points: [
        { x: 100, y: 100 },
        { x: 150, y: 150 },
      ],
      color: "#0284C7",
      opacity: 1,
    };
    const doc: EditorDoc = { fixtures: [], areas: [line] };

    const horiz = setAreaShapeRotation(doc, "line_1", 0);
    const hLine = horiz.areas?.[0] as AreaShape;
    const [p1, p2] = hLine.points!;
    expect(p1.y).toBe(p2.y); // Perfectly horizontal
  });
});

describe("Line Moving Alignment Snapping Engine (snapLineMove)", () => {
  it("snaps moving line endpoint to a static fixture center and emits temporary guides", () => {
    const movingLine: AreaShape = {
      id: "line_moving",
      type: "line",
      x: 10,
      y: 10,
      width: 80,
      height: 0,
      points: [
        { x: 10, y: 10 },
        { x: 90, y: 10 },
      ],
      color: "#0284C7",
      opacity: 1,
      strokeWidth: 3,
    };

    // Static fixture at (100, 100)
    const staticFixtures = [makeFixture("fx_target", 100, 100)];

    // Drag line near fixture: raw delta dx = 8, dy = 92 (so endpoint at 90 + 8 = 98, 10 + 92 = 102)
    // Distance from target (100, 100) is hypot(2, 2) ~= 2.82 px <= 8 px tolerance
    const result = snapLineMove({
      line: movingLine,
      dx: 8,
      dy: 92,
      fixtures: staticFixtures,
      staticAreas: [],
      toleranceScreenPx: 8,
      planPerPixel: 1,
      snapEnabled: true,
    });

    expect(result.snappedX).toBe(true);
    expect(result.snappedY).toBe(true);

    // The endpoint should snap directly to (100, 100)
    expect(result.points[1].x).toBe(100);
    expect(result.points[1].y).toBe(100);

    // The start point must move by the EXACT same delta so length is strictly preserved:
    expect(result.points[0].x).toBe(20);
    expect(result.points[0].y).toBe(100);
    expect(result.points[1].x - result.points[0].x).toBe(80);
    expect(result.points[1].y - result.points[0].y).toBe(0);

    // Alignment guides must be emitted
    expect(result.guides.length).toBeGreaterThanOrEqual(2);
    expect(result.guides.some((g) => g.axis === "x" && g.coordinate === 100)).toBe(true);
    expect(result.guides.some((g) => g.axis === "y" && g.coordinate === 100)).toBe(true);
  });

  it("snaps moving line midpoint to another line endpoint", () => {
    // Moving line: midpoint at (50, 0), length = 100
    const movingLine: AreaShape = {
      id: "line_a",
      type: "line",
      x: 0,
      y: 0,
      width: 100,
      height: 0,
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
      ],
      color: "#0284C7",
      opacity: 1,
    };

    // Other line with endpoint at (150, 150)
    const staticLine: AreaShape = {
      id: "line_static",
      type: "line",
      x: 150,
      y: 150,
      width: 50,
      height: 50,
      points: [
        { x: 150, y: 150 },
        { x: 200, y: 200 },
      ],
      color: "#10B981",
      opacity: 1,
    };

    // Drag moving line with raw dx = 99, dy = 152 (midpoint candidate is at 50 + 99 = 149, 152)
    // Distance from static line endpoint (150, 150) is hypot(1, 2) ~= 2.23 <= 8 px tolerance
    const result = snapLineMove({
      line: movingLine,
      dx: 99,
      dy: 152,
      fixtures: [],
      staticAreas: [staticLine],
      toleranceScreenPx: 8,
      planPerPixel: 1,
      snapEnabled: true,
    });

    expect(result.snappedX).toBe(true);
    expect(result.snappedY).toBe(true);

    // Midpoint of result must be exactly at (150, 150)
    const midX = (result.points[0].x + result.points[1].x) / 2;
    const midY = (result.points[0].y + result.points[1].y) / 2;
    expect(midX).toBe(150);
    expect(midY).toBe(150);

    // Original length strictly preserved:
    expect(Math.hypot(result.points[1].x - result.points[0].x, result.points[1].y - result.points[0].y)).toBe(100);
  });

  it("snaps moving line to rectangle corners and edges orthogonally", () => {
    const movingLine: AreaShape = {
      id: "moving_line",
      type: "line",
      x: 0,
      y: 0,
      width: 0,
      height: 60,
      points: [
        { x: 0, y: 0 },
        { x: 0, y: 60 },
      ],
      color: "#0284C7",
      opacity: 1,
    };

    const rect: AreaShape = {
      id: "rect_static",
      type: "rectangle",
      x: 200,
      y: 100,
      width: 80,
      height: 80,
      color: "#F59E0B",
      opacity: 0.18,
    };

    // Drag vertical line near left edge of rectangle (x = 200)
    const result = snapLineMove({
      line: movingLine,
      dx: 198,
      dy: 50,
      fixtures: [],
      staticAreas: [rect],
      toleranceScreenPx: 8,
      planPerPixel: 1,
      snapEnabled: true,
    });

    expect(result.snappedX).toBe(true);
    // X snaps to rectangle left edge x = 200
    expect(result.points[0].x).toBe(200);
    expect(result.points[1].x).toBe(200);
    expect(result.guides.some((g) => g.axis === "x" && g.coordinate === 200)).toBe(true);
  });

  it("respects snapEnabled: false without altering deltas or creating guides", () => {
    const movingLine: AreaShape = {
      id: "line_1",
      type: "line",
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      points: [
        { x: 0, y: 0 },
        { x: 50, y: 50 },
      ],
      color: "#0284C7",
      opacity: 1,
    };

    const fixtures = [makeFixture("fx_1", 20, 20)];

    const result = snapLineMove({
      line: movingLine,
      dx: 21,
      dy: 21,
      fixtures,
      snapEnabled: false,
    });

    expect(result.snappedX).toBe(false);
    expect(result.snappedY).toBe(false);
    expect(result.guides).toHaveLength(0);
    expect(result.points[0].x).toBe(21);
    expect(result.points[0].y).toBe(21);
  });
});

