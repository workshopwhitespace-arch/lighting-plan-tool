import { describe, expect, it } from "vitest";
import {
  FIXED_20_PALETTE,
  BALANCED_20_PALETTE,
  PALETTE_DISPLAY_ORDER,
  DEFAULT_PALETTE_COLOR,
  getPaletteColorByIndex,
  findPaletteColorByHex,
  getModelWattageKey,
  hexToRgb,
  computeAutomaticFixtureColor,
  shiftSequentialPaletteColor,
} from "./palette";
import {
  applyVariantColorMappingToDoc,
  applyVariantColorMappingToOtherFloors,
} from "./fixture-ops";
import type { EditorDoc, FixtureInstance } from "./types";
import type { Floor } from "@/lib/projects";

function createMockFixture(id: string, x: number, y: number, color: string): FixtureInstance {
  return {
    id,
    typeId: "test-type",
    model: "Test Light",
    wattage: 10,
    finish: "White",
    cct: "3000K",
    color,
    symbol: "downlight",
    x,
    y,
  };
}

describe("Fixed 20-Color Palette (Phase 8E)", () => {
  it("contains exactly 20 predefined colors", () => {
    expect(FIXED_20_PALETTE).toHaveLength(20);
  });

  it("has unique 1-based indices from 1 to 20", () => {
    const indices = FIXED_20_PALETTE.map((c) => c.index);
    expect(indices).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });

  it("has distinct, valid HEX colors", () => {
    const hexes = new Set(FIXED_20_PALETTE.map((c) => c.hex.toUpperCase()));
    expect(hexes.size).toBe(20);
    for (const color of FIXED_20_PALETTE) {
      expect(color.hex).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(color.name.length).toBeGreaterThan(0);
    }
  });

  it("retrieves colors by index and wraps safely", () => {
    expect(getPaletteColorByIndex(1)).toBe(FIXED_20_PALETTE[0]);
    expect(getPaletteColorByIndex(20)).toBe(FIXED_20_PALETTE[19]);
    expect(getPaletteColorByIndex(21)).toBe(FIXED_20_PALETTE[0]);
    expect(getPaletteColorByIndex(0)).toBe(FIXED_20_PALETTE[19]);
  });

  it("finds colors by HEX case-insensitively", () => {
    const rose = findPaletteColorByHex("#e06d85");
    expect(rose?.name).toBe("Pastel Rose");
    expect(rose?.index).toBe(5);

    const sage = findPaletteColorByHex("#82a066");
    expect(sage?.name).toBe("Pastel Sage");
    expect(sage?.index).toBe(1);

    const unknown = findPaletteColorByHex("#000000");
    expect(unknown).toBeUndefined();
  });
});

