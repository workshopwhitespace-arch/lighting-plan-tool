import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { FinalPageEditorDialog } from "./final-page-editor-dialog";
import type { Project } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { FinalPageContent } from "@/lib/export/final-page-types";

// Mock Supabase Auth
vi.mock("@/lib/supabase/auth-context", () => ({
  useAuth: () => ({
    user: null,
    isCloudConfigured: false,
  }),
}));

// Mock Dialog components so DialogContent renders inline during SSR/renderToString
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

describe("FinalPageEditorDialog - Fixture Legend in Preview", () => {
  const libraryMap = new Map<string, FixtureLibraryEntry>([
    [
      "lib-evan",
      {
        id: "lib-evan",
        model: "EVAN",
        series: "01 THEO SERIES",
        family: "Downlights",
        description: "Compact downlight",
        wattages: [7],
        symbol: "downlight",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      "lib-yohan",
      {
        id: "lib-yohan",
        model: "YOHAN",
        series: "01 THEO SERIES",
        family: "Downlights",
        description: "Recessed downlight",
        wattages: [7],
        symbol: "downlight",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      "lib-colt",
      {
        id: "lib-colt",
        model: "COLT",
        series: "02 MIKRO SERIES",
        family: "Spotlights",
        description: "Directional spotlight",
        wattages: [10],
        symbol: "spot",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    [
      "lib-orbix",
      {
        id: "lib-orbix",
        model: "ORBIX",
        series: "04 SIGNATURE SERIES",
        family: "Surface",
        description: "Round surface fixture",
        wattages: [20],
        symbol: "surface",
        isArchived: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
  ]);

  const testProject: Project = {
    id: "proj-editor-legend-test",
    name: "Luxury Residence",
    client: "Client A",
    notes: "",
    createdAt: new Date().toISOString(),
    floors: [
      {
        id: "fl-1",
        name: "Ground Floor",
        fixtures: [],
      },
    ],
  };

  const sampleContent: FinalPageContent = {
    title: "LIGHTING FIXTURE DETAIL",
    subtitle: "Luminaire Schedule & Specifications",
    entries: [
      // Entry 1: EVAN / YOHAN
      {
        id: "entry-1",
        srNumber: 1,
        title: "EVAN / YOHAN",
        wattage: "7W",
        color: "#E06D85",
        symbol: "downlight",
        quantity: 8,
        options: [
          {
            id: "opt-evan",
            name: "EVAN",
            wattage: "7W",
            libraryFixtureId: "lib-evan",
            color: "#E06D85",
            symbol: "downlight",
          },
          {
            id: "opt-yohan",
            name: "YOHAN",
            wattage: "7W",
            libraryFixtureId: "lib-yohan",
            color: "#E06D85",
            symbol: "downlight",
          },
        ],
      },
      // Entry 2: COLT
      {
        id: "entry-2",
        srNumber: 2,
        title: "COLT",
        wattage: "10W",
        color: "#528EC7",
        symbol: "spot",
        quantity: 4,
        options: [
          {
            id: "opt-colt",
            name: "COLT",
            wattage: "10W",
            libraryFixtureId: "lib-colt",
            color: "#528EC7",
            symbol: "spot",
          },
        ],
      },
      // Entry 3: ORBIX
      {
        id: "entry-3",
        srNumber: 3,
        title: "ORBIX",
        wattage: "20W",
        color: "#E0A458",
        symbol: "surface",
        quantity: 2,
        options: [
          {
            id: "opt-orbix",
            name: "ORBIX",
            wattage: "20W",
            libraryFixtureId: "lib-orbix",
            color: "#E0A458",
            symbol: "surface",
          },
        ],
      },
    ],
  };

  it("1. Renders the Fixture Legend card inside the Final Page Editor preview", () => {
    const html = renderToString(
      <FinalPageEditorDialog
        open={true}
        onOpenChange={() => {}}
        project={testProject}
        libraryMap={libraryMap}
        initialContent={sampleContent}
        onApplyChanges={() => {}}
      />,
    );

    // FIXTURE LEGEND title exists inside preview
    expect(html).toContain("FIXTURE LEGEND");

    // Combined row for EVAN / YOHAN appears in the legend
    expect(html).toContain("7W EVAN / 7W YOHAN");

    // Separate rows for COLT and ORBIX
    expect(html).toContain("10W COLT");
    expect(html).toContain("20W ORBIX");
  });

  it("2. Does not duplicate indicators for EVAN / YOHAN in the preview table", () => {
    const html = renderToString(
      <FinalPageEditorDialog
        open={true}
        onOpenChange={() => {}}
        project={testProject}
        libraryMap={libraryMap}
        initialContent={sampleContent}
        onApplyChanges={() => {}}
      />,
    );

    // Verify data-testid="editor-fixture-legend" card exists
    expect(html).toContain('data-testid="editor-fixture-legend"');

    // In the table, each row has only ONE indicator box (w-10 h-5) in Column 2
    // With 3 entries, there should be exactly 3 of these table indicator boxes
    const tableIndicators = (html.match(/w-10 h-5 rounded-none/g) || []).length;
    expect(tableIndicators).toBe(3);
  });
});
