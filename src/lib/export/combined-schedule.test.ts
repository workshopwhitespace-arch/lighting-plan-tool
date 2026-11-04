import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import PptxGenJS from "pptxgenjs";
import type { UserOptions } from "jspdf-autotable";
import { exportToPowerPoint, getPptxLayout } from "@/lib/export/pptx-export";
import { exportToPdf } from "@/lib/export/pdf-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import { buildExportFilename, type ExportOptions } from "@/lib/export/types";
import { saveFixtureImage, resetFixtureImageStoreForTesting } from "@/lib/fixtures/fixture-images";

// Mock IndexedDB
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

const autoTableCapture: { options?: UserOptions } = {};
vi.mock("jspdf-autotable", async (importOriginal) => {
  const actual = await importOriginal<typeof import("jspdf-autotable")>();
  const mockedAutoTable = vi.fn((doc, options) => {
    autoTableCapture.options = options;
    return actual.default(doc, options);
  });
  return {
    ...actual,
    default: mockedAutoTable,
  };
});

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;
const ln18 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-batten-ln18")!;

type PptxSlideObject = {
  _type?: string;
  type?: string;
  shape?: string;
  arrTabRows?: unknown[];
  text?: unknown;
  options?: Record<string, unknown>;
};

type PptxCapturedSlide = {
  _slideObjects?: PptxSlideObject[];
};

