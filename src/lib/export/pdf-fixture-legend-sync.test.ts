import { describe, expect, it, vi, beforeEach } from "vitest";
import { exportToPdf, buildLegendItemsFromFinalContent } from "@/lib/export/pdf-export";
import { loadFloorDrawingRaster } from "@/lib/export/drawing-render";
import type { Project, Floor } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { ExportOptions } from "@/lib/export/types";
import type { FinalPageContent } from "@/lib/export/final-page-types";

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

const recordedPdfTexts: RecordedText[] = [];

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
    }
  }

  return {
    ...actual,
    default: TracedJsPDF,
    jsPDF: TracedJsPDF,
  };
});

describe("PDF Fixture Legend Combined Options & Synchronization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    recordedPdfTexts.length = 0;
  });

  const libraryMap = new Map<string, FixtureLibraryEntry>([
    [
      "lib-evan",
      {
        id: "lib-evan",
        model: "EVAN",
        series: "01 THEO SERIES",
        family: "Downlights",
        description: "Compact downlight",
        wattages: [7],
        symbol: "downlight",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      "lib-yohan",
      {
        id: "lib-yohan",
        model: "YOHAN",
        series: "01 THEO SERIES",
        family: "Downlights",
        description: "Recessed downlight",
        wattages: [7],
        symbol: "downlight",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      "lib-colt",
      {
        id: "lib-colt",
        model: "COLT",
        series: "02 MIKRO SERIES",
        family: "Spotlights",
        description: "Directional spotlight",
        wattages: [10],
        symbol: "spot",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      "lib-orbix",
      {
        id: "lib-orbix",
        model: "ORBIX",
        series: "04 SIGNATURE SERIES",
        family: "Surface",
        description: "Round surface fixture",
        wattages: [20],
        symbol: "surface",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
  ]);

  const testFloor: Floor = {
    id: "fl-sync-1",
    name: "Living Level",
    modelColors: {
      EVAN: { hex: "#E06D85", paletteIndex: 0 },
      YOHAN: { hex: "#E06D85", paletteIndex: 0 },
      COLT: { hex: "#528EC7", paletteIndex: 1 },
      ORBIX: { hex: "#E0A458", paletteIndex: 2 },
    },
    fixtures: [
      {
        id: "fx-evan-1",
        typeId: "lib-evan",
        model: "EVAN",
        wattage: 7,
        finish: "White",
        cct: "3000K",
        color: "#E06D85",
        symbol: "downlight",
        x: 100,
        y: 100,
      },
      {
        id: "fx-colt-1",
        typeId: "lib-colt",
        model: "COLT",
        wattage: 10,
        finish: "Black",
        cct: "4000K",
        color: "#528EC7",
        symbol: "spot",
        x: 200,
        y: 100,
      },
      {
        id: "fx-orbix-1",
        typeId: "lib-orbix",
        model: "ORBIX",
        wattage: 20,
        finish: "Brass",
        cct: "2700K",
        color: "#E0A458",
        symbol: "surface",
        x: 300,
        y: 100,
      },
    ],
  };

  const testProject: Project = {
    id: "proj-sync-test",
    name: "Legend Sync Residence",
    client: "Client A",
    notes: "",
    createdAt: new Date().toISOString(),
    floors: [testFloor],
  };

  // Test dataset from Prompt:
  // - Entry 1: EVAN / YOHAN
  // - Entry 2: COLT
  // - Entry 3: ORBIX
  const sampleFinalContent: FinalPageContent = {
    title: "Luminaire Schedule & Specifications",
    subtitle: "Project specifications and fixture selections",
    entries: [
      // Entry 1: EVAN / YOHAN (multi-option parent entry)
      {
        id: "entry-1",
        srNumber: 1,
        title: "EVAN / YOHAN",
        description: "Primary living room downlights",
        wattage: "7W",
        finish: "White",
        cct: "3000K",
        quantity: 8,
        color: "#E06D85",
        symbol: "downlight",
        options: [
          {
            id: "opt-evan",
            name: "EVAN",
            wattage: "7W",
            libraryFixtureId: "lib-evan",
            color: "#E06D85",
            symbol: "downlight",
          },
          {
            id: "opt-yohan",
            name: "YOHAN",
            wattage: "7W",
            libraryFixtureId: "lib-yohan",
            color: "#E06D85",
            symbol: "downlight",
          },
        ],
      },
      // Entry 2: COLT (single option parent entry)
      {
        id: "entry-2",
        srNumber: 2,
        title: "COLT",
        description: "Directional spotlight",
        wattage: "10W",
        finish: "Black",
        cct: "4000K",
        quantity: 4,
        color: "#528EC7",
        symbol: "spot",
        options: [
          {
            id: "opt-colt",
            name: "COLT",
            wattage: "10W",
            libraryFixtureId: "lib-colt",
            color: "#528EC7",
            symbol: "spot",
          },
        ],
      },
      // Entry 3: ORBIX (single option parent entry)
      {
        id: "entry-3",
        srNumber: 3,
        title: "ORBIX",
        description: "Dining area surface fixture",
        wattage: "20W",
        finish: "Brass",
        cct: "2700K",
        quantity: 2,
        color: "#E0A458",
        symbol: "surface",
        options: [
          {
            id: "opt-orbix",
            name: "ORBIX",
            wattage: "20W",
            libraryFixtureId: "lib-orbix",
            color: "#E0A458",
            symbol: "surface",
          },
        ],
      },
    ],
    notes: "All dimensions in mm unless noted",
  };

  it("1. Combines options under the same parent entry into a single horizontal row ('7W EVAN / 7W YOHAN')", () => {
    const items = buildLegendItemsFromFinalContent(sampleFinalContent, testProject, testFloor, libraryMap);

    // 3 parent entries -> exactly 3 legend rows
    expect(items.length).toBe(3);

    // Row 1: EVAN and YOHAN combined on one row
    expect(items[0].label).toBe("7W EVAN / 7W YOHAN");
    expect(items[0].color).toBe("#E06D85");
    expect(items[0].symbol).toBe("downlight");

    // Row 2: COLT on separate row
    expect(items[1].label).toBe("10W COLT");
    expect(items[1].color).toBe("#528EC7");
    expect(items[1].symbol).toBe("spot");

    // Row 3: ORBIX on separate row
    expect(items[2].label).toBe("20W ORBIX");
    expect(items[2].color).toBe("#E0A458");
    expect(items[2].symbol).toBe("surface");
  });

  it("2. exportToPdf renders combined row '7W EVAN / 7W YOHAN' with single indicator in PDF legend", async () => {
    const options: ExportOptions = {
      format: "pdf",
      selectedFloorIds: ["fl-sync-1"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: true,
      paperSize: "A3",
      orientation: "landscape",
      finalPageContent: sampleFinalContent,
      titleBlock: {
        projectName: "Legend Sync Residence",
        client: "Client A",
        preparedBy: "Designer",
        date: "2026-11-17",
        revision: "Rev 1.0",
        notes: "",
      },
    };

    const res = await exportToPdf(testProject, libraryMap, options);
    expect(res.success).toBe(true);

    const texts = recordedPdfTexts.map((t) => t.text);

    // FIXTURE LEGEND section title
    expect(texts).toContain("FIXTURE LEGEND");

    // Combined label appears as single string
    expect(texts).toContain("7W EVAN / 7W YOHAN");
    expect(texts).toContain("10W COLT");
    expect(texts).toContain("20W ORBIX");

    // Separate standalone labels should NOT appear as independent rows in legend
    const standaloneEvan = texts.filter((t) => t === "7W EVAN");
    expect(standaloneEvan.length).toBe(0);
    const standaloneYohan = texts.filter((t) => t === "7W YOHAN");
    expect(standaloneYohan.length).toBe(0);
  });

  it("3. Adding an option to a parent entry updates that row's combined text immediately", () => {
    const contentWithAddedOption: FinalPageContent = {
      ...sampleFinalContent,
      entries: [
        {
          ...sampleFinalContent.entries[0],
          options: [
            ...sampleFinalContent.entries[0].options,
            {
              id: "opt-nexus",
              name: "NEXUS",
              wattage: "8W",
              color: "#E06D85",
              symbol: "downlight",
            },
          ],
        },
        sampleFinalContent.entries[1],
        sampleFinalContent.entries[2],
      ],
    };

    const items = buildLegendItemsFromFinalContent(contentWithAddedOption, testProject, testFloor, libraryMap);
    expect(items.length).toBe(3);
    expect(items[0].label).toBe("7W EVAN / 7W YOHAN / 8W NEXUS");
  });

  it("4. Adding a new parent entry creates a new distinct legend row", () => {
    const floorWithSpark: Floor = {
      ...testFloor,
      fixtures: [
        ...(testFloor.fixtures ?? []),
        {
          id: "fx-spark-1",
          typeId: "lib-spark",
          model: "SPARK",
          wattage: 12,
          finish: "White",
          cct: "3000K",
          color: "#9C27B0",
          symbol: "cob",
          x: 400,
          y: 100,
        },
      ],
    };
    const projectWithSpark: Project = {
      ...testProject,
      floors: [floorWithSpark],
    };

    const contentWithNewEntry: FinalPageContent = {
      ...sampleFinalContent,
      entries: [
        ...sampleFinalContent.entries,
        {
          id: "entry-4",
          srNumber: 4,
          title: "SPARK",
          description: "Accent light",
          wattage: "12W",
          finish: "White",
          cct: "3000K",
          quantity: 2,
          color: "#9C27B0",
          symbol: "cob",
          options: [
            {
              id: "opt-spark",
              name: "SPARK",
              wattage: "12W",
              color: "#9C27B0",
              symbol: "cob",
            },
          ],
        },
      ],
    };

    const items = buildLegendItemsFromFinalContent(contentWithNewEntry, projectWithSpark, floorWithSpark, libraryMap);
    expect(items.length).toBe(4);
    expect(items[3].label).toBe("12W SPARK");
    expect(items[3].color).toBe("#9C27B0");
  });

  it("5. Removing an option from an entry updates the row to remaining option(s)", () => {
    // Remove YOHAN from entry 1 options
    const contentWithRemovedOption: FinalPageContent = {
      ...sampleFinalContent,
      entries: [
        {
          ...sampleFinalContent.entries[0],
          options: [sampleFinalContent.entries[0].options[0]], // only EVAN
        },
        sampleFinalContent.entries[1],
        sampleFinalContent.entries[2],
      ],
    };

    const items = buildLegendItemsFromFinalContent(contentWithRemovedOption, testProject, testFloor, libraryMap);
    expect(items.length).toBe(3);
    expect(items[0].label).toBe("7W EVAN");
    expect(items[1].label).toBe("10W COLT");
    expect(items[2].label).toBe("20W ORBIX");
  });

  it("6. Duplicate parent entries deduplicate into single legend row", () => {
    // Add another entry identical to COLT
    const contentWithDuplicate: FinalPageContent = {
      ...sampleFinalContent,
      entries: [
        ...sampleFinalContent.entries,
        {
          id: "entry-duplicate",
          srNumber: 4,
          title: "COLT Reused",
          description: "Reused COLT in hallway",
          wattage: "10W",
          finish: "Black",
          cct: "4000K",
          quantity: 3,
          color: "#528EC7",
          symbol: "spot",
          options: [
            {
              id: "opt-colt-reuse",
              name: "COLT",
              wattage: "10W",
              color: "#528EC7",
              symbol: "spot",
            },
          ],
        },
      ],
    };

    const items = buildLegendItemsFromFinalContent(contentWithDuplicate, testProject, testFloor, libraryMap);
    expect(items.length).toBe(3);
    const coltItems = items.filter((i) => i.label === "10W COLT");
    expect(coltItems.length).toBe(1);
  });

  it("7. Renaming an option updates the combined legend text directly", () => {
    const contentRenamed: FinalPageContent = {
      ...sampleFinalContent,
      entries: [
        {
          ...sampleFinalContent.entries[0],
          options: [
            {
              ...sampleFinalContent.entries[0].options[0],
              name: "EVAN PRO",
            },
            sampleFinalContent.entries[0].options[1],
          ],
        },
        sampleFinalContent.entries[1],
        sampleFinalContent.entries[2],
      ],
    };

    const items = buildLegendItemsFromFinalContent(contentRenamed, testProject, testFloor, libraryMap);
    expect(items[0].label).toBe("7W EVAN PRO / 7W YOHAN");
  });

  it("8. Reordering entries preserves the new parent entry sequence", () => {
    // Reverse entry order: ORBIX, COLT, then EVAN / YOHAN
    const contentReordered: FinalPageContent = {
      ...sampleFinalContent,
      entries: [
        sampleFinalContent.entries[2],
        sampleFinalContent.entries[1],
        sampleFinalContent.entries[0],
      ],
    };

    const items = buildLegendItemsFromFinalContent(contentReordered, testProject, testFloor, libraryMap);
    expect(items.length).toBe(3);
    expect(items[0].label).toBe("20W ORBIX");
    expect(items[1].label).toBe("10W COLT");
    expect(items[2].label).toBe("7W EVAN / 7W YOHAN");
  });

  it("9. Safeguards floor drawing raster from fixture product photos", async () => {
    const floorWithFixtureBg: Floor = {
      ...testFloor,
      background: {
        kind: "image",
        name: "product.png",
        mime: "image/png",
        sizeBytes: 1234,
        importedAt: new Date().toISOString(),
        storagePath: "fixtures/lib-evan/product.png",
        width: 800,
        height: 600,
      },
    };
    const raster = await loadFloorDrawingRaster(floorWithFixtureBg);
    expect(raster).toBeNull();
  });
});
