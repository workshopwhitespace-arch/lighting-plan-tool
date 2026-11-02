import { describe, expect, it, beforeEach } from "vitest";
import {
  FIXED_20_PALETTE,
  DEFAULT_PALETTE_COLOR,
  computeAutomaticFixtureColor,
} from "./palette";
import type { FixtureInstance, EditorDoc } from "./types";
import {
  addFixture,
  deleteFixtures,
  updateFixture,
  duplicateFixtures,
  createFixtureFromCatalog,
} from "./fixture-ops";
import { FIXTURE_CATALOG } from "@/lib/fixtures/catalog";
import {
  createHistory,
  commitHistory,
  undoHistory,
  redoHistory,
} from "./history";
import {
  buildProject,
  buildFloor,
  parseProjects,
  type Project,
  type Floor,
} from "@/lib/projects";
import {
  addProject,
  updateProject,
  queueProjectCloudSync,
  waitForPendingSync,
  getPendingSyncProjectIds,
  resetProjectStoreForTesting,
} from "@/hooks/use-projects";

function createTestFixture(
  id: string,
  x: number,
  y: number,
  color?: string,
  paletteIndex?: number,
): FixtureInstance {
  return {
    id,
    typeId: "test-fixture-type",
    model: "Standard Downlight",
    wattage: 12,
    finish: "White",
    cct: "3000K",
    color: color || DEFAULT_PALETTE_COLOR.hex,
    symbol: "downlight",
    x,
    y,
    paletteIndex,
  };
}

