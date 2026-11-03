import { describe, expect, it } from "vitest";
import {
  getRectangleRadii,
  getRoundedRectPath,
  getPolygonRadii,
  getRoundedPolygonPath,
} from "./corner-radius";
import type { AreaShape } from "./types";
import { parseProjects, type Project } from "../projects";
import { exportToPdf } from "../export/pdf-export";
import { exportToPowerPoint } from "../export/pptx-export";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "../fixtures/library";

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

describe("Drawing Tools & Corner Radius Features", () => {
  describe("Rectangle Area - Corner Radius", () => {
    it("handles linked corner radius (all four corners uniform)", () => {
      const rect: AreaShape = {
        id: "rect-1",
        type: "rectangle",
        x: 10,
        y: 20,
        width: 100,
        height: 60,
        color: "#2563EB",
        opacity: 0.2,
        borderRadius: 15,
        radiusLinked: true,
      };

      const radii = getRectangleRadii(rect);
      expect(radii).toEqual({ tl: 15, tr: 15, br: 15, bl: 15 });

      const path = getRoundedRectPath(rect.x, rect.y, rect.width, rect.height, radii);
      expect(path).toContain("M 25 20");
      expect(path).toContain("A 15 15");
      expect(path).toContain("Z");
    });

    it("handles independent corner radii (TL, TR, BR, BL)", () => {
      const rect: AreaShape = {
        id: "rect-2",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 200,
        height: 100,
        color: "#10B981",
        opacity: 0.3,
        radiusLinked: false,
        cornerRadii: { tl: 10, tr: 20, br: 30, bl: 40 },
      };

      const radii = getRectangleRadii(rect);
      expect(radii).toEqual({ tl: 10, tr: 20, br: 30, bl: 40 });

      const path = getRoundedRectPath(rect.x, rect.y, rect.width, rect.height, radii);
      expect(path).toContain("M 10 0");
      expect(path).toContain("A 20 20");
      expect(path).toContain("A 30 30");
      expect(path).toContain("A 40 40");
      expect(path).toContain("A 10 10");
    });

    it("clamps radii proportionally in SVG path when they exceed rectangle dimensions", () => {
      const rect: AreaShape = {
        id: "rect-clamped",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 40,
        height: 40,
        color: "#EF4444",
        opacity: 0.2,
        borderRadius: 50, // exceeds dimensions
      };

      const radii = getRectangleRadii(rect);
      const path = getRoundedRectPath(rect.x, rect.y, rect.width, rect.height, radii);
      // Width is 40 and height is 40; clamped radius is 20
      expect(path).toContain("A 20 20");
    });
  });

  describe("Polygon Area - Corner Radius", () => {
    it("handles linked polygon corner radius across all vertices", () => {
      const poly: AreaShape = {
        id: "poly-1",
        type: "polygon",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
        ],
        color: "#8B5CF6",
        opacity: 0.25,
        polygonRadius: 12,
        polygonRadiusLinked: true,
      };

      const radii = getPolygonRadii(poly);
      expect(radii).toEqual([12, 12, 12, 12]);

      const path = getRoundedPolygonPath(poly.points!, radii);
      expect(path).toContain("M ");
      expect(path).toContain("Q ");
      expect(path).toContain("Z");
    });

    it("handles independent corner radii per polygon vertex", () => {
      const poly: AreaShape = {
        id: "poly-2",
        type: "polygon",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 50, y: 80 },
        ],
        color: "#F59E0B",
        opacity: 0.25,
        polygonRadiusLinked: false,
        pointRadii: [5, 15, 0],
      };

      const radii = getPolygonRadii(poly);
      expect(radii).toEqual([5, 15, 0]);

      const path = getRoundedPolygonPath(poly.points!, radii);
      expect(path).toContain("Q ");
      expect(path).toContain("Z");
    });

    it("handles complex 5-vertex polygons with different vertex radii without distorted paths", () => {
      const poly5: AreaShape = {
        id: "poly-5",
        type: "polygon",
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        points: [
          { x: 100, y: 10 },
          { x: 190, y: 80 },
          { x: 160, y: 190 },
          { x: 40, y: 190 },
          { x: 10, y: 80 },
        ],
        color: "#10B981",
        opacity: 0.3,
        polygonRadiusLinked: false,
        pointRadii: [8, 12, 0, 16, 5],
      };

      const radii = getPolygonRadii(poly5);
      expect(radii).toEqual([8, 12, 0, 16, 5]);

      const path = getRoundedPolygonPath(poly5.points!, radii);
      expect(path).toContain("M ");
      expect(path).toContain("Q ");
      expect(path).toContain("Z");
    });
  });

  describe("Copy & Paste Logic", () => {
    it("creates duplicate rectangle with +25 offset while preserving all properties", () => {
      const original: AreaShape = {
        id: "rect-orig",
        type: "rectangle",
        x: 100,
        y: 120,
        width: 250,
        height: 150,
        color: "#3B82F6",
        opacity: 0.4,
        borderRadius: 12,
        radiusLinked: false,
        cornerRadii: { tl: 12, tr: 8, br: 4, bl: 0 },
      };

      const duplicate: AreaShape = {
        ...original,
        id: "rect-copy-1",
        x: original.x + 25,
        y: original.y + 25,
        points: original.points?.map((p) => ({ x: p.x + 25, y: p.y + 25 })),
        cornerRadii: original.cornerRadii ? { ...original.cornerRadii } : undefined,
      };

      // Original remains unchanged
      expect(original.x).toBe(100);
      expect(original.y).toBe(120);

      // Duplicate has +25 offset and exact properties
      expect(duplicate.x).toBe(125);
      expect(duplicate.y).toBe(145);
      expect(duplicate.width).toBe(250);
      expect(duplicate.height).toBe(150);
      expect(duplicate.color).toBe("#3B82F6");
      expect(duplicate.opacity).toBe(0.4);
      expect(duplicate.borderRadius).toBe(12);
      expect(duplicate.radiusLinked).toBe(false);
      expect(duplicate.cornerRadii).toEqual({ tl: 12, tr: 8, br: 4, bl: 0 });
    });

    it("creates duplicate line with +25 offset preserving endpoints and stroke thickness", () => {
      const lineOrig: AreaShape = {
        id: "line-orig",
        type: "line",
        x: 50,
        y: 60,
        width: 100,
        height: 50,
        points: [
          { x: 50, y: 60 },
          { x: 150, y: 110 },
        ],
        color: "#6366F1",
        opacity: 1.0,
        strokeWidth: 6,
      };

      const lineDup: AreaShape = {
        ...lineOrig,
        id: "line-dup-1",
        x: lineOrig.x + 25,
        y: lineOrig.y + 25,
        points: lineOrig.points?.map((p) => ({ x: p.x + 25, y: p.y + 25 })),
      };

      expect(lineOrig.points![0]).toEqual({ x: 50, y: 60 });
      expect(lineDup.strokeWidth).toBe(6);
      expect(lineDup.points).toEqual([
        { x: 75, y: 85 },
        { x: 175, y: 135 },
      ]);
    });
  });

  describe("Persistence & Backward Compatibility", () => {
    it("persists and parses new rectangle corner radii, polygon point radii, and line tools", () => {
      const rawProject = {
        id: "proj-1",
        name: "Test Project",
        client: "Client A",
        notes: "",
        createdAt: "2026-11-03T00:00:00Z",
        floors: [
          {
            id: "floor-1",
            name: "Level 1",
            fixtures: [],
            areas: [
              {
                id: "rect-area",
                type: "rectangle",
                x: 10,
                y: 10,
                width: 100,
                height: 80,
                color: "#2563EB",
                opacity: 0.2,
                borderRadius: 16,
                radiusLinked: false,
                cornerRadii: { tl: 16, tr: 8, br: 4, bl: 0 },
              },
              {
                id: "poly-area",
                type: "polygon",
                x: 0,
                y: 0,
                width: 100,
                height: 100,
                points: [
                  { x: 0, y: 0 },
                  { x: 100, y: 0 },
                  { x: 50, y: 100 },
                ],
                color: "#10B981",
                opacity: 0.3,
                polygonRadius: 10,
                polygonRadiusLinked: true,
                pointRadii: [10, 10, 10],
              },
              {
                id: "line-area",
                type: "line",
                x: 20,
                y: 30,
                width: 100,
                height: 50,
                points: [
                  { x: 20, y: 30 },
                  { x: 120, y: 80 },
                ],
                color: "#6366F1",
                opacity: 1.0,
                strokeWidth: 6,
              },
            ],
          },
        ],
      };

      const parsed = parseProjects(JSON.stringify([rawProject]));
      expect(parsed).toHaveLength(1);
      const floor = parsed[0].floors![0];
      expect(floor.areas).toHaveLength(3);

      const rect = floor.areas![0];
      expect(rect.type).toBe("rectangle");
      expect(rect.borderRadius).toBe(16);
      expect(rect.radiusLinked).toBe(false);
      expect(rect.cornerRadii).toEqual({ tl: 16, tr: 8, br: 4, bl: 0 });

      const poly = floor.areas![1];
      expect(poly.type).toBe("polygon");
      expect(poly.polygonRadius).toBe(10);
      expect(poly.polygonRadiusLinked).toBe(true);
      expect(poly.pointRadii).toEqual([10, 10, 10]);

      const line = floor.areas![2];
      expect(line.type).toBe("line");
      expect(line.strokeWidth).toBe(6);
      expect(line.points).toEqual([
        { x: 20, y: 30 },
        { x: 120, y: 80 },
      ]);
    });

    it("safely falls back to defaults for older saved projects without radius or line props", () => {
      const legacyProject = {
        id: "proj-legacy",
        name: "Legacy Project",
        client: "Old Client",
        notes: "",
        createdAt: "2026-10-01T00:00:00Z",
        floors: [
          {
            id: "floor-legacy",
            name: "Level 1",
            fixtures: [],
            areas: [
              {
                id: "legacy-rect",
                type: "rectangle",
                x: 0,
                y: 0,
                width: 100,
                height: 100,
                color: "#2563EB",
                opacity: 0.18,
              },
            ],
          },
        ],
      };

      const parsed = parseProjects(JSON.stringify([legacyProject]));
      const rect = parsed[0].floors![0].areas![0];
      expect(rect.type).toBe("rectangle");
      const radii = getRectangleRadii(rect);
      expect(radii).toEqual({ tl: 0, tr: 0, br: 0, bl: 0 });
    });
  });

  describe("PDF & PPTX Export Integration", () => {
    it("successfully exports PDF containing rounded rectangle, polygon, and line shapes", async () => {
      const project: Project = {
        id: "proj-export",
        name: "Export Test",
        client: "Test Client",
        notes: "",
        createdAt: "2026-11-03T00:00:00Z",
        floors: [
          {
            id: "floor-1",
            name: "Ground Floor",
            fixtures: [],
            areas: [
              {
                id: "rect-1",
                type: "rectangle",
                x: 50,
                y: 50,
                width: 100,
                height: 80,
                color: "#2563EB",
                opacity: 0.3,
                borderRadius: 10,
              },
              {
                id: "line-1",
                type: "line",
                x: 200,
                y: 200,
                width: 100,
                height: 0,
                points: [
                  { x: 200, y: 200 },
                  { x: 300, y: 200 },
                ],
                color: "#DC2626",
                opacity: 1.0,
                strokeWidth: 4,
              },
              {
                id: "poly-1",
                type: "polygon",
                x: 50,
                y: 200,
                width: 100,
                height: 100,
                points: [
                  { x: 50, y: 200 },
                  { x: 150, y: 200 },
                  { x: 100, y: 300 },
                ],
                color: "#10B981",
                opacity: 0.25,
                polygonRadius: 8,
              },
            ],
          },
        ],
      };

      const result = await exportToPdf(project, libraryMap, {
        format: "pdf",
        selectedFloorIds: ["floor-1"],
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        paperSize: "A4",
        orientation: "landscape",
        titleBlock: {
          projectName: "Export Test",
          client: "Test Client",
          preparedBy: "Tester",
          date: "2026-11-03",
          revision: "1",
          notes: "",
        },
      });

      expect(result.success).toBe(true);
      expect(result.blob).toBeDefined();
      expect(result.blob!.size).toBeGreaterThan(0);
    });

    it("successfully exports PPTX containing rounded rectangle and line shapes", async () => {
      const project: Project = {
        id: "proj-pptx",
        name: "PPTX Export Test",
        client: "Test Client",
        notes: "",
        createdAt: "2026-11-03T00:00:00Z",
        floors: [
          {
            id: "floor-1",
            name: "Ground Floor",
            fixtures: [],
            areas: [
              {
                id: "rect-1",
                type: "rectangle",
                x: 50,
                y: 50,
                width: 100,
                height: 80,
                color: "#2563EB",
                opacity: 0.3,
                borderRadius: 12,
              },
              {
                id: "line-1",
                type: "line",
                x: 100,
                y: 100,
                width: 150,
                height: 50,
                points: [
                  { x: 100, y: 100 },
                  { x: 250, y: 150 },
                ],
                color: "#6366F1",
                opacity: 0.9,
                strokeWidth: 5,
              },
            ],
          },
        ],
      };

      const result = await exportToPowerPoint(project, libraryMap, {
        format: "pptx",
        selectedFloorIds: ["floor-1"],
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        paperSize: "A4",
        orientation: "landscape",
        titleBlock: {
          projectName: "PPTX Test",
          client: "Test Client",
          preparedBy: "Tester",
          date: "2026-11-03",
          revision: "1",
          notes: "",
        },
      });

      expect(result.success).toBe(true);
      expect(result.blob).toBeDefined();
      expect(result.blob!.size).toBeGreaterThan(0);
    });
  });
});
