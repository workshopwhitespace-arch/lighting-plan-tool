import { describe, it, expect, vi } from "vitest";
import { exportToPdf } from "@/lib/export/pdf-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import { saveFixtureImage, resetFixtureImageStoreForTesting } from "@/lib/fixtures/fixture-images";
import { saveDrawing } from "@/lib/editor/idb";
import { createCanvas, Image as NapiImage } from "@napi-rs/canvas";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

// Polyfill minimal browser DOM Canvas and Image environment for Node.js / Vitest
if (typeof globalThis.document === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).Image = NapiImage;
  if (!Object.getOwnPropertyDescriptor(NapiImage.prototype, "naturalWidth")) {
    Object.defineProperty(NapiImage.prototype, "naturalWidth", {
      get() {
        return this.width;
      },
    });
    Object.defineProperty(NapiImage.prototype, "naturalHeight", {
      get() {
        return this.height;
      },
    });
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).document = {
    createElement: (tag: string) => {
      if (tag === "canvas") {
        return createCanvas(100, 100);
      }
      return {};
    },
  };
}

// Mock IndexedDB with in-memory map
const inMemoryDrawings = new Map<string, Blob>();
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(async (id: string) => inMemoryDrawings.get(id) || null),
  saveDrawing: vi.fn(async (id: string, blob: Blob) => {
    inMemoryDrawings.set(id, blob);
  }),
  deleteDrawing: vi.fn(async (id: string) => {
    inMemoryDrawings.delete(id);
  }),
}));

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;

/**
 * Creates a synthetic architectural floor plan raster image with rooms and walls
 */
function createSyntheticFloorPlanCanvas(width: number, height: number): Buffer {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // White architectural background
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);

  // Exterior & interior walls
  ctx.strokeStyle = "#1A1A1A";
  ctx.lineWidth = 6;
  ctx.strokeRect(50, 50, width - 100, height - 100);

  // Interior dividing walls
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(width / 2, 50);
  ctx.lineTo(width / 2, height - 50);
  ctx.moveTo(50, height / 2);
  ctx.lineTo(width - 50, height / 2);
  ctx.stroke();

  // Room labels
  ctx.fillStyle = "#555555";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText("LOBBY & RECEPTION", 80, 100);
  ctx.fillText("CONFERENCE ROOM A", width / 2 + 30, 100);
  ctx.fillText("EXECUTIVE OFFICE", 80, height / 2 + 50);
  ctx.fillText("OPEN WORKSPACE", width / 2 + 30, height / 2 + 50);

  return canvas.toBuffer("image/png");
}

/**
 * Creates a synthetic product image (opaque fixture photo)
 */
function createSyntheticProductPhoto(width: number, height: number): Buffer {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");

  // Product studio background
  ctx.fillStyle = "#F8F8F8";
  ctx.fillRect(0, 0, width, height);

  // Fixture body
  ctx.fillStyle = "#222222";
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, width * 0.35, 0, Math.PI * 2);
  ctx.fill();

  // Inner reflector
  ctx.fillStyle = "#E5E5E5";
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, width * 0.22, 0, Math.PI * 2);
  ctx.fill();

  // LED emitter
  ctx.fillStyle = "#F59E0B";
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, width * 0.08, 0, Math.PI * 2);
  ctx.fill();

  return canvas.toBuffer("image/png");
}

