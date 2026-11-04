import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { EditorStatusBar } from "./editor-status-bar";
import { PlanCanvas } from "./plan-canvas";
import type { UseEditorResult } from "@/hooks/use-editor";

function createMockEditor(overrides?: Partial<UseEditorResult>): UseEditorResult {
  return {
    doc: {
      fixtures: [
        {
          id: "fx_1",
          typeId: "t1",
          model: "6-inch Downlight",
          wattage: 12,
          finish: "White",
          cct: "3000K",
          color: "#ffffff",
          symbol: "downlight",
          x: 100,
          y: 100,
        },
        {
          id: "fx_2",
          typeId: "t2",
          model: "Batten 1200mm",
          wattage: 36,
          finish: "White",
          cct: "4000K",
          color: "#ffffff",
          symbol: "batten",
          x: 300,
          y: 200,
        },
      ],
    },
    quantities: { count: 2, wattage: 48 },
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
    ...overrides,
  };
}

describe("Phase 8D — Smart Alignment & Snapping UI", () => {
  it("renders the snap toggle button in EditorStatusBar when snap is ON", () => {
    const editor = createMockEditor({ snapEnabled: true });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain('data-testid="snap-toggle-btn"');
    expect(html).toMatch(/Snap\s*(<!-- -->)?\s*ON/);
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="Disable magnetic snapping"');
  });

  it("renders the snap toggle button in EditorStatusBar when snap is OFF", () => {
    const editor = createMockEditor({ snapEnabled: false });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain('data-testid="snap-toggle-btn"');
    expect(html).toMatch(/Snap\s*(<!-- -->)?\s*OFF/);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Enable magnetic snapping"');
  });

  it("renders the PlanCanvas with fixtures and workspace elements", () => {
    const editor = createMockEditor();
    const html = renderToString(
      <PlanCanvas editor={editor} activeEntry={null} backgroundOpacity={100} />,
    );

    expect(html).toContain('role="application"');
    expect(html).toContain('aria-label="Lighting plan canvas"');
    expect(html).toContain('data-fixture-id="fx_1"');
    expect(html).toContain('data-fixture-id="fx_2"');
  });
});
