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
    ...overrides,
  };
}

describe("DrawingToolsBar (Phase 8E)", () => {
  it("renders the drawing tools toolbar with B&W mode, crop, rect, and poly tools", () => {
    const editor = createMockEditor();
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="drawing-tools-bar"');
    expect(html).toContain('data-testid="drawing-mode-color"');
    expect(html).toContain('data-testid="drawing-mode-bw"');
    expect(html).not.toContain('data-testid="drawing-white-bg-btn"');
    expect(html).toContain('data-testid="tool-crop"');
    expect(html).toContain('data-testid="tool-area-rect"');
    expect(html).toContain('data-testid="tool-area-polygon"');
    expect(html).toContain('data-testid="area-opacity-btn"');
    expect(html).toContain('data-testid="area-palette-btn"');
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
    expect(html).toContain('data-testid="drawing-mode-color"');
    expect(html).toContain('data-testid="drawing-mode-bw"');
  });
});
