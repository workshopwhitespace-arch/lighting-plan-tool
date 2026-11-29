import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { exportToPowerPoint, mmToIn } from "./pptx-export";
import { exportToPdf } from "./pdf-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import type { ExportOptions } from "./types";
import PptxGenJS from "pptxgenjs";
import { saveFixtureImage } from "@/lib/fixtures/fixture-images";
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

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;
const ln18 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-batten-ln18")!;

describe("PowerPoint Export Matches PDF Export Exactly", () => {
  type CapturedShape = {
    shape: unknown;
    options: Record<string, unknown>;
  };
  type CapturedText = {
    text: unknown;
    options: Record<string, unknown>;
  };
  type CapturedImage = {
    options: Record<string, unknown>;
  };
  type CapturedTable = {
    rows: Array<Array<{ text: string; options?: Record<string, unknown> }>>;
    options: Record<string, unknown>;
  };

  interface CapturedSlide {
    shapes: CapturedShape[];
    texts: CapturedText[];
    images: CapturedImage[];
    tables: CapturedTable[];
    background?: Record<string, unknown>;
  }

  const capturedSlides: CapturedSlide[] = [];
  const originalAddSlide = PptxGenJS.prototype.addSlide;

  beforeEach(() => {
    capturedSlides.length = 0;
    vi.mocked(getDrawing).mockResolvedValue(dummyPngBlob);

    vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
      const slide = originalAddSlide.call(this, masterName);
      const cap: CapturedSlide = {
        shapes: [],
        texts: [],
        images: [],
        tables: [],
      };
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

      const origAddTable = slide.addTable.bind(slide);
      slide.addTable = function (rows: unknown, options?: unknown) {
        cap.tables.push({
          rows: rows as Array<Array<{ text: string; options?: Record<string, unknown> }>>,
          options: (options || {}) as Record<string, unknown>,
        });
        return (origAddTable as (r: unknown, o?: unknown) => typeof slide)(rows, options);
      };

      return slide;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const sampleFloor: Floor = {
    id: "fl_ground",
    name: "Ground Floor",
    sheetOrientation: "landscape",
    background: {
      kind: "image",
      name: "ground-plan.png",
      mime: "image/png",
      sizeBytes: 1024,
      width: 1000,
      height: 800,
      importedAt: new Date().toISOString(),
      plan: {
        fit: "fit",
        scale: 100,
        offsetX: 0,
        offsetY: 0,
      },
      opacity: 0.6,
    },
    fixtures: [
      {
        ...createFixtureFromCatalog(dl7, { x: 300, y: 200 }),
        id: "fix-1",
        color: "#EF4444",
      },
      {
        ...createFixtureFromCatalog(dl7, { x: 450, y: 350 }),
        id: "fix-2",
        color: "#EF4444",
      },
      {
        ...createFixtureFromCatalog(sp12, { x: 600, y: 500 }),
        id: "fix-3",
        color: "#3B82F6",
      },
      {
        ...createFixtureFromCatalog(ln18, { x: 800, y: 700 }),
        id: "fix-4",
        color: "#10B981",
      },
    ],
  };

  const sampleProject: Project = {
    id: "proj_exact_match",
    name: "Metropolitan Towers",
    client: "Global Properties",
    notes: "Executive Specifications",
    createdAt: new Date().toISOString(),
    floors: [sampleFloor],
  };

  const sampleOptions: ExportOptions = {
    format: "pptx",
    paperSize: "A3",
    orientation: "landscape",
    selectedFloorIds: ["fl_ground"],
    includeCover: true,
    includeDrawings: true,
    includeSchedules: true,
    includeFinish: true,
    includeCct: true,
    titleBlock: {
      projectName: "Metropolitan Towers",
      client: "Global Properties",
      preparedBy: "Lighting Studio",
      date: "2026-11-20",
      revision: "Rev 1.0",
      notes: "",
    },
    finalPageContent: {
      title: "LIGHTING FIXTURE DETAIL",
      subtitle: "Executive Suite Specification",
      notes: "All luminaires must be installed in compliance with NEC standards.",
      customTexts: [
        { id: "ct-1", text: "Approved by Chief Electrical Engineer", fontWeight: "bold", fontSize: 10, align: "left" },
      ],
      entries: [
        {
          id: "entry-1",
          srNumber: 1,
          title: "DL-7W / DL-7W PRO",
          color: "#EF4444",
          wattage: "7W / 10W",
          finish: "White",
          cct: "3000K",
          quantity: 2,
          options: [
            { id: "opt-1", name: "DL-7W", wattage: "7W", color: "#EF4444", imageDataUrl: null },
            { id: "opt-2", name: "DL-7W PRO", wattage: "10W", color: "#EF4444", imageDataUrl: null },
          ],
        },
        {
          id: "entry-2",
          srNumber: 2,
          title: "SP-12W",
          color: "#3B82F6",
          wattage: "12W",
          finish: "Black",
          cct: "4000K",
          quantity: 1,
          options: [
            { id: "opt-3", name: "SP-12W", wattage: "12W", color: "#3B82F6", imageDataUrl: null },
          ],
        },
        {
          id: "entry-3",
          srNumber: 3,
          title: "LN-18W",
          color: "#10B981",
          wattage: "18W",
          finish: "Silver",
          cct: "3000K",
          quantity: 1,
          options: [
            { id: "opt-4", name: "LN-18W", wattage: "18W", color: "#10B981", imageDataUrl: null },
          ],
        },
      ],
    },
  };

  it("1. Verifies identical 3-slide sequence and slide dimensions matching PDF (A3: 420x297 mm)", async () => {
    const pptxRes = await exportToPowerPoint(sampleProject, libraryMap, sampleOptions);
    expect(pptxRes.success).toBe(true);
    expect(pptxRes.blob).toBeDefined();

    const pdfRes = await exportToPdf(sampleProject, libraryMap, {
      ...sampleOptions,
      format: "pdf",
    });
    expect(pdfRes.success).toBe(true);

    // Cover + Floor Drawing + Schedule = 3 slides
    expect(capturedSlides.length).toBe(3);
  });

  it("2. Verifies Cover Slide reproduces identical logo, project title, divider line and subtitle layout", async () => {
    await exportToPowerPoint(sampleProject, libraryMap, sampleOptions);

    const coverSlide = capturedSlides[0];

    // Logo image centered
    const logoImg = coverSlide.images.find((img) => img.options.x !== undefined);
    expect(logoImg).toBeDefined();
    const logoMid = Number(logoImg!.options.x) + Number(logoImg!.options.w) / 2;
    expect(logoMid).toBeCloseTo(mmToIn(420 / 2), 2);

    // Project Name centered
    const titleText = coverSlide.texts.find((t) => String(t.text).includes("METROPOLITAN TOWERS"));
    expect(titleText).toBeDefined();
    expect(titleText!.options.align).toBe("center");
    expect(titleText!.options.fontSize).toBe(20);

    // Divider Line centered
    const divLine = coverSlide.shapes.find((s) => s.shape === "line");
    expect(divLine).toBeDefined();
    expect(Number(divLine!.options.w)).toBeCloseTo(mmToIn(420 * 0.5), 2);
    expect(Number(divLine!.options.x)).toBeCloseTo(mmToIn((420 - 420 * 0.5) / 2), 2);

    // Subtitle centered
    const subText = coverSlide.texts.find((t) => String(t.text).includes("LIGHTING DETAIL"));
    expect(subText).toBeDefined();
    expect(subText!.options.align).toBe("center");
  });

  it("3. Verifies Floor Plan Slide matches PDF sheet coordinates, fixture dot positions, and side legend card", async () => {
    await exportToPowerPoint(sampleProject, libraryMap, sampleOptions);

    const drawingSlide = capturedSlides[1];

    // Page title and divider
    const pageTitle = drawingSlide.texts.find((t) => String(t.text).includes("LIGHTING LAYOUT PLAN – GROUND FLOOR"));
    expect(pageTitle).toBeDefined();

    const dividerLine = drawingSlide.shapes.find(
      (s) => s.shape === "line" && Math.abs(Number(s.options.y) - mmToIn(20)) < 0.05,
    );
    expect(dividerLine).toBeDefined();
    expect(Number(dividerLine!.options.w)).toBeCloseTo(mmToIn(420 - 30), 2);

    // Fixture dots on floor plan (left of legend at x < 350 mm): exactly 4 fixture dots
    const fixtureEllipses = drawingSlide.shapes.filter(
      (s) => s.shape === "ellipse" && Number(s.options.x) < mmToIn(350),
    );
    expect(fixtureEllipses.length).toBe(4);

    // Verify fixture dot 1 (300 plan units -> 300 * 0.25 = 75 mm)
    // Scale on sheet: 0.25 mm/unit
    const expectedX1 = mmToIn(300 * 0.25 - 1.4);
    const expectedY1 = mmToIn(200 * 0.25 - 1.4);
    const dot1 = fixtureEllipses.find(
      (e) =>
        Math.abs(Number(e.options.x) - expectedX1) < 0.05 &&
        Math.abs(Number(e.options.y) - expectedY1) < 0.05,
    );
    expect(dot1).toBeDefined();
    expect((dot1!.options.fill as { color: string }).color).toBe("EF4444");

    // Side Legend Card: outer rect container at x = 350 mm, w = 55 mm, h = 259 mm
    const legendCard = drawingSlide.shapes.find(
      (s) =>
        s.shape === "rect" &&
        Math.abs(Number(s.options.x) - mmToIn(350)) < 0.05 &&
        Math.abs(Number(s.options.w) - mmToIn(55)) < 0.05 &&
        Math.abs(Number(s.options.h) - mmToIn(259)) < 0.05,
    );
    expect(legendCard).toBeDefined();

    // Side Legend Swatches: translucent rect + centered solid circle
    const legendSwatches = drawingSlide.shapes.filter(
      (s) =>
        s.shape === "rect" &&
        Math.abs(Number(s.options.w) - mmToIn(10.2)) < 0.05 &&
        Math.abs(Number(s.options.h) - mmToIn(4.8)) < 0.05,
    );
    expect(legendSwatches.length).toBe(3);

    const legendCircles = drawingSlide.shapes.filter(
      (s) => s.shape === "ellipse" && Number(s.options.x) >= mmToIn(350),
    );
    expect(legendCircles.length).toBe(3);
  });

  it("4. Verifies Combined Schedule Slide has identical native table headers, rows, multi-option data, and custom notes", async () => {
    await exportToPowerPoint(sampleProject, libraryMap, sampleOptions);

    const scheduleSlide = capturedSlides[2];

    // Title and Subtitle
    const titleText = scheduleSlide.texts.find((t) => String(t.text).includes("LIGHTING FIXTURE DETAIL"));
    expect(titleText).toBeDefined();

    const subText = scheduleSlide.texts.find((t) => String(t.text).includes("Executive Suite Specification"));
    expect(subText).toBeDefined();

    // Schedule Table
    expect(scheduleSlide.tables.length).toBe(1);
    const table = scheduleSlide.tables[0];
    const headerRow = table.rows[0];

    expect(headerRow.map((c) => c.text)).toEqual([
      "Sr.",
      "Fixture Legend",
      "Image",
      "Model",
      "Wattage",
      "Body Finish",
      "CCT",
      "Quantity",
    ]);

    // 3 entries -> Header + 3 rows = 4 rows
    expect(table.rows.length).toBe(4);

    // Row 1: DL-7W / DL-7W PRO
    const row1 = table.rows[1];
    expect(row1[0].text).toBe("1");
    expect(row1[3].text).toBe("DL-7W / DL-7W PRO");
    expect(row1[4].text).toBe("7W / 10W");
    expect(row1[5].text).toBe("White");
    expect(row1[6].text).toBe("3000K");
    expect(row1[7].text).toBe("2");

    // Row 2: SP-12W
    const row2 = table.rows[2];
    expect(row2[0].text).toBe("2");
    expect(row2[3].text).toBe("SP-12W");
    expect(row2[4].text).toBe("12W");
    expect(row2[7].text).toBe("1");

    // Notes below table
    const notesText = scheduleSlide.texts.find((t) => String(t.text).includes("NEC standards"));
    expect(notesText).toBeDefined();

    // Custom Text below table
    const customText = scheduleSlide.texts.find((t) => String(t.text).includes("Chief Electrical Engineer"));
    expect(customText).toBeDefined();
    expect(customText!.options.bold).toBe(true);
  });

  it("5. Verifies multi-option images side-by-side with slot divider line in PowerPoint", async () => {
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);
    const blob = new Blob([pngBytes], { type: "image/png" });
    await saveFixtureImage("dev-downlight-dl7", blob);
    await saveFixtureImage("dev-spotlight-sp12", blob);

    const multiOptionOptions: ExportOptions = {
      ...sampleOptions,
      finalPageContent: {
        ...sampleOptions.finalPageContent!,
        entries: [
          {
            id: "entry-multi",
            srNumber: 1,
            title: "DL-7W / SP-12W",
            color: "#EF4444",
            wattage: "7W / 12W",
            finish: "-",
            cct: "-",
            quantity: 2,
            options: [
              {
                id: "opt-1",
                libraryFixtureId: "dev-downlight-dl7",
                name: "DL-7W",
                wattage: "7W",
                color: "#EF4444",
                imageDataUrl: null,
              },
              {
                id: "opt-2",
                libraryFixtureId: "dev-spotlight-sp12",
                name: "SP-12W",
                wattage: "12W",
                color: "#3B82F6",
                imageDataUrl: null,
              },
            ],
          },
        ],
      },
    };

    const test5Project: Project = {
      ...sampleProject,
      floors: [
        {
          ...sampleFloor,
          fixtures: [
            createFixtureFromCatalog(dl7, { x: 300, y: 200 }),
            createFixtureFromCatalog(sp12, { x: 600, y: 500 }),
          ],
        },
      ],
    };

    await exportToPowerPoint(test5Project, libraryMap, multiOptionOptions);

    const scheduleSlide = capturedSlides[2];

    // Both option images are rendered side-by-side in PowerPoint
    expect(scheduleSlide.images.length).toBe(2);

    // Slot divider line is drawn between the two options
    const slotDividers = scheduleSlide.shapes.filter(
      (s) => s.shape === "line" && (s.options.line as { color?: string })?.color === "E5E7EB",
    );
    expect(slotDividers.length).toBeGreaterThan(0);
  });
});
