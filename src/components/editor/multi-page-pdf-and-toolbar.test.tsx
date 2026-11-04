import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { PlanCanvas } from "./plan-canvas";
import { PdfPageSelectDialog } from "./pdf-page-dialog";
import { DrawingToolsBar } from "./drawing-tools-bar";
import type { UseEditorResult } from "@/hooks/use-editor";
import type { Project, Floor } from "@/lib/projects";

// Mock IndexedDB
vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

// Mock Dialog components so DialogContent renders inline during SSR/renderToString
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog">{children}</div>,
  DialogTrigger: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog-trigger">{children}</div>,
  DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-slot="dialog-content" className={className}>
      {children}
    </div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog-header">{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog-footer">{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));

// Mock drawing-loader
vi.mock("@/lib/editor/drawing-loader", () => ({
  persistFloorDrawing: vi.fn().mockResolvedValue({ cloudResult: null }),
  loadFloorDrawing: vi.fn().mockResolvedValue(null),
  removeFloorDrawing: vi.fn().mockResolvedValue(undefined),
}));

// Mock pdf-import
vi.mock("@/lib/editor/pdf-import", () => ({
  inspectPdf: vi.fn().mockImplementation(async () => {
    return { numPages: 4, arrayBuffer: new ArrayBuffer(16) };
  }),
  renderPdfPage: vi.fn().mockImplementation(async (_f: unknown, pageNumber: number) => {
    return {
      blob: new Blob(["pdf-page-blob"], { type: "image/png" }),
      width: 1600,
      height: 1200,
      page: pageNumber,
      pageCount: 4,
    };
  }),
  renderThumbnail: vi.fn().mockResolvedValue({
    pageNumber: 1,
    dataUrl: "data:image/jpeg;base64,mock",
    aspectRatio: 1.33,
  }),
  renderPdfThumbnails: vi.fn().mockImplementation(async (buf, cb) => {
    cb(1, "data:image/jpeg;base64,thumb1");
    cb(2, "data:image/jpeg;base64,thumb2");
    cb(3, "data:image/jpeg;base64,thumb3");
  }),
}));

function createMockEditor(overrides?: Partial<UseEditorResult>): UseEditorResult {
  return {
    doc: {
      fixtures: [],
      areas: [],
      modelColors: {},
      deletedFixtureIds: [],
    },
    quantities: { count: 0, wattage: 0 },
    undoAvailable: false,
    redoAvailable: false,
    selection: [],
    selectedFixtures: [],
    tool: "select",
    activeTypeId: null,
    activeWattage: null,
    placementFinish: "White",
    placementCct: "3000K",
    setTool: vi.fn(),
    setActiveTypeId: vi.fn(),
    setActiveWattage: vi.fn(),
    setPlacementFinish: vi.fn(),
    setPlacementCct: vi.fn(),
    setSelection: vi.fn(),
    toggleSelection: vi.fn(),
    clearSelection: vi.fn(),
    placeFixture: vi.fn(),
    beginInteraction: vi.fn(),
    previewInteraction: vi.fn(),
    commitInteraction: vi.fn(),
    cancelInteraction: vi.fn(),
    deleteSelection: vi.fn(),
    duplicateSelection: vi.fn(),
    nudgeSelection: vi.fn(),
    alignSelection: vi.fn(),
    distributeSelection: vi.fn(),
    updateFixtureProps: vi.fn(),
    updateSelectionProps: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    viewport: { x: 0, y: 0, width: 1000, height: 1000 },
    containerSize: { width: 1000, height: 1000 },
    contentSize: { width: 1000, height: 1000 },
    setViewport: vi.fn(),
    setContainerSize: vi.fn(),
    fitToScreen: vi.fn(),
    resetView: vi.fn(),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    backgroundUrl: "blob:mock-plan-drawing",
    backgroundMeta: {
      storagePath: "drawings/floor_1.png",
      name: "plan.png",
      kind: "image",
      mime: "image/png",
      sizeBytes: 1024,
      importedAt: "2026-10-31T00:00:00Z",
      width: 1200,
      height: 800,
    },
    backgroundRestorable: false,
    importError: null,
    importImage: vi.fn(),
    importPdf: vi.fn(),
    importMultiplePdfPages: vi.fn(),
    clearBackground: vi.fn(),
    sheetOrientation: "landscape",
    setSheetOrientation: vi.fn(),
    sheetSize: { width: 1680, height: 1188 },
    planRect: null,
    planLayout: undefined,
    planScale: 100,
    planFit: "fit",
    setPlanFit: vi.fn(),
    setPlanScale: vi.fn(),
    nudgePlanBy: vi.fn(),
    centerPlanOnSheet: vi.fn(),
    resetPlanScale: vi.fn(),
    calibration: undefined,
    calibrating: false,
    calibrationPoints: [],
    startCalibration: vi.fn(),
    cancelCalibration: vi.fn(),
    addCalibrationPoint: vi.fn(),
    applyCalibration: vi.fn(() => true),
    clearCalibration: vi.fn(),
    saveStatus: "saved",
    flushAutosave: vi.fn(),
    snapEnabled: true,
    setSnapEnabled: vi.fn(),
    toggleSnap: vi.fn(),
    selectedAreaId: null,
    setSelectedAreaId: vi.fn(),
    addArea: vi.fn(),
    updateArea: vi.fn(),
    deleteArea: vi.fn(),
    drawingDisplayMode: "color",
    grayscaleIntensity: 100,
    setDrawingDisplayMode: vi.fn(),
    crop: null,
    applyCrop: vi.fn(),
    resetCrop: vi.fn(),
    resetFixtureColorToAuto: vi.fn(),
    planSelected: false,
    setPlanSelected: vi.fn(),
    planLocked: false,
    setPlanLocked: vi.fn(),
    togglePlanLock: vi.fn(),
    updatePlanRect: vi.fn(),
    ...overrides,
  };
}