describe("Sequential Automatic Fixture Color Assignment", () => {
  it("assigns Color 1 (#82A066) for the very first fixture", () => {
    const result = computeAutomaticFixtureColor({
      existingFixtures: [],
    });
    expect(result.hex).toBe(DEFAULT_PALETTE_COLOR.hex);
    expect(result.hex).toBe("#82A066");
    expect(result.paletteIndex).toBe(1);
    expect(result.colorMode).toBe("auto");
    expect(result.isAllAssigned).toBe(false);
  });

  it("assigns colors sequentially from 1 to 20 in configured order", () => {
    const fixtures: FixtureInstance[] = [];

    for (let i = 1; i <= 20; i++) {
      const result = computeAutomaticFixtureColor({
        existingFixtures: fixtures,
      });

      expect(result.paletteIndex).toBe(i);
      expect(result.hex).toBe(FIXED_20_PALETTE[i - 1].hex);
      expect(result.isAllAssigned).toBe(false);

      fixtures.push(createMockFixture(`f${i}`, i * 50, i * 50, result.hex));
    }
  });

  it("assigns sequential colors even when fixtures are physically adjacent", () => {
    // Adjacent fixtures must strictly follow sequential order without skipping or jumping
    const f1 = createMockFixture("f1", 100, 100, FIXED_20_PALETTE[0].hex);
    const result = computeAutomaticFixtureColor({
      targetPoint: { x: 105, y: 105 }, // immediately adjacent to f1
      existingFixtures: [f1],
    });

    expect(result.paletteIndex).toBe(2);
    expect(result.hex).toBe(FIXED_20_PALETTE[1].hex);
  });

  it("advances strictly forward from last assigned sequence when an intermediate fixture is deleted", () => {
    // 3 fixtures with Color 1, Color 2, Color 3
    const f1 = createMockFixture("f1", 100, 100, FIXED_20_PALETTE[0].hex);
    // f2 was Color 2, now deleted
    const f3 = createMockFixture("f3", 300, 100, FIXED_20_PALETTE[2].hex);

    // Delete f2: remaining are f1 (Color 1) and f3 (Color 3)
    const afterDelete = [f1, f3];

    // Adding next fixture must advance sequentially based on last assigned sequence (3 -> 4), never backward to 2
    const nextResult = computeAutomaticFixtureColor({
      existingFixtures: afterDelete,
    });

    expect(nextResult.paletteIndex).toBe(4);
    expect(nextResult.hex).toBe(FIXED_20_PALETTE[3].hex);
  });

  it("shows fallback warning when all 20 colors are already assigned", () => {
    const all20 = Array.from({ length: 20 }, (_, i) =>
      createMockFixture(`f${i + 1}`, i * 50, 0, FIXED_20_PALETTE[i].hex),
    );

    const result = computeAutomaticFixtureColor({
      existingFixtures: all20,
    });

    expect(result.isAllAssigned).toBe(true);
    expect(result.warning).toBeDefined();
    // Deterministic fallback wraps to Color 1
    expect(result.paletteIndex).toBe(1);
    expect(result.hex).toBe(FIXED_20_PALETTE[0].hex);

    // Subsequent placements advance sequentially 20 -> 1 -> 2 -> 3 even across another floor
    const f21 = createMockFixture("f21", 1050, 0, result.hex);
    f21.paletteIndex = result.paletteIndex;
    f21.creationIndex = 21;
    const f22Result = computeAutomaticFixtureColor({
      existingFixtures: [f21],
      entry: { id: "new-22", model: "NEW-22" },
      wattage: 10,
      projectFloors: [{ fixtures: all20 }],
      lastColorSequence: result.nextColorSequence,
    });
    expect(f22Result.paletteIndex).toBe(2);
    expect(f22Result.hex).toBe(FIXED_20_PALETTE[1].hex);
  });

  it("assigns distinct sequential colors to different wattage variants of the same fixture model and never jumps backward for removed variants", () => {
    const spark1: FixtureInstance = {
      ...createMockFixture("fx-1", 100, 100, FIXED_20_PALETTE[0].hex),
      typeId: "spark",
      model: "SPARK",
      wattage: 1,
      paletteIndex: 1,
    };

    // SPARK 1W = Color 1 -> SPARK 3W gets Color 2, SPARK 7W gets Color 3, PROFILE LIGHT gets Color 4
    const assigned3 = computeAutomaticFixtureColor({
      existingFixtures: [spark1],
      entry: { id: "spark", model: "SPARK" },
      wattage: 3,
      modelColors: { "spark::1": { hex: FIXED_20_PALETTE[0].hex, paletteIndex: 1 } },
      lastColorSequence: 1,
    });
    expect(assigned3.paletteIndex).toBe(2);
    expect(assigned3.hex).toBe(FIXED_20_PALETTE[1].hex);

    const spark3: FixtureInstance = {
      ...spark1,
      id: "fx-2",
      wattage: 3,
      color: assigned3.hex,
      paletteIndex: assigned3.paletteIndex,
    };

    const assigned7 = computeAutomaticFixtureColor({
      existingFixtures: [spark1, spark3],
      entry: { id: "spark", model: "SPARK" },
      wattage: 7,
      modelColors: assigned3.modelColors,
      lastColorSequence: assigned3.nextColorSequence,
    });
    expect(assigned7.paletteIndex).toBe(3);
    expect(assigned7.hex).toBe(FIXED_20_PALETTE[2].hex);

    const assignedProfile = computeAutomaticFixtureColor({
      existingFixtures: [spark1, spark3],
      entry: { id: "profile", model: "PROFILE LIGHT" },
      wattage: 18,
      modelColors: assigned7.modelColors,
      lastColorSequence: assigned7.nextColorSequence,
    });
    expect(assignedProfile.paletteIndex).toBe(4);
    expect(assignedProfile.hex).toBe(FIXED_20_PALETTE[3].hex);

    // When all SPARK 1W instances are gone/deleted from project, re-adding SPARK 1W advances forward to Color 5 (never jumps back to Color 1)
    const readded1 = computeAutomaticFixtureColor({
      existingFixtures: [],
      entry: { id: "spark", model: "SPARK" },
      wattage: 1,
      modelColors: assignedProfile.modelColors,
      lastColorSequence: assignedProfile.nextColorSequence,
    });
    expect(readded1.paletteIndex).toBe(5);
    expect(readded1.hex).toBe(FIXED_20_PALETTE[4].hex);

    // On Floor 2, placing SPARK 3W shares active SPARK 3W's Color 2 from Floor 1
    const floor2Spark3 = computeAutomaticFixtureColor({
      existingFixtures: [],
      entry: { id: "spark", model: "SPARK" },
      wattage: 3,
      projectFloors: [
        {
          fixtures: [spark1, spark3],
          modelColors: assignedProfile.modelColors,
          colorSequence: assignedProfile.nextColorSequence,
        },
      ],
    });
    expect(floor2Spark3.paletteIndex).toBe(2);
    expect(floor2Spark3.hex).toBe(FIXED_20_PALETTE[1].hex);
  });
});

