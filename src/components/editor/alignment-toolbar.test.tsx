import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { AlignmentToolbar } from "./alignment-toolbar";
import type { UseEditorResult } from "@/hooks/use-editor";

function createMockEditor(selectedIds: string[] = ["fx_1", "fx_2"]): UseEditorResult {
  return {
    doc: {
      fixtures: [
        {
          id: "fx_1",
          typeId: "t1",
          model: "Model 1",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 100,
          y: 100,
        },
        {
          id: "fx_2",
          typeId: "t2",
          model: "Model 2",
          wattage: 10,
          finish: "Black",
          cct: "4000K",
          color: "#000",
          symbol: "spot",
          x: 200,
          y: 200,
        },
      ],
    },
    quantities: { count: 2, wattage: 20 },
    undoAvailable: false,
    redoAvailable: false,
    selection: selectedIds,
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
    backgroundUrl: null,
    backgroundMeta: null,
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
  };
}

describe("AlignmentToolbar (Phase 8C)", () => {
  it("renders the floating toolbar with correct visual icon semantics and testids", () => {
    const editor = createMockEditor(["fx_1", "fx_2"]);
    const html = renderToString(<AlignmentToolbar editor={editor} variant="floating" />);

    // Floating toolbar testid
    expect(html).toContain('data-testid="alignment-toolbar-floating"');

    // Testids for all buttons
    expect(html).toContain('data-testid="align-left-btn"');
    expect(html).toContain('data-testid="align-center-btn"');
    expect(html).toContain('data-testid="align-right-btn"');
    expect(html).toContain('data-testid="align-top-btn"');
    expect(html).toContain('data-testid="align-middle-btn"');
    expect(html).toContain('data-testid="align-bottom-btn"');
    expect(html).toContain('data-testid="distribute-horizontal-btn"');
    expect(html).toContain('data-testid="distribute-vertical-btn"');

    // Lucide class names matching visual semantics:
    // Align Left uses vertical line icon (align-start-vertical)
    expect(html).toContain("lucide-align-start-vertical");
    // Align Center uses vertical center line icon (align-center-vertical)
    expect(html).toContain("lucide-align-center-vertical");
    // Align Right uses vertical end line icon (align-end-vertical)
    expect(html).toContain("lucide-align-end-vertical");
    // Align Top uses horizontal top line icon (align-start-horizontal)
    expect(html).toContain("lucide-align-start-horizontal");
    // Align Middle uses horizontal center line icon (align-center-horizontal)
    expect(html).toContain("lucide-align-center-horizontal");
    // Align Bottom uses horizontal bottom line icon (align-end-horizontal)
    expect(html).toContain("lucide-align-end-horizontal");
  });

  it("renders the panel toolbar with correct testids and icons", () => {
    const editor = createMockEditor(["fx_1", "fx_2"]);
    const html = renderToString(<AlignmentToolbar editor={editor} variant="panel" />);

    expect(html).toContain('data-testid="alignment-toolbar-panel"');
    expect(html).toContain('data-testid="panel-align-left-btn"');
    expect(html).toContain('data-testid="panel-align-center-btn"');
    expect(html).toContain('data-testid="panel-align-right-btn"');
    expect(html).toContain('data-testid="panel-align-top-btn"');
    expect(html).toContain('data-testid="panel-align-middle-btn"');
    expect(html).toContain('data-testid="panel-align-bottom-btn"');
    expect(html).toContain('data-testid="panel-distribute-horizontal-btn"');
    expect(html).toContain('data-testid="panel-distribute-vertical-btn"');
    expect(html).toContain('data-testid="panel-rotate-ccw-btn"');
    expect(html).toContain('data-testid="panel-rotate-cw-btn"');
  });

  it("renders rotate buttons in floating toolbar when 2+ fixtures are selected", () => {
    const editor = createMockEditor(["fx_1", "fx_2"]);
    const html = renderToString(<AlignmentToolbar editor={editor} variant="floating" />);
    expect(html).toContain('data-testid="rotate-ccw-btn"');
    expect(html).toContain('data-testid="rotate-cw-btn"');
  });

  it("hides the floating toolbar when fewer than 2 fixtures are selected", () => {
    const editor = createMockEditor(["fx_1"]);
    const html = renderToString(<AlignmentToolbar editor={editor} variant="floating" />);
    expect(html).toBe("");
  });
});

