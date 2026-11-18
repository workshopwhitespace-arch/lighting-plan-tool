import { describe, expect, it, vi, beforeEach } from "vitest";
import { exportToPowerPoint, getPptxLayout } from "@/lib/export/pptx-export";
import { exportToPdf } from "@/lib/export/pdf-export";
import type { Project } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import type { ExportOptions } from "@/lib/export/types";
import PptxGenJS from "pptxgenjs";

// Mock IndexedDB
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

interface RecordedRect {
  x: number;
  y: number;
  w: number;
  h: number;
  style?: string;
}

interface RecordedRoundedRect {
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
  ry: number;
  style?: string;
}

interface RecordedCircle {
  x: number;
  y: number;
  r: number;
  style?: string;
}

interface RecordedLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface RecordedGState {
  opacity?: number;
  "stroke-opacity"?: number;
}

const recordedPdfTexts: { text: string; x: number; y: number }[] = [];
const recordedPdfGStates: RecordedGState[] = [];
const recordedPdfRects: RecordedRect[] = [];
const recordedPdfRoundedRects: RecordedRoundedRect[] = [];
const recordedPdfCircles: RecordedCircle[] = [];
const recordedPdfLines: RecordedLine[] = [];
const recordedCallOrder: string[] = [];

vi.mock("jspdf", async () => {
  const actual = await vi.importActual<typeof import("jspdf")>("jspdf");
  class TracedJsPDF extends actual.default {
    constructor(...args: unknown[]) {
      super(...(args as [ConstructorParameters<typeof actual.default>[0]]));

      const origText = this.text.bind(this);
      this.text = ((text: string | string[], x: number, y: number, ...rest: unknown[]) => {
        if (typeof text === "string") {
          recordedPdfTexts.push({ text, x, y });
        } else if (Array.isArray(text)) {
          recordedPdfTexts.push(...text.map((t) => ({ text: String(t), x, y })));
        }
        recordedCallOrder.push("text");
        return (origText as (...a: unknown[]) => typeof this)(text, x, y, ...rest);
      }) as typeof this.text;

      const origSetGState = this.setGState ? this.setGState.bind(this) : null;
      if (origSetGState) {
        this.setGState = ((gState: RecordedGState, ...rest: unknown[]) => {
          if (gState && typeof gState === "object") {
            recordedPdfGStates.push({ ...gState });
          }
          recordedCallOrder.push("setGState");
          return (origSetGState as (...a: unknown[]) => typeof this)(gState, ...rest);
        }) as typeof this.setGState;
      }

      const origRect = this.rect.bind(this);
      this.rect = ((x: number, y: number, w: number, h: number, style?: string, ...rest: unknown[]) => {
        recordedPdfRects.push({ x, y, w, h, style });
        recordedCallOrder.push(`rect:${style ?? ""}`);
        return (origRect as (...a: unknown[]) => typeof this)(x, y, w, h, style, ...rest);
      }) as typeof this.rect;

      const origRoundedRect = this.roundedRect.bind(this);
      this.roundedRect = ((
        x: number,
        y: number,
        w: number,
        h: number,
        rx: number,
        ry: number,
        style?: string,
        ...rest: unknown[]
      ) => {
        recordedPdfRoundedRects.push({ x, y, w, h, rx, ry, style });
        recordedCallOrder.push(`roundedRect:${style ?? ""}`);
        return (origRoundedRect as (...a: unknown[]) => typeof this)(x, y, w, h, rx, ry, style, ...rest);
      }) as typeof this.roundedRect;

      const origCircle = this.circle.bind(this);
      this.circle = ((x: number, y: number, r: number, style?: string, ...rest: unknown[]) => {
        recordedPdfCircles.push({ x, y, r, style });
        recordedCallOrder.push(`circle:${style ?? ""}`);
        return (origCircle as (...a: unknown[]) => typeof this)(x, y, r, style, ...rest);
      }) as typeof this.circle;

      const origLine = this.line.bind(this);
      this.line = ((x1: number, y1: number, x2: number, y2: number, ...rest: unknown[]) => {
        recordedPdfLines.push({ x1, y1, x2, y2 });
        recordedCallOrder.push("line");
        return (origLine as (...a: unknown[]) => typeof this)(x1, y1, x2, y2, ...rest);
      }) as typeof this.line;
    }
  }
  return {
    ...actual,
    default: TracedJsPDF,
    jsPDF: TracedJsPDF,
  };
});

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;
const ln18 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-batten-ln18")!;

