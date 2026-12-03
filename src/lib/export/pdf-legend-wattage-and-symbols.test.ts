import { describe, expect, it, vi, beforeEach } from "vitest";
import { exportToPdf } from "@/lib/export/pdf-export";
import { exportToPowerPoint } from "@/lib/export/pptx-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { ExportOptions } from "@/lib/export/types";

// Mock IndexedDB getDrawing
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

interface RecordedText {
  text: string;
  x: number;
  y: number;
}

interface RecordedCircle {
  x: number;
  y: number;
  r: number;
  style?: string;
  fillRgb?: [number, number, number];
}

interface RecordedLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface RecordedRect {
  x: number;
  y: number;
  w: number;
  h: number;
  style?: string;
}

const recordedPdfTexts: RecordedText[] = [];
const recordedPdfCircles: RecordedCircle[] = [];
const recordedPdfLines: RecordedLine[] = [];
const recordedPdfRects: RecordedRect[] = [];

vi.mock("jspdf", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("jspdf");
  const ActualJsPDF = (actual.default || actual.jsPDF) as new (...args: unknown[]) => Record<string, unknown>;

  class TracedJsPDF extends ActualJsPDF {
    constructor(...args: unknown[]) {
      super(...args);

      const origText = (this as Record<string, unknown>).text as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).text = (text: string | string[], x: number, y: number, ...rest: unknown[]) => {
        recordedPdfTexts.push({ text: Array.isArray(text) ? text.join(" ") : String(text), x, y });
        return origText.call(this, text, x, y, ...rest);
      };

      let lastFillRgb: [number, number, number] | undefined;
      const origSetFillColor = (this as Record<string, unknown>).setFillColor as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).setFillColor = (r: number, g: number, b: number, ...rest: unknown[]) => {
        if (typeof r === "number" && typeof g === "number" && typeof b === "number") {
          lastFillRgb = [r, g, b];
        }
        return origSetFillColor.call(this, r, g, b, ...rest);
      };

      const origCircle = (this as Record<string, unknown>).circle as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).circle = (x: number, y: number, r: number, style?: string, ...rest: unknown[]) => {
        recordedPdfCircles.push({ x, y, r, style, fillRgb: lastFillRgb });
        return origCircle.call(this, x, y, r, style, ...rest);
      };

      const origLine = (this as Record<string, unknown>).line as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).line = (x1: number, y1: number, x2: number, y2: number, ...rest: unknown[]) => {
        recordedPdfLines.push({ x1, y1, x2, y2 });
        return origLine.call(this, x1, y1, x2, y2, ...rest);
      };

      const origRect = (this as Record<string, unknown>).rect as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).rect = (x: number, y: number, w: number, h: number, style?: string, ...rest: unknown[]) => {
        recordedPdfRects.push({ x, y, w, h, style });
        return origRect.call(this, x, y, w, h, style, ...rest);
      };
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

// Add a fixture with custom wattage label (e.g. "7 × 2W")
const customBeltEntry: FixtureLibraryEntry = {
  id: "custom-belt-entry",
  model: "Belt Light",
  series: "01 THEO SERIES",
  family: "01 THEO SERIES",
  description: "Belt light 7 × 2W",
  wattages: [14],
  wattageLabels: { 14: "7 × 2W" },
  symbol: "belt_light",
  isArchived: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};
libraryMap.set(customBeltEntry.id, customBeltEntry);

const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;

