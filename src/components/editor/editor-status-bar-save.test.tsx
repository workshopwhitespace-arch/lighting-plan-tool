import { describe, it, expect, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { EditorStatusBar } from "./editor-status-bar";
import type { UseEditorResult } from "@/hooks/use-editor";

function createMockEditor(overrides: Partial<UseEditorResult> = {}): UseEditorResult {
  return {
    doc: { fixtures: [] },
    quantities: { count: 3, wattage: 35 },
    selection: [],
    selectedFixtures: [],
    tool: "select",
    activeTypeId: null,
    activeWattage: null,
    setTool: vi.fn(),
    setActiveTypeId: vi.fn(),
    setActiveWattage: vi.fn(),
    placementFinish: "White",
    placementCct: "3000K",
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
    resetFixtureColorToAuto: vi.fn(),
    drawingDisplayMode: "color",
    grayscaleIntensity: 50,
    setDrawingDisplayMode: vi.fn(),
    crop: null,
    applyCrop: vi.fn(),
    resetCrop: vi.fn(),
    planLocked: false,
    setPlanLocked: vi.fn(),
    togglePlanLock: vi.fn(),
    viewport: { x: 0, y: 0, width: 1000, height: 800 },
    containerSize: { width: 1000, height: 800 },
    contentSize: { width: 1680, height: 1188 },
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
    planRect: { x: 0, y: 0, width: 1000, height: 800 },
    planSelected: false,
    setPlanSelected: vi.fn(),
    updatePlanRect: vi.fn(),
    planLayout: {
      fit: "fit",
      scale: 100,
      offsetX: 0,
      offsetY: 0,
    },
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
    applyCalibration: vi.fn(),
    clearCalibration: vi.fn(),
    snapEnabled: true,
    setSnapEnabled: vi.fn(),
    toggleSnap: vi.fn(),
    saveStatus: "saved",
    saveMode: "cloud",
    saveError: null,
    flushAutosave: vi.fn(),
    ...overrides,
  } as unknown as UseEditorResult;
}

describe("EditorStatusBar Save & Cloud Sync Indicators", () => {
  it("renders 'Saved to cloud' with emerald indicator when saveStatus is 'saved' and saveMode is 'cloud'", () => {
    const editor = createMockEditor({
      saveStatus: "saved",
      saveMode: "cloud",
    });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain("Saved to cloud");
    expect(html).toContain("text-emerald-500");
    expect(html).toContain("Saved to cloud (confirmed by Supabase)");
  });

  it("renders 'Sync pending' with clock indicator when saveStatus is 'pending_sync'", () => {
    const editor = createMockEditor({
      saveStatus: "pending_sync",
      saveMode: "cloud",
    });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain("Sync pending");
    expect(html).toContain("text-amber-500");
    expect(html).toContain("Changes queued for cloud sync");
  });

  it("renders 'In-memory only' when unauthenticated in Cloud-Only mode", () => {
    const editor = createMockEditor({
      saveStatus: "saved",
      saveMode: "local",
    });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain("In-memory only");
    expect(html).toContain("text-muted-foreground");
    expect(html).toContain("In-memory session only — sign in to save to Supabase Cloud");
  });

  it("renders 'Sync error' and accessible tooltip when saveStatus is 'error'", () => {
    const editor = createMockEditor({
      saveStatus: "error",
      saveMode: "cloud",
      saveError: "Network timeout while reaching Supabase",
    });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain("Sync error");
    expect(html).toContain("text-destructive");
    expect(html).toContain("Network timeout while reaching Supabase");
  });

  it("renders 'Saving…' when actively writing changes", () => {
    const editor = createMockEditor({
      saveStatus: "saving",
    });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain("Saving…");
    expect(html).toContain("animate-spin");
  });

  it("renders 'Unsaved…' when changes are queued for autosave", () => {
    const editor = createMockEditor({
      saveStatus: "unsaved",
    });
    const html = renderToString(<EditorStatusBar editor={editor} />);

    expect(html).toContain("Unsaved…");
    expect(html).toContain("text-amber-500");
  });
});
