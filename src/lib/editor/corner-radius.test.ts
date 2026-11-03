import { describe, expect, it } from "vitest";
import {
  getRectangleRadii,
  getRoundedRectPath,
  getPolygonRadii,
  getRoundedPolygonPath,
} from "./corner-radius";

describe("Corner Radius Engine", () => {
  describe("Rectangle corner radius", () => {
    it("returns uniform radii when linked", () => {
      const radii = getRectangleRadii({
        borderRadius: 16,
        radiusLinked: true,
      });
      expect(radii).toEqual({ tl: 16, tr: 16, br: 16, bl: 16 });
    });

    it("returns independent corner radii when unlinked", () => {
      const radii = getRectangleRadii({
        radiusLinked: false,
        borderRadius: 0,
        cornerRadii: { tl: 10, tr: 20, br: 30, bl: 40 },
      });
      expect(radii).toEqual({ tl: 10, tr: 20, br: 30, bl: 40 });
    });

    it("generates clean SVG path with linked radii", () => {
      const path = getRoundedRectPath(100, 100, 200, 100, { tl: 10, tr: 10, br: 10, bl: 10 });
      expect(path).toContain("M 110 100");
      expect(path).toContain("A 10 10");
      expect(path).toContain("Z");
    });

    it("generates clean SVG path with independent radii", () => {
      const path = getRoundedRectPath(0, 0, 100, 100, { tl: 15, tr: 0, br: 25, bl: 5 });
      expect(path).toContain("M 15 0");
      expect(path).toContain("A 25 25");
      expect(path).toContain("Z");
    });

    it("clamps excessive radii proportionally without breaking geometry", () => {
      const path = getRoundedRectPath(0, 0, 50, 50, { tl: 100, tr: 100, br: 100, bl: 100 });
      expect(path).toBeDefined();
      expect(path).toContain("Z");
      // Radii should scale down so each corner is at most 25px
      expect(path).toContain("A 25 25");
    });
  });

  describe("Polygon corner radius", () => {
    const triangle = [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
      { x: 200, y: 300 },
    ];

    it("returns uniform radii when linked", () => {
      const radii = getPolygonRadii({
        points: triangle,
        polygonRadius: 20,
        polygonRadiusLinked: true,
      });
      expect(radii).toEqual([20, 20, 20]);
    });

    it("returns independent radii when unlinked", () => {
      const radii = getPolygonRadii({
        points: triangle,
        polygonRadius: 5,
        pointRadii: [10, 25, 0],
        polygonRadiusLinked: false,
      });
      expect(radii).toEqual([10, 25, 0]);
    });

    it("generates rounded polygon SVG path with quadratic beziers", () => {
      const path = getRoundedPolygonPath(triangle, [15, 15, 15]);
      expect(path).toContain("M ");
      expect(path).toContain("Q ");
      expect(path).toContain("Z");
    });

    it("handles zero radius cleanly by emitting straight lines", () => {
      const path = getRoundedPolygonPath(triangle, [0, 0, 0]);
      expect(path).not.toContain("Q ");
      expect(path).toContain("L 300 100");
    });

    it("handles complex 5-point polygon without distortion", () => {
      const pentagon = [
        { x: 100, y: 50 },
        { x: 200, y: 50 },
        { x: 250, y: 150 },
        { x: 150, y: 220 },
        { x: 50, y: 150 },
      ];
      const path = getRoundedPolygonPath(pentagon, [10, 20, 15, 5, 0]);
      expect(path).toContain("M ");
      expect(path).toContain("Q ");
      expect(path).toContain("Z");
    });
  });
});