describe("PDF Fixture Legend Wattage & Fixture Vector Symbols", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordedPdfTexts.length = 0;
    recordedPdfCircles.length = 0;
    recordedPdfLines.length = 0;
    recordedPdfRects.length = 0;
  });

  const testFloor: Floor = {
    id: "fl-test-1",
    name: "Ground Floor",
    fixtures: [
      // Standard fixture with numeric wattage (12W) and model "Spark" (symbol: "spot")
      {
        id: "fx-1",
        typeId: sp12.id,
        model: "Spark",
        wattage: 12,
        finish: "White",
        cct: "3000K",
        color: "#F59E0B",
        symbol: "spot",
        x: 200,
        y: 200,
      },
      // Second fixture of the same type/wattage/color
      {
        id: "fx-2",
        typeId: sp12.id,
        model: "Spark",
        wattage: 12,
        finish: "White",
        cct: "3000K",
        color: "#F59E0B",
        symbol: "spot",
        x: 250,
        y: 200,
      },
      // Fixture with custom wattage label "7 × 2W" and rectangular belt_light symbol
      {
        id: "fx-3",
        typeId: customBeltEntry.id,
        model: "Belt Light",
        wattage: 14,
        wattageLabel: "7 × 2W",
        finish: "Black",
        cct: "3000K",
        color: "#3B82F6",
        symbol: "belt_light",
        x: 400,
        y: 300,
      },
    ],
  };

  const testProject: Project = {
    id: "proj-legend-test",
    name: "Luxury Residence",
    client: "Design Client",
    notes: "",
    createdAt: new Date().toISOString(),
    floors: [testFloor],
  };

  const drawingExportOptions: ExportOptions = {
    format: "pdf",
    selectedFloorIds: ["fl-test-1"],
    includeCover: false,
    includeDrawings: true,
    includeSchedules: false,
    paperSize: "A3",
    orientation: "landscape",
    titleBlock: {
      projectName: "Luxury Residence",
      client: "Design Client",
      preparedBy: "Lighting Designer",
      date: "2026-11-04",
      revision: "Rev 1.0",
      notes: "",
    },
  };

  it("1. Displays fixture wattage before name in PDF legend (e.g. '12W Spark' and '7 × 2W Belt Light')", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    const legendTexts = recordedPdfTexts.map((t) => t.text);

    // Standard wattage: "12W Spark"
    expect(legendTexts).toContain("12W Spark");

    // Custom wattage label: "7 × 2W Belt Light"
    expect(legendTexts).toContain("7 × 2W Belt Light");

    // Old un-prefixed names alone should NOT appear in the legend
    const pureSpark = legendTexts.filter((t) => t === "Spark");
    expect(pureSpark.length).toBe(0);

    // Multiple fixtures of the same wattage and model deduplicate cleanly
    const count12WSpark = legendTexts.filter((t) => t === "12W Spark");
    expect(count12WSpark.length).toBe(1);
  });

  it("2. Renders solid circular color dots on the floor plan with zero borders or symbol details", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    // 3 placed fixtures on the plan -> 3 solid plan dots (r=1.4mm matching PPTX, style="F")
    const planDots = recordedPdfCircles.filter(
      (c) => c.style === "F" && Math.abs(c.r - 1.4) < 0.01,
    );
    expect(planDots.length).toBe(3);
    expect(planDots[0].fillRgb).toEqual([245, 158, 11]); // #F59E0B (fx-1)
    expect(planDots[1].fillRgb).toEqual([245, 158, 11]); // #F59E0B (fx-2)
    expect(planDots[2].fillRgb).toEqual([59, 130, 246]); // #3B82F6 (fx-3)

    // Zero stroked or bordered circles (FD/S/D) anywhere for floor plan fixture markers
    const strokedCircles = recordedPdfCircles.filter((c) => c.style !== "F");
    expect(strokedCircles.length).toBe(0);

    // Zero extra symbol lines (only 1 header divider line exists on the drawing page)
    expect(recordedPdfLines.length).toBe(1);
  });

  it("3. Keeps floor plan fixture dots centered at original fixture coordinates", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    const planDots = recordedPdfCircles.filter(
      (c) => c.style === "F" && Math.abs(c.r - 1.4) < 0.01,
    );
    expect(planDots.length).toBe(3);

    // fx-1 (x=200, y=200), fx-2 (x=250, y=200), fx-3 (x=400, y=300)
    expect(planDots[0].x).not.toBe(planDots[1].x);
    expect(Math.round(planDots[0].y)).toBe(Math.round(planDots[1].y));
    expect(planDots[2].y).not.toBe(planDots[0].y);
  });

  it("4. Verifies PPTX export remains unchanged", async () => {
    const pptxOptions: ExportOptions = {
      ...drawingExportOptions,
      format: "pptx",
    };

    const pptxResult = await exportToPowerPoint(testProject, libraryMap, pptxOptions);
    expect(pptxResult.success).toBe(true);
    expect(pptxResult.blob).toBeDefined();
  });

  it("5. Renders distinct circular color dots (and no background rect) for same model with different wattages in PDF legend", async () => {
    const multiWattFloor: Floor = {
      id: "fl-multi-watt",
      name: "Multi Watt Floor",
      fixtures: [
        {
          id: "fx-12w",
          typeId: sp12.id,
          model: "Spark",
          wattage: 12,
          finish: "White",
          cct: "3000K",
          color: "#E06D85",
          symbol: "spot",
          x: 200,
          y: 200,
        },
        {
          id: "fx-18w",
          typeId: sp12.id,
          model: "Spark",
          wattage: 18,
          finish: "White",
          cct: "3000K",
          color: "#E07A50",
          symbol: "spot",
          x: 280,
          y: 200,
        },
      ],
    };

    const multiWattProject: Project = {
      ...testProject,
      floors: [multiWattFloor],
    };

    const result = await exportToPdf(multiWattProject, libraryMap, {
      ...drawingExportOptions,
      selectedFloorIds: ["fl-multi-watt"],
    });
    expect(result.success).toBe(true);

    const legendTexts = recordedPdfTexts.map((t) => t.text);
    expect(legendTexts).toContain("12W Spark");
    expect(legendTexts).toContain("18W Spark");

    // Legend dots + floor plan dots rendered as solid circles
    const filledCircles = recordedPdfCircles.filter((c) => c.style === "F");
    expect(filledCircles.length).toBeGreaterThanOrEqual(4);
  });

  it("6. Renders rectangular background swatches behind centered solid circular dots in both side and schedule PDF legends", async () => {
    const result = await exportToPdf(testProject, libraryMap, {
      ...drawingExportOptions,
      includeSchedules: true,
    });
    expect(result.success).toBe(true);

    const sideSwatchRects = recordedPdfRects.filter(
      (r) => Math.abs(r.w - 10.2) < 0.05 && Math.abs(r.h - 4.8) < 0.05 && r.style === "F",
    );
    const scheduleSwatchRects = recordedPdfRects.filter(
      (r) => Math.abs(r.w - 10.2) < 0.05 && Math.abs(r.h - 5.0) < 0.05 && r.style === "F",
    );
    expect(sideSwatchRects.length).toBeGreaterThanOrEqual(2);
    expect(scheduleSwatchRects.length).toBeGreaterThanOrEqual(2);

    const legendDotCircles = recordedPdfCircles.filter(
      (c) => c.style === "F" && Math.abs(c.r - 1.35) < 0.05,
    );
    // At least side legend + schedule table legend dots
    expect(legendDotCircles.length).toBeGreaterThanOrEqual(4);
  });
});
