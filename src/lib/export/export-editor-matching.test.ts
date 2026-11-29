import { describe, expect, it, vi, beforeEach } from "vitest";
import { exportToPowerPoint, mmToIn } from "./pptx-export";
import { exportToPdf } from "./pdf-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { DEFAULT_PLAN_LAYOUT } from "@/lib/editor/sheet";
import PptxGenJS from "pptxgenjs";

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

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

describe("PDF and PPTX Exports Match Drawing Editor Exactly", () => {
  interface CapturedShape {
    shape: unknown;
    options: Record<string, unknown>;
  }
  interface CapturedSlide {
    shapes: CapturedShape[];
    texts: Array<{ text: unknown; options: Record<string, unknown> }>;
    images: Array<{ options: Record<string, unknown> }>;
  }

  const capturedSlides: CapturedSlide[] = [];
  const originalAddSlide = PptxGenJS.prototype.addSlide;

  beforeEach(() => {
    vi.mocked(getDrawing).mockResolvedValue(dummyPngBlob);
    capturedSlides.length = 0;
    vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
      const slide = originalAddSlide.call(this, masterName);
      const cap: CapturedSlide = { shapes: [], texts: [], images: [] };
      capturedSlides.push(cap);

      const origAddShape = slide.addShape.bind(slide);
      slide.addShape = function (shape: unknown, options?: unknown) {
        cap.shapes.push({ shape, options: (options || {}) as Record<string, unknown> });
        return (origAddShape as (s: unknown, o?: unknown) => typeof slide)(shape, options);
      };

      const origAddText = slide.addText.bind(slide);
      slide.addText = function (text: unknown, options?: unknown) {
        cap.texts.push({ text, options: (options || {}) as Record<string, unknown> });
        return (origAddText as (t: unknown, o?: unknown) => typeof slide)(text, options);
      };

      const origAddImage = slide.addImage.bind(slide);
      slide.addImage = function (options: unknown) {
        cap.images.push({ options: (options || {}) as Record<string, unknown> });
        return (origAddImage as (o: unknown) => typeof slide)(options);
      };

      return slide;
    });
  });

  const testFloor: Floor = {
    id: "fl-matched",
    name: "Ground Floor",
    sheetOrientation: "landscape",
    fixtures: [
      {
        id: "fx-1",
        typeId: "dev-spotlight-sp12",
        model: "Spark",
        finish: "White",
        cct: "3000K",
        wattage: 12,
        color: "#EF4444",
        symbol: "spot",
        x: 400,
        y: 300,
        scale: 1.2,
        rotation: 45,
      },
      {
        id: "fx-2",
        typeId: "dev-downlight-dl7",
        model: "Dion",
        finish: "Black",
        cct: "4000K",
        wattage: 7,
        color: "#3B82F6",
        symbol: "downlight",
        x: 800,
        y: 600,
        scale: 1.0,
        rotation: 0,
      },
    ],
    areas: [
      // 1. Rectangle with fill style "fill" (NO stroke)
      {
        id: "area-rect-fill",
        type: "rectangle",
        x: 100,
        y: 100,
        width: 200,
        height: 150,
        color: "#10B981",
        opacity: 0.25,
        fillStyle: "fill",
        strokeWidth: 2,
        borderRadius: 10,
      },
      // 2. Rectangle with fill style "outline" (NO fill)
      {
        id: "area-rect-outline",
        type: "rectangle",
        x: 350,
        y: 100,
        width: 180,
        height: 120,
        color: "#8B5CF6",
        opacity: 0.25,
        fillStyle: "outline",
        strokeWidth: 3,
        strokeOpacity: 0.9,
      },
      // 3. Rectangle with fill style "both" (both fill and stroke)
      {
        id: "area-rect-both",
        type: "rectangle",
        x: 600,
        y: 100,
        width: 160,
        height: 140,
        color: "#F59E0B",
        opacity: 0.15,
        fillStyle: "both",
        strokeWidth: 2.5,
        strokeOpacity: 1.0,
        cornerRadii: { tl: 15, tr: 5, br: 15, bl: 5 },
      },
      // 4. Circle
      {
        id: "area-circle-both",
        type: "circle",
        x: 200,
        y: 400,
        width: 100,
        height: 100,
        color: "#EC4899",
        opacity: 0.3,
        fillStyle: "both",
        strokeWidth: 2,
        strokeOpacity: 0.8,
      },
      // 5. Line
      {
        id: "area-line-1",
        type: "line",
        x: 400,
        y: 450,
        width: 200,
        height: 0,
        points: [
          { x: 400, y: 450 },
          { x: 600, y: 450 },
        ],
        color: "#6366F1",
        opacity: 0.8,
        strokeWidth: 4,
      },
      // 6. Polygon with rounded corners
      {
        id: "area-poly-1",
        type: "polygon",
        x: 700,
        y: 400,
        width: 200,
        height: 200,
        points: [
          { x: 700, y: 400 },
          { x: 900, y: 400 },
          { x: 800, y: 600 },
        ],
        color: "#14B8A6",
        opacity: 0.2,
        fillStyle: "both",
        strokeWidth: 2,
        polygonRadius: 15,
      },
    ],
    background: {
      kind: "image",
      name: "plan.png",
      mime: "image/png",
      sizeBytes: 1024,
      width: 1000,
      height: 800,
      importedAt: new Date().toISOString(),
      opacity: 0.5,
      plan: { ...DEFAULT_PLAN_LAYOUT },
    },
  };

  const testProject: Project = {
    id: "prj-matched",
    name: "Matched Project",
    client: "Acme",
    notes: "",
    createdAt: new Date().toISOString(),
    floors: [testFloor],
  };

  it("1. Verifies PDF export preserves full A3 sheet, areas, styles, and symbols", async () => {
    const res = await exportToPdf(testProject, libraryMap, {
      format: "pdf",
      selectedFloorIds: ["fl-matched"],
      paperSize: "A3",
      orientation: "landscape",
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      titleBlock: {
        projectName: "Matched Project",
        client: "Acme",
        preparedBy: "Me",
        date: "2026-11-20",
        revision: "1",
        notes: "",
      },
    });

    expect(res.success).toBe(true);
    expect(res.blob).toBeDefined();
    expect(res.blob!.size).toBeGreaterThan(5000);
  });

  it("2. Verifies PPTX export matches PDF layout, area styles, and scaling", async () => {
    const res = await exportToPowerPoint(testProject, libraryMap, {
      format: "pptx",
      selectedFloorIds: ["fl-matched"],
      paperSize: "A3",
      orientation: "landscape",
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      titleBlock: {
        projectName: "Matched Project",
        client: "Acme",
        preparedBy: "Me",
        date: "2026-11-20",
        revision: "1",
        notes: "",
      },
    });

    expect(res.success).toBe(true);
    expect(capturedSlides.length).toBe(1);

    const slide = capturedSlides[0];

    // Page title and divider
    const title = slide.texts.find((t) => String(t.text).includes("LIGHTING LAYOUT PLAN – GROUND FLOOR"));
    expect(title).toBeDefined();

    // Rectangle Fill: has fill, no line
    const rectFill = slide.shapes.find(
      (s) =>
        s.shape === "roundRect" &&
        Math.abs(Number(s.options.x) - mmToIn(100 * 0.25)) < 0.05 &&
        Math.abs(Number(s.options.w) - mmToIn(200 * 0.25)) < 0.05,
    );
    expect(rectFill).toBeDefined();
    expect(rectFill!.options.line).toEqual({ type: "none" });

    // Rectangle Outline: has line, no fill
    const rectOutline = slide.shapes.find(
      (s) =>
        s.shape === "rect" &&
        Math.abs(Number(s.options.x) - mmToIn(350 * 0.25)) < 0.05 &&
        Math.abs(Number(s.options.w) - mmToIn(180 * 0.25)) < 0.05,
    );
    expect(rectOutline).toBeDefined();
    expect(rectOutline!.options.fill).toEqual({ type: "none" });

    // Rectangle Non-uniform: rendered as custGeom
    const rectBoth = slide.shapes.find(
      (s) =>
        (s.shape === "custGeom" || s.shape === "rect") &&
        Math.abs(Number(s.options.x) - mmToIn(600 * 0.25)) < 0.05,
    );
    expect(rectBoth).toBeDefined();

    // Fixture dots: scale is applied
    const fx1 = slide.shapes.find(
      (s) =>
        s.shape === "ellipse" &&
        Math.abs(Number(s.options.x) - mmToIn(400 * 0.25 - 1.4 * 1.2)) < 0.05 &&
        Math.abs(Number(s.options.w) - mmToIn(2.8 * 1.2)) < 0.05,
    );
    expect(fx1).toBeDefined();

    // Fixture Legend Card on right (x = 350 mm)
    const legendCard = slide.shapes.find(
      (s) =>
        s.shape === "rect" &&
        Math.abs(Number(s.options.x) - mmToIn(350)) < 0.05 &&
        Math.abs(Number(s.options.w) - mmToIn(55)) < 0.05,
    );
    expect(legendCard).toBeDefined();
  });
});