describe("Balanced 4x5 Palette Display Order", () => {
  it("contains the exact same 20 colors without altering hex values or indices", () => {
    expect(BALANCED_20_PALETTE).toHaveLength(20);
    expect(PALETTE_DISPLAY_ORDER).toHaveLength(20);

    const originalHexes = new Set(FIXED_20_PALETTE.map((c) => c.hex));
    const displayHexes = new Set(BALANCED_20_PALETTE.map((c) => c.hex));
    expect(displayHexes).toEqual(originalHexes);

    const displayIndices = new Set(BALANCED_20_PALETTE.map((c) => c.index));
    expect(displayIndices).toEqual(new Set(FIXED_20_PALETTE.map((c) => c.index)));
  });

  it("maintains strong perceptual contrast between all horizontal and vertical neighbors in the 4x5 grid", () => {
    const dist = (hexA: string, hexB: string) => {
      const [r1, g1, b1] = hexToRgb(hexA);
      const [r2, g2, b2] = hexToRgb(hexB);
      const rm = (r1 + r2) / 2;
      const dr = r1 - r2;
      const dg = g1 - g2;
      const db = b1 - b2;
      return Math.sqrt((2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db);
    };

    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 5; c++) {
        const idx = r * 5 + c;
        if (c + 1 < 5) {
          expect(dist(BALANCED_20_PALETTE[idx].hex, BALANCED_20_PALETTE[idx + 1].hex)).toBeGreaterThanOrEqual(150);
        }
        if (r + 1 < 4) {
          expect(dist(BALANCED_20_PALETTE[idx].hex, BALANCED_20_PALETTE[idx + 5].hex)).toBeGreaterThanOrEqual(150);
        }
      }
    }
  });
});

