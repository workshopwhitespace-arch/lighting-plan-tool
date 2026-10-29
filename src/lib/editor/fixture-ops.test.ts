import { describe, expect, it } from "vitest";
import {
  addFixture,
  createFixtureFromCatalog,
  createFixtureId,
  deleteFixtures,
  duplicateFixtures,
  moveFixtures,
  nudgeFixtures,
  pruneSelection,
  updateFixture,
  updateFixtures,
} from "@/lib/editor/fixture-ops";
import type { EditorDoc, FixtureInstance } from "@/lib/editor/types";
import { FIXTURE_CATALOG, getCatalogEntry } from "@/lib/fixtures/catalog";

const downlight = FIXTURE_CATALOG[0];
const spot = FIXTURE_CATALOG[1];

function makeDoc(count = 0): EditorDoc {
  const fixtures: FixtureInstance[] = [];
  for (let index = 0; index < count; index += 1) {
    fixtures.push(
      createFixtureFromCatalog(downlight, { x: 10 * index, y: 20 }, `fx_${index}`),
    );
  }
  return { fixtures };
}

describe("fixture ids", () => {
  it("generates stable unique ids", () => {
    const ids = new Set(Array.from({ length: 200 }, () => createFixtureId()));
    expect(ids.size).toBe(200);
    for (const id of ids) {
      expect(id).toMatch(/^fx_/);
    }
  });
});

describe("placement", () => {
  it("creates a fixture from a catalog entry at the click position", () => {
    const fixture = createFixtureFromCatalog(downlight, { x: 123.456, y: 78.9 });
    expect(fixture.typeId).toBe(downlight.id);
    expect(fixture.model).toBe(downlight.model);
    expect(fixture.wattage).toBe(downlight.wattage);
    expect(fixture.symbol).toBe(downlight.symbol);
    // Coordinates are rounded plan units, not screen pixels.
    expect(fixture.x).toBe(123.46);
    expect(fixture.y).toBe(78.9);
  });

  it("adds a fixture to the document immutably", () => {
    const doc = makeDoc(2);
    const fixture = createFixtureFromCatalog(spot, { x: 50, y: 60 });
    const result = addFixture(doc, fixture);

    expect(result.doc.fixtures).toHaveLength(3);
    expect(result.doc.fixtures[2].id).toBe(fixture.id);
    // Original document untouched.
    expect(doc.fixtures).toHaveLength(2);
    expect(result.doc.fixtures).not.toBe(doc.fixtures);
  });

  it("keeps existing fixtures identical (same references) when adding", () => {
    const doc = makeDoc(1);
    const fixture = createFixtureFromCatalog(spot, { x: 0, y: 0 });
    const { doc: next } = addFixture(doc, fixture);
    expect(next.fixtures[0]).toBe(doc.fixtures[0]);
  });
});

describe("movement", () => {
  it("moves only the requested fixtures by the delta", () => {
    const doc = makeDoc(3);
    const next = moveFixtures(doc, ["fx_1"], 15, -5);

    expect(next.fixtures[0].x).toBe(0);
    expect(next.fixtures[1].x).toBe(25); // 10 + 15
    expect(next.fixtures[1].y).toBe(15); // 20 - 5
    expect(next.fixtures[2].x).toBe(20);
    // Original untouched.
    expect(doc.fixtures[1].x).toBe(10);
  });

  it("moves several fixtures at once (multi-select)", () => {
    const doc = makeDoc(3);
    const next = moveFixtures(doc, ["fx_0", "fx_2"], 5, 5);
    expect(next.fixtures[0].y).toBe(25);
    expect(next.fixtures[1].y).toBe(20);
    expect(next.fixtures[2].y).toBe(25);
  });

  it("is a no-op for empty selection or zero delta", () => {
    const doc = makeDoc(2);
    expect(moveFixtures(doc, [], 10, 10)).toBe(doc);
    expect(moveFixtures(doc, ["fx_0"], 0, 0)).toBe(doc);
  });

  it("rounds coordinates to plan-unit precision", () => {
    const doc = makeDoc(1);
    const next = moveFixtures(doc, ["fx_0"], 0.004, 0.006);
    expect(next.fixtures[0].x).toBe(0);
    expect(next.fixtures[0].y).toBe(20.01);
  });

  it("nudges with the keyboard step size", () => {
    const doc = makeDoc(1);
    expect(nudgeFixtures(doc, ["fx_0"], "right", 1).fixtures[0].x).toBe(1);
    expect(nudgeFixtures(doc, ["fx_0"], "up", 10).fixtures[0].y).toBe(10);
    expect(nudgeFixtures(doc, ["fx_0"], "left", 1).fixtures[0].x).toBe(-1);
    expect(nudgeFixtures(doc, ["fx_0"], "down", 1).fixtures[0].y).toBe(21);
  });
});

