import { describe, expect, it, vi, beforeEach } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  ExportCenterDialog,
  togglePlanSelection,
  formatPlanSelectionCount,
} from "./export-center-dialog";
import type { Project, Floor } from "@/lib/projects";

// Mock Supabase Auth
vi.mock("@/lib/supabase/auth-context", () => ({
  useAuth: () => ({
    user: null,
    isCloudConfigured: false,
  }),
}));

// Mock projects hook
vi.mock("@/hooks/use-projects", () => ({
  updateProject: vi.fn(),
}));

// Mock fixture library
vi.mock("@/hooks/use-fixture-library", () => ({
  useFixtureLibrary: () => ({
    fixtures: [
      {
        id: "fx-dl7",
        model: "DL-7W",
        wattages: [7],
        defaultWattage: 7,
        symbol: "downlight",
        defaultFinish: "White",
        defaultCct: "3000K",
      },
    ],
  }),
}));

// Mock Dialog components so DialogContent renders inline during SSR/renderToString
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => <div data-slot="dialog">{children}</div>,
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

describe("ExportCenterDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const floor1: Floor = {
    id: "fl-1",
    name: "First Floor",
    fixtures: [],
  };

  const floor2: Floor = {
    id: "fl-2",
    name: "Second Floor",
    fixtures: [],
  };

  const testProject: Project = {
    id: "proj-123",
    name: "Commercial Complex",
    client: "Summit Corp",
    notes: "",
    createdAt: new Date().toISOString(),
    floors: [floor1, floor2],
  };

  it("renders Schedule & Drawing Scope with All Plans default, checkboxes, Select All, Deselect All, and plan count", () => {
    const html = renderToString(
      <ExportCenterDialog project={testProject} defaultOpen={true} />,
    );

    // Verify Output Format order (PDF first on left, PPTX second on right)
    expect(html).toContain("Output Format");
    const outputFormatSection = html.slice(html.indexOf("Output Format"));
    const pdfIndex = outputFormatSection.indexOf("PDF Document (.pdf)");
    const pptxIndex = outputFormatSection.indexOf("PowerPoint (.pptx)");
    expect(pdfIndex).toBeGreaterThan(-1);
    expect(pptxIndex).toBeGreaterThan(-1);
    expect(pdfIndex).toBeLessThan(pptxIndex);

    // Verify PDF is default selected format
    expect(html).toMatch(/Export.*PDF/);

    // Verify Schedule & Drawing Scope defaults to All Plans with checkboxes, Select All, Deselect All, and count
    expect(html).toContain("Schedule &amp; Drawing Scope");
    expect(html).toContain("All Plans");
    expect(html).toContain("2 of 2 plans selected");
    expect(html).toContain("Select All");
    expect(html).toContain("Deselect All");
    expect(html).toContain('aria-label="First Floor"');
    expect(html).toContain('aria-label="Second Floor"');

    // Verify Sheet & Slide Inclusion section is removed
    expect(html).not.toContain("Sheet &amp; Slide Inclusion");
    expect(html).not.toContain("Project Cover Sheet");
    expect(html).not.toContain("Lighting Plan Drawings");
    expect(html).not.toContain("Luminaire Schedules of Record");

    // Verify Schedule Column Options are removed
    expect(html).not.toContain("Schedule Column Options");
    expect(html).not.toContain("Include Body Finish");
    expect(html).not.toContain("Include CCT");

    // Verify PDF Quality & Compression Tier options are rendered
    expect(html).toContain("PDF Quality &amp; File Size");
    expect(html).toContain("Small File");
    expect(html).toContain("Balanced");
    expect(html).toContain("Recommended");
    expect(html).toContain("High Quality");

    // Verify Title Block metadata section: Client Name and Revision are removed, Prepared By is preserved
    expect(html).not.toContain("Client Name");
    expect(html).not.toContain("Revision");
    expect(html).toContain("Prepared By");
    expect(html).toContain("Title Block &amp; Presentation Metadata");

    // Verify Final Page customization section and action button are rendered
    expect(html).toContain("Final Page: Luminaire Schedule &amp; Specs");
    expect(html).toContain("Customize Final Page");
  });

  it("defaults to All Plans even when defaultFloorId is provided and shows all checkboxes checked for 10 plans", () => {
    const tenFloors: Floor[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `fl-${idx + 1}`,
      name: `Plan ${idx + 1}`,
      fixtures: [],
    }));
    const tenPlanProject: Project = {
      ...testProject,
      floors: tenFloors,
    };

    const html = renderToString(
      <ExportCenterDialog
        project={tenPlanProject}
        defaultFloorId="fl-4"
        defaultOpen={true}
      />,
    );

    expect(html).toContain("All Plans");
    expect(html).toContain("10 of 10 plans selected");
    for (let i = 1; i <= 10; i++) {
      expect(html).toContain(`aria-label="Plan ${i}"`);
    }

    // Verify pure selection helpers support picking 8 of 10 plans, Select All, and Deselect All
    const allIds = tenFloors.map((f) => f.id);
    let selected = togglePlanSelection(allIds, allIds, "fl-3", false);
    selected = togglePlanSelection(selected, allIds, "fl-7", false);
    expect(selected).toHaveLength(8);
    expect(selected).not.toContain("fl-3");
    expect(selected).not.toContain("fl-7");
    expect(formatPlanSelectionCount(selected.length, tenFloors.length)).toBe("8 of 10 plans selected");

    // Re-check one plan -> 9 of 10
    selected = togglePlanSelection(selected, allIds, "fl-3", true);
    expect(selected).toHaveLength(9);
    expect(formatPlanSelectionCount(selected.length, tenFloors.length)).toBe("9 of 10 plans selected");
  });

  it("renders with balanced layout and equal height grid card classes", () => {
    const html = renderToString(
      <ExportCenterDialog project={testProject} defaultOpen={true} />,
    );

    // Verify format cards use items-stretch and balanced layout
    expect(html).toContain("grid-cols-1 sm:grid-cols-2 gap-3 items-stretch");
    // Verify PDF quality cards use 3-column equal stretch
    expect(html).toContain("grid-cols-1 sm:grid-cols-3 gap-2.5 items-stretch");
    // Verify title block uses clean grid layout
    expect(html).toContain("grid-cols-1 gap-3");
    // Verify dialog width uses responsive max width (mobile 96vw, tablet 94vw, desktop 1080px)
    expect(html).toContain("w-[96vw]");
    expect(html).toContain("sm:w-[94vw]");
    expect(html).toContain("lg:max-w-[1080px]");
    expect(html).toContain("max-h-[90vh]");
    expect(html).toContain("overflow-x-hidden");
  });

  it("preselects Small File as the default PDF quality whenever the dialog opens", () => {
    const html = renderToString(
      <ExportCenterDialog project={testProject} defaultOpen={true} />,
    );

    // Find the Small File button block
    const smallFileIndex = html.indexOf("Small File");
    expect(smallFileIndex).toBeGreaterThan(-1);

    // Verify Small File card has the active selection styling (border-amber-500 ring-amber-500)
    // and Balanced card is unselected (border-border/80)
    const qualitySection = html.slice(html.indexOf("PDF Quality &amp; File Size"));
    expect(qualitySection).toMatch(/border-amber-500[\s\S]*?Small File/);
    expect(qualitySection).toMatch(/border-border\/80[\s\S]*?Balanced/);
  });

  it("supports controlled open mode without rendering a fallback trigger button", () => {
    const html = renderToString(
      <ExportCenterDialog
        project={testProject}
        open={true}
        onOpenChange={vi.fn()}
      />,
    );

    expect(html).not.toContain("Export Plan &amp; Schedule");
    expect(html).toContain("Export Lighting Plans &amp; Schedules");
    expect(html).toContain("All Plans");
    expect(html).toContain("2 of 2 plans selected");
  });
});
