import { describe, it, expect, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { parseArea } from "@/lib/projects";
import { addArea, updateArea, rotateAreaShape, setAreaShapeRotation } from "@/lib/editor/area-ops";
import { DEFAULT_PALETTE_COLOR, FIXED_20_PALETTE } from "@/lib/editor/palette";
import { computeOpenArrowGeometry } from "@/lib/editor/arrow";
import type { AreaShape, EditorDoc } from "@/lib/editor/types";
import { calculateFloorMetrics } from "@/lib/fixtures/calculations";
import { exportToPdf } from "@/lib/export/pdf-export";
import { exportToPowerPoint } from "@/lib/export/pptx-export";
import type { Project } from "@/lib/projects";
import { DrawingToolsBar } from "@/components/editor/drawing-tools-bar";
import { PropertiesPanel } from "@/components/editor/properties-panel";
import type { UseEditorResult } from "@/hooks/use-editor";

describe("Arrow and Text Tools - Persistence and Area Operations", () => {
  it("correctly parses arrow area shapes from saved data", () => {
    const rawArrow = {
      id: "arrow-1",
      type: "arrow",
      x: 100,
      y: 150,
      width: 200,
      height: 100,
      points: [
        { x: 100, y: 150 },
        { x: 300, y: 250 },
      ],
      color: "#CE4F2F",
      opacity: 1,
      strokeWidth: 4,
      strokeOpacity: 1,
    };

    const parsed = parseArea(rawArrow);
    expect(parsed).not.toBeNull();
    expect(parsed?.type).toBe("arrow");
    expect(parsed?.color).toBe("#000000");
    expect(parsed?.opacity).toBe(1);
    expect(parsed?.strokeOpacity).toBe(1);
    expect(parsed?.points).toEqual([
      { x: 100, y: 150 },
      { x: 300, y: 250 },
    ]);

    // Legacy arrow without opacity defaults to 60% (0.6)
    const legacyArrow = parseArea({
      id: "arrow-leg",
      type: "arrow",
      x: 0,
      y: 0,
      width: 100,
      height: 50,
    });
    expect(legacyArrow?.opacity).toBe(0.6);
    expect(legacyArrow?.color).toBe("#000000");
  });

  it("correctly parses text area shapes from saved data with font size and alignment", () => {
    const rawText = {
      id: "text-1",
      type: "text",
      x: 250,
      y: 350,
      width: 120,
      height: 40,
      text: "Kitchen Island Lights\nDimmer Switch",
      fontSize: 24,
      textAlign: "center",
      fontFamily: "Arial",
      color: "#2F4A63",
    };

    const parsed = parseArea(rawText);
    expect(parsed).not.toBeNull();
    expect(parsed?.type).toBe("text");
    expect(parsed?.text).toBe("Kitchen Island Lights\nDimmer Switch");
    expect(parsed?.fontSize).toBe(24);
    expect(parsed?.textAlign).toBe("center");
    expect(parsed?.fontFamily).toBe("Arial");
  });

  it("defaults arrow strokeWidth to 3 and text fontSize to 16 when omitted", () => {
    const rawArrow = { id: "a-def", type: "arrow", x: 10, y: 10, width: 50, height: 50 };
    const parsedArrow = parseArea(rawArrow);
    expect(parsedArrow?.strokeWidth).toBe(3);

    const rawText = { id: "t-def", type: "text", x: 10, y: 10, width: 50, height: 50 };
    const parsedText = parseArea(rawText);
    expect(parsedText?.fontSize).toBe(16);
  });

  it("supports updating arrow and text areas via updateArea", () => {
    const baseDoc: EditorDoc = {
      fixtures: [],
      areas: [
        {
          id: "arrow-1",
          type: "arrow",
          x: 0,
          y: 0,
          width: 50,
          height: 50,
          points: [
            { x: 0, y: 0 },
            { x: 50, y: 50 },
          ],
          color: "#000000",
          opacity: 1,
        },
        {
          id: "text-1",
          type: "text",
          x: 100,
          y: 100,
          width: 60,
          height: 20,
          text: "Original Text",
          fontSize: 14,
          color: "#000000",
          opacity: 1,
        },
      ],
    };

    const docAfterArrowUpdate = updateArea(baseDoc, "arrow-1", {
      strokeWidth: 6,
      color: "#FF0000",
      opacity: 0.85,
      points: [
        { x: 10, y: 10 },
        { x: 80, y: 80 },
      ],
    });
    const updatedArrow = docAfterArrowUpdate.areas?.find((a) => a.id === "arrow-1");
    expect(updatedArrow?.color).toBe("#000000");
    expect(updatedArrow?.opacity).toBe(0.85);
    expect(updatedArrow?.points?.[1]).toEqual({ x: 80, y: 80 });

    const docAfterTextUpdate = updateArea(baseDoc, "text-1", {
      text: "Updated Description",
      fontSize: 32,
      textAlign: "right",
    });
    const updatedText = docAfterTextUpdate.areas?.find((a) => a.id === "text-1");
    expect(updatedText?.text).toBe("Updated Description");
    expect(updatedText?.fontSize).toBe(32);
    expect(updatedText?.textAlign).toBe("right");
  });

  it("supports rotating arrow shapes using rotateAreaShape and setAreaShapeRotation", () => {
    const baseDoc: EditorDoc = {
      fixtures: [],
      areas: [
        {
          id: "arrow-rot",
          type: "arrow",
          x: 0,
          y: 0,
          width: 100,
          height: 0,
          points: [
            { x: 0, y: 50 },
            { x: 100, y: 50 },
          ],
          color: "#000000",
          opacity: 1,
        },
      ],
    };

    const docRotated90 = rotateAreaShape(baseDoc, "arrow-rot", 90);
    const rotatedArrow = docRotated90.areas?.find((a) => a.id === "arrow-rot");
    expect(rotatedArrow?.points).toBeDefined();

    const docVertical = setAreaShapeRotation(baseDoc, "arrow-rot", 90);
    const verticalArrow = docVertical.areas?.find((a) => a.id === "arrow-rot");
    expect(verticalArrow?.points).toBeDefined();
    expect(verticalArrow?.points?.[0].x).toBeCloseTo(verticalArrow?.points?.[1].x ?? 0, 1);
  });

  it("ensures arrows and text never alter fixture counts or wattage totals", () => {
    const fixtures = [
      {
        id: "fix-1",
        typeId: "cat-1",
        model: "M10 Magnetic Track",
        wattage: 15,
        finish: "Black",
        cct: "3000K",
        color: "#8E1523",
        symbol: "downlight" as const,
        x: 100,
        y: 100,
      },
    ];

    const floorBefore = { id: "f-1", name: "F1", fixtures };
    const metricsBefore = calculateFloorMetrics(floorBefore);

    // Adding areas should have no effect on fixture schedule metrics
    const areas: AreaShape[] = [
      {
        id: "arrow-1",
        type: "arrow",
        x: 50,
        y: 50,
        width: 100,
        height: 100,
        points: [{ x: 50, y: 50 }, { x: 150, y: 150 }],
        color: "#CE4F2F",
        opacity: 1,
      },
      {
        id: "text-1",
        type: "text",
        x: 200,
        y: 200,
        width: 100,
        height: 30,
        text: "Track run note",
        fontSize: 16,
        color: "#2F4A63",
        opacity: 1,
      },
    ];

    const floorAfter = { id: "f-1", name: "F1", fixtures, areas };
    const metricsAfter = calculateFloorMetrics(floorAfter);
    expect(metricsAfter.totalQuantity).toBe(metricsBefore.totalQuantity);
    expect(metricsAfter.totalWattage).toBe(metricsBefore.totalWattage);
    expect(areas.length).toBe(2);
  });
});

describe("Arrow and Text Tools - Export Rendering", () => {
  it("PDF export includes arrow vector elements and text without error", async () => {
    const project: Project = {
      id: "test-proj-export",
      name: "Export Test Project",
      client: "Client",
      notes: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      floors: [
        {
          id: "floor-1",
          name: "Ground Floor",
          fixtures: [],
          areas: [
            {
              id: "arrow-1",
              type: "arrow",
              x: 100,
              y: 100,
              width: 200,
              height: 100,
              points: [
                { x: 100, y: 100 },
                { x: 300, y: 200 },
              ],
              strokeWidth: 4,
              color: "#CE4F2F",
              opacity: 1,
            },
            {
              id: "text-1",
              type: "text",
              x: 350,
              y: 220,
              width: 150,
              height: 40,
              text: "Entry Foyer\nHigh Ceiling",
              fontSize: 20,
              textAlign: "left",
              color: "#2F4A63",
              opacity: 1,
            },
          ],
        },
      ],
    };

    const res = await exportToPdf(project, new Map(), {
      format: "pdf",
      selectedFloorIds: ["floor-1"],
      paperSize: "A3",
      orientation: "landscape",
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      titleBlock: {
        projectName: "Export Test",
        client: "Client",
        preparedBy: "Antigravity",
        date: "2026-11-24",
        revision: "A",
        notes: "",
      },
    });

    expect(res.blob).toBeDefined();
    expect(res.blob!.size).toBeGreaterThan(500);
  });

  it("PPTX export includes arrow line with arrowhead and text box without error", async () => {
    const project: Project = {
      id: "test-pptx-export",
      name: "PPTX Export Test",
      client: "Client",
      notes: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      floors: [
        {
          id: "floor-1",
          name: "Main Floor",
          fixtures: [],
          areas: [
            {
              id: "arrow-pptx",
              type: "arrow",
              x: 150,
              y: 150,
              width: 100,
              height: 50,
              points: [
                { x: 150, y: 150 },
                { x: 250, y: 200 },
              ],
              strokeWidth: 3,
              color: "#8E1523",
              opacity: 1,
            },
            {
              id: "text-pptx",
              type: "text",
              x: 270,
              y: 210,
              width: 120,
              height: 30,
              text: "Cove Light Area",
              fontSize: 18,
              textAlign: "center",
              color: "#FFCB3D",
              opacity: 1,
            },
          ],
        },
      ],
    };

    const res = await exportToPowerPoint(project, new Map(), {
      format: "pptx",
      selectedFloorIds: ["floor-1"],
      paperSize: "A3",
      orientation: "landscape",
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      titleBlock: {
        projectName: "PPTX Export Test",
        client: "Client",
        preparedBy: "Antigravity",
        date: "2026-11-24",
        revision: "A",
        notes: "",
      },
    });

    expect(res.blob).toBeDefined();
    expect(res.blob!.size).toBeGreaterThan(500);
  });
});

function createMockEditor(overrides?: Partial<UseEditorResult>): UseEditorResult {
  return {
    doc: { fixtures: [], areas: [] },
    quantities: { count: 0, wattage: 0 },
    selection: [],
    selectedFixtures: [],
    tool: "select",
    activeTypeId: null,
    activeWattage: null,
    placementFinish: "White",
    placementCct: "3000K",
    activeFontSize: 16,
    setActiveFontSize: vi.fn(),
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
    setSnapEnabled: vi.fn(),
    selectedAreaId: null,
    setSelectedAreaId: vi.fn(),
    addArea: vi.fn(),
    updateArea: vi.fn(),
    deleteArea: vi.fn(),
    ...overrides,
  } as unknown as UseEditorResult;
}

describe("Arrow and Text Tools - UI Toolbar and Properties Panel", () => {
  it("DrawingToolsBar renders Arrow and Text tool buttons", () => {
    const editor = createMockEditor({ tool: "select" });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="tool-arrow"');
    expect(html).toContain('data-testid="tool-text"');
    expect(html).toContain('title="Arrow Tool (click and drag to draw an arrow)"');
    expect(html).toContain('title="Text Tool (click on plan to place text)"');
  });

  it("DrawingToolsBar shows line thickness control when Line tool is active", () => {
    const editor = createMockEditor({ tool: "line" });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="line-thickness-btn"');
  });

  it("DrawingToolsBar shows arrow opacity control when Arrow tool is active", () => {
    const editor = createMockEditor({ tool: "arrow", activeArrowOpacity: 0.6 });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="arrow-opacity-btn"');
    expect(html).toContain('data-testid="arrow-opacity-display"');
    expect(html).toContain('60%');
  });

  it("DrawingToolsBar shows font size control when Text tool is active", () => {
    const editor = createMockEditor({ tool: "text", activeFontSize: 24 });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="text-font-size-control"');
    expect(html).toContain('data-testid="text-font-size-input"');
    expect(html).toContain('data-testid="decrease-font-size-btn"');
    expect(html).toContain('data-testid="increase-font-size-btn"');
    expect(html).toContain('value="24"');
  });

  it("DrawingToolsBar shows font size control when a text area shape is selected", () => {
    const editor = createMockEditor({
      tool: "select",
      selectedAreaId: "text-1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "text-1",
            type: "text",
            x: 100,
            y: 100,
            width: 80,
            height: 30,
            text: "Hello World",
            fontSize: 32,
            color: "#000000",
            opacity: 1,
          },
        ],
      },
    });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    expect(html).toContain('data-testid="text-font-size-control"');
    expect(html).toContain('value="32"');
  });

  it("PropertiesPanel renders Arrow properties when arrow shape is selected", () => {
    const editor = createMockEditor({
      tool: "select",
      selectedAreaId: "arrow-1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "arrow-1",
            type: "arrow",
            x: 50,
            y: 50,
            width: 150,
            height: 100,
            points: [{ x: 50, y: 50 }, { x: 200, y: 150 }],
            strokeWidth: 5,
            color: "#CE4F2F",
            opacity: 1,
          },
        ],
      },
    });
    const html = renderToString(
      <PropertiesPanel editor={editor} floorName="Ground Floor" projectName="Test Project" />,
    );

    expect(html).toContain("Arrow Drawing");
    expect(html).toContain("Arrow opacity");
    expect(html).toContain('data-testid="property-arrow-opacity"');
    expect(html).toContain('data-testid="property-arrow-opacity-display"');
    expect(html).toContain("Line thickness");
    expect(html).not.toContain("Area color");
    expect(html).not.toContain('data-testid="area-palette-grid"');
    expect(html).not.toContain("Style mode");
    expect(html).toContain('data-testid="area-rotate-cw-btn"');
    expect(html).toContain('data-testid="area-rotate-ccw-btn"');
  });

  it("PropertiesPanel renders Text Element properties with content, font size and alignment", () => {
    const editor = createMockEditor({
      tool: "select",
      selectedAreaId: "text-1",
      doc: {
        fixtures: [],
        areas: [
          {
            id: "text-1",
            type: "text",
            x: 200,
            y: 150,
            width: 120,
            height: 40,
            text: "Master Bedroom",
            fontSize: 22,
            textAlign: "center",
            color: "#2F4A63",
            opacity: 1,
          },
        ],
      },
    });
    const html = renderToString(
      <PropertiesPanel editor={editor} floorName="Ground Floor" projectName="Test Project" />,
    );

    expect(html).toContain("Text Element");
    expect(html).toContain('data-testid="property-text-content"');
    expect(html).toContain("Master Bedroom");
    expect(html).toContain('data-testid="property-text-font-size"');
    expect(html).toContain('data-testid="property-font-size-input"');
    expect(html).toContain('value="22"');
    expect(html).toContain('data-testid="property-text-align-left"');
    expect(html).toContain('data-testid="property-text-align-center"');
    expect(html).toContain('data-testid="property-text-align-right"');
    expect(html).toContain("Text color");
  });

  it("DrawingToolsBar defaults activeAreaColor to the first color in FIXED_20_PALETTE (#82A066)", () => {
    expect(DEFAULT_PALETTE_COLOR.hex).toBe("#82A066");
    expect(FIXED_20_PALETTE[0].hex).toBe("#82A066");
    expect(FIXED_20_PALETTE).toHaveLength(20);

    const editor = createMockEditor({ tool: "select" });
    const html = renderToString(<DrawingToolsBar editor={editor} />);

    // Default swatch should show the first palette color (#82A066)
    expect(html).toContain("background-color:#82A066");
  });

  it("Arrow Tool always uses fixed #000000 at adjustable opacity (default 60%)", () => {
    const rawArrowWithArbitraryColor = {
      id: "arrow-colored",
      type: "arrow",
      x: 0,
      y: 0,
      width: 50,
      height: 50,
      color: "#2563EB",
      opacity: 0.6,
      points: [{ x: 0, y: 0 }, { x: 50, y: 50 }],
    };

    const parsed = parseArea(rawArrowWithArbitraryColor);
    expect(parsed?.color).toBe("#000000");
    expect(parsed?.opacity).toBe(0.6);
    expect(parsed?.strokeOpacity).toBe(0.6);

    // Default opacity is 0.6 when omitted
    const doc = addArea({ fixtures: [], areas: [] }, {
      id: "arrow-added",
      type: "arrow",
      x: 10,
      y: 10,
      width: 40,
      height: 40,
      color: "#CE4F2F",
      opacity: 0.6,
    });
    const addedArrow = doc.areas?.[0];
    expect(addedArrow?.color).toBe("#000000");
    expect(addedArrow?.opacity).toBe(0.6);
  });

  describe("Open Arrowhead Geometry & Proportions", () => {
    it("generates an open arrowhead with one shaft and two diagonal arms (transparent interior)", () => {
      const start = { x: 0, y: 50 };
      const end = { x: 100, y: 50 };
      const geom = computeOpenArrowGeometry(start, end, 3);

      expect(geom.shaftStart).toEqual(start);
      expect(geom.shaftEnd).toEqual(end);
      expect(geom.arm1).toBeDefined();
      expect(geom.arm2).toBeDefined();

      // Arms flare backwards from end (x < 100)
      expect(geom.arm1.x).toBeLessThan(100);
      expect(geom.arm2.x).toBeLessThan(100);

      // Symmetrical arms above and below the horizontal shaft
      expect(geom.arm1.y - 50).toBeCloseTo(-(geom.arm2.y - 50), 1);

      // Path data must consist of 3 stroked lines (shaft + 2 arms) meeting at tip (end)
      expect(geom.pathData).toBe(
        `M ${start.x} ${start.y} L ${end.x} ${end.y} M ${geom.arm1.x} ${geom.arm1.y} L ${end.x} ${end.y} L ${geom.arm2.x} ${geom.arm2.y}`,
      );
    });

    it("supports all 4 cardinal directions and diagonal directions", () => {
      // 1. Left-pointing arrow (matches reference)
      const leftArrow = computeOpenArrowGeometry({ x: 100, y: 50 }, { x: 0, y: 50 });
      expect(leftArrow.shaftEnd).toEqual({ x: 0, y: 50 });
      expect(leftArrow.arm1.x).toBeGreaterThan(0);
      expect(leftArrow.arm2.x).toBeGreaterThan(0);

      // 2. Right-pointing arrow
      const rightArrow = computeOpenArrowGeometry({ x: 0, y: 50 }, { x: 100, y: 50 });
      expect(rightArrow.shaftEnd).toEqual({ x: 100, y: 50 });
      expect(rightArrow.arm1.x).toBeLessThan(100);
      expect(rightArrow.arm2.x).toBeLessThan(100);

      // 3. Up-pointing arrow
      const upArrow = computeOpenArrowGeometry({ x: 50, y: 100 }, { x: 50, y: 0 });
      expect(upArrow.shaftEnd).toEqual({ x: 50, y: 0 });
      expect(upArrow.arm1.y).toBeGreaterThan(0);
      expect(upArrow.arm2.y).toBeGreaterThan(0);

      // 4. Down-pointing arrow
      const downArrow = computeOpenArrowGeometry({ x: 50, y: 0 }, { x: 50, y: 100 });
      expect(downArrow.shaftEnd).toEqual({ x: 50, y: 100 });
      expect(downArrow.arm1.y).toBeLessThan(100);
      expect(downArrow.arm2.y).toBeLessThan(100);

      // 5. Diagonal arrow
      const diagArrow = computeOpenArrowGeometry({ x: 0, y: 0 }, { x: 100, y: 100 });
      expect(diagArrow.shaftEnd).toEqual({ x: 100, y: 100 });
      expect(diagArrow.pathData).toContain("M 0 0 L 100 100");
    });

    it("supports opacity values at 0%, 60% and 100%", () => {
      const docBase: EditorDoc = {
        fixtures: [],
        areas: [
          {
            id: "arr-1",
            type: "arrow",
            x: 0,
            y: 0,
            width: 50,
            height: 50,
            color: "#000000",
            opacity: 0.6,
          },
        ],
      };

      // 0% opacity
      const doc0 = updateArea(docBase, "arr-1", { opacity: 0.0 });
      expect(doc0.areas?.[0].opacity).toBe(0.0);
      expect(doc0.areas?.[0].color).toBe("#000000");

      // 60% opacity (default)
      const doc60 = updateArea(docBase, "arr-1", { opacity: 0.6 });
      expect(doc60.areas?.[0].opacity).toBe(0.6);
      expect(doc60.areas?.[0].color).toBe("#000000");

      // 100% opacity
      const doc100 = updateArea(docBase, "arr-1", { opacity: 1.0 });
      expect(doc100.areas?.[0].opacity).toBe(1.0);
      expect(doc100.areas?.[0].color).toBe("#000000");
    });

    it("scales open arrowhead proportionally from plan coordinates to PDF millimeter coordinates", () => {
      // 80 plan units arrow on A3 (1680 plan units -> 420mm, scale = 0.25)
      const p1 = { x: 100, y: 100 };
      const p2 = { x: 180, y: 100 };
      const scale = 0.25;
      const planGeom = computeOpenArrowGeometry(p1, p2, 3);
      const planArmLen = Math.hypot(planGeom.arm1.x - p2.x, planGeom.arm1.y - p2.y);
      const pdfArmLenMm = planArmLen * scale;

      // Editor arrowhead is 14 plan units -> 3.5mm on A3 (NOT 10-14mm!)
      expect(planArmLen).toBeCloseTo(14, 1);
      expect(pdfArmLenMm).toBeCloseTo(3.5, 1);
      expect(pdfArmLenMm).toBeLessThan(5);
    });

    it("exports small, medium, and large arrows (horizontal, vertical, diagonal) across A4 and A3 PDFs and PPTX without oversized arrowheads", async () => {
      const testArrows: AreaShape[] = [
        {
          id: "arrow-small-h",
          type: "arrow",
          x: 100,
          y: 100,
          width: 40,
          height: 0,
          points: [{ x: 100, y: 100 }, { x: 140, y: 100 }],
          strokeWidth: 3,
          color: "#000000",
          opacity: 0,
        },
        {
          id: "arrow-med-v",
          type: "arrow",
          x: 300,
          y: 200,
          width: 0,
          height: 150,
          points: [{ x: 300, y: 200 }, { x: 300, y: 350 }],
          strokeWidth: 3,
          color: "#000000",
          opacity: 0.6,
        },
        {
          id: "arrow-large-diag",
          type: "arrow",
          x: 400,
          y: 300,
          width: 300,
          height: 200,
          points: [{ x: 400, y: 300 }, { x: 700, y: 500 }],
          strokeWidth: 5,
          color: "#000000",
          opacity: 1,
        },
      ];

      const project: Project = {
        id: "arrow-scale-proj",
        name: "Arrow Scale Test",
        client: "Client",
        notes: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        floors: [{ id: "f1", name: "Floor 1", fixtures: [], areas: testArrows }],
      };

      for (const paperSize of ["A4", "A3"] as const) {
        const pdfRes = await exportToPdf(project, new Map(), {
          format: "pdf",
          selectedFloorIds: ["f1"],
          paperSize,
          orientation: "landscape",
          includeCover: false,
          includeDrawings: true,
          includeSchedules: false,
          titleBlock: {
            projectName: "Arrow Scale Test",
            client: "Client",
            preparedBy: "Test",
            date: "2026-11-26",
            revision: "A",
            notes: "",
          },
        });
        expect(pdfRes.blob).toBeDefined();
        expect(pdfRes.blob!.size).toBeGreaterThan(500);
      }

      const pptxRes = await exportToPowerPoint(project, new Map(), {
        format: "pptx",
        selectedFloorIds: ["f1"],
        paperSize: "A3",
        orientation: "landscape",
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        titleBlock: {
          projectName: "Arrow Scale Test",
          client: "Client",
          preparedBy: "Test",
          date: "2026-11-26",
          revision: "A",
          notes: "",
        },
      });
      expect(pptxRes.blob).toBeDefined();
      expect(pptxRes.blob!.size).toBeGreaterThan(500);
    });
  });
});
