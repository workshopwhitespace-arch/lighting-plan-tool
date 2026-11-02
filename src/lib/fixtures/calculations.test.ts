import { describe, expect, it } from "vitest";
import {
  calculateVariantGroups,
  calculateModelWattageGroups,
  calculateFinishCctGroups,
  calculateFloorMetrics,
  calculateProjectMetrics,
  formatPower,
} from "@/lib/fixtures/calculations";
import type { FixtureInstance } from "@/lib/editor/types";
import type { Floor, Project } from "@/lib/projects";
import { parseProjects } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import {
  addFixture,
  createFixtureFromCatalog,
  deleteFixtures,
  duplicateFixtures,
  moveFixtures,
  updateFixture,
} from "@/lib/editor/fixture-ops";

const libraryMap = new Map<string, FixtureLibraryEntry>();
for (const entry of DEFAULT_LIBRARY_FIXTURES) {
  libraryMap.set(entry.id, entry);
}

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;
const ln18 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-batten-ln18")!;
const em3 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-emergency-em3")!;

describe("Automatic Fixture Calculations (Phase 3)", () => {
  it("calculates variant groups with correct quantity, automation subset, and total wattage", () => {
    const fixtures: FixtureInstance[] = [
      { ...createFixtureFromCatalog(dl7, { x: 10, y: 10 }, "1"), isAutomated: true },
      createFixtureFromCatalog(dl7, { x: 20, y: 10 }, "2"),
      createFixtureFromCatalog(sp12, { x: 30, y: 10 }, "3"),
    ];

    const groups = calculateVariantGroups(fixtures, libraryMap);
    expect(groups).toHaveLength(2);

    const dlGroup = groups.find((g) => g.variantId === dl7.id)!;
    expect(dlGroup.quantity).toBe(2);
    // Automation is now an instance-level toggle; only instance "1" opted in.
    expect(dlGroup.automationQuantity).toBe(1);
    // Formula: quantity * rated wattage = 2 * 7 = 14 W
    expect(dlGroup.totalWattage).toBe(14);

    const spGroup = groups.find((g) => g.variantId === sp12.id)!;
    expect(spGroup.quantity).toBe(1);
    expect(spGroup.automationQuantity).toBe(0);
    expect(spGroup.totalWattage).toBe(12);
  });

  it("ensures automation fixtures remain a subset and never double-count wattage", () => {
    // 3 DL-7W instances, only 1 marked automated
    const fixtures: FixtureInstance[] = [
      { ...createFixtureFromCatalog(dl7, { x: 0, y: 0 }, "a"), isAutomated: true },
      { ...createFixtureFromCatalog(dl7, { x: 10, y: 0 }, "b"), isAutomated: false },
      { ...createFixtureFromCatalog(dl7, { x: 20, y: 0 }, "c"), isAutomated: false },
    ];

    const groups = calculateVariantGroups(fixtures, libraryMap);
    const group = groups[0];

    expect(group.quantity).toBe(3);
    expect(group.automationQuantity).toBe(1);
    // Automation quantity must be <= total physical quantity
    expect(group.automationQuantity).toBeLessThanOrEqual(group.quantity);
    // Total wattage must equal physical quantity * wattage (3 * 7 = 21 W), NOT (3 + 1) * 7
    expect(group.totalWattage).toBe(21);
  });

  it("calculates groups by Model and Wattage", () => {
    const fixtures: FixtureInstance[] = [
      createFixtureFromCatalog(dl7, { x: 0, y: 0 }, "1"),
      createFixtureFromCatalog(dl7, { x: 1, y: 0 }, "2"),
      createFixtureFromCatalog(sp12, { x: 2, y: 0 }, "3"),
      createFixtureFromCatalog(ln18, { x: 3, y: 0 }, "4"),
    ];

    const modelGroups = calculateModelWattageGroups(fixtures, libraryMap);
    expect(modelGroups).toHaveLength(3);

    const dl = modelGroups.find((g) => g.model === "DL-7W")!;
    expect(dl.wattage).toBe(7);
    expect(dl.quantity).toBe(2);
    expect(dl.totalWattage).toBe(14);
  });

  it("keeps different wattage variants of one model as separate schedule rows", () => {
    const multiVariant: FixtureLibraryEntry = {
      ...dl7,
      id: "multi-variant",
      model: "DL-Multi",
      wattages: [7, 12],
    };
    const multiMap = new Map(libraryMap);
    multiMap.set(multiVariant.id, multiVariant);

    const fixtures: FixtureInstance[] = [
      createFixtureFromCatalog(multiVariant, { x: 0, y: 0 }, "a", undefined, {
        wattage: 7,
      }),
      createFixtureFromCatalog(multiVariant, { x: 1, y: 0 }, "b", undefined, {
        wattage: 12,
      }),
      createFixtureFromCatalog(multiVariant, { x: 2, y: 0 }, "c", undefined, {
        wattage: 12,
      }),
    ];

    const groups = calculateVariantGroups(fixtures, multiMap);
    expect(groups).toHaveLength(2);

    const seven = groups.find((group) => group.wattage === 7)!;
    expect(seven.quantity).toBe(1);
    expect(seven.totalWattage).toBe(7);

    const twelve = groups.find((group) => group.wattage === 12)!;
    expect(twelve.quantity).toBe(2);
    expect(twelve.totalWattage).toBe(24);
  });

  it("calculates groups by Body Finish and CCT", () => {
    const fixtures: FixtureInstance[] = [
      createFixtureFromCatalog(dl7, { x: 0, y: 0 }, "1", undefined, {
        finish: "White",
        cct: "3000K",
      }),
      createFixtureFromCatalog(sp12, { x: 1, y: 0 }, "2", undefined, {
        finish: "Black",
        cct: "3000K",
      }),
      createFixtureFromCatalog(ln18, { x: 2, y: 0 }, "3", undefined, {
        finish: "White",
        cct: "4000K",
      }),
    ];

    const finishGroups = calculateFinishCctGroups(fixtures, libraryMap);
    expect(finishGroups).toHaveLength(3);

    const white3000 = finishGroups.find((g) => g.finish === "White" && g.cct === "3000K")!;
    expect(white3000.quantity).toBe(1);
    expect(white3000.totalWattage).toBe(7);
  });

  it("moving a fixture never changes quantities, automation counts, or wattages", () => {
    let doc = {
      fixtures: [
        createFixtureFromCatalog(dl7, { x: 10, y: 20 }, "1"),
        createFixtureFromCatalog(sp12, { x: 30, y: 40 }, "2"),
      ],
    };

    const before = calculateVariantGroups(doc.fixtures, libraryMap);

    // Move fixture "1" by dx = 150, dy = -85
    doc = moveFixtures(doc, ["1"], 150, -85);

    const after = calculateVariantGroups(doc.fixtures, libraryMap);
    expect(after).toEqual(before);
  });

  it("updates totals dynamically on add, duplicate, delete and variant change", () => {
    let doc = {
      fixtures: [createFixtureFromCatalog(dl7, { x: 0, y: 0 }, "1")],
    };

    // Initial: 1x DL-7W (7W)
    let metrics = calculateVariantGroups(doc.fixtures, libraryMap);
    expect(metrics[0].quantity).toBe(1);
    expect(metrics[0].totalWattage).toBe(7);

    // Add: SP-12W
    doc = addFixture(doc, createFixtureFromCatalog(sp12, { x: 50, y: 50 }, "2")).doc;
    metrics = calculateVariantGroups(doc.fixtures, libraryMap);
    expect(metrics).toHaveLength(2);
    const totalW = metrics.reduce((sum, g) => sum + g.totalWattage, 0);
    expect(totalW).toBe(19);

    // Duplicate: DL-7W (creates fixture "3")
    const dup = duplicateFixtures(doc, ["1"]);
    doc = dup.doc;
    metrics = calculateVariantGroups(doc.fixtures, libraryMap);
    const dlGroup = metrics.find((g) => g.variantId === dl7.id)!;
    expect(dlGroup.quantity).toBe(2);
    expect(dlGroup.totalWattage).toBe(14);

    // Variant change: change the duplicate from DL-7W to LN-18W
    const newId = dup.ids[0];
    doc = updateFixture(doc, newId, {
      typeId: ln18.id,
      model: ln18.model,
      wattage: ln18.wattages[0],
      finish: "White",
      cct: "4000K",
      color: "#0EA5E9",
      symbol: ln18.symbol,
      isAutomated: false,
    });
    metrics = calculateVariantGroups(doc.fixtures, libraryMap);
    expect(metrics).toHaveLength(3);
    const lnGroup = metrics.find((g) => g.variantId === ln18.id)!;
    expect(lnGroup.quantity).toBe(1);
    expect(lnGroup.totalWattage).toBe(18);

    // Delete: delete the original DL-7W
    doc = deleteFixtures(doc, ["1"]);
    metrics = calculateVariantGroups(doc.fixtures, libraryMap);
    expect(metrics.find((g) => g.variantId === dl7.id)).toBeUndefined();
    expect(metrics).toHaveLength(2);
  });

  it("calculates floor-wise totals and combined multi-floor project totals", () => {
    const floor1: Floor = {
      id: "fl-1",
      name: "Ground Floor",
      fixtures: [
        { ...createFixtureFromCatalog(dl7, { x: 10, y: 10 }, "1"), isAutomated: true },
        { ...createFixtureFromCatalog(dl7, { x: 20, y: 10 }, "2"), isAutomated: true },
        { ...createFixtureFromCatalog(sp12, { x: 30, y: 10 }, "3"), isAutomated: true },
      ],
    };

    const floor2: Floor = {
      id: "fl-2",
      name: "First Floor",
      fixtures: [
        { ...createFixtureFromCatalog(ln18, { x: 10, y: 10 }, "4"), isAutomated: true },
        createFixtureFromCatalog(em3, { x: 20, y: 10 }, "5"), // Non-automated
      ],
    };

    const project: Project = {
      id: "proj-1",
      name: "Commercial Tower",
      client: "Acme Corp",
      notes: "Phase 3 test",
      createdAt: new Date().toISOString(),
      floors: [floor1, floor2],
    };

    // Floor 1 metrics: 2x 7W + 1x 12W = 26W, 3 fixtures, 3 automated
    const fl1Metrics = calculateFloorMetrics(floor1, libraryMap);
    expect(fl1Metrics.totalQuantity).toBe(3);
    expect(fl1Metrics.totalWattage).toBe(26);
    expect(fl1Metrics.totalAutomationQuantity).toBe(3);

    // Floor 2 metrics: 1x 18W + 1x 3W = 21W, 2 fixtures, 1 automated (em3 is not automated)
    const fl2Metrics = calculateFloorMetrics(floor2, libraryMap);
    expect(fl2Metrics.totalQuantity).toBe(2);
    expect(fl2Metrics.totalWattage).toBe(21);
    expect(fl2Metrics.totalAutomationQuantity).toBe(1);

    // Project metrics: combined 3 + 2 = 5 fixtures, 26 + 21 = 47W, 3 + 1 = 4 automated
    const projMetrics = calculateProjectMetrics(project, libraryMap);
    expect(projMetrics.totalQuantity).toBe(5);
    expect(projMetrics.totalWattage).toBe(47);
    expect(projMetrics.totalAutomationQuantity).toBe(4);
    expect(projMetrics.floorMetrics).toHaveLength(2);
    expect(projMetrics.combinedByVariant).toHaveLength(4);
  });

  it("formats power output correctly in W and kW", () => {
    expect(formatPower(45)).toBe("45 W");
    expect(formatPower(7.5)).toBe("7.5 W");
    expect(formatPower(1250)).toBe("1.25 kW");
    expect(formatPower(5000)).toBe("5 kW");
  });

  it("preserves calculated quantities across JSON serialization/reload cycles", () => {
    const originalFloor: Floor = {
      id: "fl-reload",
      name: "Office Level 2",
      fixtures: [
        createFixtureFromCatalog(dl7, { x: 100, y: 150 }, "fx-1"),
        createFixtureFromCatalog(sp12, { x: 200, y: 250 }, "fx-2"),
        { ...createFixtureFromCatalog(ln18, { x: 300, y: 350 }, "fx-3"), isAutomated: false },
      ],
    };

    const originalProject: Project = {
      id: "proj-reload",
      name: "HQ Retrofit",
      client: "TechCorp",
      notes: "Persist test",
      createdAt: new Date().toISOString(),
      floors: [originalFloor],
    };

    // Serialize to JSON (as stored in localStorage)
    const serialized = JSON.stringify([originalProject]);

    // Parse back using parseProjects
    const reloadedProjects = parseProjects(serialized);
    expect(reloadedProjects).toHaveLength(1);

    const reloadedProject = reloadedProjects[0];
    const metricsBefore = calculateProjectMetrics(originalProject, libraryMap);
    const metricsAfter = calculateProjectMetrics(reloadedProject, libraryMap);

    expect(metricsAfter.totalQuantity).toBe(metricsBefore.totalQuantity);
    expect(metricsAfter.totalWattage).toBe(metricsBefore.totalWattage);
    expect(metricsAfter.totalAutomationQuantity).toBe(metricsBefore.totalAutomationQuantity);
    expect(metricsAfter.combinedByVariant).toEqual(metricsBefore.combinedByVariant);
  });
});