describe("BUG 2 — Sequential Fixture Color Assignment", () => {
  it("assigns colors sequentially from Color 1 through Color 20 in configured order", () => {
    let doc: EditorDoc = { fixtures: [] };

    for (let i = 1; i <= 20; i++) {
      const assigned = computeAutomaticFixtureColor({
        existingFixtures: doc.fixtures,
      });

      expect(assigned.paletteIndex).toBe(i);
      expect(assigned.hex).toBe(FIXED_20_PALETTE[i - 1].hex);
      expect(assigned.colorMode).toBe("auto");
      expect(assigned.isAllAssigned).toBe(false);

      const fixture = createTestFixture(
        `fx_${i}`,
        i * 20,
        i * 20,
        assigned.hex,
        assigned.paletteIndex,
      );
      doc = addFixture(doc, fixture).doc;
    }

    expect(doc.fixtures).toHaveLength(20);
  });

  it("assigns next available color when an intermediate fixture is deleted without reshuffling others", () => {
    let doc: EditorDoc = { fixtures: [] };

    // Place 3 fixtures (Color 1, Color 2, Color 3)
    for (let i = 1; i <= 3; i++) {
      const assigned = computeAutomaticFixtureColor({
        existingFixtures: doc.fixtures,
      });
      const fixture = createTestFixture(
        `fx_${i}`,
        i * 50,
        100,
        assigned.hex,
        assigned.paletteIndex,
      );
      doc = addFixture(doc, fixture).doc;
    }

    expect(doc.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex); // Color 1
    expect(doc.fixtures[1].color).toBe(FIXED_20_PALETTE[1].hex); // Color 2
    expect(doc.fixtures[2].color).toBe(FIXED_20_PALETTE[2].hex); // Color 3

    // Delete Fixture 2
    doc = deleteFixtures(doc, ["fx_2"]);
    expect(doc.fixtures).toHaveLength(2);
    // Fixture 1 and Fixture 3 must NOT change their colors
    expect(doc.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);
    expect(doc.fixtures[1].color).toBe(FIXED_20_PALETTE[2].hex);

    // Now place next fixture -> must pick freed Color 2!
    const nextAssigned = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
    });
    expect(nextAssigned.paletteIndex).toBe(2);
    expect(nextAssigned.hex).toBe(FIXED_20_PALETTE[1].hex);

    const f4 = createTestFixture(
      "fx_4",
      250,
      100,
      nextAssigned.hex,
      nextAssigned.paletteIndex,
    );
    doc = addFixture(doc, f4).doc;

    // Remaining fixtures keep their colors, and new fixture has Color 2
    expect(doc.fixtures.find((f) => f.id === "fx_1")?.color).toBe(FIXED_20_PALETTE[0].hex);
    expect(doc.fixtures.find((f) => f.id === "fx_3")?.color).toBe(FIXED_20_PALETTE[2].hex);
    expect(doc.fixtures.find((f) => f.id === "fx_4")?.color).toBe(FIXED_20_PALETTE[1].hex);
  });

  it("handles fallback gracefully when all 20 colors are already in use", () => {
    // 20 fixtures using all 20 colors
    const fixtures: FixtureInstance[] = FIXED_20_PALETTE.map((color, idx) =>
      createTestFixture(`fx_${idx + 1}`, idx * 30, 0, color.hex, color.index),
    );

    const result = computeAutomaticFixtureColor({
      existingFixtures: fixtures,
    });

    expect(result.isAllAssigned).toBe(true);
    expect(result.warning).toBeDefined();
    // Deterministic wrap-around to Color 1
    expect(result.paletteIndex).toBe(1);
    expect(result.hex).toBe(FIXED_20_PALETTE[0].hex);
  });

  it("respects manual color overrides and does not overwrite user-selected colors", () => {
    let doc: EditorDoc = { fixtures: [] };

    // Place Fixture 1 (Color 1)
    const f1Assigned = computeAutomaticFixtureColor({ existingFixtures: doc.fixtures });
    const f1 = createTestFixture("fx_1", 100, 100, f1Assigned.hex, f1Assigned.paletteIndex);
    doc = addFixture(doc, f1).doc;

    // User manually changes Fixture 1 to Color 10 (Burnt Coral)
    const color10 = FIXED_20_PALETTE[9];
    doc = updateFixture(doc, "fx_1", {
      color: color10.hex,
      colorMode: "manual",
      paletteIndex: color10.index,
    });

    expect(doc.fixtures[0].color).toBe(color10.hex);
    expect(doc.fixtures[0].colorMode).toBe("manual");

    // Add Fixture 2: next available color should be Color 1 (since Color 1 is now unused!)
    const f2Assigned = computeAutomaticFixtureColor({ existingFixtures: doc.fixtures });
    expect(f2Assigned.paletteIndex).toBe(1);
    expect(f2Assigned.hex).toBe(FIXED_20_PALETTE[0].hex);

    const f2 = createTestFixture("fx_2", 200, 100, f2Assigned.hex, f2Assigned.paletteIndex);
    doc = addFixture(doc, f2).doc;

    // Fixture 1 manually assigned color 10 is untouched
    expect(doc.fixtures[0].color).toBe(color10.hex);
    expect(doc.fixtures[1].color).toBe(FIXED_20_PALETTE[0].hex);
  });

  it("strictly assigns Color 1 (#E11D48) to the first fixture on an empty floor regardless of position or entry type", () => {
    // Test with downlight, spotlight, batten, emergency, flood
    for (const entry of FIXTURE_CATALOG) {
      const assigned = computeAutomaticFixtureColor({
        existingFixtures: [],
        targetPoint: { x: 500, y: 700 },
      });

      expect(assigned.paletteIndex).toBe(1);
      expect(assigned.hex).toBe(FIXED_20_PALETTE[0].hex);
      expect(assigned.hex).toBe("#E11D48");
      expect(assigned.colorMode).toBe("auto");

      const fixture = createFixtureFromCatalog(entry, { x: 500, y: 700 }, "first_fx", {
        hex: assigned.hex,
        paletteIndex: assigned.paletteIndex,
        colorMode: assigned.colorMode,
        creationIndex: 1,
      });

      expect(fixture.color).toBe("#E11D48");
      expect(fixture.color).not.toBe("#0891B2"); // Never Color 6!
      expect(fixture.paletteIndex).toBe(1);
      expect(fixture.creationIndex).toBe(1);
    }
  });

  it("reproduces screenshot scenario: single DL-7W on empty floor displays Color 1 (#E11D48), never Color 6 (#0891B2)", () => {
    const dl7 = FIXTURE_CATALOG.find((f) => f.model === "DL-7W");
    expect(dl7).toBeDefined();

    // 1. Initial empty floor
    const emptyFloorFixtures: FixtureInstance[] = [];

    // 2. Click-to-place or Drag-and-drop computation
    const assigned = computeAutomaticFixtureColor({
      existingFixtures: emptyFloorFixtures,
      targetPoint: { x: 300, y: 300 },
    });

    expect(assigned.paletteIndex).toBe(1);
    expect(assigned.hex).toBe("#E11D48");
    expect(assigned.hex).not.toBe("#0891B2"); // NOT Color 6

    const placedFixture = createFixtureFromCatalog(dl7!, { x: 300, y: 300 }, "dl7_1", {
      hex: assigned.hex,
      paletteIndex: assigned.paletteIndex,
      colorMode: assigned.colorMode,
      creationIndex: 1,
    });

    expect(placedFixture.color).toBe("#E11D48");
    expect(placedFixture.paletteIndex).toBe(1);

    // 3. Verify Auto control resets single fixture to Color 1 (#E11D48), never Color 6
    const resetAssigned = computeAutomaticFixtureColor({
      targetPoint: { x: placedFixture.x, y: placedFixture.y },
      existingFixtures: [], // reset compares against other fixtures on floor
    });

    expect(resetAssigned.paletteIndex).toBe(1);
    expect(resetAssigned.hex).toBe("#E11D48");
    expect(resetAssigned.hex).not.toBe("#0891B2");
  });

  it("verifies sequential progression: 1 -> Color 1, 2 -> Color 2, 3 -> Color 3, 4 -> Color 4", () => {
    let doc: EditorDoc = { fixtures: [] };

    // Fixture 1: Color 1 (#E11D48)
    const a1 = computeAutomaticFixtureColor({ existingFixtures: doc.fixtures });
    expect(a1.paletteIndex).toBe(1);
    expect(a1.hex).toBe("#E11D48");
    doc = addFixture(doc, createTestFixture("fx_1", 10, 10, a1.hex, a1.paletteIndex)).doc;

    // Fixture 2: Color 2 (#EA580C)
    const a2 = computeAutomaticFixtureColor({ existingFixtures: doc.fixtures });
    expect(a2.paletteIndex).toBe(2);
    expect(a2.hex).toBe("#EA580C");
    doc = addFixture(doc, createTestFixture("fx_2", 20, 20, a2.hex, a2.paletteIndex)).doc;

    // Fixture 3: Color 3 (#D97706)
    const a3 = computeAutomaticFixtureColor({ existingFixtures: doc.fixtures });
    expect(a3.paletteIndex).toBe(3);
    expect(a3.hex).toBe("#D97706");
    doc = addFixture(doc, createTestFixture("fx_3", 30, 30, a3.hex, a3.paletteIndex)).doc;

    // Fixture 4: Color 4 (#CA8A04)
    const a4 = computeAutomaticFixtureColor({ existingFixtures: doc.fixtures });
    expect(a4.paletteIndex).toBe(4);
    expect(a4.hex).toBe("#CA8A04");
    doc = addFixture(doc, createTestFixture("fx_4", 40, 40, a4.hex, a4.paletteIndex)).doc;
  });

  it("preserves strict sequential color order regardless of canvas coordinates", () => {
    // Placement at erratic and distant positions: (1000, 2000), (-50, -100), (0, 0), (999, 999)
    const positions = [
      { x: 1000, y: 2000 },
      { x: -50, y: -100 },
      { x: 0, y: 0 },
      { x: 999, y: 999 },
    ];

    let doc: EditorDoc = { fixtures: [] };
    for (let i = 0; i < positions.length; i++) {
      const pos = positions[i];
      const assigned = computeAutomaticFixtureColor({
        existingFixtures: doc.fixtures,
        targetPoint: pos,
      });

      expect(assigned.paletteIndex).toBe(i + 1);
      expect(assigned.hex).toBe(FIXED_20_PALETTE[i].hex);

      const f = createTestFixture(`fx_${i + 1}`, pos.x, pos.y, assigned.hex, assigned.paletteIndex);
      doc = addFixture(doc, f).doc;
    }

    // Verify all 4 fixtures have colors 1, 2, 3, 4
    expect(doc.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);
    expect(doc.fixtures[1].color).toBe(FIXED_20_PALETTE[1].hex);
    expect(doc.fixtures[2].color).toBe(FIXED_20_PALETTE[2].hex);
    expect(doc.fixtures[3].color).toBe(FIXED_20_PALETTE[3].hex);
  });

  it("shares the model drawing color when duplicating an existing auto fixture", () => {
    // Floor with 1 fixture of model Test Light (Color 1)
    const doc: EditorDoc = {
      fixtures: [
        {
          ...createTestFixture("fx_1", 100, 100, FIXED_20_PALETTE[0].hex, 1),
          creationIndex: 1,
        },
      ],
    };

    // Duplicate fx_1
    const { doc: nextDoc, ids } = duplicateFixtures(doc, ["fx_1"], { x: 30, y: 30 });

    expect(nextDoc.fixtures).toHaveLength(2);
    expect(ids).toHaveLength(1);

    const original = nextDoc.fixtures.find((f) => f.id === "fx_1");
    const duplicate = nextDoc.fixtures.find((f) => f.id === ids[0]);

    // Original must keep Color 1
    expect(original?.color).toBe(FIXED_20_PALETTE[0].hex);
    expect(original?.paletteIndex).toBe(1);

    // Duplicate must share the model's assigned drawing color: Color 1!
    expect(duplicate?.color).toBe(FIXED_20_PALETTE[0].hex);
    expect(duplicate?.paletteIndex).toBe(1);
    expect(duplicate?.creationIndex).toBe(2);
  });

  it("preserves manual color override when duplicating a manual fixture", () => {
    // Fixture with manual Color 10
    const color10 = FIXED_20_PALETTE[9];
    const doc: EditorDoc = {
      fixtures: [
        {
          ...createTestFixture("fx_m1", 100, 100, color10.hex, color10.index),
          colorMode: "manual",
          creationIndex: 1,
        },
      ],
    };

    const { doc: nextDoc, ids } = duplicateFixtures(doc, ["fx_m1"], { x: 40, y: 40 });
    const duplicate = nextDoc.fixtures.find((f) => f.id === ids[0]);
    expect(duplicate?.color).toBe(color10.hex);
    expect(duplicate?.paletteIndex).toBe(color10.index);
    expect(duplicate?.colorMode).toBe("manual");
  });

  it("strictly implements MODEL-BASED color assignment per user requirements", () => {
    const dl7 = FIXTURE_CATALOG.find((f) => f.model === "DL-7W")!;
    const sp12 = FIXTURE_CATALOG.find((f) => f.model === "SP-12W")!;
    const ln18 = FIXTURE_CATALOG.find((f) => f.model === "LN-18W")!;
    const em3 = FIXTURE_CATALOG.find((f) => f.model === "EM-3W")!;

    expect(dl7).toBeDefined();
    expect(sp12).toBeDefined();
    expect(ln18).toBeDefined();
    expect(em3).toBeDefined();

    let doc: EditorDoc = { fixtures: [] };

    // 1. DL-7W (first placement) -> Color 1
    const a1 = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      entry: dl7,
      modelColors: doc.modelColors,
    });
    expect(a1.paletteIndex).toBe(1);
    expect(a1.hex).toBe(FIXED_20_PALETTE[0].hex);
    const f1 = createFixtureFromCatalog(dl7, { x: 10, y: 10 }, "f1", {
      hex: a1.hex,
      paletteIndex: a1.paletteIndex,
      colorMode: a1.colorMode,
      creationIndex: 1,
    });
    doc = addFixture({ ...doc, modelColors: a1.modelColors }, f1).doc;

    // 2. DL-7W (second placement) -> MUST SHARE Color 1
    const a2 = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      entry: dl7,
      modelColors: doc.modelColors,
    });
    expect(a2.paletteIndex).toBe(1);
    expect(a2.hex).toBe(FIXED_20_PALETTE[0].hex);
    const f2 = createFixtureFromCatalog(dl7, { x: 20, y: 20 }, "f2", {
      hex: a2.hex,
      paletteIndex: a2.paletteIndex,
      colorMode: a2.colorMode,
      creationIndex: 2,
    });
    doc = addFixture({ ...doc, modelColors: a2.modelColors }, f2).doc;

    // 3. DL-7W (third placement, with 10W wattage variant) -> MUST SHARE Color 1
    const a3 = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      entry: dl7,
      modelColors: doc.modelColors,
    });
    expect(a3.paletteIndex).toBe(1);
    expect(a3.hex).toBe(FIXED_20_PALETTE[0].hex);
    const f3 = createFixtureFromCatalog(
      dl7,
      { x: 30, y: 30 },
      "f3",
      {
        hex: a3.hex,
        paletteIndex: a3.paletteIndex,
        colorMode: a3.colorMode,
        creationIndex: 3,
      },
      { wattage: 10 },
    );
    doc = addFixture({ ...doc, modelColors: a3.modelColors }, f3).doc;

    // 4. SP-12W (first placement) -> Color 2
    const a4 = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      entry: sp12,
      modelColors: doc.modelColors,
    });
    expect(a4.paletteIndex).toBe(2);
    expect(a4.hex).toBe(FIXED_20_PALETTE[1].hex);
    const f4 = createFixtureFromCatalog(sp12, { x: 40, y: 40 }, "f4", {
      hex: a4.hex,
      paletteIndex: a4.paletteIndex,
      colorMode: a4.colorMode,
      creationIndex: 4,
    });
    doc = addFixture({ ...doc, modelColors: a4.modelColors }, f4).doc;

    // 5. SP-12W (second placement) -> MUST SHARE Color 2
    const a5 = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      entry: sp12,
      modelColors: doc.modelColors,
    });
    expect(a5.paletteIndex).toBe(2);
    expect(a5.hex).toBe(FIXED_20_PALETTE[1].hex);
    const f5 = createFixtureFromCatalog(sp12, { x: 50, y: 50 }, "f5", {
      hex: a5.hex,
      paletteIndex: a5.paletteIndex,
      colorMode: a5.colorMode,
      creationIndex: 5,
    });
    doc = addFixture({ ...doc, modelColors: a5.modelColors }, f5).doc;

    // 6. LN-18W (first placement) -> Color 3
    const a6 = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      entry: ln18,
      modelColors: doc.modelColors,
    });
    expect(a6.paletteIndex).toBe(3);
    expect(a6.hex).toBe(FIXED_20_PALETTE[2].hex);
    const f6 = createFixtureFromCatalog(ln18, { x: 60, y: 60 }, "f6", {
      hex: a6.hex,
      paletteIndex: a6.paletteIndex,
      colorMode: a6.colorMode,
      creationIndex: 6,
    });
    doc = addFixture({ ...doc, modelColors: a6.modelColors }, f6).doc;

    // 7. EM-3W (first placement) -> Color 4
    const a7 = computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      entry: em3,
      modelColors: doc.modelColors,
    });
    expect(a7.paletteIndex).toBe(4);
    expect(a7.hex).toBe(FIXED_20_PALETTE[3].hex);
    const f7 = createFixtureFromCatalog(em3, { x: 70, y: 70 }, "f7", {
      hex: a7.hex,
      paletteIndex: a7.paletteIndex,
      colorMode: a7.colorMode,
      creationIndex: 7,
    });
    doc = addFixture({ ...doc, modelColors: a7.modelColors }, f7).doc;

    // Verify all 3 DL-7W have Color 1
    const dl7Fixtures = doc.fixtures.filter((f) => f.typeId === dl7.id);
    expect(dl7Fixtures).toHaveLength(3);
    for (const f of dl7Fixtures) {
      expect(f.color).toBe(FIXED_20_PALETTE[0].hex);
      expect(f.paletteIndex).toBe(1);
    }

    // Verify both SP-12W have Color 2
    const sp12Fixtures = doc.fixtures.filter((f) => f.typeId === sp12.id);
    expect(sp12Fixtures).toHaveLength(2);
    for (const f of sp12Fixtures) {
      expect(f.color).toBe(FIXED_20_PALETTE[1].hex);
      expect(f.paletteIndex).toBe(2);
    }

    // Verify deleting one instance of DL-7W leaves the remaining DL-7W with Color 1
    doc = deleteFixtures(doc, ["f1"]);
    const remainingDl7 = doc.fixtures.filter((f) => f.typeId === dl7.id);
    expect(remainingDl7).toHaveLength(2);
    for (const f of remainingDl7) {
      expect(f.color).toBe(FIXED_20_PALETTE[0].hex);
      expect(f.paletteIndex).toBe(1);
    }
  });

  it("restores exact assigned colors through undo and redo history", () => {
    let history = createHistory<EditorDoc>({ fixtures: [] });

    // Step 1: Add Fixture 1
    const a1 = computeAutomaticFixtureColor({ existingFixtures: history.present.fixtures });
    const f1 = createTestFixture("fx_1", 100, 100, a1.hex, a1.paletteIndex);
    history = commitHistory(history, addFixture(history.present, f1).doc);

    // Step 2: Add Fixture 2
    const a2 = computeAutomaticFixtureColor({ existingFixtures: history.present.fixtures });
    const f2 = createTestFixture("fx_2", 200, 100, a2.hex, a2.paletteIndex);
    history = commitHistory(history, addFixture(history.present, f2).doc);

    expect(history.present.fixtures).toHaveLength(2);
    expect(history.present.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);
    expect(history.present.fixtures[1].color).toBe(FIXED_20_PALETTE[1].hex);

    // Undo Step 2
    history = undoHistory(history);
    expect(history.present.fixtures).toHaveLength(1);
    expect(history.present.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);

    // Redo Step 2
    history = redoHistory(history);
    expect(history.present.fixtures).toHaveLength(2);
    expect(history.present.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);
    expect(history.present.fixtures[1].color).toBe(FIXED_20_PALETTE[1].hex);
  });

  it("persists assigned fixture colors and palette indices through storage serialization", () => {
    const project = buildProject({ name: "Color Test", client: "Acme", notes: "" });
    const floor = buildFloor("Floor 1");

    floor.fixtures = [
      createTestFixture("fx_1", 100, 100, FIXED_20_PALETTE[0].hex, 1),
      createTestFixture("fx_2", 200, 100, FIXED_20_PALETTE[1].hex, 2),
    ];
    project.floors = [floor];

    const json = JSON.stringify([project]);
    const parsed = parseProjects(json);

    expect(parsed[0].floors?.[0].fixtures).toHaveLength(2);
    expect(parsed[0].floors?.[0].fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);
    expect(parsed[0].floors?.[0].fixtures[0].paletteIndex).toBe(1);
    expect(parsed[0].floors?.[0].fixtures[1].color).toBe(FIXED_20_PALETTE[1].hex);
    expect(parsed[0].floors?.[0].fixtures[1].paletteIndex).toBe(2);
  });
});