describe("Drawing Export Layout & FINAL Fixture Legend Design (PDF/PPTX)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordedPdfTexts.length = 0;
    recordedPdfGStates.length = 0;
    recordedPdfRects.length = 0;
    recordedPdfRoundedRects.length = 0;
    recordedPdfCircles.length = 0;
    recordedPdfLines.length = 0;
    recordedCallOrder.length = 0;
  });

  const makeProjectWithAreaOpacity = (opacity: number): Project => ({
    id: "proj-villa",
    name: "Villa Azure",
    client: "Azure Horizon Estates",
    notes: "",
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
    floors: [
      {
        id: "fl-ground",
        name: "Ground Floor",
        areas: [
          {
            id: "ar-1",
            name: "Lobby Zone",
            type: "rectangle",
            x: 100,
            y: 100,
            width: 300,
            height: 200,
            color: "#3b82f6",
            opacity, // Configured editor opacity (20%, 40%, 70%)
          },
        ],
        fixtures: [
          createFixtureFromCatalog(dl7, { x: 150, y: 150 }), // Dion / DL-7W (pink/blue)
          createFixtureFromCatalog(sp12, { x: 250, y: 150 }), // Spark / SP-12W
          createFixtureFromCatalog(ln18, { x: 800, y: 400 }), // Batten / LN-18W
        ],
      },
    ],
  });

  const baseDrawingOptions: ExportOptions = {
    format: "pdf",
    selectedFloorIds: ["fl-ground"],
    includeCover: false,
    includeDrawings: true,
    includeSchedules: false,
    paperSize: "A3",
    orientation: "landscape",
    titleBlock: {
      projectName: "Villa Azure",
      client: "Azure Horizon Estates",
      preparedBy: "Lighting Design Studio",
      date: "2026-11-01",
      revision: "Rev 1.0",
      notes: "",
    },
  };

  describe("1. Header & Footer Details Removal in PDF", () => {
    it("renders drawing page without header statistics and without footer / page numbers", async () => {
      const project = makeProjectWithAreaOpacity(0.40);
      const result = await exportToPdf(project, libraryMap, baseDrawingOptions);
      expect(result.success).toBe(true);

      const textDump = recordedPdfTexts.map((t) => t.text).join(" ");
      expect(textDump).not.toMatch(/Connected Load:/i);
      expect(textDump).not.toMatch(/Automated:\s*\d+/i);
      expect(textDump).not.toMatch(/Fixtures:\s*\d+/i);
      expect(textDump).not.toMatch(/Date:\s*\d{4}/i);

      expect(textDump).not.toMatch(/Lighting Plan Layout — Ground Floor/i);
      expect(textDump).not.toMatch(/Page 1 of 1/i);
      expect(textDump).not.toMatch(/Page \d+ of \d+/i);

      expect(textDump).toContain("LIGHTING LAYOUT PLAN – GROUND FLOOR");

      // Verify NO grey header container box exists
      const greyHeaderBoxes = recordedPdfRects.filter((r) => r.h === 14 && r.style === "FD");
      expect(greyHeaderBoxes.length).toBe(0);

      // Verify thin horizontal divider line extends across available content width directly below title
      const dividerLine = recordedPdfLines.find(
        (l) => l.y1 === 20 && l.y2 === 20 && l.x1 === 15 && Math.abs(l.x2 - (420 - 15)) < 0.1,
      );
      expect(dividerLine).toBeDefined();
    });
  });

  describe("2. Final Fixture Legend Layout & Opacity in PDF", () => {
    it.each([
      { percent: 20, opacity: 0.20 },
      { percent: 40, opacity: 0.40 },
      { percent: 70, opacity: 0.70 },
    ])("renders legend with [Translucent rectangle + centered solid circle] at $percent% opacity ($opacity)", async ({ opacity }) => {
      const project = makeProjectWithAreaOpacity(opacity);
      const result = await exportToPdf(project, libraryMap, baseDrawingOptions);
      expect(result.success).toBe(true);

      // Verify legend contains 3 distinct models with wattage prefix (7W DL-7W, 12W SP-12W, 18W LN-18W)
      const legendModelTexts = recordedPdfTexts.filter((t) =>
        ["7W DL-7W", "12W SP-12W", "18W LN-18W"].includes(t.text),
      );
      expect(legendModelTexts.length).toBe(3);

      // Verify 3 sharp rectangular swatches with 90-degree corners and no border (style "F"), width approx 28–30px (10.2mm)
      const legendItemRects = recordedPdfRects.filter(
        (r) => r.w === 10.2 && r.h === 4.8,
      );
      expect(legendItemRects.length).toBe(3);
      legendItemRects.forEach((rect) => {
        expect(rect.style).toBe("F"); // Fill only, no border/outline
      });

      // Verify outer FIXTURE LEGEND container has sharp corners (0px radius) and outer border
      const outerLegendContainer = recordedPdfRects.find(
        (r) => r.w === 55 && r.style === "FD",
      );
      expect(outerLegendContainer).toBeDefined();

      // Verify NO rounded rectangles are used in the legend
      expect(recordedPdfRoundedRects.length).toBe(0);

      // Verify swatch rectangles are created for each legend item
      expect(legendItemRects.length).toBe(3);

      // Verify circular fixture swatches (DL-7W and SP-12W) have their fixture symbols centered inside them
      const circularSwatches = legendItemRects.slice(0, 2);
      circularSwatches.forEach((rect) => {
        const expectedCenterX = rect.x + rect.w / 2;
        const expectedCenterY = rect.y + rect.h / 2;

        const centeredCircle = recordedPdfCircles.find(
          (c) =>
            Math.abs(c.x - expectedCenterX) < 0.2 &&
            Math.abs(c.y - expectedCenterY) < 0.2,
        );
        expect(centeredCircle).toBeDefined();
      });

      // Verify rectangle is positioned to the LEFT of the fixture model name
      legendModelTexts.forEach((modelText) => {
        const matchingRect = legendItemRects.find(
          (rect) => Math.abs(rect.y + rect.h / 2 + 1.1 - modelText.y) < 1.0,
        );
        expect(matchingRect).toBeDefined();
        if (matchingRect) {
          expect(modelText.x).toBeGreaterThan(matchingRect.x + matchingRect.w);
        }
      });

      // Verify the configured opacity is applied to legend rectangles
      const matchingGState = recordedPdfGStates.find(
        (g) => Math.abs((g.opacity ?? 0) - opacity) < 0.01,
      );
      expect(matchingGState).toBeDefined();

      // Verify AREA ZONES section is completely absent
      const rawTexts = recordedPdfTexts.map((t) => t.text);
      expect(rawTexts).not.toContain("AREA ZONES");
      expect(rawTexts.some((t) => t.includes("Marked Area"))).toBe(false);
      expect(rawTexts.some((t) => t.includes("Lobby Zone"))).toBe(false);
    });
  });

  describe("3. Final Fixture Legend Layout & Opacity in PPTX", () => {
    it.each([
      { percent: 20, opacity: 0.20, expectedTransparency: 80 },
      { percent: 40, opacity: 0.40, expectedTransparency: 60 },
      { percent: 70, opacity: 0.70, expectedTransparency: 30 },
    ])("renders PPTX legend with [Translucent rectangle + centered circle] at $percent% ($expectedTransparency% transparency)", async ({ opacity, expectedTransparency }) => {
      interface PptxShapeCall {
        shape: unknown;
        options?: {
          fill?: { color?: string; transparency?: number };
          line?: { color?: string; width?: number; type?: string };
          w?: number;
          h?: number;
          x?: number;
          y?: number;
        };
      }
      interface PptxTextCall {
        text: unknown;
        options?: { x?: number; y?: number };
      }
      const shapeCalls: PptxShapeCall[] = [];
      const textCalls: PptxTextCall[] = [];

      const originalAddSlide = PptxGenJS.prototype.addSlide;
      const slideSpy = vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (
        this: PptxGenJS,
      ) {
        const slide = originalAddSlide.call(this);
        const originalAddShape = slide.addShape.bind(slide);
        slide.addShape = function (shape: unknown, options?: unknown) {
          shapeCalls.push({ shape, options: options as PptxShapeCall["options"] });
          return (originalAddShape as (s: unknown, o?: unknown) => typeof slide)(shape, options);
        };
        const originalAddText = slide.addText.bind(slide);
        slide.addText = function (text: unknown, options?: unknown) {
          textCalls.push({ text, options: options as PptxTextCall["options"] });
          return (originalAddText as (t: unknown, o?: unknown) => typeof slide)(text, options);
        };
        return slide;
      });

      try {
        const project = makeProjectWithAreaOpacity(opacity);
        const pptxOptions: ExportOptions = {
          ...baseDrawingOptions,
          format: "pptx",
        };
        const layout = getPptxLayout(pptxOptions.orientation);

        const result = await exportToPowerPoint(project, libraryMap, pptxOptions);
        expect(result.success).toBe(true);

        const allTexts = textCalls.flatMap((tc) =>
          Array.isArray(tc.text) ? tc.text.map((item: { text?: string }) => item.text ?? "") : [String(tc.text)],
        );

        // Header has title only, no stats line
        expect(allTexts.some((t) => t.includes("Fixtures:"))).toBe(false);
        expect(allTexts.some((t) => t.includes("Load:"))).toBe(false);
        expect(allTexts).toContain("LIGHTING LAYOUT PLAN – GROUND FLOOR");

        // Outer legend container has sharp corners (pptx.ShapeType.rect) and outer border
        const outerContainer = shapeCalls.find(
          (s) =>
            s.shape === "rect" &&
            Math.abs((s.options?.w ?? 0) - 2.33 * layout.scale) < 1e-6 &&
            Math.abs((s.options?.h ?? 0) - 5.8 * layout.scale) < 1e-6 &&
            s.options?.line?.color === "E5E7EB",
        );
        expect(outerContainer).toBeDefined();

        // 1. Legend sharp rectangular swatches with 90-degree corners and no border, width approx 28–30px (0.40 in)
        const legendRects = shapeCalls.filter(
          (s) =>
            s.shape === "rect" &&
            Math.abs((s.options?.w ?? 0) - 0.40 * layout.scale) < 1e-6 &&
            Math.abs((s.options?.h ?? 0) - 0.20 * layout.scale) < 1e-6 &&
            s.options?.fill?.transparency === expectedTransparency,
        );
        expect(legendRects.length).toBe(3);
        legendRects.forEach((rect) => {
          // Border/outline removed (no border stroke color, or type "none")
          expect(!rect.options?.line || rect.options.line.type === "none" || !rect.options.line.color).toBe(true);
        });

        // Verify roundRect is not used for swatches or container
        const roundRectCalls = shapeCalls.filter((s) => s.shape === "roundRect");
        expect(roundRectCalls.length).toBe(0);

        // 2. Centered solid circle/ellipse exists inside each legend rectangle
        legendRects.forEach((rect) => {
          const rx = rect.options?.x ?? 0;
          const ry = rect.options?.y ?? 0;
          const rw = rect.options?.w ?? 0;
          const rh = rect.options?.h ?? 0;
          const cx = rx + rw / 2;
          const cy = ry + rh / 2;
          const circleD = 0.11 * layout.scale;

          const centeredCircle = shapeCalls.find(
            (s) =>
              s.shape === "ellipse" &&
              Math.abs((s.options?.w ?? 0) - circleD) < 1e-6 &&
              Math.abs((s.options?.h ?? 0) - circleD) < 1e-6 &&
              Math.abs((s.options?.x ?? 0) + circleD / 2 - cx) < 0.05 &&
              Math.abs((s.options?.y ?? 0) + circleD / 2 - cy) < 0.05,
          );
          expect(centeredCircle).toBeDefined();
        });

        // 3. Legend texts appear to the RIGHT of the rectangles
        const legendTexts = textCalls.filter((tc) =>
          ["DL-7W", "SP-12W", "LN-18W"].includes(String(tc.text)),
        );
        expect(legendTexts.length).toBe(3);
        const legendRightEdge = layout.offsetX + (10.65 + 0.40) * layout.scale;
        legendTexts.forEach((lt) => {
          expect(lt.options?.x).toBeGreaterThan(legendRightEdge);
        });

        // 4. AREA ZONES section is absent
        expect(allTexts).not.toContain("AREA ZONES");
        expect(allTexts.some((t) => t.includes("Marked Area"))).toBe(false);
      } finally {
        slideSpy.mockRestore();
      }
    });
  });

  describe("4. Dynamic Floor Titles and Schedule Header across Multiple Floors (PDF & PPTX)", () => {
    const multiFloorProject: Project = {
      id: "proj-multi-floors",
      name: "Ocean View Residences",
      client: "Crestview Holdings",
      notes: "",
      createdAt: "2026-11-02T10:00:00.000Z",
      updatedAt: "2026-11-02T10:00:00.000Z",
      floors: [
        {
          id: "fl-1",
          name: "Ground Floor Plan",
          fixtures: [createFixtureFromCatalog(dl7, { x: 100, y: 100 })],
        },
        {
          id: "fl-2",
          name: "First Floor Plan",
          fixtures: [createFixtureFromCatalog(sp12, { x: 200, y: 200 })],
        },
      ],
    };

    const multiOptions: ExportOptions = {
      format: "pdf",
      selectedFloorIds: ["fl-1", "fl-2"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: true,
      paperSize: "A3",
      orientation: "landscape",
      titleBlock: {
        projectName: "Ocean View Residences",
        client: "Crestview Holdings",
        preparedBy: "Lighting Designer",
        date: "2026-11-02",
        revision: "Rev 1.0",
        notes: "",
      },
    };

    it("verifies dynamic LIGHTING LAYOUT PLAN – [PLAN NAME] and schedule title in PDF", async () => {
      const result = await exportToPdf(multiFloorProject, libraryMap, multiOptions);
      expect(result.success).toBe(true);

      const allTexts = recordedPdfTexts.map((t) => t.text);
      expect(allTexts).toContain("LIGHTING LAYOUT PLAN – GROUND FLOOR PLAN");
      expect(allTexts).toContain("LIGHTING LAYOUT PLAN – FIRST FLOOR PLAN");

      // Verify project name is not used as the plan name
      expect(allTexts).not.toContain("LIGHTING LAYOUT PLAN – Ocean View Residences");
      expect(allTexts).not.toContain("LIGHTING LAYOUT PLAN – OCEAN VIEW RESIDENCES");

      // Verify schedule title uses ONLY LIGHTING FIXTURE DETAIL and not project name or Luminaire Schedule of Record
      expect(allTexts).toContain("LIGHTING FIXTURE DETAIL");
      expect(allTexts).not.toContain("Ocean View Residences — LIGHTING FIXTURE DETAIL");
      expect(allTexts.some((t) => t.includes("Luminaire Schedule of Record"))).toBe(false);

      // Verify NO grey header container boxes on any page (2 drawing pages + 1 schedule page)
      const greyHeaderBoxes = recordedPdfRects.filter((r) => r.h === 14 && r.style === "FD");
      expect(greyHeaderBoxes.length).toBe(0);

      // Verify horizontal divider line on all content pages (2 drawings + 1 schedule = 3 lines)
      const dividerLines = recordedPdfLines.filter(
        (l) => l.y1 === 20 && l.y2 === 20 && l.x1 === 15 && Math.abs(l.x2 - (420 - 15)) < 0.1,
      );
      expect(dividerLines.length).toBe(3);

      // Verify outer legend container is sharp (0px radius) on both drawing pages and schedule page
      const sharpLegendBoxes = recordedPdfRects.filter((r) => r.w === 55 && r.style === "FD");
      expect(sharpLegendBoxes.length).toBe(3);
      expect(recordedPdfRoundedRects.length).toBe(0);
    });

    it("verifies dynamic LIGHTING LAYOUT PLAN – [PLAN NAME] and schedule title in PPTX", async () => {
      interface PptxShapeCall {
        shape: unknown;
        options?: {
          w?: number;
          h?: number;
          line?: { color?: string };
        };
      }
      interface PptxTextCall {
        text: unknown;
      }
      const shapeCalls: PptxShapeCall[] = [];
      const textCalls: PptxTextCall[] = [];

      const originalAddSlide = PptxGenJS.prototype.addSlide;
      const slideSpy = vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (
        this: PptxGenJS,
      ) {
        const slide = originalAddSlide.call(this);
        const originalAddShape = slide.addShape.bind(slide);
        slide.addShape = function (shape: unknown, options?: unknown) {
          shapeCalls.push({ shape, options: options as PptxShapeCall["options"] });
          return (originalAddShape as (s: unknown, o?: unknown) => typeof slide)(shape, options);
        };
        const originalAddText = slide.addText.bind(slide);
        slide.addText = function (text: unknown, options?: unknown) {
          textCalls.push({ text });
          return (originalAddText as (t: unknown, o?: unknown) => typeof slide)(text, options);
        };
        return slide;
      });

      try {
        const result = await exportToPowerPoint(multiFloorProject, libraryMap, {
          ...multiOptions,
          format: "pptx",
        });
        expect(result.success).toBe(true);

        const allPptTexts = textCalls.flatMap((tc) =>
          Array.isArray(tc.text) ? tc.text.map((item: { text?: string }) => item.text ?? "") : [String(tc.text)],
        );

        expect(allPptTexts).toContain("LIGHTING LAYOUT PLAN – GROUND FLOOR PLAN");
        expect(allPptTexts).toContain("LIGHTING LAYOUT PLAN – FIRST FLOOR PLAN");

        // Verify schedule title uses ONLY LIGHTING FIXTURE DETAIL and not project name
        expect(allPptTexts).toContain("LIGHTING FIXTURE DETAIL");
        expect(allPptTexts).not.toContain("Ocean View Residences — LIGHTING FIXTURE DETAIL");
        expect(allPptTexts.some((t) => t.includes("Luminaire Schedule of Record"))).toBe(false);

        const layout = getPptxLayout(multiOptions.orientation);

        // Verify NO filled grey header boxes on any slide
        const greyHeaderBoxes = shapeCalls.filter(
          (s) =>
            s.shape === "rect" &&
            Math.abs((s.options?.w ?? 0) - 12.333 * layout.scale) < 1e-6 &&
            (s.options as { fill?: { color?: string } })?.fill?.color === "F3F4F6",
        );
        expect(greyHeaderBoxes.length).toBe(0);

        // Verify horizontal divider line on all content slides (2 drawings + 1 schedule = 3 lines)
        const dividerLines = shapeCalls.filter(
          (s) =>
            s.shape === "line" &&
            Math.abs(((s.options as { x?: number })?.x ?? 0) - (layout.offsetX + 0.5 * layout.scale)) < 1e-6 &&
            Math.abs(((s.options as { y?: number })?.y ?? 0) - (layout.offsetY + 0.85 * layout.scale)) < 1e-6 &&
            Math.abs(((s.options as { w?: number })?.w ?? 0) - 12.333 * layout.scale) < 1e-6,
        );
        expect(dividerLines.length).toBe(3);

        // Verify outer legend container is sharp (ShapeType.rect)
        const outerBoxes = shapeCalls.filter(
          (s) =>
            s.shape === "rect" &&
            Math.abs((s.options?.w ?? 0) - 2.33 * layout.scale) < 1e-6 &&
            Math.abs((s.options?.h ?? 0) - 5.8 * layout.scale) < 1e-6,
        );
        expect(outerBoxes.length).toBe(2);
      } finally {
        slideSpy.mockRestore();
      }
    });
  });
});
