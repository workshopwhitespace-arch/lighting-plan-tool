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

interface RecordedLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const recordedPdfTexts: RecordedText[] = [];
const recordedPdfCircles: RecordedCircle[] = [];
const recordedPdfLines: RecordedLine[] = [];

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

      const origLine = (this as Record<string, unknown>).line as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).line = (x1: number, y1: number, x2: number, y2: number, ...rest: unknown[]) => {
        recordedPdfLines.push({ x1, y1, x2, y2 });
        return origLine.call(this, x1, y1, x2, y2, ...rest);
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

  it("2. Renders actual fixture symbol vector shapes instead of generic circles", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    // For spot fixtures (fx-1, fx-2), each spot fixture renders 3 concentric elements (housing, reflector, emitter)
    // rather than a single generic circle
    expect(recordedPdfCircles.length).toBeGreaterThanOrEqual(6);

    // For belt_light (fx-3 and legend swatch), clamp lines are rendered
    expect(recordedPdfLines.length).toBeGreaterThanOrEqual(2);
  });

  it("3. Keeps fixture symbols centered at original fixture coordinates", async () => {
    const result = await exportToPdf(testProject, libraryMap, drawingExportOptions);
    expect(result.success).toBe(true);

    // Distinct x positions reflecting fx-1 (200), fx-2 (250)
    const spotCircles = recordedPdfCircles.filter((c) => c.style === "FD");
    expect(spotCircles.length).toBeGreaterThanOrEqual(2);

    const xCoords = spotCircles.map((c) => Math.round(c.x));
    const yCoords = spotCircles.map((c) => Math.round(c.y));

    // fx-1 and fx-2 share y but have different x
    expect(xCoords[0]).not.toBe(xCoords[1]);
    expect(yCoords[0]).toBe(yCoords[1]);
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
});
