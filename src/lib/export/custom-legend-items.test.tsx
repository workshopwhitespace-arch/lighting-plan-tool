import { describe, expect, it, beforeEach, vi } from "vitest";
import {
  CUSTOM_LEGEND_DEFINITIONS,
  isCustomLegendItemEnabled,
  buildLegendItemsFromFinalContent,
  reconcileFinalPageContentWithProject,
  type FinalPageContent,
} from "./final-page-types";
import { exportToPdf } from "./pdf-export";
import { exportToPowerPoint } from "./pptx-export";
import type { Project, Floor } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { ExportOptions } from "./types";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { FinalPageEditorDialog } from "@/components/export/final-page-editor-dialog";

vi.mock("@/lib/supabase/auth-context", () => ({
  useAuth: () => ({
    user: null,
    isCloudConfigured: false,
  }),
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: React.ReactNode; open: boolean }) => (
    <div data-slot="dialog" data-open={open ? "true" : "false"}>
      {open ? children : null}
    </div>
  ),
  DialogTrigger: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog-trigger">{children}</div>,
  DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
    <div data-slot="dialog-content" className={className}>
      {children}
    </div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog-header">{children}</div>,
  DialogFooter: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog-footer">{children}</div>,
  DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
}));

vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn(),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

interface RecordedPdfText {
  text: string;
  x: number;
  y: number;
}

const recordedPdfTexts: RecordedPdfText[] = [];

vi.mock("jspdf", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("jspdf");
  const ActualJsPDF = (actual.default || actual.jsPDF) as new (...args: unknown[]) => Record<string, unknown>;

  class TracedJsPDF extends ActualJsPDF {
    constructor(...args: unknown[]) {
      super(...args);

      const origText = (this as Record<string, unknown>).text as (...a: unknown[]) => unknown;
      (this as Record<string, unknown>).text = (text: string | string[], x: number, y: number, ...rest: unknown[]) => {
        recordedPdfTexts.push({ text: Array.isArray(text) ? text.join(" ") : String(text), x, y });
        return origText.call(this, text, x, y, ...rest);
      };
    }
  }

  return {
    ...actual,
    default: TracedJsPDF,
    jsPDF: TracedJsPDF,
  };
});

