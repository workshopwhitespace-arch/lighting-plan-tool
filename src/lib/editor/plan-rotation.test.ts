import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import {
  getCompletePlanBounds,
  getRotatedSize,
  getSvgRotationTransform,
  inverseRotateNormalizedCrop,
  normalizePlanRotation,
  resetPlanDocumentRotation,
  resolveCurrentPlanRect,
  rotatePlanDocument,
  rotatePointByQuarterTurns,
} from "@/lib/editor/plan-rotation";
import {
  areEditorDocsEqual,
  commitToHistoryTimeline,
  createHistoryTimeline,
  getCurrentHistoryEntry,
  redoHistoryTimeline,
  undoHistoryTimeline,
} from "@/lib/editor/history-manager";
import { getFixtureBounds, getFixtureHalfDimensions } from "@/lib/editor/fixture-ops";
import { computeQuantities } from "@/lib/editor/quantities";
import { parseProjects, type Project } from "@/lib/projects";
import { a3SheetSize } from "@/lib/editor/sheet";
import type { EditorDoc } from "@/lib/editor/types";
import type { UseEditorResult } from "@/hooks/use-editor";
import { DrawingToolsBar } from "@/components/editor/drawing-tools-bar";
import { PropertiesPanel } from "@/components/editor/properties-panel";

function makeSampleDoc(): EditorDoc {
  const sheet = a3SheetSize("landscape"); // 1680 x 1188
  const center = { x: sheet.width / 2, y: sheet.height / 2 }; // (840, 594)
  return {
    fixtures: [
      {
        id: "fx-dl",
        typeId: "dev-downlight-dl7",
        model: "DL7",
        wattage: 12,
        finish: "White",
        cct: "3000K",
        symbol: "downlight",
        x: 500,
        y: 350,
        rotation: 0,
        scale: 1.25,
        color: "#F59E0B",
      },
      {
        id: "fx-batten",
        typeId: "dev-batten-ln18",
        model: "LN18",
        wattage: 36,
        finish: "White",
        cct: "4000K",
        symbol: "batten",
        x: 1000,
        y: 700,
        rotation: 0,
        scale: 1.5,
        color: "#3B82F6",
      },
    ],
    areas: [
      {
        id: "area-rect",
        type: "rectangle",
        x: 420,
        y: 300,
        width: 240,
        height: 120,
        color: "#10B981",
        opacity: 0.2,
        cornerRadii: { tl: 4, tr: 8, br: 12, bl: 16 },
      },
      {
        id: "area-poly",
        type: "polygon",
        x: 880,
        y: 280,
        width: 200,
        height: 140,
        color: "#8B5CF6",
        opacity: 0.25,
        points: [
          { x: 880, y: 280 },
          { x: 1080, y: 280 },
          { x: 1040, y: 420 },
        ],
        pointRadii: [2, 6, 10],
      },
      {
        id: "area-line",
        type: "line",
        x: 400,
        y: 800,
        width: 300,
        height: 50,
        color: "#111827",
        opacity: 0.8,
        points: [
          { x: 400, y: 800 },
          { x: 700, y: 850 },
        ],
        strokeWidth: 4,
      },
      {
        id: "area-text",
        type: "text",
        x: 600,
        y: 500,
        width: 140,
        height: 24,
        color: "#111827",
        opacity: 1,
        text: "LIVING ROOM",
        fontSize: 18,
        rotation: 0,
      },
    ],
    background: {
      kind: "image",
      name: "ground-floor.png",
      mime: "image/png",
      sizeBytes: 12000,
      width: 1200,
      height: 800,
      importedAt: "2026-01-01T00:00:00.000Z",
      rotation: 0,
      plan: {
        fit: "fit",
        scale: 100,
        offsetX: 0,
        offsetY: 0,
      },
      calibration: {
        points: {
          start: { x: center.x - 200, y: center.y },
          end: { x: center.x + 200, y: center.y },
        },
        planUnits: 400,
        distanceMm: 5000,
        mmPerPlanUnit: 12.5,
        denominator: 50,
        input: { value: 5000, unit: "mm" },
        calibratedAt: "2026-01-01T00:00:00.000Z",
      },
    },
    sheetOrientation: "landscape",
    planRotation: 0,
  };
}

