import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { DrawingToolsBar } from "./drawing-tools-bar";
import { PropertiesPanel } from "./properties-panel";
import { PlanCanvas } from "./plan-canvas";
import type { UseEditorResult } from "@/hooks/use-editor";
import { normalizeSheetOrientation, a3SheetSize, A3_WIDTH_MM, A3_HEIGHT_MM } from "@/lib/editor/sheet";
import { computeResizedAreaRectangle, computeMovedAreaRectangle, getAreaBounds, pointInArea } from "@/lib/editor/area-ops";
import type { AreaShape } from "@/lib/editor/types";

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
    activeAreaFillStyle: "fill",
    setActiveAreaFillStyle: vi.fn(),
    ...overrides,
  };
}

describe("Drawing Editor Updates: Undo/Redo, Circle Tool, Outline/Fill, A3 Landscape", () => {
  describe("1. Undo / Redo & History Panel in Toolbar", () => {
    it("renders Undo, Redo, and History buttons in DrawingToolsBar", () => {
      const editor = createMockEditor({ undoAvailable: false, redoAvailable: false });
      const html = renderToString(<DrawingToolsBar editor={editor} />);

      expect(html).toContain('data-testid="undo-btn"');
      expect(html).toContain('data-testid="redo-btn"');
      expect(html).toContain('data-testid="history-panel-btn"');
      expect(html).toContain("Undo (Ctrl+Z)");
      expect(html).toContain("Redo (Ctrl+Shift+Z or Ctrl+Y)");
    });

    it("disables Undo/Redo buttons when no history is available and enables when available", () => {
      const editorNoHistory = createMockEditor({ undoAvailable: false, redoAvailable: false });
      const htmlNoHistory = renderToString(<DrawingToolsBar editor={editorNoHistory} />);
      const undoBtn = htmlNoHistory.match(/<button[^>]*data-testid="undo-btn"[^>]*>/)?.[0] ?? "";
      const redoBtn = htmlNoHistory.match(/<button[^>]*data-testid="redo-btn"[^>]*>/)?.[0] ?? "";
      expect(undoBtn).toContain('disabled=""');
      expect(redoBtn).toContain('disabled=""');

      const editorWithHistory = createMockEditor({ undoAvailable: true, redoAvailable: true });
      const htmlWithHistory = renderToString(<DrawingToolsBar editor={editorWithHistory} />);
      const undoBtnEnabled = htmlWithHistory.match(/<button[^>]*data-testid="undo-btn"[^>]*>/)?.[0] ?? "";
      const redoBtnEnabled = htmlWithHistory.match(/<button[^>]*data-testid="redo-btn"[^>]*>/)?.[0] ?? "";
      expect(undoBtnEnabled).not.toContain('disabled=""');
      expect(redoBtnEnabled).not.toContain('disabled=""');
    });
  });

  describe("2. Circle Tool", () => {
    it("renders Circle Tool alongside Rectangle and Polygon tools in DrawingToolsBar", () => {
      const editor = createMockEditor();
      const html = renderToString(<DrawingToolsBar editor={editor} />);

      expect(html).toContain('data-testid="tool-area-rect"');
      expect(html).toContain('data-testid="tool-area-polygon"');
      expect(html).toContain('data-testid="tool-area-circle"');
      expect(html).toContain("Circle Area Tool");
    });

    it("calculates circle bounding box and pointInArea accurately", () => {
      const circle: AreaShape = {
        id: "c-1",
        type: "circle",
        x: 100,
        y: 100,
        width: 100,
        height: 100,
        color: "#2563EB",
        opacity: 0.2,
      };

      const bounds = getAreaBounds(circle);
      expect(bounds).toEqual({ x: 100, y: 100, width: 100, height: 100 });

      // Center is (150, 150), radius is 50
      expect(pointInArea({ x: 150, y: 150 }, circle)).toBe(true);
      expect(pointInArea({ x: 180, y: 150 }, circle)).toBe(true);
      expect(pointInArea({ x: 210, y: 150 }, circle)).toBe(false); // outside
    });

    it("maintains circle aspect ratio during handle resizing", () => {
      const circle: AreaShape = {
        id: "c-1",
        type: "circle",
        x: 100,
        y: 100,
        width: 100,
        height: 100,
        color: "#2563EB",
        opacity: 0.2,
      };

      const resizedSE = computeResizedAreaRectangle(circle, "se", 40, 40, { snapEnabled: false });
      expect(resizedSE.width).toBe(resizedSE.height);
      expect(resizedSE.width).toBe(140);

      const moved = computeMovedAreaRectangle(circle, 25, 30, { snapEnabled: false });
      expect(moved.x).toBe(125);
      expect(moved.y).toBe(130);
      expect(moved.width).toBe(100);
      expect(moved.height).toBe(100);

      // Verify all 8 handles keep circle proportional (w = h)
      const handles: ("n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw")[] = [
        "n", "s", "e", "w", "ne", "nw", "se", "sw"
      ];
      for (const h of handles) {
        const res = computeResizedAreaRectangle(circle, h, 20, 20, { snapEnabled: false });
        expect(res.width).toBe(res.height);
      }
    });
  });

  describe("3. Outline / Fill / Both Style Options in Properties Panel Only", () => {
    it("does not render shape mode toggle in top toolbar", () => {
      const editorRect = createMockEditor({ tool: "area-rect" });
      const htmlRect = renderToString(<DrawingToolsBar editor={editorRect} />);
      expect(htmlRect).not.toContain('data-testid="shape-mode-fill"');
      expect(htmlRect).not.toContain('data-testid="shape-mode-outline"');

      const editorCircle = createMockEditor({ tool: "area-circle" });
      const htmlCircle = renderToString(<DrawingToolsBar editor={editorCircle} />);
      expect(htmlCircle).not.toContain('data-testid="shape-mode-fill"');
      expect(htmlCircle).not.toContain('data-testid="shape-mode-outline"');

      const editorPoly = createMockEditor({ tool: "area-polygon" });
      const htmlPoly = renderToString(<DrawingToolsBar editor={editorPoly} />);
      expect(htmlPoly).not.toContain('data-testid="shape-mode-fill"');
      expect(htmlPoly).not.toContain('data-testid="shape-mode-outline"');
    });

    it("renders Outline, Fill, and Both style options in PropertiesPanel for shapes", () => {
      const editor = createMockEditor();
      editor.selectedAreaId = "rect-1";
      editor.doc.areas = [
        {
          id: "rect-1",
          type: "rectangle",
          x: 50,
          y: 50,
          width: 200,
          height: 100,
          color: "#2563EB",
          opacity: 0.2,
          fillStyle: "outline",
          strokeWidth: 3,
        },
      ];

      const html = renderToString(
        <PropertiesPanel editor={editor} floorName="Level 1" projectName="Test Project" />,
      );

      expect(html).toContain('data-testid="property-shape-mode-outline"');
      expect(html).toContain('data-testid="property-shape-mode-fill"');
      expect(html).toContain('data-testid="property-shape-mode-both"');
      expect(html).toContain("Border outline thickness");

      // Verify no duplicate Undo/Redo in PropertiesPanel
      expect(html).not.toContain("Undo (Ctrl+Z)");
      expect(html).not.toContain("Redo (Ctrl+Shift+Z)");
    });
  });

  describe("4. A3 Drawing Sheet Orientation", () => {
    it("normalizes any orientation to landscape", () => {
      expect(normalizeSheetOrientation("portrait")).toBe("landscape");
      expect(normalizeSheetOrientation("landscape")).toBe("landscape");
      expect(normalizeSheetOrientation("other")).toBe("landscape");
      expect(normalizeSheetOrientation(undefined)).toBe("landscape");
    });

    it("A3 dimensions are strictly landscape 420 × 297 mm", () => {
      const size = a3SheetSize("landscape");
      expect(size.width).toBe(420 * 4); // 1680 plan units
      expect(size.height).toBe(297 * 4); // 1188 plan units
      expect(A3_WIDTH_MM).toBe(420);
      expect(A3_HEIGHT_MM).toBe(297);
    });

    it("PropertiesPanel completely omits Portrait button and displays 420 × 297 mm Landscape", () => {
      const editor = createMockEditor();
      const html = renderToString(
        <PropertiesPanel editor={editor} floorName="Level 1" projectName="Test Project" />,
      );

      expect(html).toContain("420 × 297 mm");
      expect(html).toContain("Landscape");
      expect(html).not.toContain("Portrait");
    });
  });

  describe("5. PlanCanvas Fill Mode & Circle Rendering Regression", () => {
    it("renders outline, both, and fill modes accurately for rectangle, circle, and polygon", () => {
      const editor = createMockEditor({
        doc: {
          fixtures: [],
          areas: [
            {
              id: "rect-outline",
              type: "rectangle",
              x: 10,
              y: 10,
              width: 100,
              height: 60,
              color: "#8E1523",
              opacity: 0.25,
              fillStyle: "outline",
              strokeWidth: 3,
              strokeOpacity: 0.9,
            },
            {
              id: "circle-both",
              type: "circle",
              x: 150,
              y: 20,
              width: 80,
              height: 80,
              color: "#CE4F2F",
              opacity: 0.3,
              fillStyle: "both",
              strokeWidth: 2,
              strokeOpacity: 1,
            },
            {
              id: "poly-outline",
              type: "polygon",
              x: 300,
              y: 10,
              width: 80,
              height: 80,
              points: [
                { x: 300, y: 10 },
                { x: 380, y: 10 },
                { x: 340, y: 90 },
              ],
              color: "#2F4A63",
              opacity: 0.2,
              fillStyle: "outline",
              strokeWidth: 2.5,
              strokeOpacity: 1,
            },
          ],
        },
      });

      const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);

      // Rectangle outline: transparent fill + colored stroke
      expect(html).toContain('data-testid="area-rect-rect-outline"');
      expect(html).toMatch(/data-testid="area-rect-rect-outline"[^>]*fill="transparent"/);
      expect(html).toMatch(/data-testid="area-rect-rect-outline"[^>]*stroke="#8E1523"/);

      // Circle both: colored fill + colored stroke on ellipse
      expect(html).toContain('data-testid="area-circle-circle-both"');
      expect(html).toMatch(/data-testid="area-circle-circle-both"[^>]*fill="#CE4F2F"/);
      expect(html).toMatch(/data-testid="area-circle-circle-both"[^>]*stroke="#CE4F2F"/);

      // Polygon outline: transparent fill + colored stroke
      expect(html).toContain('data-testid="area-polygon-poly-outline"');
      expect(html).toMatch(/data-testid="area-polygon-poly-outline"[^>]*fill="transparent"/);
      expect(html).toMatch(/data-testid="area-polygon-poly-outline"[^>]*stroke="#2F4A63"/);
    });

    it("renders visible strokeOpacity=1 for square/rectangle outline even when strokeOpacity was 0 from initial Fill creation", () => {
      const editor = createMockEditor({
        doc: {
          fixtures: [],
          areas: [
            {
              id: "sq-outline-zero",
              type: "rectangle",
              x: 50,
              y: 50,
              width: 100,
              height: 100,
              color: "#8E1523",
              opacity: 0.18,
              fillStyle: "outline",
              strokeWidth: 0,
              strokeOpacity: 0,
            },
          ],
        },
      });

      const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);
      expect(html).toContain('data-testid="area-rect-sq-outline-zero"');
      expect(html).toMatch(/data-testid="area-rect-sq-outline-zero"[^>]*fill="transparent"/);
      expect(html).toMatch(/data-testid="area-rect-sq-outline-zero"[^>]*stroke="#8E1523"/);
      expect(html).toMatch(/data-testid="area-rect-sq-outline-zero"[^>]*stroke-width="2"/);
      expect(html).toMatch(/data-testid="area-rect-sq-outline-zero"[^>]*stroke-opacity="1"/);
    });

    it("renders original FixtureSymbol icons with borders/rings/selection on PlanCanvas (not FixtureDot)", () => {
      const editor = createMockEditor({
        doc: {
          fixtures: [
            {
              id: "fx_sym_1",
              typeId: "dev-spotlight-sp12",
              model: "Spark",
              wattage: 12,
              finish: "White",
              cct: "3000K",
              color: "#E06D85",
              symbol: "spot",
              x: 200,
              y: 200,
              rotation: 30,
              scale: 1.1,
            },
          ],
          areas: [],
        },
        selection: ["fx_sym_1"],
      });

      const html = renderToString(<PlanCanvas editor={editor} activeEntry={null} />);
      expect(html).toContain('data-fixture-id="fx_sym_1"');
      expect(html).toContain('data-symbol="cob"');
      expect(html).not.toContain('data-fixture-dot="true"');
      expect(html).not.toContain('data-testid="fixture-dots-layer"');
    });
  });
});
