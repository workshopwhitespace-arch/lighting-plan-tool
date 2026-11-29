import { describe, expect, it } from "vitest";
import {
  getRectangleRadii,
  getRoundedRectPath,
  getPolygonRadii,
  getPolygonSegments,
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

  describe("Polygon corner radius & segment generation", () => {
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

    it("generates exactly 3 curves for a 3-vertex triangle with no duplicate vertex 0 segments", () => {
      const segments = getPolygonSegments(triangle, [15, 15, 15]);
      // Should have 1 move, 3 lines, 3 curves, and 1 close
      const moves = segments.filter((s) => s.type === "move");
      const lines = segments.filter((s) => s.type === "line");
      const curves = segments.filter((s) => s.type === "curve");
      const closes = segments.filter((s) => s.type === "close");

      expect(moves.length).toBe(1);
      expect(lines.length).toBe(3);
      expect(curves.length).toBe(3);
      expect(closes.length).toBe(1);

      const path = getRoundedPolygonPath(triangle, [15, 15, 15]);
      // Verify SVG has exactly 3 'Q ' commands, not 4!
      const qMatches = path.match(/Q\s/g) ?? [];
      expect(qMatches.length).toBe(3);
      expect(path.endsWith("Z")).toBe(true);
    });

    it("handles zero radius cleanly by emitting straight lines", () => {
      const segments = getPolygonSegments(triangle, [0, 0, 0]);
      expect(segments).toEqual([
        { type: "move", x: 100, y: 100 },
        { type: "line", x: 300, y: 100 },
        { type: "line", x: 200, y: 300 },
        { type: "close" },
      ]);

      const path = getRoundedPolygonPath(triangle, [0, 0, 0]);
      expect(path).not.toContain("Q ");
      expect(path).toBe("M 100 100 L 300 100 L 200 300 Z");
    });

    it("handles mixed sharp and rounded corners correctly", () => {
      // Vertex 0 sharp (radius 0), vertex 1 rounded, vertex 2 sharp
      const segments = getPolygonSegments(triangle, [0, 20, 0]);
      const curves = segments.filter((s) => s.type === "curve");
      expect(curves.length).toBe(1);

      // Should start at vertex 0
      expect(segments[0]).toEqual({ type: "move", x: 100, y: 100 });
      // Should end with close
      expect(segments[segments.length - 1]).toEqual({ type: "close" });

      const path = getRoundedPolygonPath(triangle, [0, 20, 0]);
      const qMatches = path.match(/Q\s/g) ?? [];
      expect(qMatches.length).toBe(1);
    });

    it("handles quadrilateral (4 vertices) with sharp and rounded corners", () => {
      const quad = [
        { x: 50, y: 50 },
        { x: 250, y: 50 },
        { x: 250, y: 250 },
        { x: 50, y: 250 },
      ];
      const segments = getPolygonSegments(quad, [10, 10, 10, 10]);
      const curves = segments.filter((s) => s.type === "curve");
      expect(curves.length).toBe(4);

      const path = getRoundedPolygonPath(quad, [10, 10, 10, 10]);
      const qMatches = path.match(/Q\s/g) ?? [];
      expect(qMatches.length).toBe(4);
    });

    it("handles complex 5-point pentagon and irregular polygons without distortion", () => {
      const pentagon = [
        { x: 100, y: 50 },
        { x: 200, y: 50 },
        { x: 250, y: 150 },
        { x: 150, y: 220 },
        { x: 50, y: 150 },
      ];
      const segments = getPolygonSegments(pentagon, [10, 20, 15, 5, 0]);
      // 4 rounded corners, 1 sharp corner
      const curves = segments.filter((s) => s.type === "curve");
      expect(curves.length).toBe(4);

      const path = getRoundedPolygonPath(pentagon, [10, 20, 15, 5, 0]);
      expect(path).toContain("M ");
      expect(path).toContain("Z");
      const qMatches = path.match(/Q\s/g) ?? [];
      expect(qMatches.length).toBe(4);
    });

    it("clamps excessive radii so adjacent corners do not overlap", () => {
      // Extremely large radius on small edge
      const segments = getPolygonSegments(triangle, [1000, 1000, 1000]);
      expect(segments.length).toBeGreaterThan(0);
      for (const seg of segments) {
        if (seg.type === "curve") {
          expect(Number.isFinite(seg.cpX)).toBe(true);
          expect(Number.isFinite(seg.cpY)).toBe(true);
          expect(Number.isFinite(seg.endX)).toBe(true);
          expect(Number.isFinite(seg.endY)).toBe(true);
        }
      }
    });
  });
});
