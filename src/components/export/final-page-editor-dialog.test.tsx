import { describe, expect, it, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  FinalPageEditorDialog,
  getAccessibleLibraryFixtures,
  getAvailableFixtureSeries,
  filterLibraryFixtures,
  isFixtureOptionInEntry,
} from "./final-page-editor-dialog";
import { DEFAULT_LIBRARY_FIXTURES } from "@/lib/fixtures/library";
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

  it("3. Shows wattage prefix (1W SPARK, 3W SPARK) and separates wattage variants with solid dots + row swatch", () => {
    const sparkLib: FixtureLibraryEntry = {
      id: "lib-spark",
      model: "SPARK",
      series: "02 MIKRO SERIES",
      family: "Spotlights",
      description: "Spark accent light",
      wattages: [1, 3],
      symbol: "spot",
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const optionalLib: FixtureLibraryEntry = {
      id: "lib-profile-opt",
      model: "PROFILE OPT",
      series: "07 LUNAR STRIPS AND DRIVERS",
      family: "Linear",
      description: "Optional wattage profile",
      wattages: [12, 24],
      symbol: "magnetic_track",
      isArchived: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const extLibrary = new Map(libraryMap);
    extLibrary.set(sparkLib.id, sparkLib);
    extLibrary.set(optionalLib.id, optionalLib);

    const multiSparkProject: Project = {
      id: "proj-multi-spark",
      name: "Spark Residence",
      client: "Client B",
      notes: "",
      createdAt: new Date().toISOString(),
      floors: [
        {
          id: "fl-ground",
          name: "Ground Floor",
          fixtures: [
            {
              id: "fx-spark-1w",
              typeId: sparkLib.id,
              model: "SPARK",
              wattage: 1,
              finish: "Black",
              cct: "3000K",
              color: "#E06D85",
              symbol: "spot",
              x: 100,
              y: 100,
            },
            {
              id: "fx-spark-3w",
              typeId: sparkLib.id,
              model: "SPARK",
              wattage: 3,
              finish: "Black",
              cct: "3000K",
              color: "#528EC7",
              symbol: "spot",
              x: 200,
              y: 100,
            },
            {
              id: "fx-opt-nowatt",
              typeId: optionalLib.id,
              model: "PROFILE OPT",
              wattage: 0,
              finish: "Black",
              cct: "3000K",
              color: "#10B981",
              symbol: "magnetic_track",
              x: 300,
              y: 100,
            },
          ],
        },
      ],
    };

    // Simulate a stale draft missing option wattage on 1W SPARK, invalid "0W"/"undefinedW" on PROFILE OPT, and missing 3W SPARK
    const staleDraftContent: FinalPageContent = {
      title: "LIGHTING FIXTURE DETAIL",
      subtitle: "",
      entries: [
        {
          id: "entry-spark-1",
          srNumber: 1,
          title: "SPARK",
          wattage: "—",
          color: "#E06D85",
          symbol: "spot",
          quantity: 1,
          options: [
            {
              id: "opt-spark-1",
              name: "SPARK",
              wattage: "",
              libraryFixtureId: sparkLib.id,
              color: "#E06D85",
              symbol: "spot",
            },
          ],
        },
        {
          id: "entry-profile-opt",
          srNumber: 2,
          title: "PROFILE OPT",
          wattage: "0W",
          color: "#10B981",
          symbol: "magnetic_track",
          quantity: 1,
          options: [
            {
              id: "opt-profile-opt",
              name: "PROFILE OPT",
              wattage: "undefinedW",
              libraryFixtureId: optionalLib.id,
              color: "#10B981",
              symbol: "magnetic_track",
            },
          ],
        },
      ],
    };

    const html = renderToString(
      <FinalPageEditorDialog
        open={true}
        onOpenChange={() => {}}
        project={multiSparkProject}
        libraryMap={extLibrary}
        initialContent={staleDraftContent}
        onApplyChanges={() => {}}
      />,
    );

    const legendSectionIdx = html.indexOf('data-testid="editor-fixture-legend"');
    expect(legendSectionIdx).toBeGreaterThan(-1);
    const legendHtml = html.slice(legendSectionIdx);

    expect(legendHtml).toContain("1W SPARK");
    expect(legendHtml).toContain("3W SPARK");
    expect(legendHtml).toContain("PROFILE OPT");
    expect(legendHtml).not.toContain("0W");
    expect(legendHtml).not.toContain("undefinedW");
    expect(legendHtml).not.toContain("nullW");
    expect(legendHtml).not.toContain("—W");
    expect(legendHtml).not.toContain("12W PROFILE OPT");

    // Rectangular row background (w-7 h-4 rounded-none) and solid circular dot (w-2.5 h-2.5 rounded-full) preserved
    const swatchCount = (legendHtml.match(/w-7 h-4 rounded-none/g) || []).length;
    const dotCount = (legendHtml.match(/w-2\.5 h-2\.5 rounded-full/g) || []).length;
    expect(swatchCount).toBe(3);
    expect(dotCount).toBe(3);
  });

  it("4. Omits the Page Title and Subtitle card from the left sidebar while preserving saved preview title/subtitle", () => {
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

    expect(html).not.toContain(">Page Title<");
    expect(html).not.toContain(">Subtitle<");
    expect(html).not.toContain('placeholder="Project Name / Lighting Specification Schedule"');
    expect(html).toContain('data-testid="fixture-legend-settings"');
    expect(html).toContain("LIGHTING FIXTURE DETAIL");
    expect(html).toContain("Luminaire Schedule &amp; Specifications");
  });

  it("5. Excludes the 7 starter/incorrect fixtures and supports dynamic series + case-insensitive search filtering", () => {
    const mixedMap = new Map<string, FixtureLibraryEntry>();
    for (const starter of DEFAULT_LIBRARY_FIXTURES) {
      mixedMap.set(starter.id, starter);
    }
    mixedMap.set("real-cove", {
      id: "real-cove",
      series: "07 LUNAR STRIPS AND DRIVERS",
      family: "Linear",
      model: "COVE LIGHT",
      description: "Cove",
      wattages: [12],
      symbol: "batten",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    mixedMap.set("real-profile", {
      id: "real-profile",
      series: "07 LUNAR STRIPS AND DRIVERS",
      family: "Linear",
      model: "PROFILE LIGHT",
      description: "Profile",
      wattages: [18],
      symbol: "laser_blade",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    mixedMap.set("real-spark", {
      id: "real-spark",
      series: "01 THEO SERIES",
      family: "Downlight",
      model: "SPARK",
      description: "Spark",
      wattages: [7],
      symbol: "downlight",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    mixedMap.set("real-sofy", {
      id: "real-sofy",
      series: "01 THEO SERIES",
      family: "Downlight",
      model: "SOFY",
      description: "Sofy",
      wattages: [10],
      symbol: "downlight",
      isArchived: false,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    mixedMap.set("archived-x", {
      id: "archived-x",
      series: "06 CORE SERIES",
      family: "Other",
      model: "OLD MODEL",
      description: "Archived",
      wattages: [5],
      symbol: "cob",
      isArchived: true,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    const accessible = getAccessibleLibraryFixtures(mixedMap);
    const models = accessible.map((f) => f.model);
    expect(models).toEqual(["COVE LIGHT", "PROFILE LIGHT", "SPARK", "SOFY"]);
    for (const bad of ["DL-7W", "SP-12W", "LN-18W", "EM-3W", "FL-30W", "TR-24W", "TL-10W", "OLD MODEL"]) {
      expect(models).not.toContain(bad);
    }

    // Dynamic series list only includes series with accessible fixtures (omits 06 CORE SERIES since its only fixture is archived)
    const series = getAvailableFixtureSeries(accessible);
    expect(series).toEqual(["01 THEO SERIES", "07 LUNAR STRIPS AND DRIVERS"]);

    // Search by partial model & series (case-insensitive)
    expect(filterLibraryFixtures(accessible, "prof", "all").map((f) => f.model)).toEqual(["PROFILE LIGHT"]);
    expect(filterLibraryFixtures(accessible, "lunar", "all").map((f) => f.model)).toEqual([
      "COVE LIGHT",
      "PROFILE LIGHT",
    ]);

    // Series filter + search working together
    expect(
      filterLibraryFixtures(accessible, "so", "01 THEO SERIES").map((f) => f.model),
    ).toEqual(["SOFY"]);
    expect(
      filterLibraryFixtures(accessible, "so", "07 LUNAR STRIPS AND DRIVERS"),
    ).toHaveLength(0);

    // Duplicate option guard per entry
    expect(isFixtureOptionInEntry(sampleContent.entries[0], {
      id: "lib-evan",
      series: "01 THEO SERIES",
      family: "01 THEO SERIES",
      model: "EVAN",
      description: "",
      wattages: [7],
      symbol: "cob",
      isArchived: false,
      createdAt: "",
      updatedAt: "",
    })).toBe(true);
    expect(isFixtureOptionInEntry(sampleContent.entries[0], accessible[0])).toBe(false);
  });
});
