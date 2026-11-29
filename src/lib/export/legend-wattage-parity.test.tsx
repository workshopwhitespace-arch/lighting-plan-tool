import { describe, expect, it, vi, beforeEach } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  buildFinalPageContentFromProject,
  reconcileFinalPageContentWithProject,
  buildLegendItemsFromFinalContent,
  formatWattage,
  formatFixtureLegendLabel,
} from "@/lib/export/final-page-types";
import { exportToPdf } from "@/lib/export/pdf-export";
import {
  FinalPageEditorDialog,
} from "@/components/export/final-page-editor-dialog";
import {
  saveFinalPageDraft,
  loadFinalPageDraft,
} from "@/components/export/export-center-dialog";
import { PlanCanvas } from "@/components/editor/plan-canvas";
import { calculateVariantGroups } from "@/lib/fixtures/calculations";
import { parseProjects, type Project, type Floor } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { UseEditorResult } from "@/hooks/use-editor";
import type { ExportOptions } from "@/lib/export/types";

vi.mock("@/lib/supabase/auth-context", () => ({
  useAuth: () => ({ user: null, isCloudConfigured: false }),
}));

vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn().mockResolvedValue(null),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) => (
    <div data-open={open ? "true" : "false"}>{open ? children : null}</div>
  ),
  DialogTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));

const recordedPdfTexts: string[] = [];
const recordedPdfCircles: { x: number; y: number; r: number; style?: string }[] = [];
const recordedPdfRects: { x: number; y: number; w: number; h: number; style?: string }[] = [];

vi.mock("jspdf", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("jspdf");
  const ActualJsPDF = (actual.default || actual.jsPDF) as new (...args: unknown[]) => Record<string, unknown>;

  class CapturingJsPDF extends ActualJsPDF {
    constructor(...args: unknown[]) {
      super(...args);
      const origText = (this as Record<string, unknown>).text as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).text = (text: string | string[], x: number, y: number, ...rest: unknown[]) => {
        recordedPdfTexts.push(Array.isArray(text) ? text.join(" ") : String(text));
        return origText.call(this, text, x, y, ...rest);
      };
      const origCircle = (this as Record<string, unknown>).circle as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).circle = (x: number, y: number, r: number, style?: string, ...rest: unknown[]) => {
        recordedPdfCircles.push({ x, y, r, style });
        return origCircle.call(this, x, y, r, style, ...rest);
      };
      const origRect = (this as Record<string, unknown>).rect as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).rect = (x: number, y: number, w: number, h: number, style?: string, ...rest: unknown[]) => {
        recordedPdfRects.push({ x, y, w, h, style });
        return origRect.call(this, x, y, w, h, style, ...rest);
      };
    }
  }

  return { ...actual, default: CapturingJsPDF, jsPDF: CapturingJsPDF };
});

