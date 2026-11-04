import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { PlanCanvas } from "./plan-canvas";
import type { UseEditorResult } from "@/hooks/use-editor";

function createMockEditor(overrides?: Partial<UseEditorResult>): UseEditorResult {
  return {
    doc: {
      fixtures: [],
      areas: [
        {
          id: "rect_test_1",
          type: "rectangle",
          name: "Auditorium Zone",
          x: 100,
          y: 100,
          width: 300,
          height: 200,
          color: "#2563EB",
          opacity: 0.18,
        },
      ],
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
    backgroundUrl: "blob:mock-plan",
    backgroundMeta: {
      storagePath: "drawings/f1.png",
      name: "f1.png",
      kind: "image",
      mime: "image/png",
      sizeBytes: 1024,
      importedAt: "2026-10-31T00:00:00Z",
      width: 1000,
      height: 1000,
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
    selectedAreaId: "rect_test_1",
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

describe("PlanCanvas — Resizable Rectangle Handles (Feature 2)", () => {
  it("renders all 8 resize handles when a rectangle is selected", () => {
    const editor = createMockEditor({ selectedAreaId: "rect_test_1" });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    // Check all 4 corners
    expect(html).toContain('data-testid="area-resize-nw"');
    expect(html).toContain('data-testid="area-resize-ne"');
    expect(html).toContain('data-testid="area-resize-se"');
    expect(html).toContain('data-testid="area-resize-sw"');

    // Check all 4 edge midpoints
    expect(html).toContain('data-testid="area-resize-n"');
    expect(html).toContain('data-testid="area-resize-e"');
    expect(html).toContain('data-testid="area-resize-s"');
    expect(html).toContain('data-testid="area-resize-w"');

    // Check dimension readout
    expect(html).toContain("300 × 200 px");
  });

  it("does not render resize handles when no area is selected", () => {
    const editor = createMockEditor({ selectedAreaId: null });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).not.toContain('data-testid="area-resize-nw"');
    expect(html).not.toContain('data-testid="area-resize-se"');
  });

  it("renders permanent clean white canvas backing under drawing workspace", () => {
    const editor = createMockEditor();
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).toContain('data-testid="drawing-canvas-white-backing"');
    expect(html).toContain('fill="#FFFFFF"');
  });

  it("renders a fixed A3 sheet with a distinct outside area and size label", () => {
    const editor = createMockEditor({
      sheetOrientation: "landscape",
      sheetSize: { width: 1680, height: 1188 },
      contentSize: { width: 1680, height: 1188 },
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).toContain('data-testid="drawing-canvas-outside"');
    expect(html).toContain('data-testid="a3-sheet-border"');
    expect(html).toContain('data-testid="a3-sheet-label"');
    expect(html).toContain("A3 · 420 × 297 mm");
    expect(html).toContain('width="1680"');
    expect(html).toContain('height="1188"');
  });

  it("labels a portrait A3 sheet with its real dimensions", () => {
    const editor = createMockEditor({
      sheetOrientation: "portrait",
      sheetSize: { width: 1188, height: 1680 },
      contentSize: { width: 1188, height: 1680 },
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).toContain("A3 · 297 × 420 mm");
    expect(html).toContain('width="1188"');
    expect(html).toContain('height="1680"');
  });

  it("places the plan image at its resolved A3 rectangle, not the sheet size", () => {
    const editor = createMockEditor({
      backgroundUrl: "blob:plan",
      planRect: { x: 48, y: 100, width: 1584, height: 988 },
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).toContain('data-testid="drawing-plan-frame"');
    expect(html).toContain('x="48"');
    expect(html).toContain('width="1584"');
  });

  it("renders the two calibration points and dashed line while calibrating", () => {
    const editor = createMockEditor({
      calibrating: true,
      calibrationPoints: [
        { x: 100, y: 200 },
        { x: 500, y: 200 },
      ],
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).toContain('data-testid="calibration-overlay"');
    expect(html).toContain('data-testid="calibration-line"');
    expect(html).toContain('data-testid="calibration-point-0"');
    expect(html).toContain('data-testid="calibration-point-1"');
  });

  it("renders the A3 page title, divider line and reserved fixture legend", () => {
    const editor = createMockEditor({
      doc: {
        fixtures: [
          {
            id: "f1",
            typeId: "t1",
            symbol: "downlight",
            model: "Model Alpha",
            color: "#EF4444",
            wattage: 10,
            finish: "White",
            cct: "3000K",
            x: 200,
            y: 200,
          },
        ],
        areas: [],
      },
    });
    const html = renderToString(
      <PlanCanvas editor={editor} floorName="Ground Floor" activeEntry={null} />,
    );

    expect(html).toContain('data-testid="a3-page-header"');
    expect(html).toContain("LIGHTING LAYOUT PLAN – GROUND FLOOR");
    expect(html).toContain('data-testid="reserved-fixture-legend"');
    expect(html).toContain("FIXTURE LEGEND");
    expect(html).toContain("Model Alpha");
  });

  it("renders plan selection handles when plan is selected in Select mode", () => {
    const editor = createMockEditor({
      tool: "select",
      planSelected: true,
      planRect: { x: 100, y: 150, width: 800, height: 600 },
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).toContain('data-testid="plan-selection-handles"');
    expect(html).toContain('data-testid="plan-handle-nw"');
    expect(html).toContain('data-testid="plan-handle-ne"');
    expect(html).toContain('data-testid="plan-handle-se"');
    expect(html).toContain('data-testid="plan-handle-sw"');
    expect(html).toContain('data-testid="plan-handle-n"');
    expect(html).toContain('data-testid="plan-handle-e"');
    expect(html).toContain('data-testid="plan-handle-s"');
    expect(html).toContain('data-testid="plan-handle-w"');
    expect(html).toContain("800 × 600");
  });

  it("does not render plan selection handles when plan is not selected", () => {
    const editor = createMockEditor({
      tool: "select",
      planSelected: false,
      planRect: { x: 100, y: 150, width: 800, height: 600 },
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).not.toContain('data-testid="plan-selection-handles"');
    expect(html).not.toContain('data-testid="plan-handle-nw"');
  });

  it("does not render plan selection handles when plan is locked even if planSelected is true", () => {
    const editor = createMockEditor({
      tool: "select",
      planSelected: true,
      planLocked: true,
      planRect: { x: 100, y: 150, width: 800, height: 600 },
      backgroundUrl: "blob:test",
      backgroundMeta: {
        kind: "image",
        name: "plan.png",
        mime: "image/png",
        sizeBytes: 1024,
        width: 800,
        height: 600,
        importedAt: "2026-01-01T00:00:00.000Z",
        locked: true,
      },
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    expect(html).not.toContain('data-testid="plan-selection-handles"');
    expect(html).toContain('data-testid="plan-locked-indicator"');
  });

  it("does not render active-crop-overlay after crop is applied (when tool is not crop or draft is null)", () => {
    const editor = createMockEditor({
      tool: "select",
      crop: { x: 50, y: 50, width: 400, height: 300 },
      planRect: { x: 100, y: 150, width: 400, height: 300 },
      backgroundUrl: "blob:test",
      backgroundMeta: {
        kind: "image",
        name: "plan.png",
        mime: "image/png",
        sizeBytes: 1024,
        width: 800,
        height: 600,
        importedAt: "2026-01-01T00:00:00.000Z",
        crop: { x: 50, y: 50, width: 400, height: 300 },
      },
    });
    const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

    // No lingering crop overlay or crop mask
    expect(html).not.toContain('data-testid="active-crop-overlay"');
    expect(html).not.toContain('data-testid="crop-floating-bar"');
  });
});

