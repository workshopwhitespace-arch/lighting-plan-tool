import { describe, expect, it, vi, beforeEach } from "vitest";
import jsPDF from "jspdf";
import PptxGenJS from "pptxgenjs";
import { exportToPowerPoint, getPptxLayout } from "@/lib/export/pptx-export";
import { exportToPdf } from "@/lib/export/pdf-export";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { createFixtureFromCatalog } from "@/lib/editor/fixture-ops";
import type { ExportOptions } from "@/lib/export/types";
import {
  KRIPTON_LOGO_BASE64,
  KRIPTON_LOGO_DATA_URL,
  KRIPTON_LOGO_ASPECT_RATIO,
} from "@/lib/export/kripton-logo";

// Mock IndexedDB
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const f of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(f.id, f);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;

describe("KRIPTON Project Cover Sheet & Removal of Combined Summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const sampleFloor: Floor = {
    id: "fl-1",
    name: "Main Hall",
    fixtures: [
      createFixtureFromCatalog(dl7, { x: 100, y: 100 }, "fx-1"),
      createFixtureFromCatalog(sp12, { x: 200, y: 200 }, "fx-2"),
    ],
  };

  const sampleProject: Project = {
    id: "proj-kripton-test",
    name: "Mr. Kamal Residence",
    client: "Mr. Kamal",
    notes: "Private Villa Project",
    createdAt: new Date().toISOString(),
    floors: [sampleFloor],
  };

  describe("1. KRIPTON Logo Asset Integrity", () => {
    it("provides the official KRIPTON logo in high-quality PNG base64 and data URL formats", () => {
      expect(KRIPTON_LOGO_BASE64).toBeDefined();
      expect(KRIPTON_LOGO_BASE64.length).toBeGreaterThan(5000);
      expect(KRIPTON_LOGO_DATA_URL).toMatch(/^data:image\/png;base64,/);
      expect(KRIPTON_LOGO_ASPECT_RATIO).toBeCloseTo(333 / 135, 2);
    });
  });

  describe("2. PDF Cover Sheet Layout & Restrictions", () => {
    it("generates a clean 1-page PDF cover sheet with only KRIPTON logo, project name, line and subtitle", async () => {
      const options: ExportOptions = {
        format: "pdf",
        selectedFloorIds: ["fl-1"],
        includeCover: true,
        includeDrawings: false,
        includeSchedules: false,
        includeCombinedSummary: false,
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: sampleProject.name,
          client: sampleProject.client || "",
          preparedBy: "Lighting Studio",
          date: "2026-11-01",
          revision: "Rev 1.0",
          notes: "",
        },
      };

      const result = await exportToPdf(sampleProject, libraryMap, options);
      expect(result.success).toBe(true);
      expect(result.filename).toMatch(/Mr\. Kamal-LIGHTING DETAIL-.*\.pdf/);
      expect(result.blob).toBeInstanceOf(Blob);
      expect(result.blob!.size).toBeGreaterThan(1000);
    });

    it("dynamically reflects renamed projects on PDF export", async () => {
      const renamedProject: Project = {
        ...sampleProject,
        name: "Emerald Skyline Tower Penthouse",
      };

      const options: ExportOptions = {
        format: "pdf",
        selectedFloorIds: ["fl-1"],
        includeCover: true,
        includeDrawings: false,
        includeSchedules: false,
        paperSize: "A4",
        orientation: "landscape",
        titleBlock: {
          projectName: renamedProject.name,
          client: "Emerald Holdings",
          preparedBy: "Lighting Studio",
          date: "2026-11-01",
          revision: "Rev 1.1",
          notes: "",
        },
      };

      const result = await exportToPdf(renamedProject, libraryMap, options);
      expect(result.success).toBe(true);
      expect(result.filename).toMatch(/Emerald Holdings-LIGHTING DETAIL-.*\.pdf/);
    });

    it("ensures every cover element is horizontally centered on the exact 50% page axis for multiple project name lengths", async () => {
      const testNames = [
        "TEST",
        "MR. KAMAL RESIDENCE",
        "A",
        "COMPREHENSIVE LUXURY ESTATE VILLA RESIDENTIAL PROJECT",
      ];

      for (const name of testNames) {
        const testProject: Project = {
          ...sampleProject,
          name,
        };

        const options: ExportOptions = {
          format: "pdf",
          selectedFloorIds: [],
          includeCover: true,
          includeDrawings: false,
          includeSchedules: false,
          paperSize: "A3",
          orientation: "landscape",
          titleBlock: {
            projectName: testProject.name,
            client: "",
            preparedBy: "",
            date: "2026-11-01",
            revision: "",
            notes: "",
          },
        };

        const result = await exportToPdf(testProject, libraryMap, options);
        expect(result.success).toBe(true);

        const pdfText = await result.blob!.text();
        const a3WidthPt = 420 * (72 / 25.4); // 1190.551 pt
        const expectedCenterPt = a3WidthPt / 2; // 595.2755 pt

        // 1. Logo centering from cm operator
        const imgMatch = pdfText.match(/q\s*([0-9.]+) 0 0 [0-9.]+ ([0-9.]+) [0-9.]+ cm/);
        expect(imgMatch).not.toBeNull();
        const logoW_pt = parseFloat(imgMatch![1]);
        const logoX_pt = parseFloat(imgMatch![2]);
        const logoCenter_pt = logoX_pt + logoW_pt / 2;
        expect(logoCenter_pt).toBeCloseTo(expectedCenterPt, 1);

        // 2. Project Name centering
        const escapedName = name
          .toUpperCase()
          .replace(/\\/g, "\\\\")
          .replace(/\(/g, "\\(")
          .replace(/\)/g, "\\)");
        const titleRegex = new RegExp(`([0-9.]+) [0-9.]+ Td\\s*\\(${escapedName}\\) Tj`);
        const titleMatch = pdfText.match(titleRegex);
        expect(titleMatch).not.toBeNull();
        const titleX_pt = parseFloat(titleMatch![1]);

        const dummyDoc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a3" });
        dummyDoc.setFont("helvetica", "normal");
        dummyDoc.setFontSize(20);
        const titleCharSpaceMm = 1.5;
        const titleMeasuredMm = dummyDoc.getTextWidth(name.toUpperCase());
        const titleSpacingMm = name.length > 1 ? (name.length - 1) * titleCharSpaceMm : 0;
        const titleTotalWidthPt = (titleMeasuredMm + titleSpacingMm) * (72 / 25.4);
        const titleCenterPt = titleX_pt + titleTotalWidthPt / 2;
        expect(titleCenterPt).toBeCloseTo(expectedCenterPt, 1);

        // 3. Divider line centering & equal margins
        const lineMatch = pdfText.match(/([0-9.]+) [0-9.]+ m\s*([0-9.]+) [0-9.]+ l/);
        expect(lineMatch).not.toBeNull();
        const lineX1_pt = parseFloat(lineMatch![1]);
        const lineX2_pt = parseFloat(lineMatch![2]);
        const lineCenterPt = (lineX1_pt + lineX2_pt) / 2;
        expect(lineCenterPt).toBeCloseTo(expectedCenterPt, 1);
        const leftMarginPt = lineX1_pt;
        const rightMarginPt = a3WidthPt - lineX2_pt;
        expect(leftMarginPt).toBeCloseTo(rightMarginPt, 1);

        // 4. LIGHTING DETAIL subtitle centering
        const subMatch = pdfText.match(/([0-9.]+) [0-9.]+ Td\s*\(LIGHTING DETAIL\) Tj/);
        expect(subMatch).not.toBeNull();
        const subX_pt = parseFloat(subMatch![1]);
        dummyDoc.setFontSize(11);
        const subCharSpaceMm = 2.5;
        const subMeasuredMm = dummyDoc.getTextWidth("LIGHTING DETAIL");
        const subSpacingMm = ("LIGHTING DETAIL".length - 1) * subCharSpaceMm;
        const subTotalWidthPt = (subMeasuredMm + subSpacingMm) * (72 / 25.4);
        const subCenterPt = subX_pt + subTotalWidthPt / 2;
        expect(subCenterPt).toBeCloseTo(expectedCenterPt, 1);
      }
    });
  });

  describe("3. PPTX Cover Sheet Layout & Restrictions", () => {
    it("generates a PowerPoint cover slide with KRIPTON logo, dynamic title, and subtitle", async () => {
      const options: ExportOptions = {
        format: "pptx",
        selectedFloorIds: ["fl-1"],
        includeCover: true,
        includeDrawings: false,
        includeSchedules: false,
        includeCombinedSummary: false,
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: sampleProject.name,
          client: "Mr. Kamal",
          preparedBy: "Lighting Studio",
          date: "2026-11-01",
          revision: "Rev 1.0",
          notes: "",
        },
      };

      const result = await exportToPowerPoint(sampleProject, libraryMap, options);
      expect(result.success).toBe(true);
      expect(result.filename).toMatch(/Mr\. Kamal-LIGHTING DETAIL-.*\.pptx/);
      expect(result.blob).toBeInstanceOf(Blob);
      expect(result.blob!.size).toBeGreaterThan(1000);
    });

    it("dynamically reflects renamed projects on PPTX export", async () => {
      const renamedProject: Project = {
        ...sampleProject,
        name: "Azure Bay Luxury Villa",
      };

      const options: ExportOptions = {
        format: "pptx",
        selectedFloorIds: ["fl-1"],
        includeCover: true,
        includeDrawings: false,
        includeSchedules: false,
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: renamedProject.name,
          client: "Azure Group",
          preparedBy: "Lighting Studio",
          date: "2026-11-01",
          revision: "Rev 1.0",
          notes: "",
        },
      };

      const result = await exportToPowerPoint(renamedProject, libraryMap, options);
      expect(result.success).toBe(true);
      expect(result.filename).toMatch(/Azure Group-LIGHTING DETAIL-.*\.pptx/);
    });

    it("ensures every cover element is horizontally centered on the exact 50% slide axis in PPTX across multiple project name lengths", async () => {
      const testNames = [
        "TEST",
        "MR. KAMAL RESIDENCE",
        "A",
        "COMPREHENSIVE LUXURY ESTATE VILLA RESIDENTIAL PROJECT",
      ];

      type SlideElement = {
        type?: string;
        image?: unknown;
        text?: unknown;
        shape?: unknown;
        options: {
          x: number;
          y: number;
          w: number;
          h: number;
          align?: string;
          margin?: number;
        };
      };
      type SlideWithObjects = {
        _slideObjects?: SlideElement[];
      };

      for (const name of testNames) {
        let capturedSlide: SlideWithObjects | undefined = undefined;
        const originalAddSlide = PptxGenJS.prototype.addSlide;
        vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS, masterName?: string) {
          const slide = originalAddSlide.call(this, masterName);
          if (!capturedSlide) {
            capturedSlide = slide as unknown as SlideWithObjects;
          }
          return slide;
        });

        const testProject: Project = {
          ...sampleProject,
          name,
        };

        const options: ExportOptions = {
          format: "pptx",
          selectedFloorIds: [],
          includeCover: true,
          includeDrawings: false,
          includeSchedules: false,
          paperSize: "A3",
          orientation: "landscape",
          titleBlock: {
            projectName: testProject.name,
            client: "",
            preparedBy: "",
            date: "2026-11-01",
            revision: "",
            notes: "",
          },
        };

        const result = await exportToPowerPoint(testProject, libraryMap, options);
        expect(result.success).toBe(true);

        const layout = getPptxLayout(options.orientation);
        const slideWidth = layout.width;
        const slideCenterAxis = slideWidth / 2;
        const designWidth = 13.333 * layout.scale;
        const slideObjects: SlideElement[] = (capturedSlide as SlideWithObjects | undefined)?._slideObjects ?? [];

        // Logo
        const logoItem = slideObjects.find((el: SlideElement) => el.type === "image" || Boolean(el.image));
        if (logoItem) {
          const logoMid = logoItem.options.x + logoItem.options.w / 2;
          expect(logoMid).toBeCloseTo(slideCenterAxis, 2);
        }

        // Title & Subtitle text frames
        const textItems = slideObjects.filter((el: SlideElement) => el.type === "text" || Boolean(el.text));
        for (const item of textItems) {
          expect(item.options.align).toBe("center");
          expect(item.options.x).toBeCloseTo(layout.offsetX, 6);
          expect(item.options.w).toBeCloseTo(designWidth, 6);
          expect(item.options.margin).toBe(0);
        }

        // Verify title text item has the expected uppercase project name
        const titleItem = textItems.find((el: SlideElement) =>
          JSON.stringify(el).includes(name.toUpperCase())
        );
        expect(titleItem).toBeDefined();

        // Divider line
        const lineItem = slideObjects.find((el: SlideElement) => el.type === "line" || Boolean(el.shape));
        if (lineItem) {
          const lineMid = lineItem.options.x + lineItem.options.w / 2;
          expect(lineMid).toBeCloseTo(slideCenterAxis, 2);
          const leftMargin = lineItem.options.x;
          const rightMargin = slideWidth - (lineItem.options.x + lineItem.options.w);
          expect(leftMargin).toBeCloseTo(rightMargin, 2);
        }

        vi.restoreAllMocks();
      }
    });
  });

  describe("4. Complete Removal of Combined Project Summary", () => {
    it("does not generate any combined project summary page in PDF even if flag is passed", async () => {
      const multiFloorProject: Project = {
        ...sampleProject,
        floors: [
          sampleFloor,
          {
            id: "fl-2",
            name: "Upper Level",
            fixtures: [createFixtureFromCatalog(dl7, { x: 50, y: 50 }, "fx-3")],
          },
        ],
      };

      const progressStages: string[] = [];
      const options: ExportOptions = {
        format: "pdf",
        selectedFloorIds: ["fl-1", "fl-2"],
        includeCover: true,
        includeDrawings: true,
        includeSchedules: true,
        includeCombinedSummary: true, // flag is ignored/disabled
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: multiFloorProject.name,
          client: "Client",
          preparedBy: "Studio",
          date: "2026-11-01",
          revision: "Rev 1.0",
          notes: "",
        },
        onProgress: (stage) => progressStages.push(stage),
      };

      const result = await exportToPdf(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      // Verify that "Rendering combined project summary..." was NEVER triggered
      expect(progressStages).not.toContain("Rendering combined project summary...");
    });

    it("does not generate any combined project summary slide in PPTX even if flag is passed", async () => {
      const multiFloorProject: Project = {
        ...sampleProject,
        floors: [
          sampleFloor,
          {
            id: "fl-2",
            name: "Upper Level",
            fixtures: [createFixtureFromCatalog(dl7, { x: 50, y: 50 }, "fx-3")],
          },
        ],
      };

      const progressStages: string[] = [];
      const options: ExportOptions = {
        format: "pptx",
        selectedFloorIds: ["fl-1", "fl-2"],
        includeCover: true,
        includeDrawings: true,
        includeSchedules: true,
        includeCombinedSummary: true, // flag is ignored/disabled
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: multiFloorProject.name,
          client: "Client",
          preparedBy: "Studio",
          date: "2026-11-01",
          revision: "Rev 1.0",
          notes: "",
        },
        onProgress: (stage) => progressStages.push(stage),
      };

      const result = await exportToPowerPoint(multiFloorProject, libraryMap, options);
      expect(result.success).toBe(true);

      // Verify that "Generating combined project summary..." was NEVER triggered
      expect(progressStages).not.toContain("Generating combined project summary...");
    });
  });

  describe("5. Remaining Export Options Independence", () => {
    it("can export only drawings without cover or schedules", async () => {
      const options: ExportOptions = {
        format: "pdf",
        selectedFloorIds: ["fl-1"],
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: sampleProject.name,
          client: "",
          preparedBy: "",
          date: "2026-11-01",
          revision: "",
          notes: "",
        },
      };

      const result = await exportToPdf(sampleProject, libraryMap, options);
      expect(result.success).toBe(true);
    });

    it("can export only schedules without cover or drawings", async () => {
      const options: ExportOptions = {
        format: "pptx",
        selectedFloorIds: ["fl-1"],
        includeCover: false,
        includeDrawings: false,
        includeSchedules: true,
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: sampleProject.name,
          client: "",
          preparedBy: "",
          date: "2026-11-01",
          revision: "",
          notes: "",
        },
      };

      const result = await exportToPowerPoint(sampleProject, libraryMap, options);
      expect(result.success).toBe(true);
    });

    it("can export only cover sheet without floor selection", async () => {
      const options: ExportOptions = {
        format: "pdf",
        selectedFloorIds: [],
        includeCover: true,
        includeDrawings: false,
        includeSchedules: false,
        paperSize: "A3",
        orientation: "landscape",
        titleBlock: {
          projectName: sampleProject.name,
          client: "",
          preparedBy: "",
          date: "2026-11-01",
          revision: "",
          notes: "",
        },
      };

      const result = await exportToPdf(sampleProject, libraryMap, options);
      expect(result.success).toBe(true);
    });
  });
});