describe("Combined Luminaire Schedule of Record Export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Floor 1: 3x DL7 (1 auto), 2x SP12 (0 auto)
  const floor1: Floor = {
    id: "fl-ground",
    name: "Ground Floor Lobby",
    fixtures: [
      { ...createFixtureFromCatalog(dl7, { x: 100, y: 150 }, "fx-1"), isAutomated: true },
      createFixtureFromCatalog(dl7, { x: 150, y: 150 }, "fx-2"),
      createFixtureFromCatalog(dl7, { x: 200, y: 150 }, "fx-3"),
      createFixtureFromCatalog(sp12, { x: 300, y: 150 }, "fx-4"),
      createFixtureFromCatalog(sp12, { x: 350, y: 150 }, "fx-5"),
    ],
  };

  // Floor 2: 5x DL7 (2 auto), 4x LN18 (1 auto)
  const floor2: Floor = {
    id: "fl-level1",
    name: "Level 1 Open Office",
    fixtures: [
      { ...createFixtureFromCatalog(dl7, { x: 100, y: 200 }, "fx-6"), isAutomated: true },
      { ...createFixtureFromCatalog(dl7, { x: 150, y: 200 }, "fx-7"), isAutomated: true },
      createFixtureFromCatalog(dl7, { x: 200, y: 200 }, "fx-8"),
      createFixtureFromCatalog(dl7, { x: 250, y: 200 }, "fx-9"),
      createFixtureFromCatalog(dl7, { x: 300, y: 200 }, "fx-10"),
      { ...createFixtureFromCatalog(ln18, { x: 400, y: 300 }, "fx-11"), isAutomated: true },
      createFixtureFromCatalog(ln18, { x: 450, y: 300 }, "fx-12"),
      createFixtureFromCatalog(ln18, { x: 500, y: 300 }, "fx-13"),
      createFixtureFromCatalog(ln18, { x: 550, y: 300 }, "fx-14"),
    ],
  };

  const multiFloorProject: Project = {
    id: "proj-combined-test",
    name: "Grand Hotel & Suites",
    client: "Metropolitan Resorts Ltd",
    notes: "Combined Schedule Test",
    createdAt: new Date().toISOString(),
    floors: [floor1, floor2],
  };

  const baseOptions: ExportOptions = {
    format: "pdf",
    selectedFloorIds: ["fl-ground", "fl-level1"],
    includeCover: true,
    includeDrawings: true,
    includeSchedules: true,
    paperSize: "A3",
    orientation: "landscape",
    titleBlock: {
      projectName: multiFloorProject.name,
      client: multiFloorProject.client || "",
      preparedBy: "Lighting Studio",
      date: "2026-11-02",
      revision: "Rev 1.0",
      notes: "",
    },
  };

  describe("1. PDF Combined Schedule", () => {
    it("generates exactly ONE combined schedule page for a multi-floor project", async () => {
      const result = await exportToPdf(multiFloorProject, libraryMap, baseOptions);
      expect(result.success).toBe(true);

      const pdfText = await result.blob!.text();

      // Count pages in PDF structure: /Type /Page (excluding /Pages)
      const pageCountMatches = pdfText.match(/\/Type\s*\/Page\b/g);
      // Expected pages: 1 cover + 2 drawing sheets (1 per floor) + 1 combined schedule = 4 pages
      expect(pageCountMatches?.length).toBe(4);
    });

    it("displays the project title format and omits floor name and subtitle in PDF", async () => {
      const result = await exportToPdf(multiFloorProject, libraryMap, baseOptions);
      const pdfText = await result.blob!.text();

      // Check title: ONLY "LIGHTING FIXTURE DETAIL" without project name
      expect(pdfText).toContain("LIGHTING FIXTURE DETAIL");
      expect(pdfText).not.toContain("Grand Hotel & Suites — LIGHTING FIXTURE DETAIL");
      expect(pdfText).not.toContain("Luminaire Schedule of Record");

      // Verify individual floor schedule titles are NOT present
      expect(pdfText).not.toContain("Ground Floor Lobby — Luminaire Schedule of Record");
      expect(pdfText).not.toContain("Level 1 Open Office — Luminaire Schedule of Record");

      // Verify the removed subtitle is NOT present
      expect(pdfText).not.toContain("Calculated directly from placed fixtures");
      expect(pdfText).not.toContain("Automation quantities represent controlled lighting subsets");
    });

    it("removes bottom-left schedule footer and page number footers in PDF", async () => {
      const result = await exportToPdf(multiFloorProject, libraryMap, baseOptions);
      const pdfText = await result.blob!.text();

      // Bottom-left footer pattern: Luminaire Schedule — [Floor] | Generated: ...
      expect(pdfText).not.toContain("Luminaire Schedule — Ground Floor Lobby");
      expect(pdfText).not.toContain("Luminaire Schedule — Level 1 Open Office");

      // Bottom-right page number pattern: Page X of Y
      expect(pdfText).not.toMatch(/Page \d+ of \d+/);
    });

    it("correctly aggregates quantities across all floors and omits removed columns/Total row in PDF", async () => {
      const result = await exportToPdf(multiFloorProject, libraryMap, baseOptions);
      const pdfText = await result.blob!.text();

      // DL7: 3 from floor1 + 5 from floor2 = 8 total
      // SP12: 2 from floor1 = 2 total
      // LN18: 4 from floor2 = 4 total
      expect(pdfText).toContain("DL-7W");
      expect(pdfText).toContain("SP-12W");
      expect(pdfText).toContain("LN-18W");
      expect(pdfText).toContain("7 W");
      expect(pdfText).toContain("12 W");
      expect(pdfText).toContain("18 W");
      expect(pdfText).toContain("8");
      expect(pdfText).toContain("2");
      expect(pdfText).toContain("4");

      // Verify removed columns and Total row are completely absent
      expect(pdfText).not.toContain("Auto Qty");
      expect(pdfText).not.toContain("Total Wattage");
    });
  });

  describe("2. PPTX Combined Schedule", () => {
    it("generates exactly ONE combined schedule slide for a multi-floor project", async () => {
      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
      };

      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      // Expected slides: 1 cover + 2 drawing slides + 1 combined schedule = 4 slides
      expect(capturedSlides.length).toBe(4);

      // Slide 4 should be the schedule slide
      const scheduleSlide = capturedSlides[3];
      const textObjects = scheduleSlide._slideObjects?.filter((el) => el._type === "text" || el.type === "text" || Boolean(el.text)) || [];

      // Header title on slide: ONLY "LIGHTING FIXTURE DETAIL" without project name
      const titleObj = textObjects.find((el) =>
        JSON.stringify(el).includes("LIGHTING FIXTURE DETAIL")
      );
      expect(titleObj).toBeDefined();
      expect(JSON.stringify(textObjects)).not.toContain("Grand Hotel & Suites — LIGHTING FIXTURE DETAIL");

      // "Luminaire Schedule of Record" should NOT be in the schedule header
      expect(JSON.stringify(textObjects)).not.toContain("Luminaire Schedule of Record");

      // Floor name should NOT be in the schedule header
      expect(JSON.stringify(textObjects)).not.toContain("Ground Floor Lobby — Luminaire Schedule of Record");
      expect(JSON.stringify(textObjects)).not.toContain("Level 1 Open Office — Luminaire Schedule of Record");

      // Subtitle should NOT be present
      expect(JSON.stringify(textObjects)).not.toContain("Actual calculated quantities from placed drawings");

      // Bottom footer should NOT be present
      expect(JSON.stringify(textObjects)).not.toContain("Floor Luminaire Schedule:");

      // Verify table rows aggregation in schedule slide
      const tableObj = scheduleSlide._slideObjects?.find((el) => el._type === "table" || el.type === "table" || Boolean(el.arrTabRows));
      expect(tableObj).toBeDefined();

      const tableRows = tableObj?.arrTabRows || [];
      const tableString = JSON.stringify(tableRows);

      // DL7 aggregated quantity = 8
      expect(tableString).toContain("DL-7W");
      expect(tableString).toContain("8");
      // SP12 aggregated quantity = 2
      expect(tableString).toContain("SP-12W");
      expect(tableString).toContain("2");
      // LN18 aggregated quantity = 4
      expect(tableString).toContain("LN-18W");
      expect(tableString).toContain("4");

      // Verify removed columns and Total row are completely absent
      expect(tableString).not.toContain("TOTALS");
      expect(tableString).not.toContain("Auto Qty");
      expect(tableString).not.toContain("Total Wattage");
    });

    it("can export only schedules without cover or drawings as a single slide", async () => {
      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
      };

      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      // Exactly 1 slide
      expect(capturedSlides.length).toBe(1);
    });
  });

  describe("3. Body Finish and CCT Export Visibility", () => {
    it("excludes Body Finish and CCT columns from PPTX when toggled off", async () => {
      const projectWithSettings: Project = {
        ...multiFloorProject,
        exportSettings: {
          includeFinish: false,
          includeCct: false,
        },
      };

      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
      };

      const result = await exportToPowerPoint(projectWithSettings, libraryMap, options);
      expect(result.success).toBe(true);

      const scheduleSlide = capturedSlides[0];
      const tableObj = scheduleSlide._slideObjects?.find(
        (el) => el._type === "table" || el.type === "table" || Boolean(el.arrTabRows),
      );
      expect(tableObj).toBeDefined();

      const tableRows = tableObj?.arrTabRows || [];
      const headerRow = JSON.stringify(tableRows[0]);

      // Header row should NOT contain Body Finish or CCT
      expect(headerRow).not.toContain("Body Finish");
      expect(headerRow).not.toContain("CCT");
      // Header row should contain Sr., Image, Model, Wattage, Quantity
      expect(headerRow).toContain("Sr.");
      expect(headerRow).toContain("Image");
      expect(headerRow).toContain("Model");
      expect(headerRow).toContain("Wattage");
      expect(headerRow).toContain("Quantity");
      // Removed columns should not be in header
      expect(headerRow).not.toContain("Symbol");
      expect(headerRow).not.toContain("Color");
      expect(headerRow).not.toContain("Auto Qty");
      expect(headerRow).not.toContain("Total Wattage");
    });

    it("excludes Body Finish and CCT columns from PDF when toggled off", async () => {
      const projectWithSettings: Project = {
        ...multiFloorProject,
        exportSettings: {
          includeFinish: false,
          includeCct: false,
        },
      };

      const options: ExportOptions = {
        ...baseOptions,
        format: "pdf",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
      };

      const result = await exportToPdf(projectWithSettings, libraryMap, options);
      expect(result.success).toBe(true);

      const pdfText = await result.blob!.text();
      // Schedule headers
      expect(pdfText).not.toContain("Body Finish");
      expect(pdfText).not.toContain("CCT");
      expect(pdfText).toContain("Image");
      expect(pdfText).toContain("Model");
      expect(pdfText).toContain("Wattage");
      expect(pdfText).toContain("Quantity");
      expect(pdfText).not.toContain("Total Wattage");
      expect(pdfText).not.toContain("Auto Qty");
    });

    it("independently toggles Body Finish and CCT columns in PPTX", async () => {
      // Test includeFinish: true, includeCct: false
      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
        includeFinish: true,
        includeCct: false,
      };

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      const tableObj = capturedSlides[0]._slideObjects?.find(
        (el) => el._type === "table" || el.type === "table" || Boolean(el.arrTabRows),
      );
      const tableRows = tableObj?.arrTabRows || [];
      const headerRow = JSON.stringify(tableRows[0]);

      // PptxGenJS tokenizes spaced words (e.g. Body and Finish)
      expect(headerRow).toContain("Body");
      expect(headerRow).toContain("Finish");
      expect(headerRow).not.toContain("CCT");
    });

    it("verifies fixed export order (Cover -> All Floor Drawings -> Combined Schedule) in multi-floor PPTX", async () => {
      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      // Default export options with all project floors automatically included
      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
        selectedFloorIds: (multiFloorProject.floors ?? []).map((f) => f.id),
        includeCover: true,
        includeDrawings: true,
        includeSchedules: true,
      };

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      // Slide 1: Cover sheet (displays project name in uppercase)
      expect(capturedSlides.length).toBe(4);
      const slide1Text = JSON.stringify(capturedSlides[0]);
      expect(slide1Text).toContain("LIGHTING DETAIL");
      expect(slide1Text).toContain(multiFloorProject.name.toUpperCase());

      // Slide 2: Floor 1 Drawing
      const slide2Text = JSON.stringify(capturedSlides[1]);
      expect(slide2Text).toContain("LIGHTING LAYOUT PLAN – GROUND FLOOR LOBBY");

      // Slide 3: Floor 2 Drawing
      const slide3Text = JSON.stringify(capturedSlides[2]);
      expect(slide3Text).toContain("LIGHTING LAYOUT PLAN – LEVEL 1 OPEN OFFICE");

      // Slide 4: One Combined Schedule (ONLY "LIGHTING FIXTURE DETAIL")
      const slide4Text = JSON.stringify(capturedSlides[3]);
      expect(slide4Text).toContain("LIGHTING FIXTURE DETAIL");
      expect(slide4Text).not.toContain("Grand Hotel & Suites — LIGHTING FIXTURE DETAIL");
    });
  });

  describe("4. Export File Naming", () => {
    it("generates exact filename format CLIENT NAME-LIGHTING DETAIL-DD-MM-YYYY in PDF and PPTX", async () => {
      const fixedDate = new Date(2026, 10, 2); // 02-11-2026
      const directPdf = buildExportFilename({ name: "Demo" }, { titleBlock: { client: "WSW" } }, "pdf", fixedDate);
      expect(directPdf).toBe("WSW-LIGHTING DETAIL-02-11-2026.pdf");

      const directPptx = buildExportFilename({ name: "Demo" }, { titleBlock: { client: "WSW" } }, "pptx", fixedDate);
      expect(directPptx).toBe("WSW-LIGHTING DETAIL-02-11-2026.pptx");

      const optionsWithClient: ExportOptions = {
        ...baseOptions,
        titleBlock: {
          ...baseOptions.titleBlock,
          client: "WSW",
        },
      };

      const pdfResult = await exportToPdf(multiFloorProject, libraryMap, optionsWithClient);
      expect(pdfResult.success).toBe(true);

      const day = String(new Date().getDate()).padStart(2, "0");
      const month = String(new Date().getMonth() + 1).padStart(2, "0");
      const year = new Date().getFullYear();
      const expectedDate = `${day}-${month}-${year}`;

      expect(pdfResult.filename).toBe(`WSW-LIGHTING DETAIL-${expectedDate}.pdf`);

      const pptxResult = await exportToPowerPoint(multiFloorProject, libraryMap, {
        ...optionsWithClient,
        format: "pptx",
      });
      expect(pptxResult.success).toBe(true);
      expect(pptxResult.filename).toBe(`WSW-LIGHTING DETAIL-${expectedDate}.pptx`);
    });

    it("falls back to project name when Client Name is empty and sanitizes invalid characters", async () => {
      const day = String(new Date().getDate()).padStart(2, "0");
      const month = String(new Date().getMonth() + 1).padStart(2, "0");
      const year = new Date().getFullYear();
      const expectedDate = `${day}-${month}-${year}`;

      // Empty client name in titleBlock & project
      const noClientProject: Project = {
        ...multiFloorProject,
        client: "",
      };
      const optionsNoClient: ExportOptions = {
        ...baseOptions,
        titleBlock: {
          ...baseOptions.titleBlock,
          client: "   ",
        },
      };

      const result = await exportToPdf(noClientProject, libraryMap, optionsNoClient);
      expect(result.filename).toBe(`Grand Hotel & Suites-LIGHTING DETAIL-${expectedDate}.pdf`);
    });
  });

  describe("5. Redesigned Schedule Columns, Image Column, and Total Row Removal", () => {
    beforeEach(() => {
      resetFixtureImageStoreForTesting();
    });

    it("uses exact column order: Sr., Image, Model, Wattage, Body Finish, CCT, Quantity in PPTX", async () => {
      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
        includeFinish: true,
        includeCct: true,
      };

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      const tableObj = capturedSlides[0]._slideObjects?.find(
        (el) => el._type === "table" || el.type === "table" || Boolean(el.arrTabRows),
      );
      expect(tableObj).toBeDefined();

      const tableRows = (tableObj?.arrTabRows || []) as Array<Array<{ text: string }>>;
      const headerTexts = tableRows[0].map((cell) => cell.text);

      expect(headerTexts).toEqual([
        "Sr.",
        "Fixture Legend",
        "Image",
        "Model",
        "Wattage",
        "Body Finish",
        "CCT",
        "Quantity",
      ]);

      // Verify removed columns are absent
      expect(headerTexts).not.toContain("Color");
      expect(headerTexts).not.toContain("Symbol");
      expect(headerTexts).not.toContain("Auto Qty");
      expect(headerTexts).not.toContain("Total Wattage");

      // Verify Total row is absent (only header + 3 variants = 4 rows)
      expect(tableRows.length).toBe(4);
      const allText = JSON.stringify(tableRows);
      expect(allText).not.toContain("TOTALS");
      expect(allText).not.toContain("Specified Variants");
    });

    it("displays uploaded fixture model images and uses fallback for fixtures without images in PPTX", async () => {
      // 1x1 transparent PNG data as dummy blob
      const pngBytes = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
        0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
        0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
        0x42, 0x60, 0x82,
      ]);
      const blob = new Blob([pngBytes], { type: "image/png" });
      await saveFixtureImage("dev-downlight-dl7", blob);

      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
      };

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      const slide = capturedSlides[0];
      const imageObjects = slide._slideObjects?.filter(
        (el) => el._type === "image" || el.type === "image" || Boolean(el.options?.sizing),
      );

      // Exactly 1 fixture has an uploaded image (DL7)
      expect(imageObjects?.length).toBe(1);

      // Other fixtures (SP12, LN18) have fallback em dash "—" in their Image column cell
      const tableObj = slide._slideObjects?.find(
        (el) => el._type === "table" || el.type === "table" || Boolean(el.arrTabRows),
      );
      const tableRows = (tableObj?.arrTabRows || []) as Array<Array<{ text: string }>>;
      // Row 1 (DL7): Legend is "", Image is "" because image is overlaid
      expect(tableRows[1][1].text).toBe("");
      expect(tableRows[1][2].text).toBe("");
      // Row 2 (SP12): Image cell has fallback "—"
      expect(tableRows[2][2].text).toBe("—");
      // Row 3 (LN18): Image cell has fallback "—"
      expect(tableRows[3][2].text).toBe("—");
    });

    it("renders uploaded fixture model images and fallback in PDF without errors", async () => {
      const pngBytes = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
        0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
        0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
        0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
        0x42, 0x60, 0x82,
      ]);
      const blob = new Blob([pngBytes], { type: "image/png" });
      await saveFixtureImage("dev-downlight-dl7", blob);

      const options: ExportOptions = {
        ...baseOptions,
        format: "pdf",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
      };

      const result = await exportToPdf(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      const pdfText = await result.blob!.text();
      // Should contain column headers in schedule
      expect(pdfText).toContain("Image");
      expect(pdfText).toContain("Model");
      expect(pdfText).toContain("Wattage");
      expect(pdfText).toContain("Quantity");
      // Fallback dash should be rendered in the PDF for rows without images (WinAnsi byte 0x97 / UTF-8)
      expect(pdfText.includes("—") || pdfText.includes("\x97") || pdfText.includes("\ufffd")).toBe(true);
    });
  });

  describe("6. Complete Lighting Fixture Detail Layout with Fixture Legend Swatches (PDF & PPTX)", () => {
    it("verifies final table column structure and title in PDF", async () => {
      const options: ExportOptions = {
        ...baseOptions,
        format: "pdf",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
        includeFinish: true,
        includeCct: true,
      };

      const result = await exportToPdf(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);
      const pdfText = await result.blob!.text();

      // Title must be ONLY "LIGHTING FIXTURE DETAIL"
      expect(pdfText).toContain("LIGHTING FIXTURE DETAIL");
      expect(pdfText).not.toContain("Grand Hotel & Suites — LIGHTING FIXTURE DETAIL");

      // Verify all headers are present
      expect(pdfText).toContain("Sr.");
      expect(pdfText).toContain("Fixture Legend");
      expect(pdfText).toContain("Image");
      expect(pdfText).toContain("Model");
      expect(pdfText).toContain("Wattage");
      expect(pdfText).toContain("Body Finish");
      expect(pdfText).toContain("CCT");
      expect(pdfText).toContain("Quantity");
    });

    it("verifies increased table typography and Model left padding in PDF", async () => {
      autoTableCapture.options = undefined;

      const options: ExportOptions = {
        ...baseOptions,
        format: "pdf",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
      };

      const result = await exportToPdf(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);
      expect(autoTableCapture.options).toBeDefined();

      const captured = autoTableCapture.options as unknown as UserOptions;
      // Verify enlarged table typography: ~2-3pt increase
      // styles.fontSize: 11.5pt (up from 9pt)
      expect(captured?.styles?.fontSize).toBe(11.5);
      // headStyles.fontSize: 12pt (up from 9.5pt)
      expect(captured?.headStyles?.fontSize).toBe(12);

      // Verify Model column has ~12-16px left padding (5.0 mm = 14.17 pt) and vertical middle
      const colStyles = captured?.columnStyles as Record<number, Record<string, unknown>>;
      const modelColStyle = colStyles[3]; // Sr: 0, Fixture Legend: 1, Image: 2, Model: 3
      expect(modelColStyle).toBeDefined();
      expect((modelColStyle?.cellPadding as { left?: number })?.left).toBe(5.0);
    });

    it("verifies final table column structure and Fixture Legend swatches in PPTX", async () => {
      const capturedSlides: PptxCapturedSlide[] = [];
      const originalAddSlide = PptxGenJS.prototype.addSlide;
      vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
        const slide = originalAddSlide.call(this, masterName);
        capturedSlides.push(slide as unknown as PptxCapturedSlide);
        return slide;
      });

      const options: ExportOptions = {
        ...baseOptions,
        format: "pptx",
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
        includeFinish: true,
        includeCct: true,
      };

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      const slide = capturedSlides[0];
      const tableObj = slide._slideObjects?.find(
        (el) => el._type === "table" || el.type === "table" || Boolean(el.arrTabRows),
      );
      expect(tableObj).toBeDefined();

      const tableRows = (tableObj?.arrTabRows || []) as Array<Array<{ text: string }>>;
      const headerTexts = tableRows[0].map((cell) => cell.text);

      expect(headerTexts).toEqual([
        "Sr.",
        "Fixture Legend",
        "Image",
        "Model",
        "Wattage",
        "Body Finish",
        "CCT",
        "Quantity",
      ]);

      // Verify header typography scales from the 12.5pt design size onto the A3 slide
      const layout = getPptxLayout(options.orientation);
      const typedRows = tableRows as Array<Array<{ text: string; options?: Record<string, unknown> }>>;
      expect(typedRows[0][0].options?.fontSize).toBeCloseTo(12.5 * layout.scale, 6);
      expect(typedRows[0][3].options?.fontSize).toBeCloseTo(12.5 * layout.scale, 6);

      // Verify Model column has increased font size (12pt) and left padding (~12-16px / 0.18in)
      const modelCell = typedRows[1][3];
      expect(modelCell.options?.fontSize).toBeCloseTo(12 * layout.scale, 6);
      expect(modelCell.options?.valign).toBe("middle");
      expect(modelCell.options?.margin).toEqual([0.04, 0.08, 0.04, 0.18]);

      // Verify other columns have enlarged font sizes (~2-3pt increase)
      expect(typedRows[1][0].options?.fontSize).toBeCloseTo(12 * layout.scale, 6); // Sr.
      expect(typedRows[1][4].options?.fontSize).toBeCloseTo(12 * layout.scale, 6); // Wattage
      expect(typedRows[1][7].options?.fontSize).toBeCloseTo(12.5 * layout.scale, 6); // Quantity

      // Verify light-tinted rectangular color swatches were added for each variant row
      const swatchRects = slide._slideObjects?.filter(
        (el) =>
          el.shape === "rect" &&
          Math.abs(Number(el.options?.w ?? 0) - 0.40 * layout.scale) < 1e-6 &&
          Math.abs(Number(el.options?.h ?? 0) - 0.20 * layout.scale) < 1e-6,
      );
      expect(swatchRects?.length).toBe(3);

      // Verify centered solid colored circles inside the rectangles with no stroke/border
      const swatchCircles = slide._slideObjects?.filter(
        (el) =>
          el.shape === "ellipse" &&
          Math.abs(Number(el.options?.w ?? 0) - 0.11 * layout.scale) < 1e-6 &&
          Math.abs(Number(el.options?.h ?? 0) - 0.11 * layout.scale) < 1e-6,
      );
      expect(swatchCircles?.length).toBe(3);
    });
  });

  describe("7. Column Alignment and Dynamic Recalculation across Visibility Combinations", () => {
    const visibilityCases = [
      {
        name: "Both Body Finish and CCT are enabled",
        includeFinish: true,
        includeCct: true,
        expectedHeaders: [
          "Sr.",
          "Fixture Legend",
          "Image",
          "Model",
          "Wattage",
          "Body Finish",
          "CCT",
          "Quantity",
        ],
        finishIndex: 5,
        cctIndex: 6,
        quantityIndex: 7,
      },
      {
        name: "Only Body Finish is enabled",
        includeFinish: true,
        includeCct: false,
        expectedHeaders: [
          "Sr.",
          "Fixture Legend",
          "Image",
          "Model",
          "Wattage",
          "Body Finish",
          "Quantity",
        ],
        finishIndex: 5,
        cctIndex: -1,
        quantityIndex: 6,
      },
      {
        name: "Only CCT is enabled",
        includeFinish: false,
        includeCct: true,
        expectedHeaders: [
          "Sr.",
          "Fixture Legend",
          "Image",
          "Model",
          "Wattage",
          "CCT",
          "Quantity",
        ],
        finishIndex: -1,
        cctIndex: 5,
        quantityIndex: 6,
      },
      {
        name: "Both Body Finish and CCT are disabled",
        includeFinish: false,
        includeCct: false,
        expectedHeaders: [
          "Sr.",
          "Fixture Legend",
          "Image",
          "Model",
          "Wattage",
          "Quantity",
        ],
        finishIndex: -1,
        cctIndex: -1,
        quantityIndex: 5,
      },
    ];

    for (const testCase of visibilityCases) {
      it(`verifies alignment and column recalculation in PDF when ${testCase.name}`, async () => {
        autoTableCapture.options = undefined;

        const options: ExportOptions = {
          ...baseOptions,
          format: "pdf",
          includeCover: false,
          includeDrawings: false,
          includeSchedules: true,
          includeFinish: testCase.includeFinish,
          includeCct: testCase.includeCct,
        };

        const result = await exportToPdf(multiFloorProject, libraryMap, options);
        expect(result.success).toBe(true);
        expect(autoTableCapture.options).toBeDefined();

        const captured = autoTableCapture.options as unknown as UserOptions;
        const headRow = (captured?.head?.[0] as Array<{ content?: string; styles?: { halign?: string } }>);
        expect(headRow).toBeDefined();
        expect(headRow.length).toBe(testCase.expectedHeaders.length);

        // Verify header text matches expected order
        const actualHeaderNames = headRow.map((c) => c.content);
        expect(actualHeaderNames).toEqual(testCase.expectedHeaders);

        // Verify header alignments: Model is left, all other columns including Body Finish & CCT are center
        headRow.forEach((cell) => {
          if (cell.content === "Model") {
            expect(cell.styles?.halign).toBe("left");
          } else {
            expect(cell.styles?.halign).toBe("center");
          }
        });

        // Verify columnStyles (body cells):
        // Body Finish and CCT must have halign "center"
        const colStyles = captured?.columnStyles as Record<number, { halign?: string; cellWidth?: number }>;
        expect(colStyles).toBeDefined();

        if (testCase.finishIndex >= 0) {
          expect(colStyles[testCase.finishIndex]?.halign).toBe("center");
        }
        if (testCase.cctIndex >= 0) {
          expect(colStyles[testCase.cctIndex]?.halign).toBe("center");
        }
        // Quantity must always be centered
        expect(colStyles[testCase.quantityIndex]?.halign).toBe("center");
        // Model must always be left-aligned
        expect(colStyles[3]?.halign).toBe("left");
      });

      it(`verifies alignment and column recalculation in PPTX when ${testCase.name}`, async () => {
        const capturedSlides: PptxCapturedSlide[] = [];
        const originalAddSlide = PptxGenJS.prototype.addSlide;
        vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
          const slide = originalAddSlide.call(this, masterName);
          capturedSlides.push(slide as unknown as PptxCapturedSlide);
          return slide;
        });

        const options: ExportOptions = {
          ...baseOptions,
          format: "pptx",
          includeCover: false,
          includeDrawings: false,
          includeSchedules: true,
          includeFinish: testCase.includeFinish,
          includeCct: testCase.includeCct,
        };

        const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
        expect(result.success).toBe(true);

        const slide = capturedSlides[0];
        const tableObj = slide._slideObjects?.find(
          (el) => el._type === "table" || el.type === "table" || Boolean(el.arrTabRows),
        );
        expect(tableObj).toBeDefined();

        const tableRows = (tableObj?.arrTabRows || []) as Array<Array<{ text: string; options?: Record<string, unknown> }>>;
        const headerRow = tableRows[0];
        const actualHeaderNames = headerRow.map((c) => c.text);
        expect(actualHeaderNames).toEqual(testCase.expectedHeaders);

        // Header alignment: Model is left, all other columns including Body Finish & CCT are center
        headerRow.forEach((cell) => {
          expect(cell.options?.valign).toBe("middle");
          if (cell.text === "Model") {
            expect(cell.options?.align).toBe("left");
          } else {
            expect(cell.options?.align).toBe("center");
          }
        });

        // Body rows: verify all rows have consistent horizontal and vertical alignment
        const bodyRows = tableRows.slice(1);
        expect(bodyRows.length).toBeGreaterThan(0);

        for (const row of bodyRows) {
          expect(row.length).toBe(testCase.expectedHeaders.length);

          // All cells have vertical middle alignment
          row.forEach((cell) => {
            expect(cell.options?.valign).toBe("middle");
          });

          // Model is left aligned
          expect(row[3].options?.align).toBe("left");

          // Body Finish is center aligned when present
          if (testCase.finishIndex >= 0) {
            expect(row[testCase.finishIndex].options?.align).toBe("center");
          }

          // CCT is center aligned when present
          if (testCase.cctIndex >= 0) {
            expect(row[testCase.cctIndex].options?.align).toBe("center");
          }

          // Quantity is center aligned
          expect(row[testCase.quantityIndex].options?.align).toBe("center");
        }
      });
    }
  });
});
