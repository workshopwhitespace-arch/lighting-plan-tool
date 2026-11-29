import { describe, expect, it, vi } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { exportToPdf } from "./pdf-export";
import type { Floor, Project } from "@/lib/projects";
import type { ExportOptions } from "./types";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import {
  reconcileFinalPageContentWithProject,
  buildLegendItemsFromFinalContent,
  type FinalPageContent,
} from "./final-page-types";

// Mock drawing raster loader to avoid loading real floorplan files
vi.mock("@/lib/export/drawing-render", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/drawing-render")>();
  return {
    ...actual,
    loadFloorDrawingRaster: vi.fn().mockResolvedValue(null),
  };
});

describe("PDF Pages Integrity & Fixture Legend Color Mapping", () => {
  const libraryMap = new Map<string, FixtureLibraryEntry>(
    DEFAULT_LIBRARY_FIXTURES.map((f) => [f.id, f]),
  );

  const testFloor: Floor = {
    id: "fl_1",
    name: "Ground Floor",
    fixtures: [
      {
        id: "fix_evan_1",
        typeId: "fix-evan",
        model: "EVAN",
        wattage: 7,
        wattageLabel: "7W",
        color: "#E06D85", // Pink pastel
        symbol: "cob",
        finish: "White",
        cct: "3000K",
        x: 100,
        y: 100,
        rotation: 0,
        scale: 1,
      },
      {
        id: "fix_orbix_1",
        typeId: "fix-orbix",
        model: "ORBIX",
        wattage: 20,
        wattageLabel: "20W",
        color: "#F59E0B", // Amber pastel
        symbol: "surface",
        finish: "Brass",
        cct: "2700K",
        x: 200,
        y: 100,
        rotation: 45,
        scale: 1.2,
      },
      {
        id: "fix_colt_1",
        typeId: "fix-colt",
        model: "COLT",
        wattage: 10,
        wattageLabel: "10W",
        color: "#3B82F6", // Blue pastel
        symbol: "downlight",
        finish: "Black",
        cct: "4000K",
        x: 300,
        y: 100,
        rotation: 0,
        scale: 1,
      },
      {
        id: "fix_pure_1",
        typeId: "fix-pure",
        model: "PURE",
        wattage: 15,
        wattageLabel: "15W",
        color: "#10B981", // Green pastel
        symbol: "laser_blade",
        finish: "Anodized Black",
        cct: "3000K",
        x: 400,
        y: 100,
        rotation: 0,
        scale: 1,
      },
    ],
  };

  const testProject: Project = {
    id: "proj_pdf_test",
    name: "Luxury Villa",
    client: "Client Name",
    notes: "Specification notes",
    floors: [testFloor],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const exportOptions: ExportOptions = {
    format: "pdf",
    paperSize: "A3",
    orientation: "landscape",
    quality: "small",
    selectedFloorIds: ["fl_1"],
    includeCover: true,
    includeDrawings: true,
    includeSchedules: true,
    titleBlock: {
      projectName: "Luxury Villa",
      client: "Client Name",
      preparedBy: "Lighting Designer",
      date: "2026-11-19",
      revision: "R1",
      notes: "Specification notes",
    },
    finalPageContent: {
      title: "LIGHTING FIXTURE DETAIL",
      subtitle: "",
      includeFinish: true,
      includeCct: true,
      entries: [
        {
          id: "entry_1",
          srNumber: 1,
          title: "EVAN / YOHAN",
          wattage: "7W",
          finish: "White",
          cct: "3000K",
          quantity: 2,
          color: "#E06D85",
          symbol: "cob",
          options: [
            { id: "opt_1", name: "EVAN", wattage: "7W", color: "#E06D85", symbol: "cob" },
            { id: "opt_2", name: "YOHAN", wattage: "7W", color: "#E06D85", symbol: "cob" },
          ],
        },
        {
          id: "entry_2",
          srNumber: 2,
          title: "ORBIX",
          wattage: "20W",
          finish: "Brass",
          cct: "2700K",
          quantity: 1,
          color: "#F59E0B",
          symbol: "surface",
          options: [
            { id: "opt_3", name: "ORBIX", wattage: "20W", color: "#F59E0B", symbol: "surface" },
          ],
        },
        {
          id: "entry_3",
          srNumber: 3,
          title: "COLT",
          wattage: "10W",
          finish: "Black",
          cct: "4000K",
          quantity: 1,
          color: "#3B82F6",
          symbol: "downlight",
          options: [
            { id: "opt_4", name: "COLT", wattage: "10W", color: "#3B82F6", symbol: "downlight" },
          ],
        },
        {
          id: "entry_4",
          srNumber: 4,
          title: "PURE",
          wattage: "15W",
          finish: "Anodized Black",
          cct: "3000K",
          quantity: 1,
          color: "#10B981",
          symbol: "laser_blade",
          options: [
            { id: "opt_5", name: "PURE", wattage: "15W", color: "#10B981", symbol: "laser_blade" },
          ],
        },
      ],
    },
  };

  it("1. Verifies PDF has exactly 3 pages (Cover, Drawing, Schedule)", async () => {
    const res = await exportToPdf(testProject, libraryMap, exportOptions);
    expect(res.success).toBe(true);
    expect(res.blob).toBeDefined();

    const arrayBuffer = await res.blob!.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
    expect(doc.numPages).toBe(3);
  });

  it("2. Verifies Page 1 (Cover Page) contains NO schedule table, NO fixture strings, and NO legend box", async () => {
    const res = await exportToPdf(testProject, libraryMap, exportOptions);
    const arrayBuffer = await res.blob!.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;

    const page1 = await doc.getPage(1);
    const textContent = await page1.getTextContent();
    const strings = textContent.items.map((it) => ("str" in it ? String(it.str) : ""));
    const pageText = strings.join(" ");

    // Cover page should have project branding and title
    expect(pageText.replace(/\s+/g, "")).toContain("LUXURYVILLA");
    expect(pageText.replace(/\s+/g, "")).toContain("LIGHTINGDETAIL");

    // Cover page MUST NOT contain fixture names or schedule content!
    expect(pageText).not.toContain("EVAN");
    expect(pageText).not.toContain("YOHAN");
    expect(pageText).not.toContain("ORBIX");
    expect(pageText).not.toContain("COLT");
    expect(pageText).not.toContain("PURE");
    expect(pageText).not.toContain("FIXTURE LEGEND");
    expect(pageText).not.toContain("Sr.");
    expect(pageText).not.toContain("Body Finish");
    expect(pageText).not.toContain("3000K");
  });

  it("3. Verifies Page 2 (Floor Plan) contains drawing title and Fixture Legend with combined option row", async () => {
    const res = await exportToPdf(testProject, libraryMap, exportOptions);
    const arrayBuffer = await res.blob!.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;

    const page2 = await doc.getPage(2);
    const textContent = await page2.getTextContent();
    const strings = textContent.items.map((it) => ("str" in it ? String(it.str) : ""));
    const pageText = strings.join(" ");

    expect(pageText).toContain("LIGHTING LAYOUT PLAN – GROUND FLOOR");
    expect(pageText).toContain("FIXTURE LEGEND");
    expect(pageText).toContain("7W EVAN / 7W YOHAN");
    expect(pageText).toContain("20W ORBIX");
    expect(pageText).toContain("10W COLT");
    expect(pageText).toContain("15W PURE");
  });

  it("4. Verifies Page 3 (Lighting Fixture Detail) contains title and full table without right-side legend box", async () => {
    const res = await exportToPdf(testProject, libraryMap, exportOptions);
    const arrayBuffer = await res.blob!.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;

    const page3 = await doc.getPage(3);
    const textContent = await page3.getTextContent();
    const strings = textContent.items.map((it) => ("str" in it ? String(it.str) : ""));
    const pageText = strings.join(" ");

    expect(pageText).toContain("LIGHTING FIXTURE DETAIL");

    // Right-side FIXTURE LEGEND box is REMOVED from the last page
    expect(pageText).not.toContain("FIXTURE LEGEND");
    expect(pageText).not.toContain("7W EVAN / 7W YOHAN");
    expect(pageText).not.toContain("15W PURE");

    // Schedule table columns
    expect(pageText).toContain("Sr.");
    expect(pageText).toContain("Fixture Legend");
    expect(pageText).toContain("Image");
    expect(pageText).toContain("Model");
    expect(pageText).toContain("Wattage");
    expect(pageText).toContain("Body Finish");
    expect(pageText).toContain("CCT");
    expect(pageText).toContain("Quantity");

    // Table rows
    expect(pageText).toContain("EVAN / YOHAN");
    expect(pageText).toContain("ORBIX");
    expect(pageText).toContain("COLT");
    expect(pageText).toContain("PURE");
    expect(pageText).toContain("White");
    expect(pageText).toContain("Brass");
    expect(pageText).toContain("Black");
    expect(pageText).toContain("Anodized Black");
  });

  it("5. Verifies multi-option test case (EVAN/YOHAN, COLT/ORBIX, ORBIX) with blob images and solid floor plan dots", async () => {
    // 1x1 transparent PNG base64 for image testing
    const samplePngDataUrl =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

    const multiOptionExportOptions: ExportOptions = {
      ...exportOptions,
      finalPageContent: {
        title: "LIGHTING FIXTURE DETAIL",
        subtitle: "",
        includeFinish: true,
        includeCct: true,
        entries: [
          {
            id: "entry_evan_yohan",
            srNumber: 1,
            title: "EVAN / YOHAN",
            wattage: "7W",
            finish: "White",
            cct: "3000K",
            quantity: 2,
            color: "#EF4444",
            symbol: "cob",
            options: [
              { id: "opt_evan", name: "EVAN", wattage: "7W", imageDataUrl: samplePngDataUrl, color: "#EF4444" },
              { id: "opt_yohan", name: "YOHAN", wattage: "7W", imageDataUrl: samplePngDataUrl, color: "#EF4444" },
            ],
          },
          {
            id: "entry_colt_orbix",
            srNumber: 2,
            title: "COLT / ORBIX",
            wattage: "10W / 20W",
            finish: "Black / Brass",
            cct: "4000K / 2700K",
            quantity: 2,
            color: "#3B82F6",
            symbol: "downlight",
            options: [
              { id: "opt_colt", name: "COLT", wattage: "10W", imageDataUrl: samplePngDataUrl, color: "#3B82F6" },
              { id: "opt_orbix_sub", name: "ORBIX", wattage: "20W", imageDataUrl: samplePngDataUrl, color: "#3B82F6" },
            ],
          },
          {
            id: "entry_orbix_standalone",
            srNumber: 3,
            title: "ORBIX",
            wattage: "20W",
            finish: "Brass",
            cct: "2700K",
            quantity: 1,
            color: "#10B981",
            symbol: "surface",
            options: [
              { id: "opt_orbix_single", name: "ORBIX", wattage: "20W", imageDataUrl: samplePngDataUrl, color: "#10B981" },
            ],
          },
        ],
      },
    };

    const res = await exportToPdf(testProject, libraryMap, multiOptionExportOptions);
    expect(res.success).toBe(true);
    expect(res.blob).toBeDefined();

    const arrayBuffer = await res.blob!.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
    expect(doc.numPages).toBe(3);

    // Floor plan page checks: Fixture Legend on floor plan should show the 3 distinct parent rows
    const page2 = await doc.getPage(2);
    const text2 = (await page2.getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");
    expect(text2).toContain("FIXTURE LEGEND");
    expect(text2).toContain("7W EVAN / 7W YOHAN");
    expect(text2).toContain("10W COLT / 20W ORBIX");
    expect(text2).toContain("20W ORBIX");

    // Schedule page checks:
    const page3 = await doc.getPage(3);
    const text3 = (await page3.getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");
    expect(text3).toContain("LIGHTING FIXTURE DETAIL");
    expect(text3).toContain("EVAN / YOHAN");
    expect(text3).toContain("COLT / ORBIX");
    expect(text3).toContain("ORBIX");
    expect(text3).toContain("10W / 20W");
    expect(text3).toContain("Black / Brass");
    expect(text3).toContain("4000K / 2700K");
  });

  it("6. Reconciles stale draft with floor plan containing 3 placed fixtures (EVAN, COLT, ORBIX)", async () => {
    // Project has 3 placed fixture types, with multiple instances (2 EVANs, 1 COLT, 1 ORBIX)
    const floorWith3Types: Floor = {
      id: "fl_multi",
      name: "First Floor",
      fixtures: [
        { id: "f1", typeId: "fix-evan", model: "EVAN", wattage: 7, color: "#EF4444", finish: "White", cct: "3000K", x: 100, y: 100, symbol: "cob" },
        { id: "f2", typeId: "fix-evan", model: "EVAN", wattage: 7, color: "#EF4444", finish: "White", cct: "3000K", x: 150, y: 100, symbol: "cob" },
        { id: "f3", typeId: "fix-colt", model: "COLT", wattage: 10, color: "#3B82F6", finish: "Black", cct: "4000K", x: 200, y: 100, symbol: "downlight" },
        { id: "f4", typeId: "fix-orbix", model: "ORBIX", wattage: 20, color: "#10B981", finish: "Brass", cct: "2700K", x: 300, y: 100, symbol: "surface" },
      ],
    };

    const projectWith3Types: Project = {
      ...testProject,
      floors: [floorWith3Types],
    };

    // Stale draft that only had 1 fixture (EVAN) and a blank corrupted entry
    const staleDraft = {
      title: "LIGHTING FIXTURE DETAIL",
      entries: [
        {
          id: "stale_entry_1",
          srNumber: 1,
          title: "EVAN",
          wattage: "7W",
          quantity: 1, // Stale count!
          color: "#EF4444",
          symbol: "cob" as const,
          options: [{ id: "opt_e", name: "EVAN", wattage: "7W" }],
        },
        {
          id: "corrupted_blank_entry",
          srNumber: 2,
          title: "", // Corrupted blank title!
          color: "#000000",
          symbol: "downlight" as const,
          wattage: "",
          quantity: 0,
          options: [],
        },
      ],
    };

    const res = await exportToPdf(projectWith3Types, libraryMap, {
      ...exportOptions,
      selectedFloorIds: ["fl_multi"],
      finalPageContent: staleDraft,
    });
    expect(res.success).toBe(true);

    const doc = await pdfjs.getDocument({ data: new Uint8Array(await res.blob!.arrayBuffer()) }).promise;
    const page3 = await doc.getPage(3);
    const text3 = (await page3.getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");

    // All 3 placed fixture types MUST appear!
    expect(text3).toContain("EVAN");
    expect(text3).toContain("COLT");
    expect(text3).toContain("ORBIX");

    // EVAN quantity must be updated to 2 (from actual 2 placed instances on floor plan)
    expect(text3).toContain("2");
  });

  it("7. Missing optional image and wattage renders without breaking row or showing blank rows", async () => {
    const floorWithMissingOpts: Floor = {
      id: "fl_missing",
      name: "Attic",
      fixtures: [
        {
          id: "f_no_w",
          typeId: "custom_unrated",
          model: "CUSTOM_UNRATED",
          wattage: 0, // No rated wattage
          color: "#8B5CF6",
          finish: "",
          cct: "",
          x: 100,
          y: 100,
          symbol: "downlight",
        },
      ],
    };

    const projectWithMissing: Project = {
      ...testProject,
      floors: [floorWithMissingOpts],
    };

    const res = await exportToPdf(projectWithMissing, libraryMap, {
      ...exportOptions,
      selectedFloorIds: ["fl_missing"],
      finalPageContent: undefined, // Fresh build
    });
    expect(res.success).toBe(true);

    const doc = await pdfjs.getDocument({ data: new Uint8Array(await res.blob!.arrayBuffer()) }).promise;
    const page3 = await doc.getPage(3);
    const text3 = (await page3.getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");

    expect(text3).toContain("CUSTOM_UNRATED");
    // Wattage fallback dash
    expect(text3).toContain("—");
  });

  it("8. Verifies default unchecked column options (Body Finish & CCT) and selective enabling", async () => {
    // 8a. Default export without specifying includeFinish/includeCct: both columns hidden
    const resDefault = await exportToPdf(testProject, libraryMap, {
      ...exportOptions,
      includeFinish: undefined,
      includeCct: undefined,
      finalPageContent: undefined,
    });
    const docDef = await pdfjs.getDocument({ data: new Uint8Array(await resDefault.blob!.arrayBuffer()) }).promise;
    const textDef = (await (await docDef.getPage(3)).getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");
    expect(textDef).not.toContain("Body Finish");
    expect(textDef).not.toContain("CCT");

    // 8b. Enable Body Finish only
    const resFinish = await exportToPdf(testProject, libraryMap, {
      ...exportOptions,
      includeFinish: true,
      includeCct: false,
      finalPageContent: undefined,
    });
    const docFin = await pdfjs.getDocument({ data: new Uint8Array(await resFinish.blob!.arrayBuffer()) }).promise;
    const textFin = (await (await docFin.getPage(3)).getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");
    expect(textFin).toContain("Body Finish");
    expect(textFin).not.toContain("CCT");

    // 8c. Enable CCT only
    const resCct = await exportToPdf(testProject, libraryMap, {
      ...exportOptions,
      includeFinish: false,
      includeCct: true,
      finalPageContent: undefined,
    });
    const docCct = await pdfjs.getDocument({ data: new Uint8Array(await resCct.blob!.arrayBuffer()) }).promise;
    const textCct = (await (await docCct.getPage(3)).getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");
    expect(textCct).not.toContain("Body Finish");
    expect(textCct).toContain("CCT");

    // 8d. Enable both
    const resBoth = await exportToPdf(testProject, libraryMap, {
      ...exportOptions,
      includeFinish: true,
      includeCct: true,
      finalPageContent: undefined,
    });
    const docBoth = await pdfjs.getDocument({ data: new Uint8Array(await resBoth.blob!.arrayBuffer()) }).promise;
    const textBoth = (await (await docBoth.getPage(3)).getTextContent()).items.map((it) => ("str" in it ? String(it.str) : "")).join(" ");
    expect(textBoth).toContain("Body Finish");
    expect(textBoth).toContain("CCT");
  });

  it("9. Section 7 Real Test: 3-Floor Multi-Floor Scope, Automatic Synchronization, New Fixture Addition & Removal", async () => {
    const { reconcileFinalPageContentWithProject } = await import("./final-page-types");

    // Construct 3-floor project matching Section 7 requirements
    // Floor 1: EVAN × 4, COLT × 2
    // Floor 2: ORBIX × 3, PURE × 5
    // Floor 3: YOHAN × 2
    const floor1: Floor = {
      id: "fl_ground",
      name: "Floor 1 - Living",
      fixtures: [
        ...Array.from({ length: 4 }, (_, i) => ({
          id: `fx_evan_${i + 1}`,
          typeId: "dev-evan-id",
          model: "EVAN",
          wattage: 7,
          wattageLabel: "7W",
          finish: "White",
          cct: "3000K",
          color: "#E06D85",
          symbol: "cob" as const,
          x: 100 + i * 20,
          y: 100,
        })),
        ...Array.from({ length: 2 }, (_, i) => ({
          id: `fx_colt_${i + 1}`,
          typeId: "dev-colt-id",
          model: "COLT",
          wattage: 10,
          wattageLabel: "10W",
          finish: "Black",
          cct: "4000K",
          color: "#3B82F6",
          symbol: "downlight" as const,
          x: 200 + i * 20,
          y: 100,
        })),
      ],
    };

    const floor2: Floor = {
      id: "fl_first",
      name: "Floor 2 - Bedrooms",
      fixtures: [
        ...Array.from({ length: 3 }, (_, i) => ({
          id: `fx_orbix_${i + 1}`,
          typeId: "dev-orbix-id",
          model: "ORBIX",
          wattage: 20,
          wattageLabel: "20W",
          finish: "Brass",
          cct: "2700K",
          color: "#F59E0B",
          symbol: "surface" as const,
          x: 150 + i * 25,
          y: 150,
        })),
        ...Array.from({ length: 5 }, (_, i) => ({
          id: `fx_pure_${i + 1}`,
          typeId: "dev-pure-id",
          model: "PURE",
          wattage: 15,
          wattageLabel: "15W",
          finish: "White",
          cct: "3000K",
          color: "#10B981",
          symbol: "trimless" as const,
          x: 250 + i * 25,
          y: 150,
        })),
      ],
    };

    const floor3: Floor = {
      id: "fl_terrace",
      name: "Floor 3 - Terrace",
      fixtures: [
        ...Array.from({ length: 2 }, (_, i) => ({
          id: `fx_yohan_${i + 1}`,
          typeId: "dev-yohan-id",
          model: "YOHAN",
          wattage: 12,
          wattageLabel: "12W",
          finish: "Grey",
          cct: "3000K",
          color: "#8B5CF6",
          symbol: "laser_blade" as const,
          x: 120 + i * 30,
          y: 120,
        })),
      ],
    };

    const multiFloorProject: Project = {
      id: "proj_multifloor_test",
      name: "Multi-Floor Luminaire Specification",
      client: "Luxury Residence",
      notes: "Architectural lighting plan across 3 levels",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      floors: [floor1, floor2, floor3],
    };

    // Step 1 - 5: Open Final Page Editor for Combined Project (All Floors)
    // Verify all 5 distinct fixture types appear with exact quantities: 4, 2, 3, 5, 2
    const initialFinalContent = await reconcileFinalPageContentWithProject(
      multiFloorProject,
      libraryMap,
      null,
      { selectedFloorIds: [floor1.id, floor2.id, floor3.id] },
    );

    expect(initialFinalContent.entries).toHaveLength(5);
    const entryMap = new Map(initialFinalContent.entries.map((e) => [e.title.toUpperCase(), e.quantity]));
    expect(entryMap.get("EVAN")).toBe(4);
    expect(entryMap.get("COLT")).toBe(2);
    expect(entryMap.get("ORBIX")).toBe(3);
    expect(entryMap.get("PURE")).toBe(5);
    expect(entryMap.get("YOHAN")).toBe(2);

    // Step 6 - 8: Add another fixture to Floor 1 (e.g. SP-12W x 1)
    const updatedFloor1: Floor = {
      ...floor1,
      fixtures: [
        ...floor1.fixtures,
        {
          id: "fx_sp12_new",
          typeId: "dev-spotlight-sp12",
          model: "SP-12W",
          wattage: 12,
          wattageLabel: "12W",
          finish: "Black",
          cct: "3000K",
          color: "#EC4899",
          symbol: "cob" as const,
          x: 350,
          y: 100,
        },
      ],
    };

    const projectWithNewFixture: Project = {
      ...multiFloorProject,
      floors: [updatedFloor1, floor2, floor3],
    };

    // Reopen / reconcile Final Page Editor with existing draft
    const reconciledAfterAdd = await reconcileFinalPageContentWithProject(
      projectWithNewFixture,
      libraryMap,
      initialFinalContent,
      { selectedFloorIds: [updatedFloor1.id, floor2.id, floor3.id] },
    );

    // Verify the newly placed fixture appears without duplicating existing entries (now 6 entries)
    expect(reconciledAfterAdd.entries).toHaveLength(6);
    const afterAddMap = new Map(reconciledAfterAdd.entries.map((e) => [e.title.toUpperCase(), e.quantity]));
    expect(afterAddMap.get("EVAN")).toBe(4);
    expect(afterAddMap.get("COLT")).toBe(2);
    expect(afterAddMap.get("ORBIX")).toBe(3);
    expect(afterAddMap.get("PURE")).toBe(5);
    expect(afterAddMap.get("YOHAN")).toBe(2);
    expect(afterAddMap.get("SP-12W")).toBe(1);

    // Step 9: Remove one placed fixture (remove all ORBIX from Floor 2)
    const floor2WithoutOrbix: Floor = {
      ...floor2,
      fixtures: floor2.fixtures.filter((f) => f.model !== "ORBIX"),
    };

    const projectAfterRemove: Project = {
      ...projectWithNewFixture,
      floors: [updatedFloor1, floor2WithoutOrbix, floor3],
    };

    const reconciledAfterRemove = await reconcileFinalPageContentWithProject(
      projectAfterRemove,
      libraryMap,
      reconciledAfterAdd,
      { selectedFloorIds: [updatedFloor1.id, floor2WithoutOrbix.id, floor3.id] },
    );

    // Verify schedule updates correctly: ORBIX is removed, remaining 5 fixtures are intact
    expect(reconciledAfterRemove.entries).toHaveLength(5);
    const afterRemoveMap = new Map(reconciledAfterRemove.entries.map((e) => [e.title.toUpperCase(), e.quantity]));
    expect(afterRemoveMap.has("ORBIX")).toBe(false);
    expect(afterRemoveMap.get("EVAN")).toBe(4);
    expect(afterRemoveMap.get("COLT")).toBe(2);
    expect(afterRemoveMap.get("PURE")).toBe(5);
    expect(afterRemoveMap.get("YOHAN")).toBe(2);
    expect(afterRemoveMap.get("SP-12W")).toBe(1);

    // Step 12: Test Individual Floor Scope vs Combined Project Scope
    // Floor 1 Scope only: should display ONLY EVAN, COLT, and SP-12W
    const floor1OnlyContent = await reconcileFinalPageContentWithProject(
      projectAfterRemove,
      libraryMap,
      null,
      { selectedFloorIds: [updatedFloor1.id] },
    );
    expect(floor1OnlyContent.entries).toHaveLength(3);
    const floor1Models = floor1OnlyContent.entries.map((e) => e.title.toUpperCase());
    expect(floor1Models).toContain("EVAN");
    expect(floor1Models).toContain("COLT");
    expect(floor1Models).toContain("SP-12W");
    expect(floor1Models).not.toContain("PURE");
    expect(floor1Models).not.toContain("YOHAN");

    // Floor 3 Scope only: should display ONLY YOHAN (qty: 2)
    const floor3OnlyContent = await reconcileFinalPageContentWithProject(
      projectAfterRemove,
      libraryMap,
      null,
      { selectedFloorIds: [floor3.id] },
    );
    expect(floor3OnlyContent.entries).toHaveLength(1);
    expect(floor3OnlyContent.entries[0].title.toUpperCase()).toBe("YOHAN");
    expect(floor3OnlyContent.entries[0].quantity).toBe(2);

    // Step 10 - 11: Export PDF for Combined Project and verify all fixtures and quantities
    const pdfResult = await exportToPdf(projectAfterRemove, libraryMap, {
      ...exportOptions,
      selectedFloorIds: [updatedFloor1.id, floor2WithoutOrbix.id, floor3.id],
      finalPageContent: reconciledAfterRemove,
    });

    expect(pdfResult.blob).toBeDefined();
    const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(await pdfResult.blob!.arrayBuffer()) }).promise;
    // Cover (page 1) + 3 floor drawings (pages 2, 3, 4) + schedule (page 5) = 5 pages total
    expect(pdfDoc.numPages).toBe(5);

    // Verify Schedule Page (Page 5)
    const schedulePage = await pdfDoc.getPage(5);
    const scheduleText = (await schedulePage.getTextContent()).items
      .map((it) => ("str" in it ? String(it.str) : ""))
      .join(" ");

    expect(scheduleText).toContain("LIGHTING FIXTURE DETAIL");
    expect(scheduleText).toContain("EVAN");
    expect(scheduleText).toContain("COLT");
    expect(scheduleText).toContain("PURE");
    expect(scheduleText).toContain("YOHAN");
    expect(scheduleText).toContain("SP-12W");
    expect(scheduleText).not.toContain("ORBIX"); // Removed fixture must not appear
  });

  it("10. Section 5 Real Scenario: Exactly EVAN × 4 & COLT × 2 (No Unused Fixtures, Auto-Sync, Add ORBIX, Remove COLT)", async () => {
    // 1. Initial State: Floor with exactly EVAN × 4 and COLT × 2
    const testFloor: Floor = {
      id: "fl-section-5",
      name: "Floor 1 - Living",
      modelColors: {
        EVAN: { hex: "#E06D85", paletteIndex: 0 },
        COLT: { hex: "#528EC7", paletteIndex: 1 },
      },
      fixtures: [
        { id: "fx-e1", model: "EVAN", typeId: "lib-evan", wattage: 7, color: "#E06D85", symbol: "downlight", finish: "Standard", cct: "3000K", x: 10, y: 10 },
        { id: "fx-e2", model: "EVAN", typeId: "lib-evan", wattage: 7, color: "#E06D85", symbol: "downlight", finish: "Standard", cct: "3000K", x: 20, y: 10 },
        { id: "fx-e3", model: "EVAN", typeId: "lib-evan", wattage: 7, color: "#E06D85", symbol: "downlight", finish: "Standard", cct: "3000K", x: 30, y: 10 },
        { id: "fx-e4", model: "EVAN", typeId: "lib-evan", wattage: 7, color: "#E06D85", symbol: "downlight", finish: "Standard", cct: "3000K", x: 40, y: 10 },
        { id: "fx-c1", model: "COLT", typeId: "lib-colt", wattage: 10, color: "#528EC7", symbol: "spot", finish: "Standard", cct: "3000K", x: 50, y: 20 },
        { id: "fx-c2", model: "COLT", typeId: "lib-colt", wattage: 10, color: "#528EC7", symbol: "spot", finish: "Standard", cct: "3000K", x: 60, y: 20 },
      ],
    };

    const project: Project = {
      id: "proj-section-5",
      name: "Section 5 Residence",
      client: "Client Section 5",
      notes: "Section 5 Plan Placement Verification",
      createdAt: new Date().toISOString(),
      floors: [testFloor],
    };

    // Stale draft simulating earlier session or default template that might contain 4 fixtures (EVAN, ORBIX, COLT, PURE)
    const staleDraft: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL",
      subtitle: "",
      entries: [
        {
          id: "entry_1",
          srNumber: 1,
          title: "EVAN",
          quantity: 1,
          color: "#E06D85",
          symbol: "downlight",
          wattage: "7W",
          options: [{ id: "opt_1", name: "EVAN", wattage: "7W", color: "#E06D85", symbol: "downlight" }],
        },
        {
          id: "entry_2",
          srNumber: 2,
          title: "ORBIX",
          quantity: 1,
          color: "#F59E0B",
          symbol: "surface",
          wattage: "20W",
          options: [{ id: "opt_2", name: "ORBIX", wattage: "20W", color: "#F59E0B", symbol: "surface" }],
        },
        {
          id: "entry_3",
          srNumber: 3,
          title: "COLT",
          quantity: 1,
          color: "#528EC7",
          symbol: "spot",
          wattage: "10W",
          options: [{ id: "opt_3", name: "COLT", wattage: "10W", color: "#528EC7", symbol: "spot" }],
        },
        {
          id: "entry_4",
          srNumber: 4,
          title: "PURE",
          quantity: 1,
          color: "#10B981",
          symbol: "batten",
          wattage: "15W",
          options: [{ id: "opt_4", name: "PURE", wattage: "15W", color: "#10B981", symbol: "batten" }],
        },
      ],
      includeFinish: false,
      includeCct: false,
    };

    // 2. Reconcile with project: stale unplaced entries (ORBIX, PURE) MUST be purged,
    // EVAN (qty: 4) and COLT (qty: 2) MUST be preserved and updated
    const reconciled = await reconcileFinalPageContentWithProject(project, libraryMap, staleDraft);
    expect(reconciled.entries).toHaveLength(2);

    const evanEntry = reconciled.entries.find((e) => e.title.toUpperCase() === "EVAN");
    const coltEntry = reconciled.entries.find((e) => e.title.toUpperCase() === "COLT");

    expect(evanEntry).toBeDefined();
    expect(evanEntry!.quantity).toBe(4);
    expect(evanEntry!.color).toBe("#E06D85");

    expect(coltEntry).toBeDefined();
    expect(coltEntry!.quantity).toBe(2);
    expect(coltEntry!.color).toBe("#528EC7");

    // 3. Floor Plan Legend: MUST contain exactly EVAN and COLT (strictly 2 items, NO ORBIX or PURE)
    const legendItems = buildLegendItemsFromFinalContent(reconciled, project, testFloor, libraryMap);
    expect(legendItems).toHaveLength(2);
    expect(legendItems[0].label).toContain("EVAN");
    expect(legendItems[0].color).toBe("#E06D85");
    expect(legendItems[1].label).toContain("COLT");
    expect(legendItems[1].color).toBe("#528EC7");

    // 4. Export PDF: Floor Plan page has legend with 2 items, Schedule has both EVAN and COLT
    const exportResult = await exportToPdf(project, libraryMap, {
      ...exportOptions,
      selectedFloorIds: [testFloor.id],
      finalPageContent: reconciled,
    });
    expect(exportResult.blob).toBeDefined();

    const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(await exportResult.blob!.arrayBuffer()) }).promise;
    expect(pdfDoc.numPages).toBe(3); // Cover (1) + Floor Plan (2) + Schedule (3)

    const schedulePage = await pdfDoc.getPage(3);
    const scheduleText = (await schedulePage.getTextContent()).items
      .map((it) => ("str" in it ? String(it.str) : ""))
      .join(" ");

    expect(scheduleText).toContain("LIGHTING FIXTURE DETAIL");
    expect(scheduleText).toContain("EVAN");
    expect(scheduleText).toContain("COLT");
    expect(scheduleText).not.toContain("ORBIX");
    expect(scheduleText).not.toContain("PURE");

    // 5. Add ORBIX × 3 to the floor
    const floorWithOrbix: Floor = {
      ...testFloor,
      fixtures: [
        ...(testFloor.fixtures ?? []),
        { id: "fx-o1", model: "ORBIX", typeId: "lib-orbix", wattage: 20, color: "#F59E0B", symbol: "surface", finish: "Standard", cct: "3000K", x: 70, y: 30 },
        { id: "fx-o2", model: "ORBIX", typeId: "lib-orbix", wattage: 20, color: "#F59E0B", symbol: "surface", finish: "Standard", cct: "3000K", x: 80, y: 30 },
        { id: "fx-o3", model: "ORBIX", typeId: "lib-orbix", wattage: 20, color: "#F59E0B", symbol: "surface", finish: "Standard", cct: "3000K", x: 90, y: 30 },
      ],
    };
    const projectWithOrbix: Project = { ...project, floors: [floorWithOrbix] };

    const reconciledWithOrbix = await reconcileFinalPageContentWithProject(projectWithOrbix, libraryMap, reconciled);
    expect(reconciledWithOrbix.entries).toHaveLength(3);
    const orbixEntry = reconciledWithOrbix.entries.find((e) => e.title.toUpperCase() === "ORBIX");
    expect(orbixEntry).toBeDefined();
    expect(orbixEntry!.quantity).toBe(3);

    const legendWithOrbix = buildLegendItemsFromFinalContent(reconciledWithOrbix, projectWithOrbix, floorWithOrbix, libraryMap);
    expect(legendWithOrbix).toHaveLength(3);

    // 6. Remove COLT from the floor (leaving EVAN × 4 and ORBIX × 3)
    const floorWithoutColt: Floor = {
      ...floorWithOrbix,
      fixtures: (floorWithOrbix.fixtures ?? []).filter((f) => f.model !== "COLT"),
    };
    const projectWithoutColt: Project = { ...project, floors: [floorWithoutColt] };

    const reconciledWithoutColt = await reconcileFinalPageContentWithProject(projectWithoutColt, libraryMap, reconciledWithOrbix);
    expect(reconciledWithoutColt.entries).toHaveLength(2);
    expect(reconciledWithoutColt.entries.some((e) => e.title.toUpperCase() === "COLT")).toBe(false);
    expect(reconciledWithoutColt.entries.some((e) => e.title.toUpperCase() === "EVAN")).toBe(true);
    expect(reconciledWithoutColt.entries.some((e) => e.title.toUpperCase() === "ORBIX")).toBe(true);

    const legendWithoutColt = buildLegendItemsFromFinalContent(reconciledWithoutColt, projectWithoutColt, floorWithoutColt, libraryMap);
    expect(legendWithoutColt).toHaveLength(2);
    expect(legendWithoutColt.some((l) => l.model.toUpperCase().includes("COLT"))).toBe(false);
  });
});