describe("Model + Wattage Color Mapping & Multi-Floor Propagation", () => {
  it("normalizes numeric and string wattage labels to identical variant keys", () => {
    expect(getModelWattageKey({ typeId: "spark", model: "SPARK", wattage: 12 })).toBe("spark::12");
    expect(getModelWattageKey({ typeId: "spark", model: "SPARK", wattageLabel: "12W" })).toBe("spark::12");
    expect(getModelWattageKey({ typeId: "spark", model: "SPARK" }, "12w")).toBe("spark::12");
  });

  it("updates only the targeted Model + Wattage variant across current doc and other floors without affecting other models or wattages", () => {
    const spark1: FixtureInstance = {
      ...createMockFixture("fx-1", 100, 100, FIXED_20_PALETTE[0].hex),
      typeId: "spark",
      model: "SPARK",
      wattage: 1,
      paletteIndex: 1,
      colorMode: "auto",
    };
    const spark3: FixtureInstance = {
      ...createMockFixture("fx-2", 200, 100, FIXED_20_PALETTE[1].hex),
      typeId: "spark",
      model: "SPARK",
      wattage: 3,
      paletteIndex: 2,
      colorMode: "auto",
    };
    const dion10: FixtureInstance = {
      ...createMockFixture("fx-4", 400, 100, FIXED_20_PALETTE[2].hex),
      typeId: "dion",
      model: "DION",
      wattage: 10,
      paletteIndex: 3,
      colorMode: "auto",
    };

    const doc: EditorDoc = {
      fixtures: [spark1, spark3, dion10],
      modelColors: {
        "spark::1": { hex: FIXED_20_PALETTE[0].hex, paletteIndex: 1 },
        "spark::3": { hex: FIXED_20_PALETTE[1].hex, paletteIndex: 2 },
        "dion::10": { hex: FIXED_20_PALETTE[2].hex, paletteIndex: 3 },
      },
    };

    // Select Color 7 (#C6625B Pastel Terracotta) for SPARK 1W only
    const chosen = FIXED_20_PALETTE[6];
    const updates = {
      "spark::1": {
        hex: chosen.hex,
        paletteIndex: chosen.index,
        colorMode: "manual" as const,
      },
    };

    const updatedDoc = applyVariantColorMappingToDoc(doc, updates);
    expect(updatedDoc.modelColors?.["spark::1"]).toEqual({ hex: chosen.hex, paletteIndex: chosen.index });
    expect(updatedDoc.fixtures.find((f) => f.id === "fx-1")?.color).toBe(chosen.hex);
    // SPARK 3W & DION 10W retain their own distinct colors
    expect(updatedDoc.fixtures.find((f) => f.id === "fx-2")?.color).toBe(FIXED_20_PALETTE[1].hex);
    expect(updatedDoc.fixtures.find((f) => f.id === "fx-4")?.color).toBe(FIXED_20_PALETTE[2].hex);
    expect(updatedDoc.modelColors?.["spark::3"]?.hex).toBe(FIXED_20_PALETTE[1].hex);

    // Multi-floor propagation updates Floor 2's SPARK 1W while leaving Floor 2's SPARK 3W intact
    const floor2: Floor = {
      id: "floor-2",
      name: "First Floor",
      fixtures: [
        { ...spark1, id: "fx-fl2-1" },
        { ...spark3, id: "fx-fl2-2" },
      ],
      modelColors: {
        "spark::1": { hex: FIXED_20_PALETTE[0].hex, paletteIndex: 1 },
        "spark::3": { hex: FIXED_20_PALETTE[1].hex, paletteIndex: 2 },
      },
    };

    const propagated = applyVariantColorMappingToOtherFloors(
      [{ id: "floor-1", name: "Ground", fixtures: updatedDoc.fixtures, modelColors: updatedDoc.modelColors }, floor2],
      "floor-1",
      updates,
    );
    expect(propagated.changed).toBe(true);
    expect(propagated.floors[1].modelColors?.["spark::1"]?.hex).toBe(chosen.hex);
    expect(propagated.floors[1].fixtures[0].color).toBe(chosen.hex);
    expect(propagated.floors[1].fixtures[1].color).toBe(FIXED_20_PALETTE[1].hex);
  });

  it("shifts through all 20 predefined colors sequentially (1 -> 2 -> ... -> 20 -> 1) without jumping backwards", () => {
    let currentColor = FIXED_20_PALETTE[0].hex;
    let currentIndex = 1;

    for (let step = 2; step <= 21; step++) {
      const expectedIndex = ((step - 1) % FIXED_20_PALETTE.length) + 1;
      const shifted = shiftSequentialPaletteColor({
        currentColor,
        currentPaletteIndex: currentIndex,
        existingFixtures: [],
        modelKey: `spark::${step}`,
      });
      expect(shifted.paletteIndex).toBe(expectedIndex);
      expect(shifted.hex).toBe(FIXED_20_PALETTE[expectedIndex - 1].hex);
      currentColor = shifted.hex;
      currentIndex = shifted.paletteIndex;
    }

    // Even when Color 1 is unused on the floor, shifting from Color 2 advances to Color 3 (never backward to 1)
    const forwardOnly = shiftSequentialPaletteColor({
      currentColor: FIXED_20_PALETTE[1].hex,
      currentPaletteIndex: 2,
      existingFixtures: [],
      modelKey: "spark::99",
    });
    expect(forwardOnly.paletteIndex).toBe(3);

    // Advances strictly based on the last assigned sequence (3 -> 4) when another fixture is at Color 3
    const occupied = [
      createMockFixture("other-1", 10, 10, FIXED_20_PALETTE[2].hex), // Color 3
    ];
    const skipped = shiftSequentialPaletteColor({
      currentColor: FIXED_20_PALETTE[0].hex,
      currentPaletteIndex: 1,
      existingFixtures: occupied,
      modelKey: "spark::100",
    });
    expect(skipped.paletteIndex).toBe(4);
  });
});