describe("PDF Export Compression Benchmarking", () => {
  it("benchmarks file sizes across Small, Balanced, and High Quality tiers", async () => {
    resetFixtureImageStoreForTesting();
    inMemoryDrawings.clear();

    // 1. Generate realistic architectural floor plan drawing (2400x1600 px)
    const floorPlanBuffer = createSyntheticFloorPlanCanvas(2400, 1600);
    const floorPlanBlob = new Blob([new Uint8Array(floorPlanBuffer)], { type: "image/png" });
    await saveDrawing("floor-1", floorPlanBlob);
    await saveDrawing("floor-2", floorPlanBlob);

    // 2. Generate fixture product images (600x600 px photos)
    const productPhoto1 = createSyntheticProductPhoto(600, 600);
    const productPhoto2 = createSyntheticProductPhoto(600, 600);
    await saveFixtureImage("dev-downlight-dl7", new Blob([new Uint8Array(productPhoto1)], { type: "image/png" }));
    await saveFixtureImage("dev-spotlight-sp12", new Blob([new Uint8Array(productPhoto2)], { type: "image/png" }));

    // 3. Construct 2-floor project with drawings, fixtures, areas, and lines
    const floors: Floor[] = [
      {
        id: "floor-1",
        name: "Ground Floor",
        fixtures: [
          createFixtureFromCatalog(dl7, { x: 120, y: 150 }, "f1-1"),
          createFixtureFromCatalog(dl7, { x: 220, y: 150 }, "f1-2"),
          createFixtureFromCatalog(dl7, { x: 320, y: 150 }, "f1-3"),
          createFixtureFromCatalog(sp12, { x: 120, y: 250 }, "f1-4"),
          createFixtureFromCatalog(sp12, { x: 220, y: 250 }, "f1-5"),
        ],
        background: {
          name: "ground-floor-plan.png",
          mime: "image/png",
          sizeBytes: floorPlanBuffer.length,
          importedAt: new Date().toISOString(),
          width: 2400,
          height: 1600,
          kind: "image",
          displayMode: "color",
        },
        backgroundOpacity: 1.0,
        areas: [
          {
            id: "area-1",
            type: "rectangle",
            name: "Reception",
            color: "#3B82F6",
            x: 50,
            y: 50,
            width: 350,
            height: 300,
            opacity: 0.2,
          },
        ],
      },
      {
        id: "floor-2",
        name: "First Floor Executive",
        fixtures: [
          createFixtureFromCatalog(dl7, { x: 140, y: 180 }, "f2-1"),
          createFixtureFromCatalog(sp12, { x: 260, y: 180 }, "f2-2"),
          createFixtureFromCatalog(sp12, { x: 380, y: 180 }, "f2-3"),
        ],
        background: {
          name: "first-floor-plan.png",
          mime: "image/png",
          sizeBytes: floorPlanBuffer.length,
          importedAt: new Date().toISOString(),
          width: 2400,
          height: 1600,
          kind: "image",
          displayMode: "color",
        },
        backgroundOpacity: 0.8,
      },
    ];

    const project: Project = {
      id: "proj-compression-bench",
      name: "Villa Azure Lighting Design",
      client: "Azure Developments",
      notes: "High efficiency LED fixtures throughout",
      floors,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const titleBlock = {
      projectName: project.name,
      client: project.client || "",
      preparedBy: "Lighting Designer",
      date: "2026-11-04",
      revision: "Rev 1.0",
      notes: "",
    };

    // 4. Test Export across all 3 quality tiers
    const smallResult = await exportToPdf(project, libraryMap, {
      format: "pdf",
      selectedFloorIds: ["floor-1", "floor-2"],
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: true,
      includeCct: true,
      paperSize: "A3",
      orientation: "landscape",
      quality: "small",
      titleBlock,
    });

    const balancedResult = await exportToPdf(project, libraryMap, {
      format: "pdf",
      selectedFloorIds: ["floor-1", "floor-2"],
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: true,
      includeCct: true,
      paperSize: "A3",
      orientation: "landscape",
      quality: "balanced",
      titleBlock,
    });

    const highResult = await exportToPdf(project, libraryMap, {
      format: "pdf",
      selectedFloorIds: ["floor-1", "floor-2"],
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: true,
      includeCct: true,
      paperSize: "A3",
      orientation: "landscape",
      quality: "high",
      titleBlock,
    });

    // Baseline (Unoptimized Legacy): Raw PNG embedding with compress: false
    const { jsPDF } = await import("jspdf");
    const baselineDoc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3", compress: false });
    // Cover
    baselineDoc.text("VILLA AZURE LIGHTING DESIGN", 100, 100);
    // Floor 1 raw PNG embedding
    baselineDoc.addPage("a3", "landscape");
    baselineDoc.addImage(`data:image/png;base64,${floorPlanBuffer.toString("base64")}`, "PNG", 15, 28, 300, 200);
    // Floor 2 raw PNG embedding
    baselineDoc.addPage("a3", "landscape");
    baselineDoc.addImage(`data:image/png;base64,${floorPlanBuffer.toString("base64")}`, "PNG", 15, 28, 300, 200);
    // Schedule with raw PNG thumbnails
    baselineDoc.addPage("a3", "landscape");
    baselineDoc.text("LIGHTING FIXTURE DETAIL", 15, 16);
    baselineDoc.addImage(`data:image/png;base64,${productPhoto1.toString("base64")}`, "PNG", 30, 40, 20, 20);
    baselineDoc.addImage(`data:image/png;base64,${productPhoto2.toString("base64")}`, "PNG", 30, 70, 20, 20);
    const baselineBytes = (baselineDoc.output("blob") as Blob).size;
    const baselineKb = (baselineBytes / 1024).toFixed(1);

    const smallBytes = smallResult.blob!.size;
    const balancedBytes = balancedResult.blob!.size;
    const highBytes = highResult.blob!.size;

    const smallKb = (smallBytes / 1024).toFixed(1);
    const balancedKb = (balancedBytes / 1024).toFixed(1);
    const highKb = (highBytes / 1024).toFixed(1);

    console.log(`\n======================================================`);
    console.log(`[PDF COMPRESSION BENCHMARK RESULTS]`);
    console.log(`Project: 2 Floors, 8 Fixtures, Cover + 2 Drawing Layouts + Schedule`);
    console.log(`Unoptimized Baseline    : ${baselineKb} KB (${baselineBytes} bytes)`);
    console.log(`Small File (Email/Chat) : ${smallKb} KB (${smallBytes} bytes) [${((1 - smallBytes / baselineBytes) * 100).toFixed(1)}% reduction]`);
    console.log(`Balanced (Recommended)  : ${balancedKb} KB (${balancedBytes} bytes) [${((1 - balancedBytes / baselineBytes) * 100).toFixed(1)}% reduction]`);
    console.log(`High Quality (Print)    : ${highKb} KB (${highBytes} bytes) [${((1 - highBytes / baselineBytes) * 100).toFixed(1)}% reduction]`);
    console.log(`======================================================\n`);

    // Verify file size hierarchy
    expect(smallBytes).toBeLessThanOrEqual(balancedBytes);
    expect(balancedBytes).toBeLessThanOrEqual(highBytes);

    // Verify all 3 tiers generate valid, parseable PDFs
    for (const [, res] of [
      ["small", smallResult],
      ["balanced", balancedResult],
      ["high", highResult],
    ] as const) {
      expect(res.success).toBe(true);
      const arr = new Uint8Array(await res.blob!.arrayBuffer());
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pdf = await (pdfjs as any).getDocument({ data: arr }).promise;

      // 1 Cover + 2 Drawings + 1 Schedule = 4 pages
      expect(pdf.numPages).toBe(4);

      // Verify Cover Page contains vector text (accounting for Kripton letter tracking)
      const page1 = await pdf.getPage(1);
      const text1 = await page1.getTextContent();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rawText1 = text1.items.map((i: any) => i.str).join("").replace(/\s+/g, "");
      expect(rawText1).toContain("VILLAAZURELIGHTINGDESIGN");
      expect(rawText1).toContain("LIGHTINGDETAIL");

      // Verify Schedule Page contains table text
      const page4 = await pdf.getPage(4);
      const text4 = await page4.getTextContent();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const strings4 = text4.items.map((i: any) => i.str).join(" ");
      expect(strings4).toContain("LIGHTING FIXTURE DETAIL");
      expect(strings4).toContain("Model");
      expect(strings4).toContain("Wattage");
    }
  });
});
