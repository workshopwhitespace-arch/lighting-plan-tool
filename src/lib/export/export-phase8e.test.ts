import { describe, expect, it, vi } from "vitest";
import { processDrawingRaster, aspectFit } from "./drawing-render";
import type { Floor, FloorBackground } from "@/lib/projects";
import { exportToPdf } from "./pdf-export";
import { exportToPowerPoint } from "./pptx-export";

// Mock drawing raster loading for export tests
vi.mock("@/lib/export/drawing-render", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/drawing-render")>();
  return {
    ...actual,
    loadFloorDrawingRaster: vi.fn().mockImplementation(async (floor: Floor) => {
      return {
        dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        width: floor.background?.crop ? floor.background.crop.width : 1200,
        height: floor.background?.crop ? floor.background.crop.height : 800,
      };
    }),
  };
});

describe("Phase 8E — Export with Crop, B&W, and Area Markings", () => {
  it("aspectFit preserves aspect ratio when crop reduces dimensions", () => {
    const croppedSize = { width: 400, height: 300 };
    const container = { x: 0, y: 0, width: 800, height: 600 };
    const fit = aspectFit(croppedSize, container);

    expect(fit.width).toBe(800);
    expect(fit.height).toBe(600);
    expect(fit.scale).toBe(2);
  });

  it("processDrawingRaster falls back cleanly when no crop and color mode", async () => {
    const raw = {
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      width: 1200,
      height: 800,
    };
    const bg: FloorBackground = {
      storagePath: "drawings/f1.png",
      name: "f1.png",
      kind: "image",
      mime: "image/png",
      sizeBytes: 1024,
      importedAt: "2026-10-31T00:00:00Z",
      width: 1200,
      height: 800,
      displayMode: "color",
      grayscaleIntensity: 100,
    };

    const processed = await processDrawingRaster(raw, bg);
    expect(processed.dataUrl).toBe(raw.dataUrl);
    expect(processed.width).toBe(1200);
    expect(processed.height).toBe(800);
  });

  it("processDrawingRaster returns crop dimensions when crop is specified", async () => {
    const raw = {
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      width: 1200,
      height: 800,
    };
    const bg: FloorBackground = {
      storagePath: "drawings/f1.png",
      name: "f1.png",
      kind: "image",
      mime: "image/png",
      sizeBytes: 1024,
      importedAt: "2026-10-31T00:00:00Z",
      width: 1200,
      height: 800,
      crop: { x: 100, y: 150, width: 500, height: 350 },
      displayMode: "color",
      grayscaleIntensity: 100,
    };

    const processed = await processDrawingRaster(raw, bg);
    expect(processed.width).toBe(500);
    expect(processed.height).toBe(350);
  });

  it("exports PDF with crop, areas, and 20-palette fixture colors without crashing", async () => {
    const floor: Floor = {
      id: "fl_1",
      name: "Level 1",
      fixtures: [
        {
          id: "fx_1",
          typeId: "typ_1",
          model: "LED Downlight 15W",
          wattage: 15,
          finish: "Matte White",
          cct: "3000K",
          color: "#2563EB",
          colorMode: "auto",
          paletteIndex: 1,
          symbol: "downlight",
          x: 250,
          y: 200,
        },
      ],
      areas: [
        {
          id: "ar_1",
          type: "rectangle",
          name: "Reception Zone",
          color: "#2563EB",
          opacity: 0.18,
          x: 100,
          y: 100,
          width: 300,
          height: 200,
          fixtureIds: ["fx_1"],
        },
        {
          id: "ar_2",
          type: "polygon",
          name: "Boardroom",
          color: "#10B981",
          opacity: 0.2,
          x: 500,
          y: 100,
          width: 200,
          height: 200,
          points: [
            { x: 500, y: 100 },
            { x: 700, y: 100 },
            { x: 650, y: 300 },
            { x: 500, y: 300 },
          ],
        },
      ],
      background: {
        storagePath: "drawings/f1.png",
        name: "f1.png",
        kind: "image",
        mime: "image/png",
        sizeBytes: 1024,
        importedAt: "2026-10-31T00:00:00Z",
        width: 1200,
        height: 800,
        displayMode: "bw",
        grayscaleIntensity: 90,
        crop: { x: 50, y: 50, width: 800, height: 600 },
      },
    };

    const project = {
      id: "prj_1",
      name: "Office Tower Project",
      client: "Acme Corp",
      projectNumber: "AC-101",
      notes: "Architectural lighting plan",
      floors: [floor],
      activeFloorId: "fl_1",
      createdAt: "2026-10-31T00:00:00Z",
      updatedAt: "2026-10-31T00:00:00Z",
    };

    const libraryMap = new Map();

    const pdfResult = await exportToPdf(project, libraryMap, {
      format: "pdf",
      selectedFloorIds: ["fl_1"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      includeCombinedSummary: false,
      paperSize: "A4",
      orientation: "landscape",
      titleBlock: {
        projectName: "Office Tower Project",
        client: "Acme Corp",
        preparedBy: "Lighting Designer",
        date: "2026-10-31",
        revision: "Rev 1",
        notes: "Draft",
      },
    });

    expect(pdfResult.blob).toBeDefined();
    expect(pdfResult.blob?.size).toBeGreaterThan(100);
  });

  it("exports PPTX with crop, areas, and 20-palette fixture colors without crashing", async () => {
    const floor: Floor = {
      id: "fl_1",
      name: "Level 1",
      fixtures: [
        {
          id: "fx_1",
          typeId: "typ_1",
          model: "LED Downlight 15W",
          wattage: 15,
          finish: "Matte White",
          cct: "3000K",
          color: "#2563EB",
          colorMode: "auto",
          paletteIndex: 1,
          symbol: "downlight",
          x: 250,
          y: 200,
        },
      ],
      areas: [
        {
          id: "ar_1",
          type: "rectangle",
          name: "Reception Zone",
          color: "#2563EB",
          opacity: 0.18,
          x: 100,
          y: 100,
          width: 300,
          height: 200,
          fixtureIds: ["fx_1"],
        },
      ],
      background: {
        storagePath: "drawings/f1.png",
        name: "f1.png",
        kind: "image",
        mime: "image/png",
        sizeBytes: 1024,
        importedAt: "2026-10-31T00:00:00Z",
        width: 1200,
        height: 800,
        displayMode: "bw",
        grayscaleIntensity: 100,
        crop: { x: 50, y: 50, width: 800, height: 600 },
      },
    };

    const project = {
      id: "prj_1",
      name: "Office Tower Project",
      client: "Acme Corp",
      projectNumber: "AC-101",
      notes: "Architectural lighting plan",
      floors: [floor],
      activeFloorId: "fl_1",
      createdAt: "2026-10-31T00:00:00Z",
      updatedAt: "2026-10-31T00:00:00Z",
    };

    const libraryMap = new Map();

    const pptxResult = await exportToPowerPoint(project, libraryMap, {
      format: "pptx",
      selectedFloorIds: ["fl_1"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      includeCombinedSummary: false,
      paperSize: "A4",
      orientation: "landscape",
      titleBlock: {
        projectName: "Office Tower Project",
        client: "Acme Corp",
        preparedBy: "Lighting Designer",
        date: "2026-10-31",
        revision: "Rev 1",
        notes: "Draft",
      },
    });

    expect(pptxResult.blob).toBeDefined();
    expect(pptxResult.blob?.size).toBeGreaterThan(100);
  });
});
