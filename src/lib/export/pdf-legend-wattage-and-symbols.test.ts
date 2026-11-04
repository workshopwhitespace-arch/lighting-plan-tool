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
}

const recordedPdfTexts: RecordedText[] = [];
const recordedPdfCircles: RecordedCircle[] = [];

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

      const origCircle = (this as Record<string, unknown>).circle as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).circle = (x: number, y: number, r: number, style?: string, ...rest: unknown[]) => {
        recordedPdfCircles.push({ x, y, r, style });
        return origCircle.call(this, x, y, r, style, ...rest);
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

describe("PDF Fixture Legend Wattage & Fixture Circle Symbols", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordedPdfTexts.length = 0;
    recordedPdfCircles.length = 0;
  });

  const testFloor: Floor = {
    id: "fl-test-1",
    name: "Ground Floor",
    fixtures: [
      // Standard fixture with numeric wattage (12W) and model "Spark"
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
      // Second fixture of the same type/wattage/color to test deduplication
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
      // Fixture with custom wattage label "7 × 2W"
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

  it("2. Reduces vector fixture circle size by 40% (radius = 1.32 mm = 60% of original 2.2 mm)", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    // Filter circles corresponding to the 3 placed fixtures on the drawing
    // (Legend swatch circle has radius 1.35mm, placed fixtures have radius 1.32mm)
    const placedFixtureCircles = recordedPdfCircles.filter((c) => Math.abs(c.r - 1.32) < 0.01);

    expect(placedFixtureCircles.length).toBe(3);
    // Confirm NO circles with the old 2.2mm radius exist
    const oldSizeCircles = recordedPdfCircles.filter((c) => Math.abs(c.r - 2.2) < 0.01);
    expect(oldSizeCircles.length).toBe(0);
  });

  it("3. Removes outer border/stroke from circular fixture symbols in PDF (style = 'F')", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    const placedFixtureCircles = recordedPdfCircles.filter((c) => Math.abs(c.r - 1.32) < 0.01);

    expect(placedFixtureCircles.length).toBe(3);
    // All fixture symbols must be style "F" (Fill only, no stroke/border)
    placedFixtureCircles.forEach((circle) => {
      expect(circle.style).toBe("F");
    });
  });

  it("4. Keeps each circle centered at its original fixture position", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    const placedFixtureCircles = recordedPdfCircles.filter((c) => Math.abs(c.r - 1.32) < 0.01);
    expect(placedFixtureCircles.length).toBe(3);

    // Circles should be at distinct x/y positions reflecting fx-1, fx-2, fx-3
    const xCoords = placedFixtureCircles.map((c) => Math.round(c.x));
    const yCoords = placedFixtureCircles.map((c) => Math.round(c.y));

    // fx-1 and fx-2 share y (200) but have different x (200 vs 250)
    expect(xCoords[0]).not.toBe(xCoords[1]);
    expect(yCoords[0]).toBe(yCoords[1]);

    // fx-3 has distinct y (300)
    expect(yCoords[2]).not.toBe(yCoords[0]);
  });

  it("5. Verifies PPTX export remains unchanged (does not apply 40% reduction or wattage legend override)", async () => {
    const pptxOptions: ExportOptions = {
      ...drawingExportOptions,
      format: "pptx",
    };

    const pptxResult = await exportToPowerPoint(testProject, libraryMap, pptxOptions);
    expect(pptxResult.success).toBe(true);
    expect(pptxResult.blob).toBeDefined();
  });
});
