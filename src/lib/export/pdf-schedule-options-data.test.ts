import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import {
  deriveEntryWattage,
  formatWattage,
  reconcileFinalPageContentWithProject,
  buildFinalPageContentFromProject,
  buildLegendItemsFromFinalContent,
  type FinalPageContent,
} from "./final-page-types";
import { exportToPdf } from "./pdf-export";
import type { Project, Floor } from "@/lib/projects";
import type { FixtureInstance } from "@/lib/editor/types";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";

// Mock 1x1 base64 transparent PNG images for test fixtures
const SPARK_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const DION_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SOFY_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==";
const BLAZE_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+A8AAQUBAScY42YAAAABJRU5ErkJggg==";
const ORBIX_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AARAAB/wGA17o2AAAAAElFTkSuQmCC";
const COLT_IMAGE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwGA6f59+AAAAABJRU5ErkJggg==";

describe("PDF Schedule: Complete Data Flow, Grouped Option Wattages, and Option Images", () => {
  const libraryEntries: FixtureLibraryEntry[] = [
    {
      id: "lib-spark",
      model: "SPARK",
      family: "01 THEO SERIES",
      series: "01 THEO SERIES",
      description: "Recessed architectural downlight",
      symbol: "downlight",
      wattages: [12],
      imageUrl: SPARK_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: "lib-dion",
      model: "DION",
      family: "02 MIKRO SERIES",
      series: "02 MIKRO SERIES",
      description: "Commercial COB downlight",
      symbol: "cob",
      wattages: [15],
      imageUrl: DION_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: "lib-sofy",
      model: "SOFY",
      family: "02 MIKRO SERIES",
      series: "02 MIKRO SERIES",
      description: "Wide beam COB fixture",
      symbol: "cob",
      wattages: [20],
      imageUrl: SOFY_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: "lib-blaze",
      model: "BLAZE",
      family: "03 NOWA SERIES",
      series: "03 NOWA SERIES",
      description: "High-output accent fixture",
      symbol: "spot",
      wattages: [18],
      imageUrl: BLAZE_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: "lib-orbix",
      model: "ORBIX",
      family: "04 SIGNATURE SERIES",
      series: "04 SIGNATURE SERIES",
      description: "Circular surface luminaire",
      symbol: "surface",
      wattages: [24],
      imageUrl: ORBIX_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: "lib-colt",
      model: "COLT",
      family: "05 CLASSIC SERIES",
      series: "05 CLASSIC SERIES",
      description: "Precision track spotlight",
      symbol: "spot",
      wattages: [10],
      imageUrl: COLT_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: "lib-custom-no-img",
      model: "CUSTOM_NO_IMG",
      family: "06 CORE SERIES",
      series: "06 CORE SERIES",
      description: "Custom fixture without image or wattage",
      symbol: "downlight",
      wattages: [],
      imageUrl: undefined,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];

  const libraryMap = new Map<string, FixtureLibraryEntry>(
    libraryEntries.map((e) => [e.id, e]),
  );
  // Also index by model name
  libraryEntries.forEach((e) => libraryMap.set(e.model, e));

  it("1. formatWattage and deriveEntryWattage correctly format individual and grouped option wattages", () => {
    expect(formatWattage("12")).toBe("12W");
    expect(formatWattage("15W")).toBe("15W");
    expect(formatWattage("")).toBe("");
    expect(formatWattage(undefined)).toBe("");
    expect(formatWattage("—")).toBe("");

    // Single option
    expect(deriveEntryWattage([{ id: "o1", name: "SPARK", wattage: "12W" }])).toBe("12W");

    // Multiple options with distinct wattages: "12W / 15W"
    expect(
      deriveEntryWattage([
        { id: "o1", name: "SPARK", wattage: "12W" },
        { id: "o2", name: "DION", wattage: "15W" },
      ]),
    ).toBe("12W / 15W");

    // Multiple options where one has missing wattage: "12W / —"
    expect(
      deriveEntryWattage([
        { id: "o1", name: "SPARK", wattage: "12W" },
        { id: "o2", name: "DION", wattage: "" },
      ]),
    ).toBe("12W / —");

    // Fixture with completely missing wattage returns "—"
    expect(
      deriveEntryWattage([
        { id: "o1", name: "CUSTOM", wattage: "" },
      ]),
    ).toBe("—");
  });

  it("2. Reconciles 5-entry schedule with options (SPARK / DION, DION / SOFY, BLAZE, ORBIX, COLT) and safe placeholder for missing image", async () => {
    const floorFixtures: FixtureInstance[] = [
      // 3 placements of SPARK
      { id: "fx-s1", model: "SPARK", typeId: "lib-spark", wattage: 12, color: "#EF4444", symbol: "downlight", finish: "White", cct: "3000K", x: 10, y: 10 },
      { id: "fx-s2", model: "SPARK", typeId: "lib-spark", wattage: 12, color: "#EF4444", symbol: "downlight", finish: "White", cct: "3000K", x: 20, y: 10 },
      { id: "fx-s3", model: "SPARK", typeId: "lib-spark", wattage: 12, color: "#EF4444", symbol: "downlight", finish: "White", cct: "3000K", x: 30, y: 10 },
      // 2 placements of DION
      { id: "fx-d1", model: "DION", typeId: "lib-dion", wattage: 15, color: "#3B82F6", symbol: "cob", finish: "Black", cct: "4000K", x: 40, y: 20 },
      { id: "fx-d2", model: "DION", typeId: "lib-dion", wattage: 15, color: "#3B82F6", symbol: "cob", finish: "Black", cct: "4000K", x: 50, y: 20 },
      // 1 placement of BLAZE
      { id: "fx-b1", model: "BLAZE", typeId: "lib-blaze", wattage: 18, color: "#10B981", symbol: "spot", finish: "Bronze", cct: "2700K", x: 60, y: 30 },
      // 4 placements of ORBIX
      { id: "fx-o1", model: "ORBIX", typeId: "lib-orbix", wattage: 24, color: "#F59E0B", symbol: "surface", finish: "White", cct: "3000K", x: 70, y: 40 },
      { id: "fx-o2", model: "ORBIX", typeId: "lib-orbix", wattage: 24, color: "#F59E0B", symbol: "surface", finish: "White", cct: "3000K", x: 80, y: 40 },
      { id: "fx-o3", model: "ORBIX", typeId: "lib-orbix", wattage: 24, color: "#F59E0B", symbol: "surface", finish: "White", cct: "3000K", x: 90, y: 40 },
      { id: "fx-o4", model: "ORBIX", typeId: "lib-orbix", wattage: 24, color: "#F59E0B", symbol: "surface", finish: "White", cct: "3000K", x: 100, y: 40 },
      // 2 placements of COLT
      { id: "fx-c1", model: "COLT", typeId: "lib-colt", wattage: 10, color: "#8B5CF6", symbol: "spot", finish: "Black", cct: "3000K", x: 110, y: 50 },
      { id: "fx-c2", model: "COLT", typeId: "lib-colt", wattage: 10, color: "#8B5CF6", symbol: "spot", finish: "Black", cct: "3000K", x: 120, y: 50 },
      // 1 placement of CUSTOM_NO_IMG
      { id: "fx-cust1", model: "CUSTOM_NO_IMG", typeId: "lib-custom-no-img", wattage: 0, color: "#64748B", symbol: "downlight", finish: "Custom", cct: "3000K", x: 130, y: 60 },
    ];

    const floor: Floor = {
      id: "floor-1",
      name: "Main Gallery",
      fixtures: floorFixtures,
      modelColors: {
        SPARK: { hex: "#EF4444", paletteIndex: 0 },
        DION: { hex: "#3B82F6", paletteIndex: 1 },
        BLAZE: { hex: "#10B981", paletteIndex: 2 },
        ORBIX: { hex: "#F59E0B", paletteIndex: 3 },
        COLT: { hex: "#8B5CF6", paletteIndex: 4 },
        CUSTOM_NO_IMG: { hex: "#64748B", paletteIndex: 5 },
      },
    };

    const project: Project = {
      id: "proj-options-test",
      name: "Options & Schedule Test Gallery",
      client: "Gallery Client",
      notes: "Test project notes",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      floors: [floor],
    };

    // User's Final Page Editor state with configured options:
    // Entry 1: SPARK / DION
    // Entry 2: DION / SOFY
    // Entry 3: BLAZE
    // Entry 4: ORBIX
    // Entry 5: COLT
    // Entry 6: CUSTOM_NO_IMG (no image, no wattage)
    const existingDraft: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL",
      subtitle: "Comprehensive Fixture Schedule",
      entries: [
        {
          id: "entry_1",
          srNumber: 1,
          title: "SPARK / DION",
          color: "#EF4444",
          symbol: "downlight",
          wattage: "12W / 15W",
          quantity: 3,
          options: [
            { id: "opt_1a", name: "SPARK", libraryFixtureId: "lib-spark", wattage: "12W", imageDataUrl: SPARK_IMAGE, color: "#EF4444", symbol: "downlight" },
            { id: "opt_1b", name: "DION", libraryFixtureId: "lib-dion", wattage: "15W", imageDataUrl: null, color: "#3B82F6", symbol: "cob" },
          ],
        },
        {
          id: "entry_2",
          srNumber: 2,
          title: "DION / SOFY",
          color: "#3B82F6",
          symbol: "cob",
          wattage: "15W / 20W",
          quantity: 2,
          options: [
            { id: "opt_2a", name: "DION", libraryFixtureId: "lib-dion", wattage: "15W", imageDataUrl: DION_IMAGE, color: "#3B82F6", symbol: "cob" },
            { id: "opt_2b", name: "SOFY", libraryFixtureId: "lib-sofy", wattage: "20W", imageDataUrl: null, color: "#3B82F6", symbol: "cob" },
          ],
        },
        {
          id: "entry_3",
          srNumber: 3,
          title: "BLAZE",
          color: "#10B981",
          symbol: "spot",
          wattage: "18W",
          quantity: 1,
          options: [
            { id: "opt_3a", name: "BLAZE", libraryFixtureId: "lib-blaze", wattage: "18W", imageDataUrl: BLAZE_IMAGE, color: "#10B981", symbol: "spot" },
          ],
        },
        {
          id: "entry_4",
          srNumber: 4,
          title: "ORBIX",
          color: "#F59E0B",
          symbol: "surface",
          wattage: "24W",
          quantity: 4,
          options: [
            { id: "opt_4a", name: "ORBIX", libraryFixtureId: "lib-orbix", wattage: "24W", imageDataUrl: ORBIX_IMAGE, color: "#F59E0B", symbol: "surface" },
          ],
        },
        {
          id: "entry_5",
          srNumber: 5,
          title: "COLT",
          color: "#8B5CF6",
          symbol: "spot",
          wattage: "10W",
          quantity: 2,
          options: [
            { id: "opt_5a", name: "COLT", libraryFixtureId: "lib-colt", wattage: "10W", imageDataUrl: COLT_IMAGE, color: "#8B5CF6", symbol: "spot" },
          ],
        },
        {
          id: "entry_6",
          srNumber: 6,
          title: "CUSTOM_NO_IMG",
          color: "#64748B",
          symbol: "downlight",
          wattage: "",
          quantity: 1,
          options: [
            { id: "opt_6a", name: "CUSTOM_NO_IMG", libraryFixtureId: "lib-custom-no-img", wattage: "", imageDataUrl: null, color: "#64748B", symbol: "downlight" },
          ],
        },
      ],
      includeFinish: false,
      includeCct: false,
    };

    const reconciled = await reconcileFinalPageContentWithProject(project, libraryMap, existingDraft);

    // Exactly 6 entries preserved: All 5 scenario fixtures + 1 custom fixture without image
    expect(reconciled.entries).toHaveLength(6);

    const entry1 = reconciled.entries[0];
    expect(entry1.title).toBe("SPARK / DION");
    expect(entry1.wattage).toBe("12W / 15W");
    expect(entry1.quantity).toBe(3);
    expect(entry1.options).toHaveLength(2);
    // Option 1 has SPARK's image, Option 2 has DION's image (NEVER SPARK's image!)
    expect(entry1.options[0].imageDataUrl).toBe(SPARK_IMAGE);
    expect(entry1.options[1].imageDataUrl).toBe(DION_IMAGE);
    expect(entry1.options[1].imageDataUrl).not.toBe(entry1.options[0].imageDataUrl);

    const entry2 = reconciled.entries[1];
    expect(entry2.title).toBe("DION / SOFY");
    expect(entry2.wattage).toBe("15W / 20W");
    expect(entry2.quantity).toBe(2);
    expect(entry2.options).toHaveLength(2);
    // Option 1 has DION's image, Option 2 has SOFY's image
    expect(entry2.options[0].imageDataUrl).toBe(DION_IMAGE);
    expect(entry2.options[1].imageDataUrl).toBe(SOFY_IMAGE);
    expect(entry2.options[1].imageDataUrl).not.toBe(entry2.options[0].imageDataUrl);

    const entry3 = reconciled.entries[2];
    expect(entry3.title).toBe("BLAZE");
    expect(entry3.wattage).toBe("18W");
    expect(entry3.quantity).toBe(1);

    const entry4 = reconciled.entries[3];
    expect(entry4.title).toBe("ORBIX");
    expect(entry4.wattage).toBe("24W");
    expect(entry4.quantity).toBe(4);

    const entry5 = reconciled.entries[4];
    expect(entry5.title).toBe("COLT");
    expect(entry5.wattage).toBe("10W");
    expect(entry5.quantity).toBe(2);

    const entry6 = reconciled.entries[5];
    expect(entry6.title).toBe("CUSTOM_NO_IMG");
    // Wattage genuinely missing: formatted as "—"
    expect(entry6.wattage).toBe("—");
    expect(entry6.quantity).toBe(1);
    expect(entry6.options[0].imageDataUrl).toBeNull();

    // Floor Plan Legend items: each entry has single indicator with parent's drawing color
    const legendItems = buildLegendItemsFromFinalContent(reconciled, project, floor, libraryMap);
    expect(legendItems.length).toBeGreaterThanOrEqual(5);

    // Export PDF to verify complete render with no exceptions
    const exportResult = await exportToPdf(project, libraryMap, {
      quality: "small",
      format: "pdf",
      paperSize: "A4",
      orientation: "landscape",
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: false,
      includeCct: false,
      selectedFloorIds: [floor.id],
      titleBlock: {
        projectName: project.name,
        client: project.client || "Client",
        preparedBy: "Lighting Designer",
        date: "2026-11-19",
        revision: "01",
        notes: "Notes",
      },
      finalPageContent: reconciled,
    });

    expect(exportResult.success).toBe(true);
    expect(exportResult.blob).toBeDefined();

    const SCREENSHOTS_DIR = "C:/Users/SHIVAM/.gemini/antigravity/brain/48415bc7-b386-4972-b67c-dc55a67aafa9/screenshots";
    if (!fs.existsSync(SCREENSHOTS_DIR)) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    const pdfBuffer = Buffer.from(await exportResult.blob!.arrayBuffer());
    fs.writeFileSync(path.join(SCREENSHOTS_DIR, "spark-dion-options-exported.pdf"), pdfBuffer);

    const pdfDoc = await pdfjs.getDocument({
      data: new Uint8Array(pdfBuffer),
    }).promise;

    // Must generate Cover (1) + Floor Plan (2) + Lighting Fixture Detail schedule (3)
    expect(pdfDoc.numPages).toBe(3);

    const schedulePage = await pdfDoc.getPage(3);
    const textContent = await schedulePage.getTextContent();
    const allStrings = textContent.items
      .map((item) => ("str" in item ? String(item.str) : ""))
      .join(" ");

    // Verify all fixture model titles appear on schedule page
    expect(allStrings).toContain("LIGHTING FIXTURE DETAIL");
    expect(allStrings).toContain("SPARK / DION");
    expect(allStrings).toContain("DION / SOFY");
    expect(allStrings).toContain("BLAZE");
    expect(allStrings).toContain("ORBIX");
    expect(allStrings).toContain("COLT");
    expect(allStrings).toContain("CUSTOM_NO_IMG");

    // Verify grouped option wattages appear on schedule page
    expect(allStrings).toContain("12W / 15W");
    expect(allStrings).toContain("15W / 20W");
    expect(allStrings).toContain("18W");
    expect(allStrings).toContain("24W");
    expect(allStrings).toContain("10W");

    // Verify quantities appear on schedule page
    expect(allStrings).toContain("3");
    expect(allStrings).toContain("4");
  });

  it("3. Row 1: SPARK / DION and Row 2: DION retain respective wattage and quantity in PDF export with no blank cells", async () => {
    // Floor plan has 4 placements of SPARK
    const floorFixtures: FixtureInstance[] = [
      { id: "f1", model: "SPARK", typeId: "lib-spark", wattage: 1, color: "#EF4444", symbol: "downlight", finish: "White", cct: "3000K", x: 10, y: 10 },
      { id: "f2", model: "SPARK", typeId: "lib-spark", wattage: 1, color: "#EF4444", symbol: "downlight", finish: "White", cct: "3000K", x: 20, y: 10 },
      { id: "f3", model: "SPARK", typeId: "lib-spark", wattage: 1, color: "#EF4444", symbol: "downlight", finish: "White", cct: "3000K", x: 30, y: 10 },
      { id: "f4", model: "SPARK", typeId: "lib-spark", wattage: 1, color: "#EF4444", symbol: "downlight", finish: "White", cct: "3000K", x: 40, y: 10 },
    ];

    const floor: Floor = {
      id: "floor-spark",
      name: "Gallery Hall",
      fixtures: floorFixtures,
      modelColors: {
        SPARK: { hex: "#EF4444", paletteIndex: 0 },
        DION: { hex: "#3B82F6", paletteIndex: 1 },
      },
    };

    const project: Project = {
      id: "proj-spark-dion",
      name: "SPARK & DION Options Test",
      client: "Test Client",
      notes: "Testing options data mapping",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      floors: [floor],
    };

    // Final Page Editor content with:
    // Row 1: SPARK / DION — Wattage 1W / 7W, Quantity 4
    // Row 2: DION — Wattage 7W, Quantity 4
    const finalPageDraft: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL",
      entries: [
        {
          id: "entry_1",
          srNumber: 1,
          title: "SPARK / DION",
          color: "#EF4444",
          symbol: "downlight",
          wattage: "1W / 7W",
          quantity: 4,
          options: [
            { id: "opt_1a", name: "SPARK", libraryFixtureId: "lib-spark", wattage: "1W", imageDataUrl: SPARK_IMAGE, color: "#EF4444", symbol: "downlight" },
            { id: "opt_1b", name: "DION", libraryFixtureId: "lib-dion", wattage: "7W", imageDataUrl: DION_IMAGE, color: "#3B82F6", symbol: "cob" },
          ],
        },
        {
          id: "entry_2",
          srNumber: 2,
          title: "DION",
          color: "#3B82F6",
          symbol: "cob",
          wattage: "7W",
          quantity: 4,
          isManualEntry: true,
          options: [
            { id: "opt_2a", name: "DION", libraryFixtureId: "lib-dion", wattage: "7W", imageDataUrl: DION_IMAGE, color: "#3B82F6", symbol: "cob" },
          ],
        },
      ],
    };

    const reconciled = await reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      finalPageDraft,
    );

    expect(reconciled.entries.length).toBe(2);

    // Row 1: SPARK / DION
    expect(reconciled.entries[0].title).toBe("SPARK / DION");
    expect(reconciled.entries[0].wattage).toBe("1W / 7W");
    expect(reconciled.entries[0].quantity).toBe(4);
    expect(reconciled.entries[0].options.length).toBe(2);

    // Row 2: DION retains its own model, wattage (7W), and quantity (4)
    expect(reconciled.entries[1].title).toBe("DION");
    expect(reconciled.entries[1].wattage).toBe("7W");
    expect(reconciled.entries[1].quantity).toBe(4);
    expect(reconciled.entries[1].options.length).toBe(1);
    expect(reconciled.entries[1].options[0].imageDataUrl).toBe(DION_IMAGE);

    // Export to PDF
    const exportResult = await exportToPdf(project, libraryMap, {
      quality: "small",
      format: "pdf",
      paperSize: "A4",
      orientation: "landscape",
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: false,
      includeCct: false,
      selectedFloorIds: [floor.id],
      titleBlock: {
        projectName: project.name,
        client: project.client || "Client",
        preparedBy: "Lighting Designer",
        date: "2026-11-19",
        revision: "01",
        notes: "Notes",
      },
      finalPageContent: reconciled,
    });

    expect(exportResult.success).toBe(true);
    expect(exportResult.blob).toBeDefined();

    const SCREENSHOTS_DIR = "C:/Users/SHIVAM/.gemini/antigravity/brain/48415bc7-b386-4972-b67c-dc55a67aafa9/screenshots";
    if (!fs.existsSync(SCREENSHOTS_DIR)) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    const pdfBuffer = Buffer.from(await exportResult.blob!.arrayBuffer());
    fs.writeFileSync(path.join(SCREENSHOTS_DIR, "spark-dion-options-exported.pdf"), pdfBuffer);

    const pdfDoc = await pdfjs.getDocument({
      data: new Uint8Array(pdfBuffer),
    }).promise;

    expect(pdfDoc.numPages).toBe(3);

    const schedulePage = await pdfDoc.getPage(3);
    const textContent = await schedulePage.getTextContent();
    const allStrings = textContent.items
      .map((item) => ("str" in item ? String(item.str) : ""))
      .join(" ");

    // Both rows must appear
    expect(allStrings).toContain("SPARK / DION");
    expect(allStrings).toContain("DION");

    // Both wattages must appear
    expect(allStrings).toContain("1W / 7W");
    expect(allStrings).toContain("7W");

    // Quantities must appear
    expect(allStrings).toContain("4");
  });

  it("4. Automatically includes ALL 4 placed floor fixtures (DION, YOHAN, LASER M20, AQUA) in Final Page Editor and PDF schedule", async () => {
    const libraryMap = new Map<string, FixtureLibraryEntry>();
    const dionLib: FixtureLibraryEntry = {
      id: "lib-dion",
      model: "DION",
      family: "02 MIKRO SERIES",
      series: "02 MIKRO SERIES",
      description: "DION COB downlight",
      symbol: "cob",
      wattages: [7],
      imageUrl: DION_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const yohanLib: FixtureLibraryEntry = {
      id: "lib-yohan",
      model: "YOHAN",
      family: "01 THEO SERIES",
      series: "01 THEO SERIES",
      description: "YOHAN downlight",
      symbol: "downlight",
      wattages: [7],
      imageUrl: SOFY_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const laserLib: FixtureLibraryEntry = {
      id: "lib-laser",
      model: "LASER M20",
      family: "03 NOWA SERIES",
      series: "03 NOWA SERIES",
      description: "LASER M20 linear light",
      symbol: "laser_blade",
      wattages: [12],
      imageUrl: BLAZE_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const aquaLib: FixtureLibraryEntry = {
      id: "lib-aqua",
      model: "AQUA",
      family: "04 SIGNATURE SERIES",
      series: "04 SIGNATURE SERIES",
      description: "AQUA waterproof luminaire",
      symbol: "surface",
      wattages: [6],
      imageUrl: ORBIX_IMAGE,
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    libraryMap.set("lib-dion", dionLib);
    libraryMap.set("DION", dionLib);
    libraryMap.set("lib-yohan", yohanLib);
    libraryMap.set("YOHAN", yohanLib);
    libraryMap.set("lib-laser", laserLib);
    libraryMap.set("LASER M20", laserLib);
    libraryMap.set("lib-aqua", aquaLib);
    libraryMap.set("AQUA", aquaLib);

    const floor: Floor = {
      id: "floor-ground",
      name: "Ground Floor",
      fixtures: [
        {
          id: "fx-1",
          typeId: "lib-dion",
          model: "DION",
          x: 50,
          y: 50,
          color: "#E11D48",
          symbol: "cob",
          wattage: 7,
          wattageLabel: "7W",
          finish: "White",
          cct: "3000K",
        },
        {
          id: "fx-2",
          typeId: "lib-yohan",
          model: "YOHAN",
          x: 100,
          y: 50,
          color: "#2563EB",
          symbol: "downlight",
          wattage: 7,
          wattageLabel: "7W",
          finish: "White",
          cct: "3000K",
        },
        {
          id: "fx-3",
          typeId: "lib-laser",
          model: "LASER M20",
          x: 150,
          y: 50,
          color: "#16A34A",
          symbol: "laser_blade",
          wattage: 12,
          wattageLabel: "12W",
          finish: "White",
          cct: "3000K",
        },
        {
          id: "fx-4",
          typeId: "lib-aqua",
          model: "AQUA",
          x: 200,
          y: 50,
          color: "#9333EA",
          symbol: "surface",
          wattage: 6,
          wattageLabel: "6W",
          finish: "White",
          cct: "3000K",
        },
      ],
      areas: [],
    };

    const project: Project = {
      id: "project-4-fixtures",
      name: "4 Fixtures Test Project",
      client: "Test Client",
      notes: "Project with 4 distinct fixtures",
      floors: [floor],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // Stale draft in localStorage only having DION:
    const staleDraft: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL",
      subtitle: "",
      entries: [
        {
          id: "entry_dion_only",
          srNumber: 1,
          title: "DION",
          color: "#E11D48",
          symbol: "cob",
          wattage: "7W",
          quantity: 1,
          options: [
            {
              id: "opt_dion",
              name: "DION",
              wattage: "7W",
              quantity: 1,
              imageDataUrl: DION_IMAGE,
            },
          ],
        },
      ],
    };

    const emptyLibraryMap = new Map<string, FixtureLibraryEntry>();
    emptyLibraryMap.set("lib-dion", dionLib);
    emptyLibraryMap.set("DION", dionLib);
    emptyLibraryMap.set("lib-yohan", yohanLib);
    emptyLibraryMap.set("YOHAN", yohanLib);
    emptyLibraryMap.set("lib-laser", laserLib);
    emptyLibraryMap.set("LASER M20", laserLib);
    emptyLibraryMap.set("lib-aqua", aquaLib);
    emptyLibraryMap.set("AQUA", aquaLib);

    const freshWithEmptyLib = await buildFinalPageContentFromProject(
      project,
      emptyLibraryMap,
      { selectedFloorIds: [floor.id] },
    );
    console.log("Fresh entry titles:", freshWithEmptyLib.entries.map((e) => e.title));

    const reconciled = await reconcileFinalPageContentWithProject(
      project,
      emptyLibraryMap,
      staleDraft,
      { selectedFloorIds: [floor.id] },
    );

    console.log("Reconciled entry titles:", reconciled.entries.map((e) => e.title));
    expect(reconciled.entries.length).toBe(4);
    expect(reconciled.entries.map((e) => e.title)).toEqual(
      expect.arrayContaining(["DION", "YOHAN", "LASER M20", "AQUA"]),
    );

    // Export actual PDF with stale draft
    const exportResult = await exportToPdf(project, emptyLibraryMap, {
      quality: "small",
      format: "pdf",
      paperSize: "A4",
      orientation: "landscape",
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: false,
      includeCct: false,
      selectedFloorIds: [floor.id],
      titleBlock: {
        projectName: project.name,
        client: project.client || "Client",
        preparedBy: "Lighting Designer",
        date: "2026-11-19",
        revision: "01",
        notes: "Notes",
      },
      finalPageContent: staleDraft,
    });

    expect(exportResult.success).toBe(true);
    expect(exportResult.blob).toBeDefined();

    const SCREENSHOTS_DIR = "C:/Users/SHIVAM/.gemini/antigravity/brain/48415bc7-b386-4972-b67c-dc55a67aafa9/screenshots";
    if (!fs.existsSync(SCREENSHOTS_DIR)) fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
    const pdfBuffer = Buffer.from(await exportResult.blob!.arrayBuffer());
    fs.writeFileSync(path.join(SCREENSHOTS_DIR, "four-fixtures-actual-exported.pdf"), pdfBuffer);

    const pdfDoc = await pdfjs.getDocument({
      data: new Uint8Array(pdfBuffer),
    }).promise;

    expect(pdfDoc.numPages).toBe(3);

    // Page 2: Floor plan legend contains all 4
    const floorPlanPage = await pdfDoc.getPage(2);
    const floorPlanText = (await floorPlanPage.getTextContent()).items
      .map((item) => ("str" in item ? String(item.str) : ""))
      .join(" ");
    expect(floorPlanText).toContain("DION");
    expect(floorPlanText).toContain("YOHAN");
    expect(floorPlanText).toContain("LASER M20");
    expect(floorPlanText).toContain("AQUA");

    // Page 3: Lighting fixture detail schedule table contains all 4
    const schedulePage = await pdfDoc.getPage(3);
    const scheduleText = (await schedulePage.getTextContent()).items
      .map((item) => ("str" in item ? String(item.str) : ""))
      .join(" ");
    expect(scheduleText).toContain("DION");
    expect(scheduleText).toContain("YOHAN");
    expect(scheduleText).toContain("LASER M20");
    expect(scheduleText).toContain("AQUA");

    // All wattages present
    expect(scheduleText).toContain("7W");
    expect(scheduleText).toContain("12W");
    expect(scheduleText).toContain("6W");
  });

  it("5. Scalability verification: tests 1, 2, 5, and 10 distinct fixture types on floor plan", async () => {
    const fixtureCatalog = [
      { name: "FX-ALPHA", symbol: "downlight" as const, wattage: 5, color: "#EF4444" },
      { name: "FX-BETA", symbol: "cob" as const, wattage: 8, color: "#F97316" },
      { name: "FX-GAMMA", symbol: "spot" as const, wattage: 10, color: "#F59E0B" },
      { name: "FX-DELTA", symbol: "surface" as const, wattage: 12, color: "#10B981" },
      { name: "FX-EPSILON", symbol: "laser_blade" as const, wattage: 15, color: "#06B6D4" },
      { name: "FX-ZETA", symbol: "batten" as const, wattage: 18, color: "#3B82F6" },
      { name: "FX-ETA", symbol: "magnetic_track" as const, wattage: 20, color: "#6366F1" },
      { name: "FX-THETA", symbol: "trimless" as const, wattage: 22, color: "#8B5CF6" },
      { name: "FX-IOTA", symbol: "wall_washer" as const, wattage: 25, color: "#EC4899" },
      { name: "FX-KAPPA", symbol: "flood" as const, wattage: 30, color: "#14B8A6" },
    ];

    const testCounts = [1, 2, 5, 10];

    for (const count of testCounts) {
      const activeCatalog = fixtureCatalog.slice(0, count);
      const libraryMap = new Map<string, FixtureLibraryEntry>();

      activeCatalog.forEach((item) => {
        const libEntry: FixtureLibraryEntry = {
          id: `lib-${item.name.toLowerCase()}`,
          model: item.name,
          family: "01 THEO SERIES",
          series: "01 THEO SERIES",
          description: `${item.name} description`,
          symbol: item.symbol,
          wattages: [item.wattage],
          imageUrl: DION_IMAGE,
          isArchived: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        libraryMap.set(libEntry.id, libEntry);
        libraryMap.set(item.name, libEntry);
      });

      const floor: Floor = {
        id: `floor-${count}-fixtures`,
        name: `Floor with ${count} Fixtures`,
        fixtures: activeCatalog.map((item, idx) => ({
          id: `fx-${count}-${idx}`,
          typeId: `lib-${item.name.toLowerCase()}`,
          model: item.name,
          x: 50 + (idx % 5) * 40,
          y: 50 + Math.floor(idx / 5) * 40,
          color: item.color,
          symbol: item.symbol,
          wattage: item.wattage,
          wattageLabel: `${item.wattage}W`,
          finish: "White",
          cct: "3000K",
        })),
        areas: [],
      };

      const project: Project = {
        id: `proj-${count}-fixtures`,
        name: `Project with ${count} Fixtures`,
        client: "Scalability Test Client",
        notes: `Contains ${count} distinct fixtures`,
        floors: [floor],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Empty / initial draft
      const reconciled = await reconcileFinalPageContentWithProject(
        project,
        libraryMap,
        null,
        { selectedFloorIds: [floor.id] },
      );

      expect(reconciled.entries.length).toBe(count);
      const entryTitles = reconciled.entries.map((e) => e.title);
      activeCatalog.forEach((item) => {
        expect(entryTitles).toContain(item.name);
      });

      // Export to PDF
      const pdfExportResult = await exportToPdf(project, libraryMap, {
        quality: "small",
        format: "pdf",
        paperSize: "A4",
        orientation: "landscape",
        includeCover: true,
        includeDrawings: true,
        includeSchedules: true,
        includeFinish: false,
        includeCct: false,
        selectedFloorIds: [floor.id],
        titleBlock: {
          projectName: project.name,
          client: project.client || "Client",
          preparedBy: "Lighting Designer",
          date: "2026-11-19",
          revision: "01",
          notes: "Notes",
        },
      });

      expect(pdfExportResult.success).toBe(true);
      expect(pdfExportResult.blob).toBeDefined();

      const pdfBuf = Buffer.from(await pdfExportResult.blob!.arrayBuffer());
      const pdfDoc = await pdfjs.getDocument({
        data: new Uint8Array(pdfBuf),
      }).promise;

      // Read all schedule pages (from page 3 to the end)
      let allScheduleText = "";
      for (let p = 3; p <= pdfDoc.numPages; p++) {
        const page = await pdfDoc.getPage(p);
        const text = (await page.getTextContent()).items
          .map((item) => ("str" in item ? String(item.str) : ""))
          .join(" ");
        allScheduleText += " " + text;
      }

      activeCatalog.forEach((item) => {
        expect(allScheduleText).toContain(item.name);
      });
    }
  });

  it("6. Universal dynamic testing: 5+ different models, multiple wattage variants, newly created fixture, multiple options, and repeated placements", async () => {
    // 1. Library fixtures
    const libEntries: FixtureLibraryEntry[] = [
      {
        id: "lib-lumen-arc",
        model: "LUMEN-ARC",
        family: "01 THEO SERIES",
        series: "01 THEO SERIES",
        description: "Curved architectural luminaire",
        symbol: "downlight",
        wattages: [18],
        imageUrl: SPARK_IMAGE,
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: "lib-solaris",
        model: "SOLARIS",
        family: "02 MIKRO SERIES",
        series: "02 MIKRO SERIES",
        description: "High performance commercial luminaire",
        symbol: "surface",
        wattages: [24, 40],
        imageUrl: DION_IMAGE,
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: "lib-neo-strip",
        model: "NEO-STRIP",
        family: "03 NOWA SERIES",
        series: "03 NOWA SERIES",
        description: "Continuous linear profile",
        symbol: "batten",
        wattages: [12],
        imageUrl: SOFY_IMAGE,
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: "lib-zenith",
        model: "ZENITH",
        family: "04 SIGNATURE SERIES",
        series: "04 SIGNATURE SERIES",
        description: "Track-mounted projector",
        symbol: "spot",
        wattages: [35],
        imageUrl: BLAZE_IMAGE,
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: "lib-kinetic",
        model: "KINETIC",
        family: "05 CLASSIC SERIES",
        series: "05 CLASSIC SERIES",
        description: "Adjustable accent luminaire",
        symbol: "cob",
        wattages: [15],
        imageUrl: ORBIX_IMAGE,
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    const libraryMap = new Map<string, FixtureLibraryEntry>();
    libEntries.forEach((e) => {
      libraryMap.set(e.id, e);
      libraryMap.set(e.model, e);
    });

    // 2. Placed fixtures on Floor:
    // - LUMEN-ARC (18W) x 6
    // - SOLARIS (24W) x 3
    // - SOLARIS (40W) x 5 (different wattage variant of the same model!)
    // - NEO-STRIP (12W) x 8
    // - ZENITH (35W) x 2
    // - KINETIC (15W) x 4
    // - CUSTOM-PENDANT-99 (50W) x 2 (NEWLY CREATED fixture not in library!)
    const fixtures: FixtureInstance[] = [];

    // LUMEN-ARC: 6 placements
    for (let i = 0; i < 6; i++) {
      fixtures.push({
        id: `fx-lumen-${i}`,
        typeId: "lib-lumen-arc",
        model: "LUMEN-ARC",
        x: 50 + i * 20,
        y: 40,
        color: "#EF4444",
        symbol: "downlight",
        wattage: 18,
        wattageLabel: "18W",
        finish: "Black",
        cct: "3000K",
      });
    }

    // SOLARIS 24W: 3 placements
    for (let i = 0; i < 3; i++) {
      fixtures.push({
        id: `fx-solaris24-${i}`,
        typeId: "lib-solaris",
        model: "SOLARIS",
        x: 50 + i * 25,
        y: 80,
        color: "#F59E0B",
        symbol: "surface",
        wattage: 24,
        wattageLabel: "24W",
        finish: "White",
        cct: "4000K",
      });
    }

    // SOLARIS 40W: 5 placements (second wattage variant)
    for (let i = 0; i < 5; i++) {
      fixtures.push({
        id: `fx-solaris40-${i}`,
        typeId: "lib-solaris",
        model: "SOLARIS",
        x: 50 + i * 25,
        y: 120,
        color: "#D97706",
        symbol: "surface",
        wattage: 40,
        wattageLabel: "40W",
        finish: "Silver",
        cct: "4000K",
      });
    }

    // NEO-STRIP: 8 placements
    for (let i = 0; i < 8; i++) {
      fixtures.push({
        id: `fx-neostrip-${i}`,
        typeId: "lib-neo-strip",
        model: "NEO-STRIP",
        x: 50 + i * 15,
        y: 160,
        color: "#10B981",
        symbol: "batten",
        wattage: 12,
        wattageLabel: "12W",
        finish: "Anodized",
        cct: "3000K",
      });
    }

    // ZENITH: 2 placements
    for (let i = 0; i < 2; i++) {
      fixtures.push({
        id: `fx-zenith-${i}`,
        typeId: "lib-zenith",
        model: "ZENITH",
        x: 50 + i * 30,
        y: 200,
        color: "#3B82F6",
        symbol: "spot",
        wattage: 35,
        wattageLabel: "35W",
        finish: "White",
        cct: "2700K",
      });
    }

    // KINETIC: 4 placements
    for (let i = 0; i < 4; i++) {
      fixtures.push({
        id: `fx-kinetic-${i}`,
        typeId: "lib-kinetic",
        model: "KINETIC",
        x: 50 + i * 25,
        y: 240,
        color: "#8B5CF6",
        symbol: "cob",
        wattage: 15,
        wattageLabel: "15W",
        finish: "Black",
        cct: "3000K",
      });
    }

    // CUSTOM-PENDANT-99: 2 placements (NEWLY CREATED fixture not in library!)
    for (let i = 0; i < 2; i++) {
      fixtures.push({
        id: `fx-custompendant-${i}`,
        typeId: "custom-pendant-99-id",
        model: "CUSTOM-PENDANT-99",
        x: 150 + i * 40,
        y: 280,
        color: "#EC4899",
        symbol: "surface",
        wattage: 50,
        wattageLabel: "50W",
        finish: "Brass",
        cct: "2700K",
      });
    }

    const floor: Floor = {
      id: "floor-universal-test",
      name: "Universal Dynamic Test Floor",
      fixtures,
      areas: [],
    };

    const project: Project = {
      id: "proj-universal-test",
      name: "Universal Dynamic Fixtures Project",
      client: "Dynamic Lighting Verification",
      notes: "Universal dynamic fixture testing",
      floors: [floor],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    // 3. User draft in Final Page Editor with:
    // - LUMEN-ARC has two additional options added: ZENITH (35W) and KINETIC (15W)
    // - Stale draft only had LUMEN-ARC, NEO-STRIP, and SOLARIS 24W
    const existingDraft: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL",
      subtitle: "Universal Dynamic Verification",
      entries: [
        {
          id: "entry_lumen_arc_grouped",
          srNumber: 1,
          title: "LUMEN-ARC / ZENITH / KINETIC",
          color: "#EF4444",
          symbol: "downlight",
          wattage: "18W / 35W / 15W",
          quantity: 6,
          isPlanFixture: true,
          options: [
            {
              id: "opt_lumen_a",
              name: "LUMEN-ARC",
              wattage: "18W",
              quantity: 6,
              color: "#EF4444",
              symbol: "downlight",
              libraryFixtureId: "lib-lumen-arc",
              imageDataUrl: SPARK_IMAGE,
            },
            {
              id: "opt_zenith_b",
              name: "ZENITH",
              wattage: "35W",
              quantity: 6,
              color: "#3B82F6",
              symbol: "spot",
              libraryFixtureId: "lib-zenith",
              imageDataUrl: BLAZE_IMAGE,
            },
            {
              id: "opt_kinetic_c",
              name: "KINETIC",
              wattage: "15W",
              quantity: 6,
              color: "#8B5CF6",
              symbol: "cob",
              libraryFixtureId: "lib-kinetic",
              imageDataUrl: ORBIX_IMAGE,
            },
          ],
        },
      ],
      includeFinish: false,
      includeCct: false,
      customTexts: [],
    };

    // Reconcile
    const reconciled = await reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      existingDraft,
      { selectedFloorIds: [floor.id] },
    );

    // Verify all placed fixtures appear in reconciled entries:
    // 1. Grouped LUMEN-ARC / ZENITH / KINETIC (6 qty, 18W / 35W / 15W)
    // 2. SOLARIS 24W (3 qty)
    // 3. SOLARIS 40W (5 qty)
    // 4. NEO-STRIP (8 qty, 12W)
    // 5. CUSTOM-PENDANT-99 (2 qty, 50W)
    const titles = reconciled.entries.map((e) => e.title);
    expect(titles).toContain("LUMEN-ARC / ZENITH / KINETIC");
    expect(titles).toContain("SOLARIS");
    expect(titles).toContain("NEO-STRIP");
    expect(titles).toContain("CUSTOM-PENDANT-99");

    // Check newly created fixture data
    const customEntry = reconciled.entries.find((e) => e.title === "CUSTOM-PENDANT-99");
    expect(customEntry).toBeDefined();
    expect(customEntry!.wattage).toBe("50W");
    expect(customEntry!.quantity).toBe(2);
    expect(customEntry!.color).toBe("#EC4899");

    // Check multiple wattage variants of SOLARIS
    const solarisEntries = reconciled.entries.filter((e) => e.title === "SOLARIS");
    expect(solarisEntries.length).toBe(2);
    const solarisWattages = solarisEntries.map((e) => e.wattage);
    expect(solarisWattages).toContain("24W");
    expect(solarisWattages).toContain("40W");

    const solaris24 = solarisEntries.find((e) => e.wattage === "24W");
    const solaris40 = solarisEntries.find((e) => e.wattage === "40W");
    expect(solaris24!.quantity).toBe(3);
    expect(solaris40!.quantity).toBe(5);

    // 4. Export to PDF and verify content
    const exportResult = await exportToPdf(project, libraryMap, {
      quality: "small",
      format: "pdf",
      paperSize: "A4",
      orientation: "landscape",
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: false,
      includeCct: false,
      selectedFloorIds: [floor.id],
      finalPageContent: reconciled,
      titleBlock: {
        projectName: project.name,
        client: project.client || "Client",
        preparedBy: "Lighting Designer",
        date: "2026-11-19",
        revision: "01",
        notes: "Universal test",
      },
    });

    expect(exportResult.success).toBe(true);
    expect(exportResult.blob).toBeDefined();

    const pdfBuffer = Buffer.from(await exportResult.blob!.arrayBuffer());
    const pdfPath = path.resolve(
      "C:/Users/SHIVAM/.gemini/antigravity/brain/48415bc7-b386-4972-b67c-dc55a67aafa9/screenshots/universal-dynamic-test-exported.pdf",
    );
    fs.writeFileSync(pdfPath, pdfBuffer);

    const pdfDoc = await pdfjs.getDocument({
      data: new Uint8Array(pdfBuffer),
    }).promise;

    // Floor plan page (page 2)
    const page2 = await pdfDoc.getPage(2);
    const page2Text = (await page2.getTextContent()).items
      .map((item) => ("str" in item ? String(item.str) : ""))
      .join(" ");

    expect(page2Text).toContain("LUMEN-ARC");
    expect(page2Text).toContain("SOLARIS");
    expect(page2Text).toContain("NEO-STRIP");
    expect(page2Text).toContain("CUSTOM-PENDANT-99");

    // Schedule page(s)
    let allScheduleText = "";
    for (let p = 3; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const text = (await page.getTextContent()).items
        .map((item) => ("str" in item ? String(item.str) : ""))
        .join(" ");
      allScheduleText += " " + text;
    }

    // Verify all models are present
    expect(allScheduleText).toContain("LUMEN-ARC");
    expect(allScheduleText).toContain("SOLARIS");
    expect(allScheduleText).toContain("NEO-STRIP");
    expect(allScheduleText).toContain("CUSTOM-PENDANT-99");

    // Verify individual wattages
    expect(allScheduleText).toContain("18W / 35W / 15W");
    expect(allScheduleText).toContain("24W");
    expect(allScheduleText).toContain("40W");
    expect(allScheduleText).toContain("12W");
    expect(allScheduleText).toContain("50W");

    // Verify quantities
    expect(allScheduleText).toContain("6"); // LUMEN-ARC group
    expect(allScheduleText).toContain("3"); // SOLARIS 24W
    expect(allScheduleText).toContain("5"); // SOLARIS 40W
    expect(allScheduleText).toContain("8"); // NEO-STRIP 12W
    expect(allScheduleText).toContain("2"); // CUSTOM-PENDANT-99 50W
  });

  it("7. Empty or missing wattage in existing draft does NOT suppress placed wattage variants", async () => {
    // Exact scenario:
    // Placed fixtures on floor:
    // - EVAN @ 12W (44 instances)
    // - EVAN @ 24W (14 instances)
    // - AQUA @ 7W (11 instances)
    // Existing draft: ONLY EVAN with empty wattage: "" and empty quantity: ""
    const testFloor: Floor = {
      id: "fl-dedup-test",
      name: "Ground Floor",
      fixtures: [
        ...Array.from({ length: 44 }, (_, i) => ({
          id: `fx-evan-12-${i}`,
          typeId: "fix-evan",
          model: "EVAN",
          wattage: 12,
          finish: "White",
          cct: "3000K",
          color: "#E11D48",
          symbol: "cob" as const,
          x: 100 + i * 2,
          y: 100,
          rotation: 0,
          scale: 1,
        })),
        ...Array.from({ length: 14 }, (_, i) => ({
          id: `fx-evan-24-${i}`,
          typeId: "fix-evan",
          model: "EVAN",
          wattage: 24,
          finish: "White",
          cct: "3000K",
          color: "#E11D48",
          symbol: "cob" as const,
          x: 200 + i * 2,
          y: 200,
          rotation: 0,
          scale: 1,
        })),
        ...Array.from({ length: 11 }, (_, i) => ({
          id: `fx-aqua-7-${i}`,
          typeId: "fix-aqua",
          model: "AQUA",
          wattage: 7,
          finish: "White",
          cct: "3000K",
          color: "#EA580C",
          symbol: "downlight" as const,
          x: 300 + i * 2,
          y: 300,
          rotation: 0,
          scale: 1,
        })),
      ],
      areas: [],
      background: {
        kind: "image",
        name: "test",
        mime: "image/png",
        sizeBytes: 100,
        width: 1000,
        height: 1000,
        opacity: 1,
        importedAt: "2026-01-01T00:00:00Z",
      },
    };

    const project: Project = {
      id: "proj-dedup-test",
      name: "DEDUP TEST PROJECT",
      client: "Client",
      notes: "Notes",
      floors: [testFloor],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const emptyDraft: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL",
      entries: [
        {
          id: "draft-entry-evan",
          srNumber: 1,
          title: "EVAN",
          wattage: "",
          quantity: "" as unknown as number,
          color: "#E11D48",
          symbol: "cob",
          options: [
            {
              id: "draft-opt-evan",
              name: "EVAN",
              wattage: "",
              quantity: "" as unknown as number,
            },
          ],
        },
      ],
    };

    const reconciled = await reconcileFinalPageContentWithProject(
      project,
      new Map(),
      emptyDraft,
      { selectedFloorIds: [testFloor.id] },
    );

    // Reconciled MUST contain 3 distinct entries:
    // 1. EVAN 12W (qty 44)
    // 2. EVAN 24W (qty 14)
    // 3. AQUA 7W (qty 11)
    expect(reconciled.entries.length).toBe(3);

    const evan12 = reconciled.entries.find(
      (e) => e.title === "EVAN" && (e.wattage === "12 W" || e.wattage === "12W"),
    );
    expect(evan12).toBeDefined();
    expect(evan12?.quantity).toBe(44);

    const evan24 = reconciled.entries.find(
      (e) => e.title === "EVAN" && (e.wattage === "24 W" || e.wattage === "24W"),
    );
    expect(evan24).toBeDefined();
    expect(evan24?.quantity).toBe(14);

    const aqua7 = reconciled.entries.find(
      (e) => e.title === "AQUA" && (e.wattage === "7 W" || e.wattage === "7W"),
    );
    expect(aqua7).toBeDefined();
    expect(aqua7?.quantity).toBe(11);

    // Export to PDF with this empty draft
    const pdfResult = await exportToPdf(project, new Map(), {
      format: "pdf",
      includeCover: false,
      includeDrawings: false,
      includeSchedules: true,
      paperSize: "A4",
      orientation: "landscape",
      selectedFloorIds: [testFloor.id],
      finalPageContent: emptyDraft,
      titleBlock: {
        projectName: "DEDUP TEST PROJECT",
        client: "Client",
        preparedBy: "User",
        date: "2026-11-20",
        revision: "01",
        notes: "",
      },
    });

    expect(pdfResult.success).toBe(true);
    expect(pdfResult.blob).toBeDefined();

    const pdfBuffer = await pdfResult.blob!.arrayBuffer();
    const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(pdfBuffer) }).promise;
    expect(pdfDoc.numPages).toBe(1);

    const page = await pdfDoc.getPage(1);
    const textContent = await page.getTextContent();
    const textItems = textContent.items
      .map((it) => ("str" in it ? String(it.str) : ""))
      .join(" ");

    // Verify all 3 models appear in schedule
    expect(textItems).toContain("EVAN");
    expect(textItems).toContain("AQUA");

    // Verify wattages appear
    expect(textItems).toContain("12");
    expect(textItems).toContain("24");
    expect(textItems).toContain("7");

    // Verify quantities appear
    expect(textItems).toContain("44");
    expect(textItems).toContain("14");
    expect(textItems).toContain("11");
  });
});