describe("Editor <-> PDF Fixture Legend Wattage Parity", () => {
  let mockStore: Record<string, string> = {};

  beforeEach(() => {
    recordedPdfTexts.length = 0;
    recordedPdfCircles.length = 0;
    recordedPdfRects.length = 0;
    mockStore = {};
    const storage = {
      getItem: (k: string) => mockStore[k] ?? null,
      setItem: (k: string, v: string) => {
        mockStore[k] = String(v);
      },
      removeItem: (k: string) => {
        delete mockStore[k];
      },
      clear: () => {
        mockStore = {};
      },
    };
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("window", {
      localStorage: storage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      matchMedia: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
    vi.stubGlobal("document", {
      createElement: () => ({ href: "", download: "", click: vi.fn() }),
      body: { appendChild: vi.fn(), removeChild: vi.fn() },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    if (typeof URL.createObjectURL !== "function") {
      URL.createObjectURL = vi.fn(() => "blob:mock");
    }
    if (typeof URL.revokeObjectURL !== "function") {
      URL.revokeObjectURL = vi.fn();
    }
  });

  const sparkLib: FixtureLibraryEntry = {
    id: "lib-spark",
    model: "SPARK",
    series: "02 MIKRO SERIES",
    family: "Spotlights",
    description: "Spark accent spotlight",
    wattages: [1, 3, 12],
    symbol: "spot",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const linearOptionalLib: FixtureLibraryEntry = {
    id: "lib-linear-opt",
    model: "SLIM TRACK",
    series: "07 LUNAR STRIPS AND DRIVERS",
    family: "Linear",
    description: "Optional wattage track",
    // Library carries a default wattage array, but placed instance has no wattage assigned!
    wattages: [15, 30],
    symbol: "magnetic_track",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const evanLib: FixtureLibraryEntry = {
    id: "lib-evan",
    model: "EVAN",
    series: "01 THEO SERIES",
    family: "Downlights",
    description: "Evan downlight",
    wattages: [7],
    symbol: "downlight",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const libraryMap = new Map<string, FixtureLibraryEntry>([
    [sparkLib.id, sparkLib],
    [linearOptionalLib.id, linearOptionalLib],
    [evanLib.id, evanLib],
  ]);

  const groundFloor: Floor = {
    id: "fl-ground",
    name: "Ground Floor",
    fixtures: [
      {
        id: "fx-spark-1w",
        typeId: sparkLib.id,
        model: "SPARK",
        wattage: 1,
        finish: "Black",
        cct: "3000K",
        color: "#E06D85",
        symbol: "spot",
        x: 100,
        y: 120,
      },
      {
        id: "fx-spark-3w",
        typeId: sparkLib.id,
        model: "SPARK",
        wattage: 3,
        finish: "Black",
        cct: "3000K",
        color: "#528EC7",
        symbol: "spot",
        x: 220,
        y: 120,
      },
      {
        id: "fx-evan-7w",
        typeId: evanLib.id,
        model: "EVAN",
        wattage: 7,
        finish: "White",
        cct: "3000K",
        color: "#E0A458",
        symbol: "downlight",
        x: 340,
        y: 120,
      },
      {
        id: "fx-slim-nowatt",
        typeId: linearOptionalLib.id,
        model: "SLIM TRACK",
        wattage: 0,
        finish: "Black",
        cct: "3000K",
        color: "#10B981",
        symbol: "magnetic_track",
        x: 460,
        y: 120,
      },
    ],
  };

  const project: Project = {
    id: "proj-parity-1",
    name: "Villa Lighting",
    client: "Studio Client",
    notes: "",
    createdAt: "2026-01-01T00:00:00.000Z",
    floors: [groundFloor],
  };

  it("1. Rejects 0W / undefinedW / nullW / dash placeholders in shared helpers", () => {
    expect(formatWattage(0)).toBe("");
    expect(formatWattage("0")).toBe("");
    expect(formatWattage("0W")).toBe("");
    expect(formatWattage("0 W")).toBe("");
    expect(formatWattage("undefined")).toBe("");
    expect(formatWattage("undefinedW")).toBe("");
    expect(formatWattage("null")).toBe("");
    expect(formatWattage("nullW")).toBe("");
    expect(formatWattage("NaNW")).toBe("");
    expect(formatWattage("—")).toBe("");
    expect(formatWattage(1)).toBe("1W");
    expect(formatWattage("3W")).toBe("3W");
    expect(formatWattage("7 × 2W")).toBe("7 × 2W");

    expect(formatFixtureLegendLabel("SPARK", 1)).toBe("1W SPARK");
    expect(formatFixtureLegendLabel("SPARK", "3 W")).toBe("3W SPARK");
    expect(formatFixtureLegendLabel("SLIM TRACK", 0)).toBe("SLIM TRACK");
    expect(formatFixtureLegendLabel("SLIM TRACK", "undefinedW")).toBe("SLIM TRACK");
    expect(formatFixtureLegendLabel("SLIM TRACK", "nullW")).toBe("SLIM TRACK");
  });

  it("2. Uses actual placed instance wattage (not unrelated library default) when building & calculating variants", async () => {
    const groups = calculateVariantGroups(groundFloor.fixtures ?? [], libraryMap);
    const slimGroup = groups.find((g) => g.model === "SLIM TRACK");
    expect(slimGroup).toBeDefined();
    expect(slimGroup?.wattage).toBe(0);

    const content = await buildFinalPageContentFromProject(project, libraryMap, {
      selectedFloorIds: [groundFloor.id],
    });
    const slimEntry = content.entries.find((e) => e.title === "SLIM TRACK");
    expect(slimEntry).toBeDefined();
    expect(slimEntry?.wattage).toBe("");
    expect(slimEntry?.options[0]?.wattage).toBe("");

    const spark1 = content.entries.find(
      (e) => e.title === "SPARK" && formatFixtureLegendLabel("SPARK", e.wattage) === "1W SPARK",
    );
    const spark3 = content.entries.find(
      (e) => e.title === "SPARK" && formatFixtureLegendLabel("SPARK", e.wattage) === "3W SPARK",
    );
    expect(spark1).toBeDefined();
    expect(spark3).toBeDefined();
  });

  it("3. Produces identical legend labels in Final Page Editor, Plan Canvas sheet legend, and PDF export", async () => {
    const reconciled = await reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      null,
      { selectedFloorIds: [groundFloor.id] },
    );

    const editorLegendItems = buildLegendItemsFromFinalContent(
      reconciled,
      project,
      undefined,
      libraryMap,
      [groundFloor.id],
    );
    const pdfLegendItems = buildLegendItemsFromFinalContent(
      reconciled,
      project,
      groundFloor,
      libraryMap,
    );

    const editorLabels = editorLegendItems.map((i) => i.label);
    const pdfLabels = pdfLegendItems.map((i) => i.label);

    expect(editorLabels).toEqual(pdfLabels);
    expect(editorLabels).toContain("1W SPARK");
    expect(editorLabels).toContain("3W SPARK");
    expect(editorLabels).toContain("7W EVAN");
    expect(editorLabels).toContain("SLIM TRACK");
    expect(editorLabels).not.toContain("0W SLIM TRACK");
    expect(editorLabels).not.toContain("15W SLIM TRACK");
    expect(editorLabels).not.toContain("SPARK");

    // Verify actual FinalPageEditorDialog rendered legend matches PDF export text output
    const editorHtml = renderToString(
      <FinalPageEditorDialog
        open={true}
        onOpenChange={() => {}}
        project={project}
        libraryMap={libraryMap}
        initialContent={reconciled}
        selectedFloorIds={[groundFloor.id]}
        onApplyChanges={() => {}}
      />,
    );
    const legendHtml = editorHtml.slice(editorHtml.indexOf('data-testid="editor-fixture-legend"'));

    const exportOptions: ExportOptions = {
      format: "pdf",
      selectedFloorIds: [groundFloor.id],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      paperSize: "A3",
      orientation: "landscape",
      finalPageContent: reconciled,
      titleBlock: {
        projectName: project.name,
        client: project.client,
        preparedBy: "Designer",
        date: "2026-11-28",
        revision: "R1",
        notes: "",
      },
    };

    const pdfRes = await exportToPdf(project, libraryMap, exportOptions);
    expect(pdfRes.success).toBe(true);

    for (const label of pdfLabels) {
      expect(legendHtml).toContain(label);
      expect(recordedPdfTexts).toContain(label);
    }
    expect(recordedPdfTexts).not.toContain("0W SLIM TRACK");
    expect(recordedPdfTexts).not.toContain("15W SLIM TRACK");
    expect(recordedPdfTexts).not.toContain("SPARK");

    // Also verify PlanCanvas A3 sheet legend shows wattage + separate SPARK variants (not bare SPARK)
    const mockEditor = {
      doc: {
        fixtures: groundFloor.fixtures ?? [],
        areas: [],
      },
      viewport: { x: 0, y: 0, width: 1680, height: 1188 },
      containerSize: { width: 1680, height: 1188 },
      contentSize: { width: 1680, height: 1188 },
      sheetOrientation: "landscape",
      sheetSize: { width: 1680, height: 1188 },
      tool: "select",
      activeSymbol: "spot",
      activeTypeId: null,
      activeWattage: null,
      selection: [],
      selectedFixtures: [],
      areaSelection: [],
      selectedAreaId: null,
      planSelected: false,
      planRect: { x: 100, y: 150, width: 600, height: 400 },
      planScale: 100,
      planFit: "fit",
      guides: [],
      quantities: { count: 4, wattage: 11 },
      backgroundUrl: null,
      backgroundMeta: null,
      backgroundRestorable: false,
      importError: null,
      calibrating: false,
      calibrationPoints: [],
      saveStatus: "saved",
      snapEnabled: true,
      drawingDisplayMode: "color",
      setTool: vi.fn(),
      setActiveTypeId: vi.fn(),
      setActiveWattage: vi.fn(),
      setSelection: vi.fn(),
      clearSelection: vi.fn(),
      setSelectedAreaId: vi.fn(),
      setViewport: vi.fn(),
      setContainerSize: vi.fn(),
    } as unknown as UseEditorResult;

    const canvasHtml = renderToString(
      <PlanCanvas editor={mockEditor} floorName="Ground Floor" activeEntry={null} />,
    );
    const canvasLegendHtml = canvasHtml.slice(canvasHtml.indexOf('data-testid="reserved-fixture-legend"'));
    expect(canvasLegendHtml).toContain("1W SPARK");
    expect(canvasLegendHtml).toContain("3W SPARK");
    expect(canvasLegendHtml).toContain("7W EVAN");
    expect(canvasLegendHtml).toContain("SLIM TRACK");
    expect(canvasLegendHtml).not.toContain(">SPARK<");
  });

  it("4. Preserves identical legend labels across save/refresh (localStorage) and Supabase JSON roundtrip", async () => {
    const initialReconciled = await reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      null,
      { selectedFloorIds: [groundFloor.id] },
    );

    // Save locally + simulate project persistence roundtrip (Supabase jsonb payload)
    saveFinalPageDraft(project.id, initialReconciled);
    const reloadedDraft = loadFinalPageDraft(project.id, project);
    expect(reloadedDraft).not.toBeNull();

    const cloudRoundtrippedProjects = parseProjects(
      JSON.stringify([{ ...project, finalPageContent: reloadedDraft }]),
    );
    expect(cloudRoundtrippedProjects).toHaveLength(1);

    const restoredProject = cloudRoundtrippedProjects[0];
    const restoredContent = await reconcileFinalPageContentWithProject(
      restoredProject,
      libraryMap,
      restoredProject.finalPageContent,
      { selectedFloorIds: [groundFloor.id] },
    );

    const afterRefreshEditor = buildLegendItemsFromFinalContent(
      restoredContent,
      restoredProject,
      undefined,
      libraryMap,
      [groundFloor.id],
    ).map((i) => i.label);

    const afterRefreshPdf = buildLegendItemsFromFinalContent(
      restoredContent,
      restoredProject,
      restoredProject.floors?.[0],
      libraryMap,
    ).map((i) => i.label);

    expect(afterRefreshEditor).toEqual(["1W SPARK", "3W SPARK", "7W EVAN", "SLIM TRACK"]);
    expect(afterRefreshPdf).toEqual(afterRefreshEditor);
  });
});
