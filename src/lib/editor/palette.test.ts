import { describe, expect, it } from "vitest";
import {
  FIXED_20_PALETTE,
  DEFAULT_PALETTE_COLOR,
  getPaletteColorByIndex,
  findPaletteColorByHex,
  computeAutomaticFixtureColor,
} from "./palette";
import type { FixtureInstance } from "./types";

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
    const crimson = findPaletteColorByHex("#e11d48");
    expect(crimson?.name).toBe("Rose Crimson");
    expect(crimson?.index).toBe(1);

    const sapphire = findPaletteColorByHex("#2563eb");
    expect(sapphire?.name).toBe("Sapphire Blue");
    expect(sapphire?.index).toBe(10);

    const unknown = findPaletteColorByHex("#000000");
    expect(unknown).toBeUndefined();
  });
});

describe("Sequential Automatic Fixture Color Assignment", () => {
  it("assigns Color 1 (#E11D48) for the very first fixture", () => {
    const result = computeAutomaticFixtureColor({
      existingFixtures: [],
    });
    expect(result.hex).toBe(DEFAULT_PALETTE_COLOR.hex);
    expect(result.hex).toBe("#E11D48");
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

  it("reuses the freed color when an intermediate fixture is deleted", () => {
    // 3 fixtures with Color 1, Color 2, Color 3
    const f1 = createMockFixture("f1", 100, 100, FIXED_20_PALETTE[0].hex);
    // f2 was Color 2, now deleted
    const f3 = createMockFixture("f3", 300, 100, FIXED_20_PALETTE[2].hex);

    // Delete f2: remaining are f1 (Color 1) and f3 (Color 3)
    const afterDelete = [f1, f3];

    // Adding next fixture should pick the next available color: Color 2!
    const nextResult = computeAutomaticFixtureColor({
      existingFixtures: afterDelete,
    });

    expect(nextResult.paletteIndex).toBe(2);
    expect(nextResult.hex).toBe(FIXED_20_PALETTE[1].hex);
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
  });
});