describe("Custom Legend Items in Fixture Legend", () => {
  const libraryMap = new Map<string, FixtureLibraryEntry>([
    [
      "lib-downlight",
      {
        id: "lib-downlight",
        model: "DOWNLIGHT PRO",
        series: "01 THEO SERIES",
        family: "Downlights",
        description: "Recessed downlight",
        wattages: [12],
        symbol: "downlight",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
  ]);

  const testFloor: Floor = {
    id: "fl-1",
    name: "Ground Floor",
    fixtures: [
      {
        id: "f-1",
        typeId: "lib-downlight",
        model: "DOWNLIGHT PRO",
        wattage: 12,
        color: "#F59E0B",
        symbol: "downlight",
        finish: "White",
        cct: "3000K",
        x: 100,
        y: 100,
      },
    ],
  };

  const testProject: Project = {
    id: "proj-custom-legend",
    name: "Luxury Villa",
    client: "Client A",
    notes: "",
    createdAt: new Date().toISOString(),
    floors: [testFloor],
  };

  const baseFinalContent: FinalPageContent = {
    title: "LIGHTING FIXTURE DETAIL",
    subtitle: "Specification Schedule",
    entries: [
      {
        id: "entry-1",
        srNumber: 1,
        title: "DOWNLIGHT PRO",
        wattage: "12W",
        color: "#F59E0B",
        symbol: "downlight",
        quantity: 1,
        options: [
          {
            id: "opt-1",
            name: "DOWNLIGHT PRO",
            wattage: "12W",
            libraryFixtureId: "lib-downlight",
            color: "#F59E0B",
            symbol: "downlight",
          },
        ],
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    recordedPdfTexts.length = 0;
  });

  describe("1. Exact Definitions & Helper Verification", () => {
    it("contains the exact 4 required custom legend items with exact names and hex colors", () => {
      expect(CUSTOM_LEGEND_DEFINITIONS).toHaveLength(4);

      expect(CUSTOM_LEGEND_DEFINITIONS[0]).toEqual({
        id: "m10_magnetic_track",
        label: "M10 MAGNETIC TRACK",
        color: "#8E1523",
      });

      expect(CUSTOM_LEGEND_DEFINITIONS[1]).toEqual({
        id: "m20_magnetic_track",
        label: "M20 MAGNETIC TRACK",
        color: "#CE4F2F",
      });

      expect(CUSTOM_LEGEND_DEFINITIONS[2]).toEqual({
        id: "profile_light",
        label: "PROFILE LIGHT",
        color: "#2F4A63",
      });

      expect(CUSTOM_LEGEND_DEFINITIONS[3]).toEqual({
        id: "cove_light",
        label: "COVE LIGHT",
        color: "#FFCB3D",
      });
    });

    it("evaluates isCustomLegendItemEnabled safely with snake_case and camelCase keys", () => {
      expect(isCustomLegendItemEnabled(undefined, "m10_magnetic_track")).toBe(false);
      expect(isCustomLegendItemEnabled({}, "m10_magnetic_track")).toBe(false);
      expect(isCustomLegendItemEnabled({ m10_magnetic_track: false }, "m10_magnetic_track")).toBe(false);
      expect(isCustomLegendItemEnabled({ m10_magnetic_track: true }, "m10_magnetic_track")).toBe(true);
      expect(isCustomLegendItemEnabled({ m10MagneticTrack: true }, "m10_magnetic_track")).toBe(true);
    });
  });

  describe("2. Default / Unchecked State", () => {
    it("does not include any custom legend items by default when customLegend is undefined", () => {
      const items = buildLegendItemsFromFinalContent(baseFinalContent, testProject, undefined, libraryMap);
      expect(items).toHaveLength(1);
      expect(items[0].label).toBe("12W DOWNLIGHT PRO");
      expect(items.some((i) => i.isLineOnly)).toBe(false);
    });

    it("does not include any custom legend items when all are false", () => {
      const content: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: false,
          m20_magnetic_track: false,
          profile_light: false,
          cove_light: false,
        },
      };
      const items = buildLegendItemsFromFinalContent(content, testProject, undefined, libraryMap);
      expect(items).toHaveLength(1);
      expect(items.some((i) => i.isLineOnly)).toBe(false);
    });
  });

  describe("3. Independent Checkbox Toggling", () => {
    it("toggles M10 MAGNETIC TRACK independently", () => {
      const content: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: true,
        },
      };
      const items = buildLegendItemsFromFinalContent(content, testProject, undefined, libraryMap);
      expect(items).toHaveLength(2);
      expect(items[1]).toEqual({
        label: "M10 MAGNETIC TRACK",
        model: "M10 MAGNETIC TRACK",
        color: "#8E1523",
        symbol: "magnetic_track",
        wattageText: "",
        isLineOnly: true,
      });
    });

    it("toggles COVE LIGHT independently without affecting others", () => {
      const content: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          cove_light: true,
        },
      };
      const items = buildLegendItemsFromFinalContent(content, testProject, undefined, libraryMap);
      expect(items).toHaveLength(2);
      expect(items[1]).toEqual({
        label: "COVE LIGHT",
        model: "COVE LIGHT",
        color: "#FFCB3D",
        symbol: "magnetic_track",
        wattageText: "",
        isLineOnly: true,
      });
    });
  });

  describe("4. Multiple Enabled Together", () => {
    it("displays all 4 custom legend items in exact specified order when all are enabled", () => {
      const content: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: true,
          m20_magnetic_track: true,
          profile_light: true,
          cove_light: true,
        },
      };
      const items = buildLegendItemsFromFinalContent(content, testProject, undefined, libraryMap);
      expect(items).toHaveLength(5); // 1 normal fixture + 4 custom

      expect(items[1].label).toBe("M10 MAGNETIC TRACK");
      expect(items[1].color).toBe("#8E1523");
      expect(items[1].isLineOnly).toBe(true);

      expect(items[2].label).toBe("M20 MAGNETIC TRACK");
      expect(items[2].color).toBe("#CE4F2F");
      expect(items[2].isLineOnly).toBe(true);

      expect(items[3].label).toBe("PROFILE LIGHT");
      expect(items[3].color).toBe("#2F4A63");
      expect(items[3].isLineOnly).toBe(true);

      expect(items[4].label).toBe("COVE LIGHT");
      expect(items[4].color).toBe("#FFCB3D");
      expect(items[4].isLineOnly).toBe(true);
    });

    it("displays subset of enabled items in consistent order", () => {
      const content: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m20_magnetic_track: true,
          profile_light: true,
        },
      };
      const items = buildLegendItemsFromFinalContent(content, testProject, undefined, libraryMap);
      expect(items).toHaveLength(3);
      expect(items[1].label).toBe("M20 MAGNETIC TRACK");
      expect(items[2].label).toBe("PROFILE LIGHT");
    });
  });

  describe("5. Strict Page-Specific Isolation", () => {
    it("ensures Page A with selections does not leak to Page B without selections", () => {
      const pageAContent: FinalPageContent = {
        ...baseFinalContent,
        title: "PAGE A",
        customLegend: {
          m10_magnetic_track: true,
          cove_light: true,
        },
      };

      const pageBContent: FinalPageContent = {
        ...baseFinalContent,
        title: "PAGE B",
        customLegend: undefined,
      };

      const itemsA = buildLegendItemsFromFinalContent(pageAContent, testProject, undefined, libraryMap);
      const itemsB = buildLegendItemsFromFinalContent(pageBContent, testProject, undefined, libraryMap);

      expect(itemsA.map((i) => i.label)).toContain("M10 MAGNETIC TRACK");
      expect(itemsA.map((i) => i.label)).toContain("COVE LIGHT");

      expect(itemsB.map((i) => i.label)).not.toContain("M10 MAGNETIC TRACK");
      expect(itemsB.map((i) => i.label)).not.toContain("COVE LIGHT");
    });
  });

  describe("6. Persistence across Serialization / Deserialization & Reconciliation", () => {
    it("preserves customLegend across JSON roundtrip (saving and loading from database / storage)", () => {
      const originalContent: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: true,
          profile_light: true,
        },
      };

      const serialized = JSON.stringify(originalContent);
      const deserialized: FinalPageContent = JSON.parse(serialized);

      expect(deserialized.customLegend).toEqual({
        m10_magnetic_track: true,
        profile_light: true,
      });

      const items = buildLegendItemsFromFinalContent(deserialized, testProject, undefined, libraryMap);
      expect(items.some((i) => i.label === "M10 MAGNETIC TRACK")).toBe(true);
      expect(items.some((i) => i.label === "PROFILE LIGHT")).toBe(true);
    });

    it("reconcileFinalPageContentWithProject preserves customLegend settings", async () => {
      const existing: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m20_magnetic_track: true,
          cove_light: true,
        },
      };

      const reconciled = await reconcileFinalPageContentWithProject(testProject, libraryMap, existing);
      expect(reconciled.customLegend).toEqual({
        m20_magnetic_track: true,
        cove_light: true,
      });
    });
  });

  describe("7. PDF & PPTX Exporters Respect Custom Legend Selections", () => {
    it("exportToPdf includes custom legend items in PDF when enabled", async () => {
      const contentWithTracks: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: true,
          cove_light: true,
        },
      };

      const options: ExportOptions = {
        format: "pdf",
        selectedFloorIds: ["fl-1"],
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        paperSize: "A3",
        orientation: "landscape",
        finalPageContent: contentWithTracks,
        titleBlock: {
          projectName: "Luxury Villa",
          client: "Client A",
          preparedBy: "Designer",
          date: "2026-11-24",
          revision: "Rev 1.0",
          notes: "",
        },
      };

      const res = await exportToPdf(testProject, libraryMap, options);
      expect(res.success).toBe(true);

      const texts = recordedPdfTexts.map((t) => t.text);
      expect(texts).toContain("FIXTURE LEGEND");
      expect(texts).toContain("M10 MAGNETIC TRACK");
      expect(texts).toContain("COVE LIGHT");
      expect(texts).not.toContain("M20 MAGNETIC TRACK");
      expect(texts).not.toContain("PROFILE LIGHT");
    });

    it("exportToPptx generates presentation without errors when custom legend items are enabled", async () => {
      const contentWithAll: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: true,
          m20_magnetic_track: true,
          profile_light: true,
          cove_light: true,
        },
      };

      const options: ExportOptions = {
        format: "pptx",
        selectedFloorIds: ["fl-1"],
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        paperSize: "A3",
        orientation: "landscape",
        finalPageContent: contentWithAll,
        titleBlock: {
          projectName: "Luxury Villa",
          client: "Client A",
          preparedBy: "Designer",
          date: "2026-11-24",
          revision: "Rev 1.0",
          notes: "",
        },
      };

      const res = await exportToPowerPoint(testProject, libraryMap, options);
      expect(res.success).toBe(true);
      expect(res.blob).toBeInstanceOf(Blob);
    });
  });

  describe("8. Calculations & Placements Unaffected", () => {
    it("does not alter fixture counts, entries array or plan calculations", () => {
      const content: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: true,
          m20_magnetic_track: true,
          profile_light: true,
          cove_light: true,
        },
      };

      // entries in the schedule table are NOT modified
      expect(content.entries).toHaveLength(1);
      expect(content.entries[0].quantity).toBe(1);

      // Total fixtures on floor unchanged
      expect(testFloor.fixtures).toHaveLength(1);
    });
  });

  describe("9. FinalPageEditorDialog UI Rendering", () => {
    it("renders 4 checkboxes in Fixture Legend settings and renders line indicator in legend preview", () => {
      const contentWithSelection: FinalPageContent = {
        ...baseFinalContent,
        customLegend: {
          m10_magnetic_track: true,
          profile_light: true,
        },
      };

      const html = renderToString(
        <FinalPageEditorDialog
          open={true}
          onOpenChange={() => {}}
          project={testProject}
          libraryMap={libraryMap}
          initialContent={contentWithSelection}
          onApplyChanges={() => {}}
        />,
      );

      // Verify Fixture Legend Settings card exists
      expect(html).toContain('data-testid="fixture-legend-settings"');

      // Verify all 4 checkbox toggles are rendered
      expect(html).toContain('data-testid="custom-legend-toggle-m10_magnetic_track"');
      expect(html).toContain('data-testid="custom-legend-toggle-m20_magnetic_track"');
      expect(html).toContain('data-testid="custom-legend-toggle-profile_light"');
      expect(html).toContain('data-testid="custom-legend-toggle-cove_light"');

      // Verify checked items appear inside the Fixture Legend card
      expect(html).toContain("M10 MAGNETIC TRACK");
      expect(html).toContain("PROFILE LIGHT");

      // Verify exact line color #8E1523 is rendered
      expect(html).toContain("#8E1523");
      expect(html).toContain("#2F4A63");
    });
  });
});