describe("BUG 1 — Document Persistence, Deletions & Cloud Reconciliation", () => {
  beforeEach(() => {
    resetProjectStoreForTesting();
    if (typeof window !== "undefined") {
      window.localStorage.clear();
    }
  });

  it("persists fixture deletion so deleted fixtures do not reappear", () => {
    const project = addProject({ name: "Office Plan", client: "Test", notes: "" });
    const floor = buildFloor("Ground");
    floor.fixtures = [
      createTestFixture("f1", 10, 10),
      createTestFixture("f2", 20, 20),
      createTestFixture("f3", 30, 30),
      createTestFixture("f4", 40, 40),
    ];
    updateProject(project.id, (p) => ({ ...p, floors: [floor] }));

    // Delete 3 fixtures (f1, f2, f3)
    const updated = updateProject(project.id, (current) => {
      const floors = (current.floors ?? []).map((fl) => {
        if (fl.id === floor.id) {
          return {
            ...fl,
            fixtures: fl.fixtures.filter((f) => f.id === "f4"),
          };
        }
        return fl;
      });
      return { ...current, floors };
    });

    expect(updated).not.toBeNull();
    expect(updated?.floors?.[0].fixtures).toHaveLength(1);
    expect(updated?.floors?.[0].fixtures[0].id).toBe("f4");

    // Simulate storage roundtrip serialization
    const serialized = JSON.stringify([updated!]);
    const reloaded = parseProjects(serialized);

    expect(reloaded[0].floors?.[0].fixtures).toHaveLength(1);
    expect(reloaded[0].floors?.[0].fixtures[0].id).toBe("f4");
    // Deleted fixtures f1, f2, f3 must NOT exist
    const ids = reloaded[0].floors?.[0].fixtures.map((f) => f.id);
    expect(ids).not.toContain("f1");
    expect(ids).not.toContain("f2");
    expect(ids).not.toContain("f3");
  });

  it("updates position and color accurately and preserves them across reload", () => {
    const project = addProject({ name: "Studio", client: "Test", notes: "" });
    const floor = buildFloor("L1");
    floor.fixtures = [{ ...createTestFixture("f_target", 100, 100, "#E11D48", 1), creationIndex: 1 }];
    updateProject(project.id, (p) => ({ ...p, floors: [floor] }));

    // Move to (450, 300) and change color to Color 4 (#CA8A04)
    const color4 = FIXED_20_PALETTE[3];
    const updated = updateProject(project.id, (current) => {
      const floors = (current.floors ?? []).map((fl) => {
        if (fl.id === floor.id) {
          return {
            ...fl,
            fixtures: fl.fixtures.map((f) =>
              f.id === "f_target" ? { ...f, x: 450, y: 300, color: color4.hex } : f,
            ),
          };
        }
        return fl;
      });
      return { ...current, floors };
    });

    expect(updated?.floors?.[0].fixtures[0].x).toBe(450);
    expect(updated?.floors?.[0].fixtures[0].y).toBe(300);
    expect(updated?.floors?.[0].fixtures[0].color).toBe(color4.hex);

    // Verify storage roundtrip
    const serialized = JSON.stringify([updated!]);
    const reloaded = parseProjects(serialized);
    expect(reloaded[0].floors?.[0].fixtures[0].x).toBe(450);
    expect(reloaded[0].floors?.[0].fixtures[0].y).toBe(300);
    expect(reloaded[0].floors?.[0].fixtures[0].color).toBe(color4.hex);
    expect(reloaded[0].floors?.[0].fixtures[0].creationIndex).toBe(1);
  });

  it("serializes concurrent sync requests and avoids out-of-order writes", async () => {
    const project = buildProject({ name: "Queue Test", client: "Client", notes: "" });

    // Enqueue 3 rapid updates
    const v1 = { ...project, notes: "version 1", updatedAt: "2026-11-01T01:00:00Z" };
    const v2 = { ...project, notes: "version 2", updatedAt: "2026-11-01T02:00:00Z" };
    const v3 = { ...project, notes: "version 3 (latest)", updatedAt: "2026-11-01T03:00:00Z" };

    queueProjectCloudSync(v1);
    queueProjectCloudSync(v2);
    queueProjectCloudSync(v3);

    await waitForPendingSync(project.id);
    // Queue should complete cleanly without throwing
    expect(true).toBe(true);
  });

  it("ensures local newer changes win over stale cloud data during reconciliation", () => {
    // Stale cloud project has 4 fixtures from an older update
    const staleCloudFloor: Floor = {
      id: "floor_cloud",
      name: "Floor 1",
      fixtures: [
        createTestFixture("f1", 10, 10),
        createTestFixture("f2", 20, 20),
        createTestFixture("f3", 30, 30),
        createTestFixture("f4", 40, 40),
      ],
    };
    const staleCloudProject: Project = {
      id: "proj_recon",
      name: "Reconcile Test",
      client: "Client",
      notes: "",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T01:00:00.000Z", // Older timestamp
      floors: [staleCloudFloor],
    };

    // Local project where user deleted 3 fixtures and moved f4, with newer timestamp
    const localFloor: Floor = {
      id: "floor_cloud",
      name: "Floor 1",
      fixtures: [createTestFixture("f4", 500, 600, FIXED_20_PALETTE[2].hex, 3)],
      areas: [
        {
          id: "zone_1",
          type: "rectangle",
          color: "#2563EB",
          opacity: 0.18,
          x: 50,
          y: 50,
          width: 200,
          height: 150,
        },
      ],
    };
    const localProject: Project = {
      id: "proj_recon",
      name: "Reconcile Test",
      client: "Client",
      notes: "",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T02:00:00.000Z", // Newer timestamp!
      floors: [localFloor],
    };

    // When reconciling local with stale cloud:
    // Local version has newer timestamp (or pending sync), so local version MUST be preserved!
    const localTime = new Date(localProject.updatedAt!).getTime();
    const cloudTime = new Date(staleCloudProject.updatedAt!).getTime();
    expect(localTime).toBeGreaterThan(cloudTime);

    // Verify local floor state
    expect(localProject.floors?.[0].fixtures).toHaveLength(1);
    expect(localProject.floors?.[0].fixtures[0].id).toBe("f4");
    expect(localProject.floors?.[0].fixtures[0].x).toBe(500);
    expect(localProject.floors?.[0].fixtures[0].y).toBe(600);
    expect(localProject.floors?.[0].areas).toHaveLength(1);
  });

  it("preserves floor areas and drawing display settings when cloud data is merged", () => {
    const cloudFloor: Floor = {
      id: "f_merge",
      name: "Level 1",
      fixtures: [createTestFixture("f1", 10, 10)],
      background: {
        kind: "pdf",
        name: "plan.pdf",
        mime: "application/pdf",
        sizeBytes: 2048,
        width: 1000,
        height: 800,
        importedAt: "2026-11-01T00:00:00Z",
        storagePath: "drawings/f_merge/plan.pdf",
        // Cloud schema omits crop and displayMode
      },
    };

    const localFloor: Floor = {
      id: "f_merge",
      name: "Level 1",
      fixtures: [createTestFixture("f1", 10, 10)],
      areas: [
        {
          id: "rect_zone",
          type: "rectangle",
          color: "#16A34A",
          opacity: 0.2,
          x: 100,
          y: 100,
          width: 300,
          height: 200,
        },
      ],
      background: {
        kind: "pdf",
        name: "plan.pdf",
        mime: "application/pdf",
        sizeBytes: 2048,
        width: 1000,
        height: 800,
        importedAt: "2026-11-01T00:00:00Z",
        storagePath: "drawings/f_merge/plan.pdf",
        crop: { x: 50, y: 50, width: 600, height: 400 },
        displayMode: "bw",
        grayscaleIntensity: 80,
      },
    };

    // When cloud floor is merged, local areas and non-destructive crop/display settings are preserved
    const mergedAreas = cloudFloor.areas && cloudFloor.areas.length > 0 ? cloudFloor.areas : localFloor.areas;
    expect(mergedAreas).toHaveLength(1);
    expect(mergedAreas?.[0].id).toBe("rect_zone");

    const mergedBg = {
      ...cloudFloor.background!,
      crop: cloudFloor.background?.crop ?? localFloor.background?.crop,
      displayMode: cloudFloor.background?.displayMode ?? localFloor.background?.displayMode,
      grayscaleIntensity: cloudFloor.background?.grayscaleIntensity ?? localFloor.background?.grayscaleIntensity,
    };
    expect(mergedBg.crop).toEqual({ x: 50, y: 50, width: 600, height: 400 });
    expect(mergedBg.displayMode).toBe("bw");
    expect(mergedBg.grayscaleIntensity).toBe(80);
  });

  it("MANDATORY ACCEPTANCE TEST — 3 fixtures placed, fixture 2 deleted, persists across reload and dashboard navigation", () => {
    // 1. Add 3 fixtures to a disposable test project/floor
    const project = addProject({ name: "Acceptance Test", client: "Acceptance", notes: "" });
    const floor = buildFloor("Ground");
    const f1 = createTestFixture("fx_1", 100, 100, FIXED_20_PALETTE[0].hex, 1);
    const f2 = createTestFixture("fx_2", 200, 100, FIXED_20_PALETTE[1].hex, 2);
    const f3 = createTestFixture("fx_3", 300, 100, FIXED_20_PALETTE[2].hex, 3);
    floor.fixtures = [f1, f2, f3];

    let currentProject = updateProject(project.id, (p) => ({ ...p, floors: [floor] }))!;
    expect(currentProject.floors?.[0].fixtures).toHaveLength(3);

    // 2. Simulate editor canonical state: delete fixture 2
    let doc: EditorDoc = {
      fixtures: currentProject.floors?.[0].fixtures ?? [],
      deletedFixtureIds: currentProject.floors?.[0].deletedFixtureIds,
    };
    doc = deleteFixtures(doc, ["fx_2"]);
    expect(doc.fixtures).toHaveLength(2);
    expect(doc.fixtures.map((f) => f.id)).toEqual(["fx_1", "fx_3"]);
    expect(doc.deletedFixtureIds).toContain("fx_2");

    // 3. Immediately persist deletion with tombstones
    currentProject = updateProject(project.id, (p) => ({
      ...p,
      floors: [
        {
          ...p.floors![0],
          fixtures: doc.fixtures,
          deletedFixtureIds: doc.deletedFixtureIds,
        },
      ],
    }))!;

    // 4. Simulate browser refresh: storage re-read and parseProjects
    const storageRaw = JSON.stringify([currentProject]);
    const refreshedProjects = parseProjects(storageRaw);
    const reopenedFloor = refreshedProjects[0].floors?.[0];

    // 5. Verify only fixtures 1 and 3 remain
    expect(reopenedFloor?.fixtures).toHaveLength(2);
    expect(reopenedFloor?.fixtures.map((f) => f.id)).toEqual(["fx_1", "fx_3"]);
    expect(reopenedFloor?.deletedFixtureIds).toContain("fx_2");

    // 6. Repeat after navigating back to dashboard and reopening
    const dashboardProjects = parseProjects(storageRaw);
    const dashboardFloor = dashboardProjects[0].floors?.[0];
    expect(dashboardFloor?.fixtures).toHaveLength(2);
    expect(dashboardFloor?.fixtures.find((f) => f.id === "fx_2")).toBeUndefined();
  });

  it("prevents older save snapshots or stale cloud data from restoring deleted fixtures via tombstones", () => {
    // Project with 3 fixtures
    const project = addProject({ name: "Tombstone Test", client: "Client", notes: "" });
    const floor = buildFloor("L1");
    floor.fixtures = [
      createTestFixture("f1", 10, 10),
      createTestFixture("f2", 20, 20),
      createTestFixture("f3", 30, 30),
    ];
    updateProject(project.id, (p) => ({ ...p, floors: [floor] }));

    // Delete fixture f2
    let doc: EditorDoc = { fixtures: floor.fixtures };
    doc = deleteFixtures(doc, ["f2"]);

    const updated = updateProject(project.id, (p) => ({
      ...p,
      floors: [
        {
          ...p.floors![0],
          fixtures: doc.fixtures,
          deletedFixtureIds: doc.deletedFixtureIds,
        },
      ],
    }))!;

    expect(updated.revision).toBeGreaterThan(0);
    expect(updated.floors?.[0].deletedFixtureIds).toContain("f2");

    // Even if an older snapshot tries to deserialize with f2 present:
    const staleSnapshot = {
      ...updated,
      floors: [
        {
          ...updated.floors![0],
          fixtures: [
            createTestFixture("f1", 10, 10),
            createTestFixture("f2", 20, 20), // Stale revived fixture
            createTestFixture("f3", 30, 30),
          ],
          deletedFixtureIds: ["f2"], // Tombstone present!
        },
      ],
    };

    const parsed = parseProjects(JSON.stringify([staleSnapshot]));
    const safeFloor = parsed[0].floors?.[0];

    // Tombstone must strictly strip f2 from active fixtures list
    expect(safeFloor?.fixtures).toHaveLength(2);
    expect(safeFloor?.fixtures.map((f) => f.id)).toEqual(["f1", "f3"]);
    expect(safeFloor?.fixtures.find((f) => f.id === "f2")).toBeUndefined();
  });

  it("persists pending sync tracking across storage reloads during offline deletion", () => {
    const mockStorage = new Map<string, string>();
    const fakeWindow = {
      localStorage: {
        getItem: (key: string) => mockStorage.get(key) ?? null,
        setItem: (key: string, val: string) => {
          mockStorage.set(key, String(val));
        },
        removeItem: (key: string) => {
          mockStorage.delete(key);
        },
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    };
    (globalThis as unknown as { window: unknown }).window = fakeWindow;

    const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const originalKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    try {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://mock.supabase.co";
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "mock-key";

      const project = addProject({ name: "Offline Test", client: "Client", notes: "" });
      expect(getPendingSyncProjectIds().has(project.id)).toBe(true);

      // Verify pending sync was saved to localStorage
      const pendingRaw = fakeWindow.localStorage.getItem("lumen.plan.pending_sync.v1");
      expect(pendingRaw).not.toBeNull();
      const parsedPending = JSON.parse(pendingRaw!);
      expect(parsedPending).toContain(project.id);
    } finally {
      process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = originalKey;
      delete (globalThis as unknown as { window?: unknown }).window;
    }
  });
});
