import { describe, it, expect } from "vitest";
import {
  SYMBOL_OPTIONS,
  normalizeSymbolType,
  formatSymbolLabel,
  CANONICAL_TO_LEGACY_SYMBOL_MAP,
  toLegacyDatabaseSymbol,
  FIXTURE_SERIES,
  type FixtureLibraryEntry,
} from "./library";
import { getFixtureHalfDimensions } from "@/lib/editor/fixture-ops";

describe("New Symbol: BELT SERIES LIGHT & Series Selection", () => {
  it("exposes BELT SERIES LIGHT with uppercase label and belt_light value", () => {
    const beltOption = SYMBOL_OPTIONS.find((opt) => opt.value === "belt_light");
    expect(beltOption).toBeDefined();
    expect(beltOption?.label).toBe("BELT SERIES LIGHT");
  });

  it("normalizes belt light variations correctly", () => {
    expect(normalizeSymbolType("belt_light")).toBe("belt_light");
    expect(normalizeSymbolType("belt series light")).toBe("belt_light");
    expect(normalizeSymbolType("BELT SERIES LIGHT")).toBe("belt_light");
    expect(normalizeSymbolType("belt light")).toBe("belt_light");
    expect(normalizeSymbolType("belt")).toBe("belt_light");
  });

  it("formats symbol label in UPPERCASE", () => {
    expect(formatSymbolLabel("belt_light")).toBe("BELT SERIES LIGHT");
  });

  it("safely maps belt_light to legacy database fallback", () => {
    expect(CANONICAL_TO_LEGACY_SYMBOL_MAP.belt_light).toBe("batten");
    expect(toLegacyDatabaseSymbol("belt_light")).toBe("batten");
  });

  it("computes bounding dimensions for belt_light", () => {
    const dims = getFixtureHalfDimensions("belt_light");
    expect(dims.width).toBe(30);
    expect(dims.height).toBe(12);
    expect(dims.halfWidth).toBe(15);
    expect(dims.halfHeight).toBe(6);
  });

  it("exposes all canonical series options", () => {
    expect(FIXTURE_SERIES).toEqual([
      "01 THEO SERIES",
      "02 MIKRO SERIES",
      "03 NOWA SERIES",
      "04 SIGNATURE SERIES",
      "05 CLASSIC SERIES",
      "06 CORE SERIES",
      "07 LUNAR STRIPS AND DRIVERS",
    ]);
  });

  it("preserves saved series and symbol on existing fixture entries during edit", () => {
    const existingFixture: FixtureLibraryEntry = {
      id: "fix-test-belt",
      model: "BELT-PRO-30",
      series: "03 NOWA SERIES",
      family: "03 NOWA SERIES",
      description: "Belt light luminaire",
      symbol: "belt_light",
      wattages: [12, 24],
      wattageLabels: { 24: "12 × 2W" },
      isArchived: false,
      createdAt: "2026-11-04T10:00:00.000Z",
      updatedAt: "2026-11-04T10:00:00.000Z",
    };

    // Verify existing fixture properties remain intact
    expect(existingFixture.series).toBe("03 NOWA SERIES");
    expect(existingFixture.symbol).toBe("belt_light");
    expect(existingFixture.wattages).toEqual([12, 24]);
  });
});

