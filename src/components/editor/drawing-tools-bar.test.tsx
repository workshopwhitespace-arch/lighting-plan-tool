import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { DrawingToolsBar } from "./drawing-tools-bar";
import type { UseEditorResult } from "@/hooks/use-editor";

function createMockEditor(overrides?: Partial<UseEditorResult>): UseEditorResult {
  return {
    doc: { fixtures: [], areas: [] },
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
      displayMode: "color",
      grayscaleIntensity: 100,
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

describe("DrawingToolsBar (Phase 8E)", () => {
  it("renders the drawing tools toolbar with B&W mode, crop, rect, and poly tools", () => {
    const editor = createMockEditor();
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="drawing-tools-bar"');
    expect(html).toContain('data-testid="undo-btn"');
    expect(html).toContain('data-testid="redo-btn"');
    expect(html).toContain('data-testid="history-panel-btn"');
    expect(html).toContain('data-testid="drawing-mode-color"');
    expect(html).toContain('data-testid="drawing-mode-bw"');
    expect(html).not.toContain('data-testid="drawing-white-bg-btn"');
    expect(html).toContain('data-testid="tool-crop"');
    expect(html).toContain('data-testid="tool-area-rect"');
    expect(html).toContain('data-testid="tool-area-polygon"');
    expect(html).toContain('data-testid="tool-area-circle"');
    expect(html).toContain('data-testid="area-opacity-btn"');
    expect(html).toContain('data-testid="area-palette-btn"');
    expect(html).not.toContain('data-testid="plan-scale-btn"');
  });

  it("renders toolbar directly without white container, card background, outer border, or drop shadow", () => {
    const editor = createMockEditor();
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    // Container should NOT have white/card background, border, or shadow styling
    const barMatch = html.match(/data-testid="drawing-tools-bar"[^>]*class="([^"]*)"/);
    expect(barMatch).toBeTruthy();
    const classList = barMatch![1];
    expect(classList).not.toContain("bg-card");
    expect(classList).not.toContain("bg-white");
    expect(classList).not.toContain("shadow-md");
    expect(classList).not.toContain("border ");
  });

  it("indicates active crop state and shows Reset Crop button when a crop is applied", () => {
    const editor = createMockEditor({
      crop: { x: 50, y: 50, width: 400, height: 300 },
    });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="reset-crop-btn"');
    expect(html).toContain("Reset");
  });

  it("displays B&W active styling and omits intensity slider and percentage values", () => {
    const editor = createMockEditor({
      drawingDisplayMode: "bw",
    });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="drawing-mode-bw"');
    expect(html).toContain("B&amp;W");

    // Verify removal of Grayscale Intensity popover and intensity percentage next to B&W
    expect(html).not.toContain("Grayscale Intensity");
    const bwBtnSubstring = html.slice(
      html.indexOf('data-testid="drawing-mode-bw"'),
      html.indexOf("</button>", html.indexOf('data-testid="drawing-mode-bw"')),
    );
    expect(bwBtnSubstring).not.toMatch(/\d+%/);
  });

  it("renders the selected area action bar when an area is selected", () => {
    const editor = createMockEditor({
      selectedAreaId: "area_test_1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "area_test_1",
            type: "rectangle",
            name: "Conference Room Zone",
            color: "#2563EB",
            opacity: 0.18,
            x: 100,
            y: 100,
            width: 300,
            height: 200,
          },
        ],
      },
    });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="selected-area-bar"');
    expect(html).toContain("Conference Room Zone");
    expect(html).toContain('data-testid="delete-selected-area-btn"');
    // Link button is removed for Rectangle area
    expect(html).not.toContain('data-testid="link-area-fixtures-btn"');
  });

  it("retains Link button on the floating toolbar for Polygon area", () => {
    const editor = createMockEditor({
      selectedAreaId: "poly_test_1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "poly_test_1",
            type: "polygon",
            name: "Dining Zone",
            color: "#10B981",
            opacity: 0.3,
            x: 50,
            y: 50,
            width: 150,
            height: 150,
            points: [
              { x: 50, y: 50 },
              { x: 200, y: 50 },
              { x: 200, y: 200 },
            ],
          },
        ],
      },
    });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="selected-area-bar"');
    expect(html).toContain("Dining Zone");
    expect(html).toContain('data-testid="delete-selected-area-btn"');
    expect(html).toContain('data-testid="link-area-fixtures-btn"');
  });

  it("ensures White BG button is removed and only Color and B&W modes are present", () => {
    const editor = createMockEditor();
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).not.toContain('data-testid="drawing-white-bg-btn"');
    expect(html).not.toContain("White BG");
    expect(html).not.toContain("Background");
    expect(html).toContain('data-testid="drawing-mode-color"');
    expect(html).toContain('data-testid="drawing-mode-bw"');
  });

  it("shows Corner Radius icon when Rectangle Area tool is active", () => {
    const editor = createMockEditor({ tool: "area-rect", selectedAreaId: null });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="area-radius-btn"');
    expect(html).toContain("Rectangle corner radius");
  });

  it("shows Corner Radius icon when a rectangle is selected", () => {
    const editor = createMockEditor({
      tool: "select",
      selectedAreaId: "rect-1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "rect-1",
            type: "rectangle",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            color: "#2563EB",
            opacity: 0.2,
          },
        ],
      },
    });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="area-radius-btn"');
  });

  it("shows Corner Radius icon when Polygon Area tool is active", () => {
    const editor = createMockEditor({ tool: "area-polygon", selectedAreaId: null });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="polygon-radius-btn"');
    expect(html).toContain("Polygon corner radius");
  });

  it("shows Corner Radius icon when a polygon is selected", () => {
    const editor = createMockEditor({
      tool: "select",
      selectedAreaId: "poly-1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "poly-1",
            type: "polygon",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            points: [
              { x: 0, y: 0 },
              { x: 100, y: 0 },
              { x: 50, y: 100 },
            ],
            color: "#10B981",
            opacity: 0.2,
          },
        ],
      },
    });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="polygon-radius-btn"');
  });

  it("does NOT show Corner Radius icon for unrelated tools with nothing selected", () => {
    const editor = createMockEditor({ tool: "select", selectedAreaId: null });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).not.toContain('data-testid="area-radius-btn"');
    expect(html).not.toContain('data-testid="polygon-radius-btn"');
    expect(html).not.toContain('data-testid="line-thickness-btn"');
  });

  it("shows Line Thickness icon when Line tool is active or a line is selected", () => {
    const editorActive = createMockEditor({ tool: "line", selectedAreaId: null });
    const htmlActive = renderToString(<DrawingToolsBar editor={editorActive} />);
    expect(htmlActive).toContain('data-testid="line-thickness-btn"');

    const editorSelected = createMockEditor({
      tool: "select",
      selectedAreaId: "line-1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "line-1",
            type: "line",
            x: 0,
            y: 0,
            width: 100,
            height: 50,
            points: [{ x: 0, y: 0 }, { x: 100, y: 50 }],
            strokeWidth: 4,
            color: "#6366F1",
            opacity: 1.0,
          },
        ],
      },
    });
    const htmlSelected = renderToString(<DrawingToolsBar editor={editorSelected} />);
    expect(htmlSelected).toContain('data-testid="line-thickness-btn"');
  });

  it("renders the plan lock button and disables crop tool when plan is locked", () => {
    const editorUnlocked = createMockEditor({ backgroundUrl: "blob:test", planLocked: false });
    const htmlUnlocked = renderToString(<DrawingToolsBar editor={editorUnlocked} />);
    expect(htmlUnlocked).toContain('data-testid="plan-lock-btn"');
    expect(htmlUnlocked).toContain('data-testid="tool-crop"');

    const editorLocked = createMockEditor({ backgroundUrl: "blob:test", planLocked: true });
    const htmlLocked = renderToString(<DrawingToolsBar editor={editorLocked} />);
    expect(htmlLocked).toContain('data-testid="plan-lock-btn"');
    const cropBtn = htmlLocked.match(/<button[^>]*data-testid="tool-crop"[^>]*>/)?.[0] ?? "";
    expect(cropBtn).toContain("disabled");
  });

  it("renders Circle tool button without shape mode toggle in top toolbar", () => {
    const editorCircle = createMockEditor({ tool: "area-circle", selectedAreaId: null });
    const htmlCircle = renderToString(<DrawingToolsBar editor={editorCircle} />);
    expect(htmlCircle).toContain('data-testid="tool-area-circle"');
    expect(htmlCircle).not.toContain('data-testid="shape-mode-fill"');
    expect(htmlCircle).not.toContain('data-testid="shape-mode-outline"');

    const editorSelectedCircle = createMockEditor({
      selectedAreaId: "circle-1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "circle-1",
            type: "circle",
            x: 100,
            y: 100,
            width: 80,
            height: 80,
            color: "#0EA5E9",
            opacity: 0.2,
            fillStyle: "outline",
            strokeWidth: 2,
          },
        ],
      },
    });
    const htmlSelected = renderToString(<DrawingToolsBar editor={editorSelectedCircle} />);
    expect(htmlSelected).toContain('data-testid="selected-area-bar"');
    expect(htmlSelected).toContain("Circle");
    expect(htmlSelected).not.toContain('data-testid="shape-mode-fill"');
    expect(htmlSelected).not.toContain('data-testid="shape-mode-outline"');
  });
});
