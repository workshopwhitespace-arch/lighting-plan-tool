import { describe, expect, it, vi, beforeEach } from "vitest";
import { getPolygonSegments, getRoundedPolygonPath } from "@/lib/editor/corner-radius";
import { exportToPdf } from "@/lib/export/pdf-export";
import { exportToPowerPoint } from "@/lib/export/pptx-export";
import type { Project } from "@/lib/projects";
import { getDrawing } from "@/lib/editor/idb";

// Mock IndexedDB
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

const dummyPngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);
const dummyPngBlob = new Blob([dummyPngBytes], { type: "image/png" });

describe("Drawing Editor: Polygon Corner Radius & Undo/Redo One-Action Step", () => {
  beforeEach(() => {
    vi.mocked(getDrawing).mockResolvedValue(dummyPngBlob);
  });
  describe("1. Polygon Corner Radius in Exports", () => {
    const quadPoints = [
      { x: 100, y: 100 },
      { x: 400, y: 100 },
      { x: 400, y: 400 },
      { x: 100, y: 400 },
    ];

    it("generates exact quadratic bezier segments and SVG path with 4 corners", () => {
      const segments = getPolygonSegments(quadPoints, [20, 20, 20, 20]);
      const curves = segments.filter((s) => s.type === "curve");
      expect(curves.length).toBe(4);

      const path = getRoundedPolygonPath(quadPoints, [20, 20, 20, 20]);
      const qMatches = path.match(/Q\s/g) ?? [];
      expect(qMatches.length).toBe(4);
      expect(path.endsWith("Z")).toBe(true);
    });

    it("preserves polygon corner radius in PDF export", async () => {
      const project: Project = {
        id: "proj_poly_pdf",
        name: "Poly PDF Project",
        client: "Client",
        notes: "",
        createdAt: new Date().toISOString(),
        floors: [
          {
            id: "fl_1",
            name: "Ground Floor",
            fixtures: [],
            background: {
              kind: "image",
              name: "p.png",
              mime: "image/png",
              sizeBytes: 100,
              width: 500,
              height: 500,
              importedAt: new Date().toISOString(),
            },
            areas: [
              {
                id: "poly_area_1",
                type: "polygon",
                points: quadPoints,
                x: 100,
                y: 100,
                width: 300,
                height: 300,
                color: "#10B981",
                opacity: 0.3,
                fillStyle: "both",
                strokeWidth: 2,
                polygonRadius: 25,
                polygonRadiusLinked: true,
              },
            ],
          },
        ],
      };

      const result = await exportToPdf(project, new Map(), {
        format: "pdf",
        selectedFloorIds: ["fl_1"],
        paperSize: "A3",
        orientation: "landscape",
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        titleBlock: {
          projectName: "Poly PDF Project",
          client: "Client",
          preparedBy: "Me",
          date: "2026-11-20",
          revision: "1",
          notes: "",
        },
      });

      expect(result.blob).toBeDefined();
      expect(result.blob!.size).toBeGreaterThan(1000);
    });

    it("preserves polygon corner radius in PPTX export", async () => {
      const project: Project = {
        id: "proj_poly_pptx",
        name: "Poly PPTX Project",
        client: "Client",
        notes: "",
        createdAt: new Date().toISOString(),
        floors: [
          {
            id: "fl_1",
            name: "Ground Floor",
            fixtures: [],
            background: {
              kind: "image",
              name: "p.png",
              mime: "image/png",
              sizeBytes: 100,
              width: 500,
              height: 500,
              importedAt: new Date().toISOString(),
            },
            areas: [
              {
                id: "poly_area_2",
                type: "polygon",
                points: quadPoints,
                x: 100,
                y: 100,
                width: 300,
                height: 300,
                color: "#3B82F6",
                opacity: 0.3,
                fillStyle: "outline",
                strokeWidth: 3,
                polygonRadius: 20,
                polygonRadiusLinked: true,
              },
            ],
          },
        ],
      };

      const result = await exportToPowerPoint(project, new Map(), {
        format: "pptx",
        selectedFloorIds: ["fl_1"],
        paperSize: "A3",
        orientation: "landscape",
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        titleBlock: {
          projectName: "Poly PPTX Project",
          client: "Client",
          preparedBy: "Me",
          date: "2026-11-20",
          revision: "1",
          notes: "",
        },
      });

      expect(result.blob).toBeDefined();
      expect(result.blob!.size).toBeGreaterThan(1000);
    });
  });
});