describe("duplication", () => {
  it("copies fixtures with new ids and an offset", () => {
    const doc = makeDoc(2);
    const { doc: next, ids } = duplicateFixtures(doc, ["fx_0"], { x: 24, y: 24 });

    expect(next.fixtures).toHaveLength(3);
    expect(ids).toHaveLength(1);
    expect(ids[0]).not.toBe("fx_0");
    const copy = next.fixtures[2];
    expect(copy.typeId).toBe(doc.fixtures[0].typeId);
    expect(copy.x).toBe(24);
    expect(copy.y).toBe(44);
    // Originals unchanged.
    expect(doc.fixtures).toHaveLength(2);
  });

  it("duplicates a multi-selection in one step", () => {
    const doc = makeDoc(3);
    const { doc: next, ids } = duplicateFixtures(doc, ["fx_0", "fx_1"]);
    expect(next.fixtures).toHaveLength(5);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
});

describe("deletion", () => {
  it("removes the requested fixtures only", () => {
    const doc = makeDoc(3);
    const next = deleteFixtures(doc, ["fx_1"]);
    expect(next.fixtures.map((f) => f.id)).toEqual(["fx_0", "fx_2"]);
    expect(doc.fixtures).toHaveLength(3);
  });

  it("deletes a multi-selection", () => {
    const doc = makeDoc(4);
    const next = deleteFixtures(doc, ["fx_0", "fx_3"]);
    expect(next.fixtures.map((f) => f.id)).toEqual(["fx_1", "fx_2"]);
  });

  it("is a no-op for unknown ids or empty selection", () => {
    const doc = makeDoc(2);
    expect(deleteFixtures(doc, ["nope"])).toBe(doc);
    expect(deleteFixtures(doc, [])).toBe(doc);
  });
});

describe("property updates", () => {
  it("patches a single fixture immutably", () => {
    const doc = makeDoc(2);
    const next = updateFixture(doc, "fx_0", { wattage: 15, color: "#123456" });
    expect(next.fixtures[0].wattage).toBe(15);
    expect(next.fixtures[0].color).toBe("#123456");
    expect(next.fixtures[1].wattage).toBe(downlight.wattage);
    expect(doc.fixtures[0].wattage).toBe(downlight.wattage);
  });

  it("patches every fixture in a selection", () => {
    const doc = makeDoc(3);
    const next = updateFixtures(doc, ["fx_0", "fx_2"], { cct: "4000K" });
    expect(next.fixtures[0].cct).toBe("4000K");
    expect(next.fixtures[1].cct).toBe(downlight.cct);
    expect(next.fixtures[2].cct).toBe("4000K");
  });

  it("returns the same document when nothing matches", () => {
    const doc = makeDoc(1);
    expect(updateFixture(doc, "nope", { wattage: 9 })).toBe(doc);
    expect(updateFixtures(doc, [], { wattage: 9 })).toBe(doc);
  });
});

describe("selection hygiene", () => {
  it("prunes ids that no longer exist", () => {
    const doc = makeDoc(2);
    expect(pruneSelection(doc, ["fx_0", "ghost", "fx_1"])).toEqual([
      "fx_0",
      "fx_1",
    ]);
  });
});

describe("catalog", () => {
  it("resolves entries by id and returns undefined for unknown ids", () => {
    expect(getCatalogEntry(downlight.id)).toBe(downlight);
    expect(getCatalogEntry("does-not-exist")).toBeUndefined();
  });
});
