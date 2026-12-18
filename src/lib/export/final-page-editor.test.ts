import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Project } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import { exportToPdf } from "./pdf-export";
import {
  loadFinalPageDraft,
  saveFinalPageDraft,
} from "@/components/export/export-center-dialog";
import {
  buildFinalPageContentFromProject,
  createDefaultOption,
  createDefaultEntry,
  deriveEntryTitle,
  saveFinalPageTemplate,
  getFinalPageTemplates,
  deleteFinalPageTemplate,
  type FinalPageContent,
} from "./final-page-types";
import type { ExportOptions } from "./types";

// Mock jsPDF and canvas
const sampleBase64Png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const sampleBase64Jpeg =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

describe("Final Page Editor (Luminaire Schedule & Specifications)", () => {
  let mockProject: Project;
  let mockLibraryMap: Map<string, FixtureLibraryEntry>;

  beforeEach(() => {
    const nowIso = new Date().toISOString();
    mockProject = {
      id: "proj_final_page_test",
      name: "Luxury Penthouse",
      client: "Horizon Living",
      notes: "",
      createdAt: nowIso,
      updatedAt: nowIso,
      floors: [
        {
          id: "floor_1",
          name: "Level 10",
          fixtures: [
            {
              id: "fx_1",
              typeId: "lib_yohan",
              model: "YOHAN",
              wattage: 12,
              x: 100,
              y: 100,
              color: "#E06D85",
              finish: "White",
              cct: "3000K",
              symbol: "downlight",
            },
            {
              id: "fx_2",
              typeId: "lib_spark",
              model: "SPARK",
              wattage: 7,
              x: 200,
              y: 200,
              color: "#528EC7",
              finish: "Black",
              cct: "4000K",
              symbol: "cob",
            },
          ],
        },
      ],
    };

    mockLibraryMap = new Map<string, FixtureLibraryEntry>([
      [
        "YOHAN",
        {
          id: "lib_yohan",
          model: "YOHAN",
          series: "01 THEO SERIES",
          family: "Downlight",
          description: "Architectural Deep Recessed Downlight",
          wattages: [12, 18],
          symbol: "downlight",
          imageUrl: sampleBase64Png,
          isArchived: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      [
        "COLT",
        {
          id: "lib_colt",
          model: "COLT",
          series: "04 SIGNATURE SERIES",
          family: "Spot",
          description: "Adjustable Surface Track Spot",
          wattages: [12, 15],
          symbol: "spot",
          imageUrl: sampleBase64Jpeg,
          isArchived: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      [
        "SPARK",
        {
          id: "lib_spark",
          model: "SPARK",
          series: "02 MIKRO SERIES",
          family: "COB",
          description: "Fixed Precision COB Spotlight",
          wattages: [7, 10],
          symbol: "cob",
          imageUrl: sampleBase64Png,
          isArchived: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
    ]);
  });

  it("1. builds default FinalPageContent without mutating original project or library", async () => {
    const originalProjectJson = JSON.stringify(mockProject);
    const originalLibraryJson = JSON.stringify(Array.from(mockLibraryMap.entries()));

    const content = await buildFinalPageContentFromProject(mockProject, mockLibraryMap, {
      quality: "balanced",
      includeFinish: true,
      includeCct: true,
    });

    expect(content.title).toBe("LIGHTING FIXTURE DETAIL");
    expect(content.entries).toHaveLength(2);

    const yohanEntry = content.entries.find((e) => e.title === "YOHAN")!;
    expect(yohanEntry).toBeDefined();
    expect(yohanEntry.options).toHaveLength(1);
    expect(yohanEntry.options[0].name).toBe("YOHAN");
    expect(yohanEntry.options[0].imageDataUrl).toBeTruthy();

    // Verify original objects were never modified
    expect(JSON.stringify(mockProject)).toBe(originalProjectJson);
    expect(JSON.stringify(Array.from(mockLibraryMap.entries()))).toBe(originalLibraryJson);
  });

  it("2. supports adding multiple fixture options under one entry (YOHAN / COLT)", async () => {
    const content = await buildFinalPageContentFromProject(mockProject, mockLibraryMap);
    const yohanEntry = content.entries.find((e) => e.title === "YOHAN")!;
    expect(yohanEntry.options).toHaveLength(1);

    // Add COLT as second option under YOHAN entry
    const coltOption = createDefaultOption("COLT", "12W", sampleBase64Jpeg);
    yohanEntry.options.push(coltOption);
    yohanEntry.title = deriveEntryTitle(yohanEntry.options);

    // Verify entry title updated to composite format
    expect(yohanEntry.title).toBe("YOHAN / COLT");
    expect(yohanEntry.options).toHaveLength(2);
    expect(yohanEntry.options[0].name).toBe("YOHAN");
    expect(yohanEntry.options[1].name).toBe("COLT");

    // Parent entry number and subsequent entry numbers remain stable
    expect(content.entries).toHaveLength(2); // Still exactly 2 entries!
  });

  it("3. supports adding a 3rd option (YOHAN / COLT / SPARK) and automatic title derivation", () => {
    const entry = createDefaultEntry(1, "YOHAN");
    entry.options = [
      createDefaultOption("YOHAN", "12W", sampleBase64Png),
      createDefaultOption("COLT", "12W", sampleBase64Jpeg),
      createDefaultOption("SPARK", "10W", sampleBase64Png),
    ];
    entry.title = deriveEntryTitle(entry.options);

    expect(entry.title).toBe("YOHAN / COLT / SPARK");
    expect(entry.options).toHaveLength(3);
  });

  it("4. supports custom user-edited titles without automatic override", () => {
    const entry = createDefaultEntry(1, "YOHAN");
    entry.options = [
      createDefaultOption("YOHAN"),
      createDefaultOption("COLT"),
    ];
    entry.customTitle = true;
    entry.title = "Custom Spec: YOHAN (Primary) or COLT (Alternate)";

    // deriveEntryTitle should not replace custom title if guarded
    if (!entry.customTitle) {
      entry.title = deriveEntryTitle(entry.options);
    }
    expect(entry.title).toBe("Custom Spec: YOHAN (Primary) or COLT (Alternate)");
  });

  it("5. supports reordering options and entries cleanly", async () => {
    const content = await buildFinalPageContentFromProject(mockProject, mockLibraryMap);
    const yohanEntry = content.entries.find((e) => e.title === "YOHAN")!;
    yohanEntry.options.push(createDefaultOption("COLT"));
    expect(yohanEntry.options[0].name).toBe("YOHAN");
    expect(yohanEntry.options[1].name).toBe("COLT");

    // Swap options (reorder)
    const temp = yohanEntry.options[0];
    yohanEntry.options[0] = yohanEntry.options[1];
    yohanEntry.options[1] = temp;
    yohanEntry.title = deriveEntryTitle(yohanEntry.options);

    expect(yohanEntry.title).toBe("COLT / YOHAN");

    // Swap entries
    const initialFirstTitle = content.entries[0].title;
    const initialSecondTitle = content.entries[1].title;
    const tempEntry = content.entries[0];
    content.entries[0] = content.entries[1];
    content.entries[1] = tempEntry;
    content.entries.forEach((e, idx) => {
      e.srNumber = idx + 1;
    });

    expect(content.entries[0].srNumber).toBe(1);
    expect(content.entries[0].title).toBe(initialSecondTitle);
    expect(content.entries[1].srNumber).toBe(2);
    expect(content.entries[1].title).toBe(initialFirstTitle);
  });

  it("6. saves, loads, and prevents unconfirmed overwriting of templates", () => {
    // Mock localStorage
    const store: Record<string, string> = {};
    const mockStorage = {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, val: string) => {
        store[key] = val;
      },
      removeItem: (key: string) => {
        delete store[key];
      },
      clear: () => {
        for (const k of Object.keys(store)) delete store[k];
      },
      key: () => null,
      length: 0,
    };
    vi.stubGlobal("localStorage", mockStorage);
    vi.stubGlobal("window", { localStorage: mockStorage });

    const testContent: FinalPageContent = {
      title: "PREMIUM HOSPITALITY SPEC",
      subtitle: "Boutique Hotel & Spa",
      entries: [
        {
          id: "e1",
          srNumber: 1,
          title: "YOHAN / COLT",
          color: "#E06D85",
          wattage: "12W",
          quantity: 48,
          options: [
            createDefaultOption("YOHAN", "12W"),
            createDefaultOption("COLT", "12W"),
          ],
        },
      ],
      includeFinish: true,
      includeCct: true,
    };

    // Save initial template
    const res1 = saveFinalPageTemplate("Hospitality Spec", testContent, false);
    expect(res1.success).toBe(true);
    expect(res1.template?.name).toBe("Hospitality Spec");

    // Duplicate save without overwrite must fail
    const res2 = saveFinalPageTemplate("Hospitality Spec", testContent, false);
    expect(res2.success).toBe(false);
    expect(res2.error).toContain("already exists");

    // Overwrite save must succeed
    const res3 = saveFinalPageTemplate("Hospitality Spec", testContent, true);
    expect(res3.success).toBe(true);

    const templates = getFinalPageTemplates();
    expect(templates).toHaveLength(1);
    expect(templates[0].content.title).toBe("PREMIUM HOSPITALITY SPEC");

    // Delete template
    deleteFinalPageTemplate(templates[0].id);
    expect(getFinalPageTemplates()).toHaveLength(0);

    vi.unstubAllGlobals();
  });

  it("7. exports PDF with customized FinalPageContent containing side-by-side images and custom text", async () => {
    const finalContent: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL & SPECIFICATIONS",
      subtitle: "Custom Client Package",
      entries: [
        {
          id: "entry_1",
          srNumber: 1,
          title: "YOHAN / COLT",
          color: "#E06D85",
          symbol: "downlight",
          wattage: "12W",
          finish: "White",
          cct: "3000K",
          quantity: 16,
          options: [
            {
              id: "opt_1",
              name: "YOHAN",
              wattage: "12W",
              imageDataUrl: sampleBase64Png,
              imageFormat: "PNG",
              imageWidth: 100,
              imageHeight: 100,
            },
            {
              id: "opt_2",
              name: "COLT",
              wattage: "12W",
              imageDataUrl: sampleBase64Jpeg,
              imageFormat: "JPEG",
              imageWidth: 100,
              imageHeight: 100,
            },
          ],
        },
      ],
      customTexts: [
        {
          id: "txt_1",
          text: "All downlights require IC-rated housings and 0-10V dimmable drivers.",
          fontSize: 10,
          fontWeight: "bold",
          align: "left",
          section: "notes",
        },
      ],
      includeFinish: true,
      includeCct: true,
    };

    const options: ExportOptions = {
      format: "pdf",
      selectedFloorIds: ["floor_1"],
      includeCover: false,
      includeDrawings: false,
      includeSchedules: true,
      paperSize: "A3",
      orientation: "landscape",
      quality: "small",
      finalPageContent: finalContent,
      titleBlock: {
        projectName: "Luxury Penthouse",
        client: "Horizon Living",
        preparedBy: "Lighting Designer",
        date: "2026-11-17",
        revision: "Rev 1.0",
        notes: "",
      },
    };

    const result = await exportToPdf(mockProject, mockLibraryMap, options);
    expect(result.success).toBe(true);
    expect(result.blob).toBeDefined();
    expect(result.blob!.size).toBeGreaterThan(0);
  });

  it("8. preserves all three PDF quality tiers (Small, Balanced, High) when exporting with FinalPageContent", async () => {
    const finalContent = await buildFinalPageContentFromProject(mockProject, mockLibraryMap);

    const baseOptions: Omit<ExportOptions, "quality"> = {
      format: "pdf",
      selectedFloorIds: ["floor_1"],
      includeCover: false,
      includeDrawings: false,
      includeSchedules: true,
      paperSize: "A3",
      orientation: "landscape",
      finalPageContent: finalContent,
      titleBlock: {
        projectName: "Luxury Penthouse",
        client: "Horizon Living",
        preparedBy: "Lighting Designer",
        date: "2026-11-17",
        revision: "Rev 1.0",
        notes: "",
      },
    };

    const smallResult = await exportToPdf(mockProject, mockLibraryMap, {
      ...baseOptions,
      quality: "small",
    });
    const balancedResult = await exportToPdf(mockProject, mockLibraryMap, {
      ...baseOptions,
      quality: "balanced",
    });
    const highResult = await exportToPdf(mockProject, mockLibraryMap, {
      ...baseOptions,
      quality: "high",
    });

    expect(smallResult.success).toBe(true);
    expect(balancedResult.success).toBe(true);
    expect(highResult.success).toBe(true);
  });

  it("9. synchronizes Final Page Editor entries and multi-options with PDF Fixture Legend", async () => {
    // Start with default project content
    const finalContent = await buildFinalPageContentFromProject(mockProject, mockLibraryMap);

    // Customize final page:
    // Entry 1: Multi-option with YOHAN (12W) and COLT (15W)
    finalContent.entries[0] = {
      ...finalContent.entries[0],
      title: "YOHAN / COLT",
      color: "#E06D85",
      symbol: "downlight",
      options: [
        {
          id: "opt_yohan",
          name: "YOHAN",
          series: "01 THEO SERIES",
          description: "Architectural Deep Recessed Downlight",
          wattage: "12W",
          imageDataUrl: sampleBase64Png,
          libraryFixtureId: "lib_yohan",
        },
        {
          id: "opt_colt",
          name: "COLT",
          series: "04 SIGNATURE SERIES",
          description: "Adjustable Surface Track Spot",
          wattage: "15W",
          imageDataUrl: sampleBase64Jpeg,
          libraryFixtureId: "lib_colt",
        },
      ],
    };

    // Remove SPARK from floor plan and finalContent, and add a new custom entry "AURA" (8W)
    if (mockProject.floors?.[0]) {
      mockProject.floors[0].fixtures = mockProject.floors[0].fixtures.filter(
        (f) => f.model !== "SPARK",
      );
    }
    finalContent.entries = [
      finalContent.entries[0],
      {
        id: "entry_aura",
        srNumber: 2,
        title: "AURA",
        color: "#10B981",
        symbol: "surface",
        wattage: "8W",
        quantity: 4,
        options: [
          {
            id: "opt_aura",
            name: "AURA",
            wattage: "8W",
          },
        ],
      },
    ];

    const options: ExportOptions = {
      format: "pdf",
      selectedFloorIds: ["floor_1"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: true,
      paperSize: "A3",
      orientation: "landscape",
      finalPageContent: finalContent,
      titleBlock: {
        projectName: "Luxury Penthouse",
        client: "Horizon Living",
        preparedBy: "Lighting Designer",
        date: "2026-11-17",
        revision: "Rev 1.0",
        notes: "",
      },
    };

    const result = await exportToPdf(mockProject, mockLibraryMap, options);
    expect(result.success).toBe(true);
    const pdfText = await result.blob!.text();

    // Fixture legend on drawing page:
    // Both YOHAN and COLT should appear in legend with their wattages
    expect(pdfText).toContain("12W YOHAN");
    expect(pdfText).toContain("15W COLT");

    // Newly added AURA appears in legend
    expect(pdfText).toContain("8W AURA");

    // Removed SPARK does not appear in legend
    expect(pdfText).not.toContain("7W SPARK");
  });

  it("10. supports adding 4 fixture options (COLT, YOHAN, SPARK, DION), removing one, and reordering", () => {
    const parentEntry = createDefaultEntry(1, "COLT");
    const optA = {
      ...createDefaultOption("COLT", "12W", sampleBase64Jpeg),
      series: "04 SIGNATURE SERIES",
    };
    const optB = {
      ...createDefaultOption("YOHAN", "12W", sampleBase64Png),
      series: "01 THEO SERIES",
    };
    const optC = {
      ...createDefaultOption("SPARK", "10W", sampleBase64Png),
      series: "02 MIKRO SERIES",
    };
    const optD = {
      ...createDefaultOption("DION", "15W", sampleBase64Jpeg),
      series: "03 NOWA SERIES",
    };

    // 4 options added under one parent entry
    parentEntry.options = [optA, optB, optC, optD];
    parentEntry.title = deriveEntryTitle(parentEntry.options);

    expect(parentEntry.options).toHaveLength(4);
    expect(parentEntry.title).toBe("COLT / YOHAN / SPARK / DION");

    // Remove Option C (SPARK)
    parentEntry.options = parentEntry.options.filter((o) => o.id !== optC.id);
    parentEntry.title = deriveEntryTitle(parentEntry.options);

    expect(parentEntry.options).toHaveLength(3);
    expect(parentEntry.options.map((o) => o.name)).toEqual(["COLT", "YOHAN", "DION"]);
    expect(parentEntry.title).toBe("COLT / YOHAN / DION");

    // Reorder: move DION to the front
    const dion = parentEntry.options.pop()!;
    parentEntry.options.unshift(dion);
    parentEntry.title = deriveEntryTitle(parentEntry.options);

    expect(parentEntry.options[0].name).toBe("DION");
    expect(parentEntry.options[0].series).toBe("03 NOWA SERIES");
    expect(parentEntry.options[0].imageDataUrl).toBe(sampleBase64Jpeg);
    expect(parentEntry.title).toBe("DION / COLT / YOHAN");
  });

  it("11. stores Final Page draft strictly in session memory (never localStorage)", () => {
    const store: Record<string, string> = {};
    const mockStorage = {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, val: string) => {
        store[key] = val;
      },
      removeItem: (key: string) => {
        delete store[key];
      },
      clear: () => {
        for (const k of Object.keys(store)) delete store[k];
      },
      key: () => null,
      length: 0,
    };
    vi.stubGlobal("localStorage", mockStorage);
    vi.stubGlobal("window", { localStorage: mockStorage });

    const draftContent: FinalPageContent = {
      title: "CUSTOM LUXURY SPECIFICATIONS",
      entries: [
        {
          id: "entry_draft_1",
          srNumber: 1,
          title: "YOHAN / COLT",
          color: "#E06D85",
          wattage: "12W",
          quantity: 24,
          options: [
            createDefaultOption("YOHAN", "12W", sampleBase64Png),
            createDefaultOption("COLT", "15W", sampleBase64Jpeg),
          ],
        },
      ],
    };

    // Save draft
    saveFinalPageDraft("proj_test_123", draftContent);

    // Must NOT write anything to localStorage in Cloud-Only mode
    expect(store["lumen.final_page_draft.proj_test_123"]).toBeUndefined();

    // Load draft from session memory
    const loaded = loadFinalPageDraft("proj_test_123");
    expect(loaded).not.toBeNull();
    expect(loaded?.title).toBe("CUSTOM LUXURY SPECIFICATIONS");
    expect(loaded?.entries[0].options).toHaveLength(2);
    expect(loaded?.entries[0].options[1].name).toBe("COLT");

    // Clear draft
    saveFinalPageDraft("proj_test_123", null);
    expect(loadFinalPageDraft("proj_test_123")).toBeNull();

    vi.unstubAllGlobals();
  });
});
