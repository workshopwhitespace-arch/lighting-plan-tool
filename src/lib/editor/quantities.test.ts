import { describe, expect, it } from "vitest";
import {
  addFixture,
  createFixtureFromCatalog,
  deleteFixtures,
  duplicateFixtures,
  moveFixtures,
} from "@/lib/editor/fixture-ops";
import {
  computeQuantities,
  findFixture,
  formatWattage,
} from "@/lib/editor/quantities";
import type { EditorDoc } from "@/lib/editor/types";
import { FIXTURE_CATALOG } from "@/lib/fixtures/catalog";

const [downlight, spot, batten] = FIXTURE_CATALOG;

function docWith(ids: string[]): EditorDoc {
  // Cycle through catalog entries so wattages mix (7, 12, 18).
  return {
    fixtures: ids.map((id, index) =>
      createFixtureFromCatalog(
        FIXTURE_CATALOG[index % FIXTURE_CATALOG.length],
        { x: index * 10, y: 0 },
        id,
      ),
    ),
  };
}

describe("computeQuantities", () => {
  it("returns zeros for an empty plan", () => {
    expect(computeQuantities({ fixtures: [] })).toEqual({ count: 0, wattage: 0 });
  });

  it("sums fixture wattages", () => {
    const doc: EditorDoc = {
      fixtures: [
        createFixtureFromCatalog(downlight, { x: 0, y: 0 }, "a"),
        createFixtureFromCatalog(downlight, { x: 1, y: 0 }, "b"),
        createFixtureFromCatalog(spot, { x: 2, y: 0 }, "c"),
      ],
    };
    // 7 + 7 + 12
    expect(computeQuantities(doc)).toEqual({ count: 3, wattage: 26 });
  });

  it("ignores non-positive or invalid wattages", () => {
    const doc = docWith(["a", "b"]);
    const broken: EditorDoc = {
      fixtures: [
        { ...doc.fixtures[0], wattage: Number.NaN },
        { ...doc.fixtures[1], wattage: -5 },
      ],
    };
    expect(computeQuantities(broken)).toEqual({ count: 2, wattage: 0 });
  });

  it("uses the selected wattage variant for connected load", () => {
    const multiVariant = {
      ...downlight,
      id: "multi-variant",
      model: "DL-Multi",
      wattages: [7, 12, 18],
    };
    const doc: EditorDoc = {
      fixtures: [
        createFixtureFromCatalog(multiVariant, { x: 0, y: 0 }, "a", undefined, {
          wattage: 7,
        }),
        createFixtureFromCatalog(multiVariant, { x: 1, y: 0 }, "b", undefined, {
          wattage: 12,
        }),
        createFixtureFromCatalog(multiVariant, { x: 2, y: 0 }, "c", undefined, {
          wattage: 18,
        }),
      ],
    };
    expect(computeQuantities(doc)).toEqual({ count: 3, wattage: 37 });
  });

  it("falls back to the first variant when a wattage is not offered", () => {
    const multiVariant = {
      ...downlight,
      id: "multi-variant-fallback",
      model: "DL-Multi",
      wattages: [7, 12],
    };
    const fixture = createFixtureFromCatalog(
      multiVariant,
      { x: 0, y: 0 },
      "a",
      undefined,
      { wattage: 99 },
    );
    expect(fixture.wattage).toBe(7);
  });

  it("never changes when fixtures are only moved", () => {
    const doc = docWith(["a", "b", "c", "d"]);
    const before = computeQuantities(doc);
    const moved = moveFixtures(doc, ["a", "c"], 137.5, -42.25);
    const after = computeQuantities(moved);
    expect(after).toEqual(before);
    expect(after.count).toBe(4);
  });

  it("updates immediately after add, duplicate and delete", () => {
    let doc = docWith(["a", "b"]);
    expect(computeQuantities(doc).count).toBe(2);

    // Add
    doc = addFixture(
      doc,
      createFixtureFromCatalog(batten, { x: 5, y: 5 }, "c"),
    ).doc;
    let quantities = computeQuantities(doc);
    expect(quantities.count).toBe(3);
    expect(quantities.wattage).toBe(7 + 12 + 18);

    // Duplicate
    const duplicated = duplicateFixtures(doc, ["c"]);
    doc = duplicated.doc;
    quantities = computeQuantities(doc);
    expect(quantities.count).toBe(4);
    expect(quantities.wattage).toBe(7 + 12 + 18 + 18);

    // Delete the original and the copy
    doc = deleteFixtures(doc, ["c", duplicated.ids[0]]);
    quantities = computeQuantities(doc);
    expect(quantities.count).toBe(2);
    expect(quantities.wattage).toBe(7 + 12);
  });
});

describe("formatWattage", () => {
  it("formats whole and fractional watts", () => {
    expect(formatWattage(0)).toBe("0 W");
    expect(formatWattage(26)).toBe("26 W");
    expect(formatWattage(7.5)).toBe("7.5 W");
    expect(formatWattage(7.54)).toBe("7.5 W");
  });
});

describe("findFixture", () => {
  it("finds a fixture by id", () => {
    const doc = docWith(["a", "b"]);
    expect(findFixture(doc, "b")?.id).toBe("b");
    expect(findFixture(doc, "missing")).toBeUndefined();
  });
});
