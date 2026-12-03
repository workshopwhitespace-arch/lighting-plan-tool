import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import PptxGenJS from "pptxgenjs";
import { exportToPdf } from "@/lib/export/pdf-export";
import { exportToPowerPoint, mmToIn } from "@/lib/export/pptx-export";
import { processDrawingRaster } from "@/lib/export/drawing-render";
import { rotatePlanDocument } from "@/lib/editor/plan-rotation";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { EditorDoc, PlanRotation } from "@/lib/editor/types";
import type { ExportOptions } from "@/lib/export/types";
import type { Floor, Project } from "@/lib/projects";
import { getDrawing } from "@/lib/editor/idb";

vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

interface CapturedPdfCircle {
  x: number;
  y: number;
  r: number;
  style?: string;
}

interface CapturedPdfText {
  text: string;
  x: number;
  y: number;
  angle?: number;
}

interface CapturedPdfImage {
  x: number;
  y: number;
  w: number;
  h: number;
}

const capturedPdfCircles: CapturedPdfCircle[] = [];
const capturedPdfTexts: CapturedPdfText[] = [];
const capturedPdfImages: CapturedPdfImage[] = [];

vi.mock("jspdf", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("jspdf");
  const ActualJsPDF = (actual.default || actual.jsPDF) as new (...args: unknown[]) => Record<string, unknown>;

  class SpyJsPDF extends ActualJsPDF {
    constructor(...args: unknown[]) {
      super(...args);

      const origCircle = (this as Record<string, unknown>).circle as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).circle = (
        x: number,
        y: number,
        r: number,
        style?: string,
        ...rest: unknown[]
      ) => {
        capturedPdfCircles.push({ x, y, r, style });
        return origCircle.call(this, x, y, r, style, ...rest);
      };

      const origText = (this as Record<string, unknown>).text as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).text = (
        text: string | string[],
        x: number,
        y: number,
        options?: Record<string, unknown>,
        ...rest: unknown[]
      ) => {
        const angle = typeof options?.angle === "number" ? options.angle : undefined;
        capturedPdfTexts.push({
          text: Array.isArray(text) ? text.join(" ") : String(text),
          x,
          y,
          angle,
        });
        return origText.call(this, text, x, y, options, ...rest);
      };

      const origAddImage = (this as Record<string, unknown>).addImage as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).addImage = (
        imageData: unknown,
        format: unknown,
        x: number,
        y: number,
        w: number,
        h: number,
        ...rest: unknown[]
      ) => {
        capturedPdfImages.push({ x, y, w, h });
        return origAddImage.call(this, imageData, format, x, y, w, h, ...rest);
      };
    }
  }

  return { ...actual, default: SpyJsPDF, jsPDF: SpyJsPDF };
});

const dummyPngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);
const dummyPngBlob = new Blob([dummyPngBytes], { type: "image/png" });

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const entry of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(entry.id, entry);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;
const ln18 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-batten-ln18")!;

function inToMm(inches: number): number {
  return inches * 25.4;
}

const baseExportOptions: ExportOptions = {
  format: "pdf",
  paperSize: "A3",
  orientation: "landscape",
  includeCover: false,
  includeDrawings: true,
  includeSchedules: false,
  includeCombinedSummary: false,
  selectedFloorIds: ["fl-1"],
  titleBlock: {
    projectName: "Scale Parity Test",
    client: "Client",
    preparedBy: "Designer",
    date: "2026-12-03",
    revision: "Rev 1",
    notes: "",
  },
};

