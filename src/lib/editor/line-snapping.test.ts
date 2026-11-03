import { describe, it, expect } from "vitest";
import { snapLinePoint } from "@/lib/editor/line-snapping";
import type { FixtureInstance } from "@/lib/editor/types";
import type { AreaShape } from "@/lib/editor/types";

describe("Line Tool Automatic Alignment Guides and Snapping", () => {
  const mockFixture: FixtureInstance = {
    id: "f1",
    typeId: "entry-1",
    model: "Downlight",
    wattage: 10,
    finish: "White",
    cct: "3000K",
    x: 200,
    y: 150,
    symbol: "downlight",
    color: "#2563EB",
  };

  const existingLine: AreaShape = {
    id: "line-1",
    type: "line",
    x: 100,
    y: 100,
    width: 200,
    height: 0,
    points: [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ],
    color: "#2563EB",
    opacity: 1.0,
  };

  const existingRect: AreaShape = {
    id: "rect-1",
    type: "rectangle",
    x: 400,
    y: 200,
    width: 100,
    height: 80,
    color: "#10B981",
    opacity: 0.2,
  };

  const existingPolygon: AreaShape = {
    id: "poly-1",
    type: "polygon",
    x: 50,
    y: 300,
    width: 100,
    height: 100,
    points: [
      { x: 50, y: 300 },
      { x: 150, y: 300 },
      { x: 100, y: 400 },
    ],
    color: "#F59E0B",
    opacity: 0.2,
  };

  describe("1. Snapping to Existing Fixture Centers", () => {
    it("snaps line point directly to nearby fixture center (2D direct snap)", () => {
      // Fixture at (200, 150). Point at (203, 148), distance approx 3.6px (< 8px tolerance)
      const result = snapLinePoint({
        point: { x: 203, y: 148 },
        fixtures: [mockFixture],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.snappedY).toBe(true);
      expect(result.point.x).toBe(200);
      expect(result.point.y).toBe(150);
      expect(result.snapTargetType).toBe("fixture");
      expect(result.guides.length).toBe(2);
      expect(result.guides.some((g) => g.axis === "x" && g.coordinate === 200)).toBe(true);
      expect(result.guides.some((g) => g.axis === "y" && g.coordinate === 150)).toBe(true);
    });

    it("snaps line point horizontally aligned with fixture center", () => {
      // Point at (350, 152), y is 2px off fixture y=150, x is far
      const result = snapLinePoint({
        point: { x: 350, y: 152 },
        fixtures: [mockFixture],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedY).toBe(true);
      expect(result.point.y).toBe(150);
      expect(result.point.x).toBe(350);
      const guideY = result.guides.find((g) => g.axis === "y");
      expect(guideY).toBeDefined();
      expect(guideY?.coordinate).toBe(150);
    });

    it("snaps line point vertically aligned with fixture center", () => {
      // Point at (198, 400), x is 2px off fixture x=200, y is far
      const result = snapLinePoint({
        point: { x: 198, y: 400 },
        fixtures: [mockFixture],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.point.x).toBe(200);
      expect(result.point.y).toBe(400);
      const guideX = result.guides.find((g) => g.axis === "x");
      expect(guideX).toBeDefined();
      expect(guideX?.coordinate).toBe(200);
    });
  });

  describe("2. Snapping to Other Line Endpoints", () => {
    it("snaps line endpoint directly to existing line endpoint (100, 100)", () => {
      const result = snapLinePoint({
        point: { x: 104, y: 98 },
        fixtures: [],
        areas: [existingLine],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.snappedY).toBe(true);
      expect(result.point.x).toBe(100);
      expect(result.point.y).toBe(100);
      expect(result.snapTargetType).toBe("endpoint");
      expect(result.guides.length).toBe(2);
    });

    it("snaps line endpoint directly to second endpoint (300, 100)", () => {
      const result = snapLinePoint({
        point: { x: 297, y: 102 },
        fixtures: [],
        areas: [existingLine],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.snappedY).toBe(true);
      expect(result.point.x).toBe(300);
      expect(result.point.y).toBe(100);
    });
  });

  describe("3. Snapping to Rectangle Corners and Edges", () => {
    it("snaps directly to rectangle corner (400, 200)", () => {
      const result = snapLinePoint({
        point: { x: 402, y: 202 },
        fixtures: [],
        areas: [existingRect],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.snappedY).toBe(true);
      expect(result.point.x).toBe(400);
      expect(result.point.y).toBe(200);
      expect(result.snapTargetType).toBe("corner");
    });

    it("snaps to rectangle right vertical edge at x = 500", () => {
      const result = snapLinePoint({
        point: { x: 503, y: 240 },
        fixtures: [],
        areas: [existingRect],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.point.x).toBe(500);
      expect(result.guides.some((g) => g.axis === "x" && g.coordinate === 500)).toBe(true);
    });
  });

  describe("4. Snapping to Polygon Vertices and Edges", () => {
    it("snaps directly to polygon vertex (100, 400)", () => {
      const result = snapLinePoint({
        point: { x: 98, y: 401 },
        fixtures: [],
        areas: [existingPolygon],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.snappedY).toBe(true);
      expect(result.point.x).toBe(100);
      expect(result.point.y).toBe(400);
      expect(result.snapTargetType).toBe("vertex");
    });

    it("snaps horizontally aligned to polygon top edge vertex at y = 300", () => {
      const result = snapLinePoint({
        point: { x: 250, y: 298 },
        fixtures: [],
        areas: [existingPolygon],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedY).toBe(true);
      expect(result.point.y).toBe(300);
    });
  });

  describe("5. Ortho Lock to Line Start Point", () => {
    it("snaps horizontally to line start point when dragging nearly flat line", () => {
      const startPoint = { x: 100, y: 250 };
      // End point at (400, 253) -> nearly horizontal (< 8px delta)
      const result = snapLinePoint({
        point: { x: 400, y: 253 },
        startPoint,
        fixtures: [],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedY).toBe(true);
      expect(result.point.y).toBe(250);
      expect(result.point.x).toBe(400);
      expect(result.guides.some((g) => g.axis === "y" && g.coordinate === 250)).toBe(true);
    });

    it("snaps vertically to line start point when dragging nearly vertical line", () => {
      const startPoint = { x: 150, y: 50 };
      // End point at (148, 350) -> nearly vertical (< 8px delta)
      const result = snapLinePoint({
        point: { x: 148, y: 350 },
        startPoint,
        fixtures: [],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.point.x).toBe(150);
      expect(result.point.y).toBe(350);
      expect(result.guides.some((g) => g.axis === "x" && g.coordinate === 150)).toBe(true);
    });
  });

  describe("6. Snap ON vs OFF", () => {
    it("allows completely free line drawing when snapEnabled is false", () => {
      // Point close to fixture center (200, 150)
      const result = snapLinePoint({
        point: { x: 202.4, y: 149.1 },
        fixtures: [mockFixture],
        areas: [existingLine, existingRect],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: false,
      });

      expect(result.snappedX).toBe(false);
      expect(result.snappedY).toBe(false);
      expect(result.point.x).toBe(202.4);
      expect(result.point.y).toBe(149.1);
      expect(result.guides).toHaveLength(0);
    });
  });

  describe("7. Canvas Zoom Level Adaptation", () => {
    it("scales tolerance accurately when zoomed in (planPerPixel = 0.5)", () => {
      // 8 screen px * 0.5 = 4 plan units tolerance
      // Distance = 3 plan units (< 4 plan tolerance) -> should snap
      const snapIn = snapLinePoint({
        point: { x: 200, y: 153 },
        fixtures: [mockFixture],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 0.5,
        snapEnabled: true,
      });
      expect(snapIn.snappedY).toBe(true);
      expect(snapIn.point.y).toBe(150);

      // Distance = 5 plan units (> 4 plan tolerance) -> should not snap
      const snapOut = snapLinePoint({
        point: { x: 200, y: 155 },
        fixtures: [mockFixture],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 0.5,
        snapEnabled: true,
      });
      expect(snapOut.snappedY).toBe(false);
      expect(snapOut.point.y).toBe(155);
    });

    it("scales tolerance accurately when zoomed out (planPerPixel = 2.0)", () => {
      // 8 screen px * 2.0 = 16 plan units tolerance
      // Distance = 12 plan units -> should snap
      const result = snapLinePoint({
        point: { x: 200, y: 162 },
        fixtures: [mockFixture],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 2.0,
        snapEnabled: true,
      });
      expect(result.snappedY).toBe(true);
      expect(result.point.y).toBe(150);
    });
  });

  describe("8. Line Handle Editing", () => {
    it("ignores own area id when editing existing line handles", () => {
      // Moving p1 of line-1, ignoreAreaId = 'line-1'
      // Should not snap to its own endpoints
      const result = snapLinePoint({
        point: { x: 102, y: 102 },
        fixtures: [],
        areas: [existingLine],
        ignoreAreaId: "line-1",
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(false);
      expect(result.snappedY).toBe(false);
      expect(result.guides).toHaveLength(0);
    });

    it("snaps handle to nearby fixture center while ignoring own line", () => {
      const result = snapLinePoint({
        point: { x: 202, y: 152 },
        fixtures: [mockFixture],
        areas: [existingLine],
        ignoreAreaId: "line-1",
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(result.snappedX).toBe(true);
      expect(result.snappedY).toBe(true);
      expect(result.point.x).toBe(200);
      expect(result.point.y).toBe(150);
    });
  });
});
