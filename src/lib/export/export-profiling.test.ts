import { describe, it, expect, vi } from "vitest";
import { exportToPdf } from "@/lib/export/pdf-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import type { ExportOptions } from "@/lib/export/types";
import { saveFixtureImage, resetFixtureImageStoreForTesting } from "@/lib/fixtures/fixture-images";

// Mock IndexedDB
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;

describe("PDF Export Performance Profiling", () => {
  it("profiles multi-floor project with many fixtures and measures breakdown", async () => {
    resetFixtureImageStoreForTesting();

    // Create a 1x1 png image for fixtures
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    await saveFixtureImage("dev-downlight-dl7", new Blob([pngBytes], { type: "image/png" }));
    await saveFixtureImage("dev-spotlight-sp12", new Blob([pngBytes], { type: "image/png" }));

    // Generate 5 floors each with 60 fixtures = 300 fixtures, plus drawing backgrounds
    const floors: Floor[] = [];
    for (let i = 1; i <= 5; i++) {
      const fixtures = [];
      for (let j = 0; j < 30; j++) {
        fixtures.push(createFixtureFromCatalog(dl7, { x: 50 + j * 20, y: 100 }, `f-${i}-${j}-1`));
        fixtures.push(createFixtureFromCatalog(sp12, { x: 50 + j * 20, y: 200 }, `f-${i}-${j}-2`));
      }
      floors.push({
        id: `floor-${i}`,
        name: `Floor Level ${i}`,
        fixtures,
        background: {
          name: `drawing-${i}.png`,
          mime: "image/png",
          sizeBytes: 1024,
          importedAt: new Date().toISOString(),
          width: 1600,
          height: 1200,
          kind: "image",
          displayMode: i % 2 === 0 ? "bw" : "color",
          crop: i % 3 === 0 ? { x: 50, y: 50, width: 1400, height: 1000 } : undefined,
        },
        areas: [
          { id: `a-${i}-1`, type: "rectangle", name: "Zone A", color: "#F59E0B", opacity: 0.2, x: 40, y: 80, width: 600, height: 100 },
          { id: `a-${i}-2`, type: "rectangle", name: "Zone B", color: "#3B82F6", opacity: 0.3, x: 40, y: 180, width: 600, height: 100 },
        ],
      });
    }

    // Mock loadFloorDrawing in idb/drawing-loader
    const { getDrawing } = await import("@/lib/editor/idb");
    const blob = new Blob([pngBytes], { type: "image/png" });
    vi.mocked(getDrawing).mockResolvedValue(blob);

    const project: Project = {
      id: "proj-profile-test",
      name: "Commercial Tower Lighting Plan",
      client: "Skyline Developments",
      createdAt: new Date().toISOString(),
      notes: "Performance benchmark test",
      floors,
    };

    const options: ExportOptions = {
      format: "pdf",
      selectedFloorIds: floors.map((f) => f.id),
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      paperSize: "A3",
      orientation: "landscape",
      titleBlock: {
        projectName: project.name,
        client: project.client || "",
        preparedBy: "Lighting Engineering Studio",
        date: "2026-11-02",
        revision: "Rev 1.0",
        notes: "",
      },
    };

    const t0 = performance.now();
    const result = await exportToPdf(project, libraryMap, options);
    const totalTime = performance.now() - t0;

    console.log(`[PROFILE] Multi-floor (5 floors, 300 fixtures) PDF Export: ${totalTime.toFixed(1)} ms`);

    expect(result.success).toBe(true);
    expect(result.blob).toBeInstanceOf(Blob);
    expect(result.blob!.size).toBeGreaterThan(1000);
  });
});