describe("PDF Fixture Scale & Plan Rotation Export Parity", () => {
  interface CapturedSlide {
    shapes: Array<{ shape: unknown; options: Record<string, unknown> }>;
    texts: Array<{ text: unknown; options: Record<string, unknown> }>;
    images: Array<{ options: Record<string, unknown> }>;
  }

  const capturedSlides: CapturedSlide[] = [];
  const originalAddSlide = PptxGenJS.prototype.addSlide;

  beforeEach(() => {
    capturedPdfCircles.length = 0;
    capturedPdfTexts.length = 0;
    capturedPdfImages.length = 0;
    capturedSlides.length = 0;
    vi.mocked(getDrawing).mockResolvedValue(dummyPngBlob);

    vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (
      this: PptxGenJS,
      masterName?: string,
    ) {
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

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function buildScaledProject(rotation: PlanRotation = 0): { project: Project; doc: EditorDoc } {
    const f1 = {
      ...createFixtureFromCatalog(
        dl7,
        { x: 500, y: 350 },
        "fx-1",
        { hex: "#F59E0B" },
        { wattage: 12 },
      ),
      scale: 0.5,
    };
    const f2 = {
      ...createFixtureFromCatalog(
        sp12,
        { x: 700, y: 450 },
        "fx-2",
        { hex: "#3B82F6" },
        { wattage: 15 },
      ),
      scale: 1.0,
    };
    const f3 = {
      ...createFixtureFromCatalog(
        ln18,
        { x: 900, y: 600 },
        "fx-3",
        { hex: "#10B981" },
        { wattage: 36 },
      ),
      scale: 2.0,
    };

    let doc: EditorDoc = {
      fixtures: [f1, f2, f3],
      areas: [
        {
          id: "label-main",
          type: "text",
          x: 620,
          y: 320,
          width: 120,
          height: 24,
          color: "#111827",
          opacity: 1,
          text: "GALLERY",
          fontSize: 16,
          rotation: 0,
        },
      ],
      background: {
        kind: "image",
        name: "floor.png",
        mime: "image/png",
        sizeBytes: 1000,
        width: 1000,
        height: 700,
        importedAt: "2026-01-01T00:00:00.000Z",
        rotation: 0,
        plan: { fit: "fit", scale: 100, offsetX: 0, offsetY: 0 },
      },
      sheetOrientation: "landscape",
      planRotation: 0,
    };

    if (rotation !== 0) {
      doc = rotatePlanDocument(doc, rotation);
    }

    const floor: Floor = {
      id: "fl-1",
      name: "Level 1",
      fixtures: doc.fixtures,
      areas: doc.areas,
      background: doc.background ?? undefined,
      rotation: doc.planRotation,
      sheetOrientation: "landscape",
    };

    return {
      doc,
      project: {
        id: "proj-scale",
        name: "Scale Parity Test",
        client: "Client",
        notes: "",
        createdAt: "2026-01-01T00:00:00.000Z",
        floors: [floor],
      },
    };
  }

  it("matches PDF and PPTX fixture dot radii/diameters and centers across fixture scales (0.5x, 1.0x, 2.0x)", async () => {
    const { project } = buildScaledProject(0);

    const pdfRes = await exportToPdf(project, libraryMap, baseExportOptions);
    const pptxRes = await exportToPowerPoint(project, libraryMap, {
      ...baseExportOptions,
      format: "pptx",
    });
    expect(pdfRes.success).toBe(true);
    expect(pptxRes.success).toBe(true);

    const planDots = capturedPdfCircles.filter((c) => c.style === "F").slice(0, 3);
    expect(planDots).toHaveLength(3);
    // Radii scale linearly with fixture.scale: 1.4*0.5=0.7, 1.4*1.0=1.4, 1.4*2.0=2.8 mm
    expect(planDots[0].r).toBeCloseTo(0.7, 3);
    expect(planDots[1].r).toBeCloseTo(1.4, 3);
    expect(planDots[2].r).toBeCloseTo(2.8, 3);

    const pptxDots = capturedSlides[0].shapes
      .filter((s) => s.shape === "ellipse")
      .slice(0, 3);
    expect(pptxDots).toHaveLength(3);
    for (let i = 0; i < 3; i++) {
      const wMm = inToMm(Number(pptxDots[i].options.w));
      const hMm = inToMm(Number(pptxDots[i].options.h));
      const cxMm = inToMm(Number(pptxDots[i].options.x)) + wMm / 2;
      const cyMm = inToMm(Number(pptxDots[i].options.y)) + hMm / 2;
      // Preserves circular 1:1 aspect ratio and matches PDF diameter & coordinates
      expect(wMm).toBeCloseTo(hMm, 3);
      expect(wMm).toBeCloseTo(planDots[i].r * 2, 2);
      expect(cxMm).toBeCloseTo(planDots[i].x, 2);
      expect(cyMm).toBeCloseTo(planDots[i].y, 2);
    }
    void mmToIn;
  });

  it("scales PDF fixture markers proportionally with page size and orientation (A4 landscape/portrait vs A3)", async () => {
    const { project } = buildScaledProject(0);

    const resA4 = await exportToPdf(project, libraryMap, {
      ...baseExportOptions,
      paperSize: "A4",
      orientation: "landscape",
    });
    expect(resA4.success).toBe(true);

    // On A4 landscape (297 x 210 mm), sheet scale is 297 / 1680 = 0.176786
    const scaleRatioLandscape = 297 / 1680 / 0.25;
    const landscapeDots = capturedPdfCircles.filter((c) => c.style === "F").slice(0, 3);
    expect(landscapeDots).toHaveLength(3);
    expect(landscapeDots[0].r).toBeCloseTo(1.4 * 0.5 * scaleRatioLandscape, 2);
    expect(landscapeDots[1].r).toBeCloseTo(1.4 * 1.0 * scaleRatioLandscape, 2);
    expect(landscapeDots[2].r).toBeCloseTo(1.4 * 2.0 * scaleRatioLandscape, 2);

    capturedPdfCircles.length = 0;
    const resPortrait = await exportToPdf(project, libraryMap, {
      ...baseExportOptions,
      paperSize: "A4",
      orientation: "portrait",
    });
    expect(resPortrait.success).toBe(true);

    // On A4 portrait (210 x 297 mm), sheet width fits 1680 into 210 mm -> scale = 210 / 1680 = 0.125 (ratio 0.5)
    const portraitDots = capturedPdfCircles.filter((c) => c.style === "F").slice(0, 3);
    expect(portraitDots).toHaveLength(3);
    expect(portraitDots[1].r).toBeCloseTo(1.4 * 1.0 * (210 / 1680 / 0.25), 2);
  });

  it.each<PlanRotation>([0, 90, 180, 270])(
    "exports rotated plan (%i°) accurately without double rotation in PDF and PPTX",
    async (rotation) => {
      const { project, doc } = buildScaledProject(rotation);

      // Raster processing swaps width & height on 90/270 exactly once
      const rawRaster = { dataUrl: "data:image/png;base64,test", width: 1000, height: 700 };
      const processed = await processDrawingRaster(
        rawRaster,
        project.floors![0].background,
        "balanced",
        rotation,
      );
      if (rotation === 90 || rotation === 270) {
        expect(processed).toMatchObject({ width: 700, height: 1000 });
      } else {
        expect(processed).toMatchObject({ width: 1000, height: 700 });
      }

      const pdfRes = await exportToPdf(project, libraryMap, baseExportOptions);
      const pptxRes = await exportToPowerPoint(project, libraryMap, {
        ...baseExportOptions,
        format: "pptx",
      });
      expect(pdfRes.success).toBe(true);
      expect(pptxRes.success).toBe(true);

      const planDots = capturedPdfCircles.filter((c) => c.style === "F").slice(0, 3);
      const pptxDots = capturedSlides[0].shapes
        .filter((s) => s.shape === "ellipse")
        .slice(0, 3);
      expect(planDots).toHaveLength(3);
      expect(pptxDots).toHaveLength(3);

      // Every fixture dot in PDF matches PPTX in both center position and radius
      for (let i = 0; i < 3; i++) {
        const wMm = inToMm(Number(pptxDots[i].options.w));
        const cxMm = inToMm(Number(pptxDots[i].options.x)) + wMm / 2;
        const cyMm = inToMm(Number(pptxDots[i].options.y)) + wMm / 2;
        expect(wMm / 2).toBeCloseTo(planDots[i].r, 2);
        expect(cxMm).toBeCloseTo(planDots[i].x, 2);
        expect(cyMm).toBeCloseTo(planDots[i].y, 2);
        // Zero clipping outside A3 page
        expect(planDots[i].x).toBeGreaterThanOrEqual(0);
        expect(planDots[i].x).toBeLessThanOrEqual(420);
        expect(planDots[i].y).toBeGreaterThanOrEqual(0);
        expect(planDots[i].y).toBeLessThanOrEqual(297);
      }

      // Rotated background image matches PPTX placement & orientation
      const pdfImg = capturedPdfImages[0];
      const pptxImg = capturedSlides[0].images[0].options;
      expect(inToMm(Number(pptxImg.x))).toBeCloseTo(pdfImg.x, 1);
      expect(inToMm(Number(pptxImg.y))).toBeCloseTo(pdfImg.y, 1);
      expect(inToMm(Number(pptxImg.w))).toBeCloseTo(pdfImg.w, 1);
      expect(inToMm(Number(pptxImg.h))).toBeCloseTo(pdfImg.h, 1);

      // Text annotation rotation preserved cleanly in both exports
      const pdfGalleryText = capturedPdfTexts.find((t) => t.text === "GALLERY");
      const pptxGalleryText = capturedSlides[0].texts.find((t) => t.text === "GALLERY");
      expect(pdfGalleryText).toBeDefined();
      expect(pptxGalleryText).toBeDefined();
      const expectedPptxRotate = doc.areas![0].rotation || undefined;
      expect(pptxGalleryText?.options.rotate).toBe(expectedPptxRotate);
      const expectedPdfAngle = rotation === 0 ? undefined : ((-rotation % 360) + 360) % 360;
      expect(pdfGalleryText?.angle).toBe(expectedPdfAngle);
    },
  );
});