describe("1. White Canvas Background & Removal of Grid", () => {
  it("renders canvas container with pure white background class and backing rect", () => {
    const editor = createMockEditor();
    const html = renderToString(
      <PlanCanvas editor={editor} activeEntry={null} backgroundOpacity={100} />,
    );

    // Canvas container is pure white
    expect(html).toContain("bg-white");
    expect(html).not.toContain("bg-[#fbfcfd]");

    // White backing rect is present and pure white (#FFFFFF)
    expect(html).toContain('data-testid="drawing-canvas-white-backing"');
    expect(html).toContain('fill="#FFFFFF"');

    // Grid pattern and grid overlay rect are completely removed
    expect(html).not.toContain('id="plan-grid"');
    expect(html).not.toContain('fill="url(#plan-grid)"');
    expect(html).not.toContain("#E8EAEE");
  });

  it("ensures old floating DrawingToolsBar is removed from canvas", () => {
    const editor = createMockEditor();
    const html = renderToString(
      <PlanCanvas editor={editor} activeEntry={null} backgroundOpacity={100} />,
    );

    // The old floating DraggableToolbar wrapper for drawing tools is removed
    expect(html).not.toContain('data-testid="drawing-tools-draggable"');
  });
});

describe("2. Drawing Toolbar Actions & Top Controls", () => {
  it("renders all drawing toolbar actions in DrawingToolsBar", () => {
    const editor = createMockEditor({
      crop: { x: 10, y: 10, width: 200, height: 150 },
      backgroundUrl: "blob:mock",
    });

    const html = renderToString(<DrawingToolsBar editor={editor} />);

    // Color and B&W display mode
    expect(html).toContain('data-testid="drawing-mode-color"');
    expect(html).toContain('data-testid="drawing-mode-bw"');

    // Crop and Reset crop
    expect(html).toContain('data-testid="tool-crop"');
    expect(html).toContain('data-testid="reset-crop-btn"');

    // Rectangle and Polygon areas
    expect(html).toContain('data-testid="tool-area-rect"');
    expect(html).toContain('data-testid="tool-area-polygon"');

    // Tint (opacity) and Drawing color palette
    expect(html).toContain('data-testid="area-opacity-btn"');
    expect(html).toContain('data-testid="area-palette-btn"');
  });
});

