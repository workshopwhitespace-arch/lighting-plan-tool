import { describe, it, expect, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { EditorShell } from "./editor-shell";
import { EditorStatusBar } from "./editor-status-bar";
import { DrawingToolsBar } from "./drawing-tools-bar";
import type { Project, Floor } from "@/lib/projects";
import type { UseEditorResult } from "@/hooks/use-editor";

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
  }),
  useParams: () => ({ projectId: "proj-1", floorId: "floor-1" }),
  usePathname: () => "/projects/proj-1/floors/floor-1",
}));

// Mock useProjects
vi.mock("@/hooks/use-projects", () => ({
  useProjects: () => ({
    projects: [mockProject],
    isLoaded: true,
  }),
  updateProject: vi.fn(),
}));

// Mock dynamic import for ExportCenterDialog
vi.mock("next/dynamic", () => ({
  default: () => {
    return function MockExportDialog() {
      return <button type="button">Export</button>;
    };
  },
}));

const mockFloor: Floor = {
  id: "floor-1",
  name: "Ground Floor",
  fixtures: [
    {
      id: "fix-1",
      typeId: "dl-1",
      model: "THEO-DL",
      wattage: 7,
      finish: "White",
      cct: "3000K",
      color: "#F59E0B",
      symbol: "downlight",
      x: 100,
      y: 150,
    },
  ],
  areas: [],
};

const mockProject: Project = {
  id: "proj-1",
  name: "Villa Test Project",
  client: "Client A",
  notes: "Test project notes",
  floors: [mockFloor],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("Complete Responsive Design Audit & Layouts", () => {
  it("renders EditorShell with both Desktop-centered toolbar and Responsive sub-toolbar", () => {
    const html = renderToString(
      <EditorShell project={mockProject} floor={mockFloor} />,
    );

    // Desktop centered toolbar exists for large screens (lg:flex)
    expect(html).toContain('data-testid="header-centered-toolbar-container"');
    expect(html).toContain("hidden lg:flex");

    // Responsive sub-toolbar exists for tablet and mobile screens (flex lg:hidden)
    expect(html).toContain('data-testid="responsive-sub-toolbar"');
    expect(html).toContain("flex lg:hidden");

    // Full editor root container fills viewport without scrolling
    expect(html).toContain("data-editor-root");
    expect(html).toContain("h-[calc(100svh-3.5rem)]");
    expect(html).toContain("overflow-hidden");
  });

  it("renders Mobile Navigation Bar and drawer triggers for small viewports", () => {
    const html = renderToString(
      <EditorShell project={mockProject} floor={mockFloor} />,
    );

    // Mobile bottom navigation bar exists with Fixtures and Properties triggers
    expect(html).toContain("flex md:hidden");
    expect(html).toContain("Fixtures");
    expect(html).toContain("Properties");

    // Side panels are hidden on mobile (hidden md:block) to prevent canvas shrinking
    expect(html).toContain("hidden md:block");
  });

  it("renders responsive EditorStatusBar with non-overflowing flex layout", () => {
    const mockEditor = {
      quantities: { count: 5, wattage: 75 },
      containerSize: { width: 800, height: 600 },
      viewport: { x: 0, y: 0, width: 800, height: 600 },
      zoomIn: vi.fn(),
      zoomOut: vi.fn(),
      fitToScreen: vi.fn(),
      resetView: vi.fn(),
      saveStatus: "clean",
      selection: [],
      snapEnabled: true,
      toggleSnap: vi.fn(),
      sheetOrientation: "landscape",
      sheetSize: { width: 1680, height: 1188 },
      planScale: 100,
      calibration: undefined,
      backgroundUrl: null,
    } as unknown as UseEditorResult;

    const html = renderToString(<EditorStatusBar editor={mockEditor} />);

    // Renders fixture count, wattage, snap toggle, and zoom controls
    expect(html).toContain("5");
    expect(html).toContain("75 W");
    expect(html).toContain('data-testid="snap-toggle-btn"');
    expect(html).toContain("Snap <!-- -->ON");
    expect(html).toContain("overflow-x-auto");
  });

  it("DrawingToolsBar renders all tools with accessible icon buttons and tooltips", () => {
    const mockEditor = {
      tool: "select",
      setTool: vi.fn(),
      drawingDisplayMode: "color",
      setDrawingDisplayMode: vi.fn(),
      crop: null,
      resetCrop: vi.fn(),
      selectedAreaId: null,
      deleteArea: vi.fn(),
      updateArea: vi.fn(),
      doc: { fixtures: [], areas: [] },
      selectedFixtures: [],
      backgroundUrl: "blob:test",
      copySelected: vi.fn(),
      pasteCopied: vi.fn(),
      canCopy: false,
      canPaste: false,
      sheetOrientation: "landscape",
      setSheetOrientation: vi.fn(),
      sheetSize: { width: 1680, height: 1188 },
      planRect: null,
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
    } as unknown as UseEditorResult;

    const html = renderToString(<DrawingToolsBar editor={mockEditor} />);

    expect(html).toContain('data-testid="drawing-tools-bar"');
    expect(html).toContain('data-testid="tool-area-rect"');
    expect(html).toContain('data-testid="tool-area-polygon"');
    expect(html).toContain('data-testid="tool-line"');
    expect(html).toContain('data-testid="drawing-mode-color"');
    expect(html).toContain('data-testid="drawing-mode-bw"');
  });
});

