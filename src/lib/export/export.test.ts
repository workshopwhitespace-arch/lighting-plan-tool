import { describe, expect, it, vi, beforeEach } from "vitest";
import { exportToPowerPoint } from "@/lib/export/pptx-export";
import { exportToPdf } from "@/lib/export/pdf-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import type { ExportOptions } from "@/lib/export/types";

// Mock IndexedDB getDrawing
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

import { getDrawing } from "@/lib/editor/idb";

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;
const ln18 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-batten-ln18")!;

describe("PowerPoint & PDF Export (Phase 4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const floor1: Floor = {
    id: "fl-ground",
    name: "Ground Floor Lobby",
    fixtures: [
      createFixtureFromCatalog(dl7, { x: 100, y: 150 }, "fx-1"),
      createFixtureFromCatalog(dl7, { x: 200, y: 150 }, "fx-2"),
      createFixtureFromCatalog(sp12, { x: 300, y: 150 }, "fx-3"),
    ],
  };

  const floor2: Floor = {
    id: "fl-level1",
    name: "Level 1 Open Office",
    fixtures: [
      createFixtureFromCatalog(ln18, { x: 400, y: 300 }, "fx-4"),
    ],
  };

  const multiFloorProject: Project = {
    id: "proj-export-test",
    name: "Grand Hotel & Conference Center",
    client: "Metropolitan Resorts Ltd",
    notes: "Phase 4 Export Test",
    createdAt: new Date().toISOString(),
    floors: [floor1, floor2],
  };

  const baseOptions: ExportOptions = {
    format: "pptx",
    selectedFloorIds: ["fl-ground", "fl-level1"],
    includeCover: true,
    includeDrawings: true,
    includeSchedules: true,
    includeCombinedSummary: true,
    paperSize: "A3",
    orientation: "landscape",
    titleBlock: {
      projectName: "Grand Hotel & Conference Center",
      client: "Metropolitan Resorts Ltd",
      preparedBy: "Acuity Lighting Design",
      date: "2026-10-29",
      revision: "Rev 2.0",
      notes: "Issued for Review",
    },
  };

  it("generates a downloadable editable PowerPoint (.pptx) presentation with multi-floor layout and schedules", async () => {
    // Both floors have no background attached; export should generate clean slides without error
    const progressUpdates: string[] = [];
    const options: ExportOptions = {
      ...baseOptions,
      onProgress: (stage) => progressUpdates.push(stage),
    };

    const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);

    expect(result.success).toBe(true);
    expect(result.filename).toMatch(/Metropolitan Resorts Ltd-LIGHTING DETAIL-.*\.pptx/);
    expect(result.blob).toBeInstanceOf(Blob);
    expect(result.blob!.size).toBeGreaterThan(1000);
    expect(progressUpdates.length).toBeGreaterThan(0);
  });

  it("generates a PDF document with A3/A4 landscape/portrait and 10-column tables", async () => {
    const progressUpdates: string[] = [];
    const options: ExportOptions = {
      ...baseOptions,
      format: "pdf",
      paperSize: "A3",
      orientation: "landscape",
      onProgress: (stage) => progressUpdates.push(stage),
    };

    const result = await exportToPdf(multiFloorProject, libraryMap, options);

    expect(result.success).toBe(true);
    expect(result.filename).toMatch(/Metropolitan Resorts Ltd-LIGHTING DETAIL-.*\.pdf/);
    expect(result.blob).toBeInstanceOf(Blob);
    expect(result.blob!.size).toBeGreaterThan(1000);
    expect(progressUpdates.length).toBeGreaterThan(0);
  });

  it("supports single-floor export filtering", async () => {
    const options: ExportOptions = {
      ...baseOptions,
      selectedFloorIds: ["fl-ground"],
      includeCombinedSummary: false,
    };

    const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
    expect(result.success).toBe(true);
    expect(result.blob).toBeInstanceOf(Blob);
  });

  it("throws clear error when source floor plan drawing is missing in storage", async () => {
    // Mock getDrawing returning null for a floor that has a background metadata record
    vi.mocked(getDrawing).mockResolvedValueOnce(null);

    const projectWithBackground: Project = {
      ...multiFloorProject,
      floors: [
        {
          ...floor1,
          background: {
            kind: "image",
            name: "ground_floor_plan.png",
            mime: "image/png",
            sizeBytes: 245000,
            width: 1920,
            height: 1080,
            importedAt: new Date().toISOString(),
          },
        },
      ],
    };

    const options: ExportOptions = {
      ...baseOptions,
      selectedFloorIds: ["fl-ground"],
    };

    await expect(exportToPowerPoint(projectWithBackground, libraryMap, options)).rejects.toThrow(
      /Source drawing file is missing for floor "Ground Floor Lobby"/,
    );
  });

  it("embeds raster background image when drawing is retrieved from storage", async () => {
    // Mock getDrawing returning an image blob
    const dummyPngBlob = new Blob(["dummy-png-bytes"], { type: "image/png" });
    vi.mocked(getDrawing).mockResolvedValue(dummyPngBlob);

    // Mock FileReader in jsdom
    const originalFileReader = global.FileReader;
    class MockFileReader {
      result = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      onloadend: (() => void) | null = null;
      readAsDataURL() {
        setTimeout(() => this.onloadend?.(), 0);
      }
    }
    // @ts-expect-error mock
    global.FileReader = MockFileReader;

    try {
      const projectWithBackground: Project = {
        ...multiFloorProject,
        floors: [
          {
            ...floor1,
            background: {
              kind: "image",
              name: "ground_floor_plan.png",
              mime: "image/png",
              sizeBytes: 245000,
              width: 1920,
              height: 1080,
              importedAt: new Date().toISOString(),
            },
          },
        ],
      };

      const result = await exportToPowerPoint(projectWithBackground, libraryMap, {
        ...baseOptions,
        selectedFloorIds: ["fl-ground"],
      });

      expect(result.success).toBe(true);
      expect(result.blob).toBeInstanceOf(Blob);
    } finally {
      global.FileReader = originalFileReader;
    }
  });
});