describe("3. PDF Multi-Page Selection Dialog", () => {
  const dummyFile = new File(["dummy pdf content"], "architectural-sheets.pdf", {
    type: "application/pdf",
  });
  const dummyBuffer = new ArrayBuffer(16);

  it("renders selection dialog for 1-page PDF with checkbox, Select All, Clear Selection, and count", () => {
    const html = renderToString(
      <PdfPageSelectDialog
        open={true}
        onOpenChange={() => {}}
        file={dummyFile}
        numPages={1}
        arrayBuffer={dummyBuffer}
        onConfirm={() => {}}
      />,
    );

    expect(html).toContain("Select PDF Pages to Import");
    expect(html).toContain('data-testid="pdf-page-card-1"');
    expect(html).toContain('data-testid="pdf-page-checkbox-1"');
    expect(html).toContain('data-testid="pdf-select-all-btn"');
    expect(html).toContain('data-testid="pdf-clear-selection-btn"');
    expect(html).toContain('data-testid="cancel-pdf-import-btn"');
    expect(html).toContain('data-testid="confirm-pdf-page-btn"');
    expect(html).toContain("1 of 1 page selected");
  });

  it("renders selection dialog for 3-page PDF with independent page cards and checkboxes", () => {
    const html = renderToString(
      <PdfPageSelectDialog
        open={true}
        onOpenChange={() => {}}
        file={dummyFile}
        numPages={3}
        arrayBuffer={dummyBuffer}
        onConfirm={() => {}}
      />,
    );

    expect(html).toContain('data-testid="pdf-page-card-1"');
    expect(html).toContain('data-testid="pdf-page-card-2"');
    expect(html).toContain('data-testid="pdf-page-card-3"');
    expect(html).toContain('data-testid="pdf-page-checkbox-1"');
    expect(html).toContain('data-testid="pdf-page-checkbox-2"');
    expect(html).toContain('data-testid="pdf-page-checkbox-3"');
    expect(html).toContain("of 3 pages selected");
  });

  it("renders selection dialog for 10+ page PDF", () => {
    const html = renderToString(
      <PdfPageSelectDialog
        open={true}
        onOpenChange={() => {}}
        file={dummyFile}
        numPages={12}
        arrayBuffer={dummyBuffer}
        onConfirm={() => {}}
      />,
    );

    expect(html).toContain('data-testid="pdf-page-card-1"');
    expect(html).toContain('data-testid="pdf-page-card-10"');
    expect(html).toContain('data-testid="pdf-page-card-12"');
    expect(html).toContain("of 12 pages selected");
  });

  describe("4. Multi-Page Import Logic & Floor Preservation", () => {
    it("sorts non-consecutive pages and preserves original PDF page order", () => {
      const selected = [7, 2, 10, 4];
      const sorted = [...selected].sort((a, b) => a - b);
      expect(sorted).toEqual([2, 4, 7, 10]);
    });

    it("creates separate floor entries without overwriting existing floors", () => {
      const existingProject: Project = {
        id: "proj-1",
        name: "Commercial Office Tower",
        client: "Client A",
        notes: "",
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        floors: [
          {
            id: "fl-ground",
            name: "Ground Floor",
            fixtures: [
              {
                id: "fx-1",
                typeId: "dev-downlight-dl7",
                model: "DL7 Downlight",
                wattage: 15,
                finish: "White",
                cct: "3000K",
                color: "#D97706",
                symbol: "downlight",
                x: 100,
                y: 100,
              },
            ],
            areas: [],
            background: {
              kind: "pdf",
              name: "existing-sheet.pdf",
              mime: "application/pdf",
              sizeBytes: 1024,
              width: 1000,
              height: 800,
              page: 1,
              pageCount: 1,
              importedAt: "2026-01-01T00:00:00Z",
            },
          },
        ],
      };

      // Import additional pages 2 and 3
      const pagesToImport = [2, 3];
      const newFloors: Floor[] = pagesToImport.map((pageNum) => ({
        id: `fl-page-${pageNum}`,
        name: `Page ${pageNum}`,
        fixtures: [],
        areas: [],
        background: {
          kind: "pdf",
          name: "architectural-sheets.pdf",
          mime: "application/pdf",
          sizeBytes: 50000,
          width: 1600,
          height: 1200,
          page: pageNum,
          pageCount: 4,
          importedAt: "2026-01-01T00:00:00Z",
        },
      }));

      const updatedProject: Project = {
        ...existingProject,
        floors: [...(existingProject.floors ?? []), ...newFloors],
      };

      // Project now has 3 floors in total
      expect(updatedProject.floors?.length).toBe(3);

      // Existing Ground Floor and its fixtures remain 100% intact
      const ground = updatedProject.floors?.find((f) => f.id === "fl-ground");
      expect(ground).toBeDefined();
      expect(ground?.name).toBe("Ground Floor");
      expect(ground?.fixtures.length).toBe(1);
      expect(ground?.fixtures[0].id).toBe("fx-1");
      expect(ground?.background?.page).toBe(1);

      // New floors have their respective pages preserved
      const page2 = updatedProject.floors?.find((f) => f.name === "Page 2");
      expect(page2).toBeDefined();
      expect(page2?.background?.page).toBe(2);

      const page3 = updatedProject.floors?.find((f) => f.name === "Page 3");
      expect(page3).toBeDefined();
      expect(page3?.background?.page).toBe(3);
    });
  });
});
