import { describe, it, expect } from "vitest";
import { snapLinePoint } from "@/lib/editor/line-snapping";
import type { FixtureInstance, AreaShape } from "@/lib/editor/types";

describe("Line Tool Automatic Alignment Guides and Snapping (Requirements 1-4)", () => {
  const fixtures: FixtureInstance[] = [
    {
      id: "fix-1",
      typeId: "downlight-1",
      model: "DL-100",
      wattage: 12,
      finish: "White",
      cct: "3000K",
      color: "#2563EB",
      symbol: "downlight",
      x: 150,
      y: 200,
    },
    {
      id: "fix-2",
      typeId: "downlight-2",
      model: "DL-200",
      wattage: 15,
      finish: "Black",
      cct: "4000K",
      color: "#EF4444",
      symbol: "downlight",
      x: 350,
      y: 200,
    },
  ];

  const areas: AreaShape[] = [
    {
      id: "area-rect-1",
      type: "rectangle",
      x: 100,
      y: 100,
      width: 200,
      height: 100,
      color: "#3B82F6",
      opacity: 0.2,
    },
    {
      id: "area-line-1",
      type: "line",
      x: 50,
      y: 50,
      width: 100,
      height: 0,
      points: [
        { x: 50, y: 50 },
        { x: 150, y: 50 },
      ],
      color: "#6366F1",
      opacity: 1.0,
    },
    {
      id: "area-poly-1",
      type: "polygon",
      x: 400,
      y: 400,
      width: 100,
      height: 100,
      points: [
        { x: 400, y: 400 },
        { x: 500, y: 400 },
        { x: 450, y: 500 },
      ],
      color: "#10B981",
      opacity: 0.2,
    },
  ];

  describe("1. Start Point Alignment & Snapping", () => {
    it("snaps start point to nearby fixture center and provides alignment guides", () => {
      // User clicks at (152, 198), within 8px of fix-1 at (150, 200)
      const snapStart = snapLinePoint({
        point: { x: 152, y: 198 },
        fixtures,
        areas,
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(snapStart.snappedX).toBe(true);
      expect(snapStart.snappedY).toBe(true);
      expect(snapStart.point.x).toBe(150);
      expect(snapStart.point.y).toBe(200);
      expect(snapStart.snapTargetType).toBe("fixture");
      expect(snapStart.guides.length).toBe(2);
      expect(snapStart.guides.some((g) => g.axis === "x" && g.coordinate === 150)).toBe(true);
      expect(snapStart.guides.some((g) => g.axis === "y" && g.coordinate === 200)).toBe(true);
    });

    it("snaps start point to existing line endpoint (150, 50)", () => {
      const snapStart = snapLinePoint({
        point: { x: 148, y: 52 },
        fixtures,
        areas,
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(snapStart.snappedX).toBe(true);
      expect(snapStart.snappedY).toBe(true);
      expect(snapStart.point.x).toBe(150);
      expect(snapStart.point.y).toBe(50);
      expect(snapStart.snapTargetType).toBe("endpoint");
    });

    it("snaps start point to rectangle corner (100, 100)", () => {
      const snapStart = snapLinePoint({
        point: { x: 103, y: 97 },
        fixtures,
        areas,
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(snapStart.snappedX).toBe(true);
      expect(snapStart.snappedY).toBe(true);
      expect(snapStart.point.x).toBe(100);
      expect(snapStart.point.y).toBe(100);
      expect(snapStart.snapTargetType).toBe("corner");
    });
  });

  describe("2. End Point Alignment & Snapping during Drag", () => {
    it("snaps end point to another fixture center (connecting two fixtures)", () => {
      const startPoint = { x: 150, y: 200 };
      // User drags end point near fix-2 at (350, 200)
      const snapEnd = snapLinePoint({
        point: { x: 348, y: 202 },
        startPoint,
        fixtures,
        areas,
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(snapEnd.snappedX).toBe(true);
      expect(snapEnd.snappedY).toBe(true);
      expect(snapEnd.point.x).toBe(350);
      expect(snapEnd.point.y).toBe(200);
      expect(snapEnd.snapTargetType).toBe("fixture");
    });

    it("snaps end point horizontally to start point (drawing perfectly horizontal line)", () => {
      const startPoint = { x: 100, y: 150 };
      // End point at (400, 153), in open space (no fixtures nearby)
      const snapEnd = snapLinePoint({
        point: { x: 400, y: 153 },
        startPoint,
        fixtures: [],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(snapEnd.snappedY).toBe(true);
      expect(snapEnd.point.y).toBe(150);
      expect(snapEnd.point.x).toBe(400);
      expect(snapEnd.guides.some((g) => g.axis === "y" && g.coordinate === 150)).toBe(true);
    });

    it("snaps end point vertically to start point (drawing perfectly vertical line)", () => {
      const startPoint = { x: 250, y: 100 };
      // End point at (248, 500), in open space
      const snapEnd = snapLinePoint({
        point: { x: 248, y: 500 },
        startPoint,
        fixtures: [],
        areas: [],
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(snapEnd.snappedX).toBe(true);
      expect(snapEnd.point.x).toBe(250);
      expect(snapEnd.point.y).toBe(500);
      expect(snapEnd.guides.some((g) => g.axis === "x" && g.coordinate === 250)).toBe(true);
    });

    it("snaps end point to polygon vertex (450, 500)", () => {
      const startPoint = { x: 150, y: 200 };
      const snapEnd = snapLinePoint({
        point: { x: 452, y: 498 },
        startPoint,
        fixtures,
        areas,
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      expect(snapEnd.snappedX).toBe(true);
      expect(snapEnd.snappedY).toBe(true);
      expect(snapEnd.point.x).toBe(450);
      expect(snapEnd.point.y).toBe(500);
      expect(snapEnd.snapTargetType).toBe("vertex");
    });
  });

  describe("3. Temporary Guides & Visual Behavior", () => {
    it("generates alignment guides with standard coordinates and axes", () => {
      const snapResult = snapLinePoint({
        point: { x: 152, y: 350 },
        fixtures,
        areas,
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      // Vertically aligned with fix-1 at x = 150
      expect(snapResult.snappedX).toBe(true);
      expect(snapResult.point.x).toBe(150);
      const guideX = snapResult.guides.find((g) => g.axis === "x");
      expect(guideX).toBeDefined();
      expect(guideX?.coordinate).toBe(150);
      expect(guideX?.x1).toBe(150);
      expect(guideX?.x2).toBe(150);
      expect(guideX!.y1).toBeLessThan(guideX!.y2);
    });

    it("clears temporary guides when snapEnabled is false (Snap OFF)", () => {
      const snapResult = snapLinePoint({
        point: { x: 152, y: 350 },
        fixtures,
        areas,
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: false,
      });

      expect(snapResult.snappedX).toBe(false);
      expect(snapResult.snappedY).toBe(false);
      expect(snapResult.guides).toHaveLength(0);
      expect(snapResult.point.x).toBe(152);
      expect(snapResult.point.y).toBe(350);
    });
  });

  describe("4. Preserves Existing Line Tool", () => {
    it("ignores own area id when editing existing line handles", () => {
      const snapResult = snapLinePoint({
        point: { x: 52, y: 52 },
        startPoint: { x: 150, y: 50 },
        fixtures: [],
        areas,
        ignoreAreaId: "area-line-1",
        toleranceScreenPx: 8,
        planPerPixel: 1,
        snapEnabled: true,
      });

      // Should not snap to its own start point (50, 50)
      // but should snap horizontally to fixed end point (150, 50) via ortho
      expect(snapResult.snappedY).toBe(true);
      expect(snapResult.point.y).toBe(50);
      expect(snapResult.snappedX).toBe(false);
    });
  });
});
