import { describe, it, expect, vi } from "vitest";
import * as React from "react";
import * as fs from "node:fs";
import * as path from "node:path";
import { renderToString } from "react-dom/server";
import {
  DEFAULT_TRANSITION,
  FAST_TRANSITION,
  MOTION_DURATION,
  MOTION_EASE,
  PANEL_TRANSITION,
  SPRING_SNAPPY,
  dialogContentVariants,
  fadeScaleVariants,
  fadeSlideDownVariants,
  fadeSlideUpVariants,
  fadeVariants,
  interactiveTapProps,
  pageTransitionVariants,
  panelSlideLeftVariants,
  panelSlideRightVariants,
  sheetSlideBottomVariants,
  sheetSlideTopVariants,
  swatchMotionProps,
} from "@/lib/animations";
import { MotionProvider } from "@/components/providers/motion-provider";
import { EmptyState } from "@/components/shared/empty-state";
import { EditorStatusBar } from "@/components/editor/editor-status-bar";
import { AlignmentToolbar } from "@/components/editor/alignment-toolbar";
import { DrawingToolsBar } from "@/components/editor/drawing-tools-bar";
import { FolderOpenIcon } from "lucide-react";
import type { UseEditorResult } from "@/hooks/use-editor";

function createMinimalEditor(overrides?: Partial<UseEditorResult>): UseEditorResult {
  return {
    doc: { fixtures: [], areas: [] },
    quantities: { count: 2, wattage: 30 },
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
    setBackground: vi.fn(),
    clearBackground: vi.fn(),
    canCopy: false,
    canPaste: false,
    copySelected: vi.fn(),
    pasteCopied: vi.fn(),
    snapEnabled: true,
    toggleSnap: vi.fn(),
    setSnapEnabled: vi.fn(),
    saveStatus: "saved",
    saveMode: "cloud",
    saveError: null,
    sheetSize: { width: 4200, height: 2970 },
    planScale: 100,
    calibration: null,
    selectedAreaId: null,
    setSelectedAreaId: vi.fn(),
    addArea: vi.fn(),
    updateArea: vi.fn(),
    deleteArea: vi.fn(),
    ...overrides,
  } as unknown as UseEditorResult;
}

describe("Framer Motion Integration & Performance Guardrails", () => {
  it("defines consistent, fast GPU-friendly animation variants and transitions", () => {
    expect(MOTION_EASE).toEqual([0.22, 1, 0.36, 1]);
    expect(MOTION_DURATION.fast).toBeLessThanOrEqual(0.2);
    expect(MOTION_DURATION.normal).toBeLessThanOrEqual(0.25);
    expect(MOTION_DURATION.panel).toBeLessThanOrEqual(0.3);

    expect(FAST_TRANSITION).toBeDefined();
    expect(DEFAULT_TRANSITION).toBeDefined();
    expect(PANEL_TRANSITION).toBeDefined();
    expect(SPRING_SNAPPY).toMatchObject({ type: "spring" });

    for (const variant of [
      fadeVariants,
      fadeScaleVariants,
      dialogContentVariants,
      fadeSlideUpVariants,
      fadeSlideDownVariants,
      panelSlideLeftVariants,
      panelSlideRightVariants,
      sheetSlideTopVariants,
      sheetSlideBottomVariants,
    ]) {
      expect(variant.initial).toBeDefined();
      expect(variant.animate).toBeDefined();
      expect(variant.exit).toBeDefined();
    }
    expect(pageTransitionVariants.initial).toBeDefined();
    expect(pageTransitionVariants.animate).toBeDefined();

    expect(interactiveTapProps.whileTap).toEqual({ scale: 0.97 });
    expect(swatchMotionProps.whileHover).toEqual({ scale: 1.12 });
    expect(swatchMotionProps.whileTap).toEqual({ scale: 0.94 });
  });

  it("renders MotionProvider, EmptyState, EditorStatusBar, AlignmentToolbar, and DrawingToolsBar cleanly in SSR", () => {
    const editor = createMinimalEditor({ tool: "arrow", selection: ["f1", "f2"] });
    const html = renderToString(
      <MotionProvider>
        <EmptyState
          icon={FolderOpenIcon}
          title="No projects"
          description="Create a project to begin."
        />
        <DrawingToolsBar editor={editor} />
        <AlignmentToolbar editor={editor} variant="floating" />
        <EditorStatusBar editor={editor} />
      </MotionProvider>,
    );

    expect(html).toContain("No projects");
    expect(html).toContain('data-testid="tool-arrow"');
    expect(html).toContain('data-testid="alignment-toolbar-floating"');
    expect(html).toContain("Saved to cloud");
  });

  it("CRITICAL PERFORMANCE RULE: plan-canvas.tsx does NOT import framer-motion", () => {
    const canvasPath = path.resolve(
      process.cwd(),
      "src/components/editor/plan-canvas.tsx",
    );
    const source = fs.readFileSync(canvasPath, "utf8");
    expect(source).not.toContain("framer-motion");
  });

  it("Radix floating primitives preserve native Popper positioning and stack above z-50 dialogs", () => {
    for (const relPath of [
      "src/components/ui/select.tsx",
      "src/components/ui/popover.tsx",
      "src/components/ui/dropdown-menu.tsx",
    ]) {
      const fullPath = path.resolve(process.cwd(), relPath);
      const source = fs.readFileSync(fullPath, "utf8");
      // Must stack above z-50 DialogOverlay/DialogContent
      expect(source).toContain("z-[60]");
      // Content primitives must not use asChild with motion.div directly,
      // which would clobber Radix Popper translate3d positioning.
      expect(source).not.toMatch(/Primitive\.(Content|SubContent)[\s\S]{0,160}asChild/);
    }
  });

  it("Radix animated overlays and floating controls wire AnimatePresence exit + useAnimatedPresence", () => {
    for (const relPath of [
      "src/components/ui/select.tsx",
      "src/components/ui/popover.tsx",
      "src/components/ui/dropdown-menu.tsx",
      "src/components/ui/dialog.tsx",
      "src/components/ui/sheet.tsx",
    ]) {
      const source = fs.readFileSync(path.resolve(process.cwd(), relPath), "utf8");
      expect(source).toContain("AnimatePresence");
      expect(source).toContain("useAnimatedPresence");
      expect(source).toContain('exit="exit"');
    }
  });
});