describe("Complete Plan Rotation", () => {
  it("normalizes arbitrary angles to valid 0/90/180/270 plan rotations", () => {
    expect(normalizePlanRotation(0)).toBe(0);
    expect(normalizePlanRotation(90)).toBe(90);
    expect(normalizePlanRotation(-90)).toBe(270);
    expect(normalizePlanRotation(450)).toBe(90);
    expect(normalizePlanRotation(undefined)).toBe(0);
  });

  it("rotates the complete plan by 90°, 180°, 270° and resets cleanly back to 0°", () => {
    const doc0 = makeSampleDoc();
    const bounds0 = getCompletePlanBounds(doc0);
    const center0 = {
      x: bounds0.x + bounds0.width / 2,
      y: bounds0.y + bounds0.height / 2,
    };

    const doc90 = rotatePlanDocument(doc0, 90);
    expect(doc90.planRotation).toBe(90);
    expect(doc90.background?.rotation).toBe(90);

    const bounds90 = getCompletePlanBounds(doc90);
    // 90° rotation swaps plan bounds width & height while preserving exact center
    expect(bounds90.width).toBeCloseTo(bounds0.height, 1);
    expect(bounds90.height).toBeCloseTo(bounds0.width, 1);
    expect(bounds90.x + bounds90.width / 2).toBeCloseTo(center0.x, 1);
    expect(bounds90.y + bounds90.height / 2).toBeCloseTo(center0.y, 1);

    const doc180 = rotatePlanDocument(doc90, 90);
    expect(doc180.planRotation).toBe(180);
    const bounds180 = getCompletePlanBounds(doc180);
    expect(bounds180.width).toBeCloseTo(bounds0.width, 1);
    expect(bounds180.height).toBeCloseTo(bounds0.height, 1);

    const doc270 = rotatePlanDocument(doc180, 90);
    expect(doc270.planRotation).toBe(270);
    const bounds270 = getCompletePlanBounds(doc270);
    expect(bounds270.width).toBeCloseTo(bounds0.height, 1);
    expect(bounds270.height).toBeCloseTo(bounds0.width, 1);

    // Full 360° restores original positions & bounds
    const doc360 = rotatePlanDocument(doc270, 90);
    expect(doc360.planRotation).toBe(0);
    expect(doc360.fixtures).toEqual(doc0.fixtures);
    expect(doc360.areas?.[3].rotation).toBe(0);

    // Reset from 270° restores exact original 0° document
    const resetDoc = resetPlanDocumentRotation(doc270);
    expect(resetDoc.planRotation).toBe(0);
    expect(resetDoc.fixtures).toEqual(doc0.fixtures);
    expect(resetDoc.areas?.[0].width).toBeCloseTo(doc0.areas![0].width, 2);
    expect(resetDoc.areas?.[0].height).toBeCloseTo(doc0.areas![0].height, 2);
    expect(resetDoc.areas?.[3].x).toBeCloseTo(doc0.areas![3].x, 2);
    expect(resetDoc.areas?.[3].y).toBeCloseTo(doc0.areas![3].y, 2);
  });

  it("preserves fixture scale, half-dimensions (swapped cleanly on 90/270), and relative distance to background", () => {
    const doc0 = makeSampleDoc();
    const rect0 = resolveCurrentPlanRect(doc0.background!, "landscape", 0)!;
    const fx0 = doc0.fixtures[1]; // asymmetric batten
    const half0 = getFixtureHalfDimensions(fx0.symbol, fx0.rotation);
    const dist0 = Math.hypot(
      fx0.x - (rect0.x + rect0.width / 2),
      fx0.y - (rect0.y + rect0.height / 2),
    );
    const relX0 = (fx0.x - rect0.x) / rect0.width;
    const relY0 = (fx0.y - rect0.y) / rect0.height;

    const doc90 = rotatePlanDocument(doc0, 90);
    const rect90 = resolveCurrentPlanRect(doc90.background!, "landscape", 90)!;
    const fx90 = doc90.fixtures[1];
    const half90 = getFixtureHalfDimensions(fx90.symbol, fx90.rotation);
    const bounds90 = getFixtureBounds(fx90);

    expect(fx90.scale).toBe(fx0.scale);
    expect(fx90.rotation).toBe(90);
    // Asymmetric batten dims swap cleanly under 90° rotation
    expect(half90.halfWidth).toBeCloseTo(half0.halfHeight, 2);
    expect(half90.halfHeight).toBeCloseTo(half0.halfWidth, 2);
    expect(bounds90.width).toBeCloseTo(half0.halfHeight * 2, 2);

    // Distance from fixture to background center stays invariant
    const dist90 = Math.hypot(
      fx90.x - (rect90.x + rect90.width / 2),
      fx90.y - (rect90.y + rect90.height / 2),
    );
    expect(dist90).toBeCloseTo(dist0, 1);

    // Normalized point inside background rotates cleanly to (1 - relY0, relX0)
    const relX90 = (fx90.x - rect90.x) / rect90.width;
    const relY90 = (fx90.y - rect90.y) / rect90.height;
    expect(relX90).toBeCloseTo(1 - relY0, 2);
    expect(relY90).toBeCloseTo(relX0, 2);
  });

  it("rotates annotations (rectangles, polygons, lines, text labels, and calibration points) together", () => {
    const doc0 = makeSampleDoc();
    const doc90 = rotatePlanDocument(doc0, 90);

    const rect0 = doc0.areas![0];
    const rect90 = doc90.areas![0];
    expect(rect90.width).toBeCloseTo(rect0.height, 2);
    expect(rect90.height).toBeCloseTo(rect0.width, 2);
    // Clockwise corner radii permutation: tl -> tr -> br -> bl
    expect(rect90.cornerRadii).toEqual({
      tl: rect0.cornerRadii!.bl,
      tr: rect0.cornerRadii!.tl,
      br: rect0.cornerRadii!.tr,
      bl: rect0.cornerRadii!.br,
    });

    const text0 = doc0.areas![3];
    const text90 = doc90.areas![3];
    expect(text90.rotation).toBe(90);
    expect(text90.text).toBe(text0.text);
    const distBetweenTextAndFixture0 = Math.hypot(
      text0.x - doc0.fixtures[0].x,
      text0.y - doc0.fixtures[0].y,
    );
    const distBetweenTextAndFixture90 = Math.hypot(
      text90.x - doc90.fixtures[0].x,
      text90.y - doc90.fixtures[0].y,
    );
    expect(distBetweenTextAndFixture90).toBeCloseTo(distBetweenTextAndFixture0, 1);

    // Calibration line length stays invariant after rotation
    const cal0 = doc0.background!.calibration!;
    const cal90 = doc90.background!.calibration!;
    const calLen0 = Math.hypot(
      cal0.points.end.x - cal0.points.start.x,
      cal0.points.end.y - cal0.points.start.y,
    );
    const calLen90 = Math.hypot(
      cal90.points.end.x - cal90.points.start.x,
      cal90.points.end.y - cal90.points.start.y,
    );
    expect(calLen90).toBeCloseTo(calLen0, 1);
  });

  it("computes rotated dimensions, SVG transforms, and inverse crop mapping accurately", () => {
    expect(getRotatedSize({ width: 1200, height: 800 }, 0)).toEqual({
      width: 1200,
      height: 800,
    });
    expect(getRotatedSize({ width: 1200, height: 800 }, 90)).toEqual({
      width: 800,
      height: 1200,
    });
    expect(getSvgRotationTransform(90, 1200, 800)).toBe("translate(800 0) rotate(90)");
    expect(getSvgRotationTransform(180, 1200, 800)).toBe("translate(1200 800) rotate(180)");
    expect(getSvgRotationTransform(270, 1200, 800)).toBe("translate(0 1200) rotate(270)");

    // Top-right quadrant in 90° view came from top-left quadrant of 0° image
    const mapped = inverseRotateNormalizedCrop(
      { x: 0.5, y: 0, width: 0.5, height: 0.5 },
      90,
    );
    expect(mapped.x).toBeCloseTo(0, 5);
    expect(mapped.y).toBeCloseTo(0, 5);
    expect(mapped.width).toBeCloseTo(0.5, 5);
    expect(mapped.height).toBeCloseTo(0.5, 5);

    expect(rotatePointByQuarterTurns({ x: 100, y: 0 }, { x: 0, y: 0 }, 90)).toEqual({
      x: 0,
      y: 100,
    });
  });

  it("supports undo/redo via history timeline and detects planRotation inequality", () => {
    const doc0 = makeSampleDoc();
    const doc90 = rotatePlanDocument(doc0, 90);
    const doc180 = rotatePlanDocument(doc90, 90);

    expect(areEditorDocsEqual(doc0, doc90)).toBe(false);

    let timeline = createHistoryTimeline("floor-1", doc0);
    timeline = commitToHistoryTimeline(timeline, doc90, {
      action: "Rotate Plan 90° Right",
      category: "plan",
    });
    timeline = commitToHistoryTimeline(timeline, doc180, {
      action: "Rotate Plan 90° Right",
      category: "plan",
    });

    expect(getCurrentHistoryEntry(timeline).snapshot.planRotation).toBe(180);
    timeline = undoHistoryTimeline(timeline);
    expect(getCurrentHistoryEntry(timeline).snapshot.planRotation).toBe(90);
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures).toEqual(doc90.fixtures);

    timeline = undoHistoryTimeline(timeline);
    expect(getCurrentHistoryEntry(timeline).snapshot.planRotation).toBe(0);
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures).toEqual(doc0.fixtures);

    timeline = redoHistoryTimeline(timeline);
    expect(getCurrentHistoryEntry(timeline).snapshot.planRotation).toBe(90);
  });

  it("persists and restores per-floor rotation independently in multi-floor projects", () => {
    const doc0 = makeSampleDoc();
    const doc90 = rotatePlanDocument(doc0, 90);

    const saved: Project[] = [
      {
        id: "proj-multi",
        name: "Multi-Floor Villa",
        client: "Client",
        notes: "",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        floors: [
          {
            id: "floor-1",
            name: "Ground Floor",
            fixtures: doc90.fixtures,
            areas: doc90.areas,
            background: doc90.background ?? undefined,
            rotation: doc90.planRotation,
            sheetOrientation: "landscape",
          },
          {
            id: "floor-2",
            name: "First Floor",
            fixtures: doc0.fixtures,
            areas: doc0.areas,
            background: doc0.background ?? undefined,
            rotation: 0,
            sheetOrientation: "landscape",
          },
        ],
      },
    ];

    const reloaded = parseProjects(JSON.stringify(saved));
    expect(reloaded).toHaveLength(1);
    const [f1, f2] = reloaded[0].floors!;
    expect(f1.rotation).toBe(90);
    expect(f1.background?.rotation).toBe(90);
    expect(f1.fixtures[0].x).toBe(doc90.fixtures[0].x);
    expect(f2.rotation ?? 0).toBe(0);
    expect(f2.fixtures[0].x).toBe(doc0.fixtures[0].x);
  });

  it("renders rotation controls and degree readout (0°, 90°, 180°, 270°) in toolbar and properties panel", () => {
    const sampleDoc = makeSampleDoc();
    const createMock = (planRotation: 0 | 90 | 180 | 270): UseEditorResult =>
      ({
        doc: { ...sampleDoc, planRotation },
        quantities: computeQuantities(sampleDoc),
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
        viewport: { x: 0, y: 0, width: 1680, height: 1188 },
        containerSize: { width: 1200, height: 800 },
        contentSize: { width: 1680, height: 1188 },
        setViewport: vi.fn(),
        setContainerSize: vi.fn(),
        fitToScreen: vi.fn(),
        resetView: vi.fn(),
        zoomIn: vi.fn(),
        zoomOut: vi.fn(),
        backgroundUrl: "blob:test",
        backgroundMeta: sampleDoc.background!,
        backgroundRestorable: false,
        importError: null,
        importImage: vi.fn(),
        importPdf: vi.fn(),
        importMultiplePdfPages: vi.fn(),
        clearBackground: vi.fn(),
        sheetOrientation: "landscape",
        setSheetOrientation: vi.fn(),
        planRotation,
        rotatePlan: vi.fn(),
        resetPlanRotation: vi.fn(),
        sheetSize: a3SheetSize("landscape"),
        planRect: null,
        planLayout: sampleDoc.background!.plan,
        planScale: 100,
        planFit: "fit",
        setPlanFit: vi.fn(),
        setPlanScale: vi.fn(),
        nudgePlanBy: vi.fn(),
        centerPlanOnSheet: vi.fn(),
        resetPlanScale: vi.fn(),
        calibration: sampleDoc.background!.calibration ?? null,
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
        drawingDisplayMode: "original",
        setDrawingDisplayMode: vi.fn(),
        grayscaleIntensity: 100,
        setGrayscaleIntensity: vi.fn(),
        crop: null,
        applyCrop: vi.fn(),
        resetCrop: vi.fn(),
        planLocked: false,
        togglePlanLock: vi.fn(),
        planSelected: false,
        setPlanSelected: vi.fn(),
        updatePlanRect: vi.fn(),
        setModelColor: vi.fn(),
        copySelected: vi.fn(),
        pasteCopied: vi.fn(),
        canCopy: false,
        canPaste: false,
        historyEntries: [],
        historyIndex: 0,
        jumpToHistory: vi.fn(),
      }) as unknown as UseEditorResult;

    for (const rot of [0, 90, 180, 270] as const) {
      const toolbarHtml = renderToString(
        React.createElement(DrawingToolsBar, { editor: createMock(rot) }),
      );
      expect(toolbarHtml).toContain('data-testid="plan-rotate-left-btn"');
      expect(toolbarHtml).toContain('data-testid="plan-rotate-right-btn"');
      expect(toolbarHtml).toContain('data-testid="plan-rotate-reset-btn"');
      expect(toolbarHtml).toContain(`${rot}°`);

      const panelHtml = renderToString(
        React.createElement(PropertiesPanel, {
          editor: createMock(rot),
          floorName: "Ground Floor",
          projectName: "Test Project",
        }),
      );
      expect(panelHtml).toContain('data-testid="panel-plan-rotation-value"');
      expect(panelHtml).toContain('data-testid="panel-plan-rotate-left"');
      expect(panelHtml).toContain('data-testid="panel-plan-rotate-right"');
      expect(panelHtml).toContain('data-testid="panel-plan-rotate-reset"');
    }
  });
});
