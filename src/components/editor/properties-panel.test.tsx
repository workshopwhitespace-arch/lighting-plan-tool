import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { PropertiesPanel } from "./properties-panel";
import type { UseEditorResult } from "@/hooks/use-editor";
import type { EditorDoc, FixtureInstance } from "@/lib/editor/types";
import { updateFixtures } from "@/lib/editor/fixture-ops";
import { computeQuantities } from "@/lib/editor/quantities";
import {
  createHistory,
  commitHistory,
  undoHistory,
  redoHistory,
} from "@/lib/editor/history";

function createMockEditor(
  fixtures: FixtureInstance[],
  selectedIds: string[] = [],
  overrides?: Partial<UseEditorResult>,
): UseEditorResult {
  const selectedFixtures = fixtures.filter((f) => selectedIds.includes(f.id));
  return {
    doc: {
      fixtures,
      areas: [],
    },
    quantities: computeQuantities({ fixtures, areas: [] }),
    undoAvailable: false,
    redoAvailable: false,
    selection: selectedIds,
    selectedFixtures,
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
    flushAutosave: vi.fn(),
    saveStatus: "saved",
    snapEnabled: true,
    toggleSnap: vi.fn(),
    setSnapEnabled: vi.fn(),
    addArea: vi.fn(),
    updateArea: vi.fn(),
    deleteArea: vi.fn(),
    selectedAreaId: null,
    setSelectedAreaId: vi.fn(),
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

describe("PropertiesPanel - Single and Multi-Selection", () => {
  const fx1: FixtureInstance = {
    id: "fx_1",
    typeId: "dev-downlight-dl7",
    model: "DL-7W",
    wattage: 7,
    finish: "White",
    cct: "3000K",
    color: "#2563eb",
    symbol: "downlight",
    x: 100,
    y: 100,
  };

  const fx2: FixtureInstance = {
    id: "fx_2",
    typeId: "dev-downlight-dl7",
    model: "DL-7W",
    wattage: 10,
    finish: "Black",
    cct: "4000K",
    color: "#2563eb",
    symbol: "downlight",
    x: 200,
    y: 200,
  };

  const fx3: FixtureInstance = {
    id: "fx_3",
    typeId: "mikro-spot",
    model: "Mikro SP-12W",
    wattage: 12,
    finish: "Grey",
    cct: "3000K",
    color: "#dc2626",
    symbol: "spot",
    x: 300,
    y: 300,
  };

  describe("1. Automation controls removal", () => {
    it("does not render Automation Fixture checkbox or description in single-fixture panel", () => {
      const editor = createMockEditor([fx1], ["fx_1"]);
      const html = renderToString(
        <PropertiesPanel
          editor={editor}
          floorName="Level 1"
          projectName="Office Project"
        />,
      );

      expect(html).not.toContain("Automation fixture");
      expect(html).not.toContain("Count towards automated lighting");
      expect(html).toContain("Model name");
      expect(html).toContain("Wattage variant");
      expect(html).toContain("Body finish");
      expect(html).toContain("CCT");
      expect(html).toContain("Symbol type");
    });

    it("does not render Batch Automation in multi-selection panel", () => {
      const editor = createMockEditor([fx1, fx2], ["fx_1", "fx_2"]);
      const html = renderToString(
        <PropertiesPanel
          editor={editor}
          floorName="Level 1"
          projectName="Office Project"
        />,
      );

      expect(html).not.toContain("Batch automation");
      expect(html).not.toContain("Set automation for all");
      expect(html).not.toContain("Enable");
      expect(html).not.toContain("Disable");
    });
  });

  describe("2. Multi-fixture Wattage & Body Finish display", () => {
    it("displays exact wattage and finish when all selected fixtures match", () => {
      const matchingFx2: FixtureInstance = {
        ...fx2,
        wattage: 7,
        finish: "White",
        cct: "3000K",
      };
      const editor = createMockEditor([fx1, matchingFx2], ["fx_1", "fx_2"]);
      const html = renderToString(
        <PropertiesPanel
          editor={editor}
          floorName="Level 1"
          projectName="Office Project"
        />,
      );

      expect(html).toMatch(/2.*fixtures selected/);
      expect(html).toContain("7 W");
      expect(html).toContain("White");
      expect(html).not.toContain("Mixed");
    });

    it("displays Mixed for wattage and finish when selected fixtures have different values", () => {
      const editor = createMockEditor([fx1, fx2], ["fx_1", "fx_2"]);
      const html = renderToString(
        <PropertiesPanel
          editor={editor}
          floorName="Level 1"
          projectName="Office Project"
        />,
      );

      expect(html).toMatch(/2.*fixtures selected/);
      expect(html).toContain("Mixed");
    });
  });

  describe("3. Multi-fixture updates, metadata preservation, and connected load", () => {
    it("updates wattage across multiple fixtures and recalculates connected load", () => {
      const doc = { fixtures: [fx1, fx2, fx3], areas: [] };
      const updatedDoc = updateFixtures(doc, ["fx_1", "fx_2"], { wattage: 15 });

      const updated1 = updatedDoc.fixtures.find((f) => f.id === "fx_1")!;
      const updated2 = updatedDoc.fixtures.find((f) => f.id === "fx_2")!;
      const unselected = updatedDoc.fixtures.find((f) => f.id === "fx_3")!;

      expect(updated1.wattage).toBe(15);
      expect(updated2.wattage).toBe(15);
      expect(unselected.wattage).toBe(12);

      // Metadata preservation:
      expect(updated1.finish).toBe("White");
      expect(updated2.finish).toBe("Black");
      expect(updated1.cct).toBe("3000K");
      expect(updated2.cct).toBe("4000K");
      expect(updated1.color).toBe("#2563eb");
      expect(updated1.symbol).toBe("downlight");
      expect(updated1.x).toBe(100);
      expect(updated2.x).toBe(200);

      // Connected load immediately updates:
      const initialLoad = computeQuantities(doc).wattage;
      const newLoad = computeQuantities(updatedDoc).wattage;
      expect(initialLoad).toBe(7 + 10 + 12); // 29W
      expect(newLoad).toBe(15 + 15 + 12); // 42W
    });

    it("updates body finish across multiple fixtures while preserving wattage, CCT, model and color", () => {
      const doc = { fixtures: [fx1, fx2], areas: [] };
      const updatedDoc = updateFixtures(doc, ["fx_1", "fx_2"], { finish: "Brass" });

      const updated1 = updatedDoc.fixtures.find((f) => f.id === "fx_1")!;
      const updated2 = updatedDoc.fixtures.find((f) => f.id === "fx_2")!;

      expect(updated1.finish).toBe("Brass");
      expect(updated2.finish).toBe("Brass");
      expect(updated1.wattage).toBe(7);
      expect(updated2.wattage).toBe(10);
      expect(updated1.cct).toBe("3000K");
      expect(updated2.cct).toBe("4000K");
      expect(updated1.model).toBe("DL-7W");
      expect(updated1.color).toBe("#2563eb");
    });

    it("supports undo and redo for multi-fixture property updates", () => {
      const initialDoc: EditorDoc = { fixtures: [fx1, fx2], areas: [] };
      let history = createHistory(initialDoc);

      const modifiedDoc = updateFixtures(initialDoc, ["fx_1", "fx_2"], {
        wattage: 20,
        finish: "Bronze",
      });
      history = commitHistory(history, modifiedDoc);

      expect(history.present.fixtures[0].wattage).toBe(20);
      expect(history.present.fixtures[1].wattage).toBe(20);
      expect(history.present.fixtures[0].finish).toBe("Bronze");

      // Undo
      history = undoHistory(history);
      expect(history.present.fixtures[0].wattage).toBe(7);
      expect(history.present.fixtures[1].wattage).toBe(10);
      expect(history.present.fixtures[0].finish).toBe("White");
      expect(history.present.fixtures[1].finish).toBe("Black");

      // Redo
      history = redoHistory(history);
      expect(history.present.fixtures[0].wattage).toBe(20);
      expect(history.present.fixtures[1].wattage).toBe(20);
      expect(history.present.fixtures[0].finish).toBe("Bronze");
    });

    it("persists multi-fixture edits across serialization and hydration", () => {
      const doc = { fixtures: [fx1, fx2], areas: [] };
      const updatedDoc = updateFixtures(doc, ["fx_1", "fx_2"], {
        wattage: 18,
        finish: "Custom Finish",
      });

      // Simulate serialization to localStorage / IndexedDB:
      const serialized = JSON.stringify(updatedDoc);
      const parsed = JSON.parse(serialized);

      expect(parsed.fixtures[0].wattage).toBe(18);
      expect(parsed.fixtures[1].wattage).toBe(18);
      expect(parsed.fixtures[0].finish).toBe("Custom Finish");
      expect(parsed.fixtures[1].finish).toBe("Custom Finish");
      expect(parsed.fixtures[0].id).toBe("fx_1");
      expect(parsed.fixtures[1].id).toBe("fx_2");
    });
  });

  describe("4. Plan Summary Cleanup", () => {
    it("renders Project, Floor, and Fixtures count, but does NOT render Automated or Connected load", () => {
      const editor = createMockEditor([fx1, fx2], []);
      const html = renderToString(
        <PropertiesPanel
          editor={editor}
          floorName="Level 2"
          projectName="Skyline Tower"
        />,
      );

      expect(html).toContain("Plan summary");
      expect(html).toContain("Skyline Tower");
      expect(html).toContain("Level 2");
      expect(html).toContain("Fixtures");
      expect(html).toContain("2");

      // Verify removal of Automated and Connected load rows
      expect(html).not.toContain("<dt class=\"text-muted-foreground\">Automated</dt>");
      expect(html).not.toContain("<dt class=\"text-muted-foreground\">Connected load</dt>");
    });
  });

  describe("5. Body Finish and CCT Export Visibility Checkboxes Removed from Properties Panel", () => {
    it("does not render export visibility checkboxes in single or multi selection in PropertiesPanel", () => {
      const editorSingle = createMockEditor([fx1], ["fx_1"]);
      const htmlSingle = renderToString(
        <PropertiesPanel
          editor={editorSingle}
          floorName="Level 1"
          projectName="Test Project"
        />,
      );

      expect(htmlSingle).not.toContain('id="prop-finish-export"');
      expect(htmlSingle).not.toContain('id="prop-cct-export"');

      const editorMulti = createMockEditor([fx1, fx2], ["fx_1", "fx_2"]);
      const htmlMulti = renderToString(
        <PropertiesPanel
          editor={editorMulti}
          floorName="Level 1"
          projectName="Test Project"
        />,
      );

      expect(htmlMulti).not.toContain('id="multi-finish-export"');
      expect(htmlMulti).not.toContain('id="multi-cct-export"');
    });
  });
});
