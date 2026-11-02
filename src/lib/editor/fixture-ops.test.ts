import { describe, expect, it } from "vitest";
import {
  addFixture,
  alignFixtures,
  createFixtureFromCatalog,
  createFixtureId,
  deleteFixtures,
  distributeFixtures,
  duplicateFixtures,
  getFixtureBounds,
  getFixtureHalfDimensions,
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
    expect(fixture.wattage).toBe(downlight.wattages[0]);
    expect(fixture.symbol).toBe(downlight.symbol);
    // Coordinates are rounded plan units, not screen pixels.
    expect(fixture.x).toBe(123.46);
    expect(fixture.y).toBe(78.9);
  });

  it("applies the selected wattage, finish and CCT on placement", () => {
    const multiVariant = {
      ...downlight,
      id: "multi-variant",
      model: "DL-Multi",
      wattages: [7, 12],
    };
    const fixture = createFixtureFromCatalog(
      multiVariant,
      { x: 0, y: 0 },
      "fx_multi",
      undefined,
      { wattage: 12, finish: "Black", cct: "4000K" },
    );
    expect(fixture.wattage).toBe(12);
    expect(fixture.finish).toBe("Black");
    expect(fixture.cct).toBe("4000K");
    // Automation is no longer inherited from the library.
    expect(fixture.isAutomated).toBe(false);
  });

  it("defaults finish and CCT when no placement options are supplied", () => {
    const fixture = createFixtureFromCatalog(downlight, { x: 0, y: 0 }, "fx_default");
    expect(fixture.finish).toBe("White");
    expect(fixture.cct).toBe("3000K");
    expect(fixture.wattage).toBe(downlight.wattages[0]);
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
    expect(next.fixtures[1].wattage).toBe(downlight.wattages[0]);
    expect(doc.fixtures[0].wattage).toBe(downlight.wattages[0]);
  });

  it("patches every fixture in a selection", () => {
    const doc = makeDoc(3);
    const next = updateFixtures(doc, ["fx_0", "fx_2"], { cct: "4000K" });
    expect(next.fixtures[0].cct).toBe("4000K");
    expect(next.fixtures[1].cct).toBe("3000K");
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

describe("fixture bounds and dimensions", () => {
  it("calculates accurate half dimensions and bounding boxes for all fixture symbols", () => {
    expect(getFixtureHalfDimensions("spot")).toEqual({ halfWidth: 9, halfHeight: 9, width: 18, height: 18 });
    expect(getFixtureHalfDimensions("batten")).toEqual({ halfWidth: 14, halfHeight: 5, width: 28, height: 10 });
    expect(getFixtureHalfDimensions("emergency")).toEqual({ halfWidth: 12, halfHeight: 8, width: 24, height: 16 });
    expect(getFixtureHalfDimensions("flood")).toEqual({ halfWidth: 11, halfHeight: 7, width: 22, height: 14 });
    expect(getFixtureHalfDimensions("downlight")).toEqual({ halfWidth: 14, halfHeight: 14, width: 28, height: 28 });

    const fx: FixtureInstance = {
      id: "fx_sample",
      typeId: "dev-test",
      model: "Linear 28W",
      wattage: 28,
      finish: "White",
      cct: "4000K",
      color: "#ffffff",
      symbol: "batten",
      x: 100,
      y: 200,
    };
    const bounds = getFixtureBounds(fx);
    expect(bounds).toEqual({
      left: 86,
      right: 114,
      top: 195,
      bottom: 205,
      width: 28,
      height: 10,
      centerX: 100,
      centerY: 200,
    });
  });

  it("handles 90-degree and 270-degree rotation when computing symbol dimensions and bounds", () => {
    // Batten is normally 28 wide by 10 high (halfWidth: 14, halfHeight: 5).
    // When rotated 90 degrees, it becomes 10 wide by 28 high (halfWidth: 5, halfHeight: 14).
    expect(getFixtureHalfDimensions("batten", 90)).toEqual({
      halfWidth: 5,
      halfHeight: 14,
      width: 10,
      height: 28,
    });
    expect(getFixtureHalfDimensions("batten", 270)).toEqual({
      halfWidth: 5,
      halfHeight: 14,
      width: 10,
      height: 28,
    });

    const rotatedFx: FixtureInstance & { rotation: number } = {
      id: "fx_rotated",
      typeId: "dev-test",
      model: "Linear 28W Rotated",
      wattage: 28,
      finish: "White",
      cct: "4000K",
      color: "#ffffff",
      symbol: "batten",
      x: 100,
      y: 200,
      rotation: 90,
    };
    const bounds = getFixtureBounds(rotatedFx as unknown as FixtureInstance);
    expect(bounds).toEqual({
      left: 95,
      right: 105,
      top: 186,
      bottom: 214,
      width: 10,
      height: 28,
      centerX: 100,
      centerY: 200,
    });
  });
});

describe("alignment tools (Phase 8C)", () => {
  function makeMixedAlignmentDoc(): EditorDoc {
    return {
      fixtures: [
        {
          id: "fx_1",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 12,
          finish: "White",
          cct: "3000K",
          color: "#f59e0b",
          symbol: "downlight", // halfWidth: 14, halfHeight: 14 => left: 86, right: 114, top: 186, bottom: 214
          x: 100,
          y: 200,
          isAutomated: true,
        },
        {
          id: "fx_2",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 15,
          finish: "Black",
          cct: "4000K",
          color: "#10b981",
          symbol: "spot", // halfWidth: 9, halfHeight: 9 => left: 241, right: 259, top: 341, bottom: 359
          x: 250,
          y: 350,
          isAutomated: false,
        },
        {
          id: "fx_3",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 18,
          finish: "Brass",
          cct: "2700K",
          color: "#6366f1",
          symbol: "batten", // halfWidth: 14, halfHeight: 5 => left: 386, right: 414, top: 495, bottom: 505
          x: 400,
          y: 500,
          isAutomated: true,
        },
        {
          id: "fx_other",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#f59e0b",
          symbol: "downlight",
          x: 999,
          y: 888,
        },
      ],
    };
  }

  function makeHomogeneousAlignmentDoc(): EditorDoc {
    return {
      fixtures: [
        {
          id: "fx_a",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 100,
          y: 200,
        },
        {
          id: "fx_b",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 250,
          y: 350,
        },
        {
          id: "fx_c",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 400,
          y: 500,
        },
      ],
    };
  }

  it("aligns left to the leftmost bounding edge across mixed fixture types", () => {
    const doc = makeMixedAlignmentDoc();
    const next = alignFixtures(doc, ["fx_1", "fx_2", "fx_3"], "left");

    // Bounding min left is 86 (fx_1 at 100 - 14 = 86)
    // fx_1: halfWidth 14 => new x = 86 + 14 = 100
    // fx_2: halfWidth 9  => new x = 86 + 9  = 95
    // fx_3: halfWidth 14 => new x = 86 + 14 = 100
    expect(next.fixtures[0].x).toBe(100);
    expect(next.fixtures[1].x).toBe(95);
    expect(next.fixtures[2].x).toBe(100);

    // Every fixture's left visual edge is now exactly aligned to 86
    expect(getFixtureBounds(next.fixtures[0]).left).toBe(86);
    expect(getFixtureBounds(next.fixtures[1]).left).toBe(86);
    expect(getFixtureBounds(next.fixtures[2]).left).toBe(86);

    // Y coordinates untouched
    expect(next.fixtures[0].y).toBe(200);
    expect(next.fixtures[1].y).toBe(350);
    expect(next.fixtures[2].y).toBe(500);
    // Unselected fixture untouched
    expect(next.fixtures[3].x).toBe(999);
    expect(next.fixtures[3].y).toBe(888);
  });

  it("aligns horizontal center to the center of the bounding envelope", () => {
    const doc = makeMixedAlignmentDoc();
    // left = 86, right = 414 => center = (86 + 414) / 2 = 250
    const next = alignFixtures(doc, ["fx_1", "fx_2", "fx_3"], "center");

    expect(next.fixtures[0].x).toBe(250);
    expect(next.fixtures[1].x).toBe(250);
    expect(next.fixtures[2].x).toBe(250);
    expect(getFixtureBounds(next.fixtures[0]).centerX).toBe(250);
    expect(getFixtureBounds(next.fixtures[1]).centerX).toBe(250);
    expect(getFixtureBounds(next.fixtures[2]).centerX).toBe(250);
  });

  it("aligns right to the rightmost bounding edge across mixed fixture types", () => {
    const doc = makeMixedAlignmentDoc();
    // max right = 414
    // fx_1: halfWidth 14 => new x = 414 - 14 = 400
    // fx_2: halfWidth 9  => new x = 414 - 9  = 405
    // fx_3: halfWidth 14 => new x = 414 - 14 = 400
    const next = alignFixtures(doc, ["fx_1", "fx_2", "fx_3"], "right");

    expect(next.fixtures[0].x).toBe(400);
    expect(next.fixtures[1].x).toBe(405);
    expect(next.fixtures[2].x).toBe(400);

    // Every fixture's right visual edge is now aligned to 414
    expect(getFixtureBounds(next.fixtures[0]).right).toBe(414);
    expect(getFixtureBounds(next.fixtures[1]).right).toBe(414);
    expect(getFixtureBounds(next.fixtures[2]).right).toBe(414);
  });

  it("aligns top to the topmost bounding edge across mixed fixture types", () => {
    const doc = makeMixedAlignmentDoc();
    // min top = 186 (fx_1 at 200 - 14 = 186)
    // fx_1: halfHeight 14 => new y = 186 + 14 = 200
    // fx_2: halfHeight 9  => new y = 186 + 9  = 195
    // fx_3: halfHeight 5  => new y = 186 + 5  = 191
    const next = alignFixtures(doc, ["fx_1", "fx_2", "fx_3"], "top");

    expect(next.fixtures[0].y).toBe(200);
    expect(next.fixtures[1].y).toBe(195);
    expect(next.fixtures[2].y).toBe(191);

    // Every fixture's top visual edge is now aligned to 186
    expect(getFixtureBounds(next.fixtures[0]).top).toBe(186);
    expect(getFixtureBounds(next.fixtures[1]).top).toBe(186);
    expect(getFixtureBounds(next.fixtures[2]).top).toBe(186);

    // X coordinates untouched
    expect(next.fixtures[0].x).toBe(100);
    expect(next.fixtures[1].x).toBe(250);
    expect(next.fixtures[2].x).toBe(400);
  });

  it("aligns vertical middle to the midpoint of top and bottom envelope", () => {
    const doc = makeMixedAlignmentDoc();
    // min top = 186, max bottom = 505 => middle = (186 + 505) / 2 = 345.5
    const next = alignFixtures(doc, ["fx_1", "fx_2", "fx_3"], "middle");

    expect(next.fixtures[0].y).toBe(345.5);
    expect(next.fixtures[1].y).toBe(345.5);
    expect(next.fixtures[2].y).toBe(345.5);
    expect(getFixtureBounds(next.fixtures[0]).centerY).toBe(345.5);
    expect(getFixtureBounds(next.fixtures[1]).centerY).toBe(345.5);
    expect(getFixtureBounds(next.fixtures[2]).centerY).toBe(345.5);
  });

  it("aligns bottom to the bottommost bounding edge across mixed fixture types", () => {
    const doc = makeMixedAlignmentDoc();
    // max bottom = 505
    // fx_1: halfHeight 14 => new y = 505 - 14 = 491
    // fx_2: halfHeight 9  => new y = 505 - 9  = 496
    // fx_3: halfHeight 5  => new y = 505 - 5  = 500
    const next = alignFixtures(doc, ["fx_1", "fx_2", "fx_3"], "bottom");

    expect(next.fixtures[0].y).toBe(491);
    expect(next.fixtures[1].y).toBe(496);
    expect(next.fixtures[2].y).toBe(500);

    // Every fixture's bottom visual edge is now aligned to 505
    expect(getFixtureBounds(next.fixtures[0]).bottom).toBe(505);
    expect(getFixtureBounds(next.fixtures[1]).bottom).toBe(505);
    expect(getFixtureBounds(next.fixtures[2]).bottom).toBe(505);
  });

  it("aligns identical fixture types cleanly on all 6 axes", () => {
    const doc = makeHomogeneousAlignmentDoc();

    // Left
    const left = alignFixtures(doc, ["fx_a", "fx_b", "fx_c"], "left");
    expect(left.fixtures.map((f) => f.x)).toEqual([100, 100, 100]);

    // Center
    const center = alignFixtures(doc, ["fx_a", "fx_b", "fx_c"], "center");
    expect(center.fixtures.map((f) => f.x)).toEqual([250, 250, 250]);

    // Right
    const right = alignFixtures(doc, ["fx_a", "fx_b", "fx_c"], "right");
    expect(right.fixtures.map((f) => f.x)).toEqual([400, 400, 400]);

    // Top
    const top = alignFixtures(doc, ["fx_a", "fx_b", "fx_c"], "top");
    expect(top.fixtures.map((f) => f.y)).toEqual([200, 200, 200]);

    // Middle
    const middle = alignFixtures(doc, ["fx_a", "fx_b", "fx_c"], "middle");
    expect(middle.fixtures.map((f) => f.y)).toEqual([350, 350, 350]);

    // Bottom
    const bottom = alignFixtures(doc, ["fx_a", "fx_b", "fx_c"], "bottom");
    expect(bottom.fixtures.map((f) => f.y)).toEqual([500, 500, 500]);
  });

  it("aligns mixed fixtures with 90-degree rotated symbols according to visual bounds", () => {
    // fx_a: downlight at (100, 100), bounds: left 86, right 114, top 86, bottom 114
    // fx_b: batten rotated 90deg at (200, 200). Normal batten is 28x10. Rotated 90deg is 10x28 (halfWidth: 5, halfHeight: 14).
    // Bounds for fx_b: left 195, right 205, top 186, bottom 214.
    const doc: EditorDoc = {
      fixtures: [
        {
          id: "fx_a",
          typeId: downlight.id,
          model: downlight.model,
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 100,
          y: 100,
        },
        {
          id: "fx_b",
          typeId: "dev-batten",
          model: "Batten 28W",
          wattage: 28,
          finish: "White",
          cct: "4000K",
          color: "#fff",
          symbol: "batten",
          x: 200,
          y: 200,
          rotation: 90,
        } as unknown as FixtureInstance,
      ],
    };

    // Align Left: leftmost edge is 86 (fx_a).
    // fx_a gets x = 86 + 14 = 100.
    // fx_b gets x = 86 + 5 = 91.
    const leftAligned = alignFixtures(doc, ["fx_a", "fx_b"], "left");
    expect(leftAligned.fixtures[0].x).toBe(100);
    expect(leftAligned.fixtures[1].x).toBe(91);
    expect(getFixtureBounds(leftAligned.fixtures[0]).left).toBe(86);
    expect(getFixtureBounds(leftAligned.fixtures[1]).left).toBe(86);

    // Align Right: rightmost edge is 205 (fx_b).
    // fx_a gets x = 205 - 14 = 191.
    // fx_b gets x = 205 - 5 = 200.
    const rightAligned = alignFixtures(doc, ["fx_a", "fx_b"], "right");
    expect(rightAligned.fixtures[0].x).toBe(191);
    expect(rightAligned.fixtures[1].x).toBe(200);
    expect(getFixtureBounds(rightAligned.fixtures[0]).right).toBe(205);
    expect(getFixtureBounds(rightAligned.fixtures[1]).right).toBe(205);
  });

  it("preserves all non-position metadata during alignment", () => {
    const doc = makeMixedAlignmentDoc();
    const next = alignFixtures(doc, ["fx_1", "fx_2"], "left");
    const f1 = next.fixtures[0];

    expect(f1.id).toBe("fx_1");
    expect(f1.typeId).toBe(downlight.id);
    expect(f1.model).toBe(downlight.model);
    expect(f1.wattage).toBe(12);
    expect(f1.finish).toBe("White");
    expect(f1.cct).toBe("3000K");
    expect(f1.color).toBe("#f59e0b");
    expect(f1.symbol).toBe("downlight");
    expect(f1.isAutomated).toBe(true);
  });

  it("returns doc unchanged when fewer than 2 fixtures are selected", () => {
    const doc = makeMixedAlignmentDoc();
    expect(alignFixtures(doc, [], "left")).toBe(doc);
    expect(alignFixtures(doc, ["fx_1"], "left")).toBe(doc);
    expect(alignFixtures(doc, ["nonexistent_1", "nonexistent_2"], "left")).toBe(doc);
  });

  it("is a no-op returning the same doc reference when already aligned", () => {
    // fx_1 (downlight, hw 14) at x: 100 has left edge = 86
    // fx_2 (spot, hw 9) at x: 95 has left edge = 86
    const doc: EditorDoc = {
      fixtures: [
        { ...makeMixedAlignmentDoc().fixtures[0], x: 100 },
        { ...makeMixedAlignmentDoc().fixtures[1], x: 95 },
      ],
    };
    const next = alignFixtures(doc, ["fx_1", "fx_2"], "left");
    expect(next).toBe(doc);
  });
});

describe("distribution tools (Phase 8C)", () => {
  function makeDistDoc(): EditorDoc {
    return {
      fixtures: [
        {
          id: "fx_A",
          typeId: "t1",
          model: "Model A",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 100,
          y: 50,
        },
        {
          id: "fx_B",
          typeId: "t1",
          model: "Model B",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 180, // uneven
          y: 200,
        },
        {
          id: "fx_C",
          typeId: "t1",
          model: "Model C",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 220, // uneven
          y: 350,
        },
        {
          id: "fx_D",
          typeId: "t1",
          model: "Model D",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 400,
          y: 500,
        },
        {
          id: "fx_unselected",
          typeId: "t1",
          model: "Unselected",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#fff",
          symbol: "downlight",
          x: 999,
          y: 999,
        },
      ],
    };
  }

  it("distributes 4 fixtures horizontally keeping outermost fixed", () => {
    const doc = makeDistDoc();
    // minX = 100 (fx_A), maxX = 400 (fx_D). Total span = 300. Step = 300 / 3 = 100.
    // Expected x: fx_A=100, fx_B=200, fx_C=300, fx_D=400.
    const next = distributeFixtures(doc, ["fx_D", "fx_A", "fx_C", "fx_B"], "horizontal");

    expect(next.fixtures[0].x).toBe(100); // fx_A fixed
    expect(next.fixtures[1].x).toBe(200); // fx_B evenly spaced
    expect(next.fixtures[2].x).toBe(300); // fx_C evenly spaced
    expect(next.fixtures[3].x).toBe(400); // fx_D fixed

    // Y coordinates untouched
    expect(next.fixtures[0].y).toBe(50);
    expect(next.fixtures[1].y).toBe(200);
    expect(next.fixtures[2].y).toBe(350);
    expect(next.fixtures[3].y).toBe(500);

    // Unselected fixture untouched
    expect(next.fixtures[4].x).toBe(999);
  });

  it("distributes 4 fixtures vertically keeping outermost fixed", () => {
    const doc = makeDistDoc();
    // minY = 50 (fx_A), maxY = 500 (fx_D). Total span = 450. Step = 450 / 3 = 150.
    // Expected y: fx_A=50, fx_B=200, fx_C=350, fx_D=500.
    // In this doc, fx_B is 200, fx_C is 350. Let's make one uneven first.
    const unevenDoc: EditorDoc = {
      fixtures: [
        { ...doc.fixtures[0], y: 50 },
        { ...doc.fixtures[1], y: 120 }, // uneven
        { ...doc.fixtures[2], y: 410 }, // uneven
        { ...doc.fixtures[3], y: 500 },
        doc.fixtures[4],
      ],
    };

    const next = distributeFixtures(
      unevenDoc,
      ["fx_A", "fx_B", "fx_C", "fx_D"],
      "vertical",
    );

    expect(next.fixtures[0].y).toBe(50); // fixed
    expect(next.fixtures[1].y).toBe(200); // 50 + 150
    expect(next.fixtures[2].y).toBe(350); // 50 + 300
    expect(next.fixtures[3].y).toBe(500); // fixed

    // X coordinates untouched
    expect(next.fixtures[0].x).toBe(100);
    expect(next.fixtures[1].x).toBe(180);
    expect(next.fixtures[2].x).toBe(220);
    expect(next.fixtures[3].x).toBe(400);
  });

  it("handles out-of-order selection array by sorting actual positions first", () => {
    const doc = makeDistDoc();
    // Input IDs in reverse order
    const next = distributeFixtures(doc, ["fx_D", "fx_C", "fx_B", "fx_A"], "horizontal");

    expect(next.fixtures[0].x).toBe(100);
    expect(next.fixtures[1].x).toBe(200);
    expect(next.fixtures[2].x).toBe(300);
    expect(next.fixtures[3].x).toBe(400);
  });

  it("returns doc unchanged when fewer than 3 fixtures are selected", () => {
    const doc = makeDistDoc();
    expect(distributeFixtures(doc, [], "horizontal")).toBe(doc);
    expect(distributeFixtures(doc, ["fx_A"], "horizontal")).toBe(doc);
    expect(distributeFixtures(doc, ["fx_A", "fx_B"], "horizontal")).toBe(doc);
  });

  it("is a no-op returning same doc when all selected fixtures share identical coordinate", () => {
    const doc: EditorDoc = {
      fixtures: [
        { ...makeDistDoc().fixtures[0], x: 100 },
        { ...makeDistDoc().fixtures[1], x: 100 },
        { ...makeDistDoc().fixtures[2], x: 100 },
      ],
    };
    expect(distributeFixtures(doc, ["fx_A", "fx_B", "fx_C"], "horizontal")).toBe(doc);
  });

  it("is a no-op returning same doc when fixtures are already evenly distributed", () => {
    const doc: EditorDoc = {
      fixtures: [
        { ...makeDistDoc().fixtures[0], x: 100 },
        { ...makeDistDoc().fixtures[1], x: 200 },
        { ...makeDistDoc().fixtures[2], x: 300 },
      ],
    };
    const next = distributeFixtures(doc, ["fx_A", "fx_B", "fx_C"], "horizontal");
    expect(next).toBe(doc);
  });
});
