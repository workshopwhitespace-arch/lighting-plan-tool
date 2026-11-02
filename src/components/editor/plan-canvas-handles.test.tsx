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
});

