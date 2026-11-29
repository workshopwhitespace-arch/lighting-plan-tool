import { describe, expect, it } from "vitest";
import {
  createFixtureVariant,
  DEFAULT_LIBRARY_FIXTURES,
  duplicateFixtureVariant,
  FIXTURE_SERIES,
  FIXTURE_SYMBOLS,
  formatSymbolLabel,
  formatWattages,
  normalizeSeries,
  normalizeSymbolType,
  normalizeWattages,
  parseFixtureLibrary,
  parseFixtureLibraryEntry,
  SYMBOL_OPTIONS,
} from "@/lib/fixtures/library";

describe("Fixture Library (Phase 8F)", () => {
  it("provides default starter fixtures matching the 6 series and 7 symbols", () => {
    expect(DEFAULT_LIBRARY_FIXTURES.length).toBeGreaterThan(4);
    const symbolsFound = new Set<string>();
    const seriesFound = new Set<string>();

    for (const fixture of DEFAULT_LIBRARY_FIXTURES) {
      expect(fixture.id).toBeTruthy();
      expect(fixture.model).toBeTruthy();
      expect(fixture.wattages.length).toBeGreaterThan(0);
      expect(fixture.wattages[0]).toBeGreaterThan(0);
      expect(fixture.symbol).toBeTruthy();
      expect(FIXTURE_SERIES).toContain(fixture.series);
      symbolsFound.add(fixture.symbol);
      seriesFound.add(fixture.series);
    }

    // Default starter library covers initial canonical series
    const initialSeries = [
      "01 THEO SERIES",
      "02 MIKRO SERIES",
      "03 NOWA SERIES",
      "04 SIGNATURE SERIES",
      "05 CLASSIC SERIES",
      "06 CORE SERIES",
    ];
    for (const s of initialSeries) {
      expect(seriesFound).toContain(s);
    }
  });

  it("exposes canonical series in strict fixed order", () => {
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

  it("exposes the technical symbol types and uppercase options", () => {
    expect(FIXTURE_SYMBOLS).toEqual([
      "trimless",
      "cob",
      "square_cob",
      "rectangle_cob",
      "downlight",
      "surface",
      "magnetic_track",
      "wall_washer",
      "laser_blade",
      "belt_light",
    ]);

    expect(SYMBOL_OPTIONS).toEqual([
      { value: "trimless", label: "TRIMLESS" },
      { value: "cob", label: "COB" },
      { value: "square_cob", label: "SQUARE COB" },
      { value: "rectangle_cob", label: "RECTENGLE COB" },
      { value: "downlight", label: "DOWN LIGHT" },
      { value: "surface", label: "SURFACE LIGHT" },
      { value: "magnetic_track", label: "MAGNETIC TRACK LIGHT" },
      { value: "wall_washer", label: "WALL WASHER" },
      { value: "laser_blade", label: "LASER BLADE (LINEAR LIGHT)" },
      { value: "belt_light", label: "BELT SERIES LIGHT" },
    ]);
  });

  it("normalizes legacy family names to canonical series", () => {
    expect(normalizeSeries("01 THEO SERIES")).toBe("01 THEO SERIES");
    expect(normalizeSeries("theo")).toBe("01 THEO SERIES");
    expect(normalizeSeries("Downlights")).toBe("01 THEO SERIES");
    expect(normalizeSeries("Track & Spotlights")).toBe("02 MIKRO SERIES");
    expect(normalizeSeries("Linear Luminaires")).toBe("03 NOWA SERIES");
    expect(normalizeSeries("Emergency & Safety")).toBe("04 SIGNATURE SERIES");
    expect(normalizeSeries("Exterior & Facade")).toBe("05 CLASSIC SERIES");
    expect(normalizeSeries("Pendants & Decorative")).toBe("06 CORE SERIES");
    expect(normalizeSeries("Pendants")).toBe("06 CORE SERIES");
    expect(normalizeSeries("07 LUNAR STRIPS AND DRIVERS")).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(normalizeSeries("lunar")).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(normalizeSeries("lunar strips and drivers")).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(normalizeSeries("07")).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(normalizeSeries("Linear")).toBe("03 NOWA SERIES");
    expect(normalizeSeries("")).toBe("01 THEO SERIES");
    expect(normalizeSeries(undefined)).toBe("01 THEO SERIES");
  });

  it("normalizes symbol types including legacy names", () => {
    expect(normalizeSymbolType("trimless")).toBe("trimless");
    expect(normalizeSymbolType("cob")).toBe("cob");
    expect(normalizeSymbolType("downlight")).toBe("downlight");
    expect(normalizeSymbolType("Down Light")).toBe("downlight");
    expect(normalizeSymbolType("surface")).toBe("surface");
    expect(normalizeSymbolType("magnetic_track")).toBe("magnetic_track");
    expect(normalizeSymbolType("Magnetic Track Light")).toBe("magnetic_track");
    expect(normalizeSymbolType("wall_washer")).toBe("wall_washer");
    expect(normalizeSymbolType("Wall Washer")).toBe("wall_washer");
    expect(normalizeSymbolType("laser_blade")).toBe("laser_blade");
    expect(normalizeSymbolType("Laser Blade (Linear Light)")).toBe("laser_blade");

    // Legacy mappings
    expect(normalizeSymbolType("spot")).toBe("cob");
    expect(normalizeSymbolType("batten")).toBe("laser_blade");
    expect(normalizeSymbolType("emergency")).toBe("surface");
    expect(normalizeSymbolType("flood")).toBe("wall_washer");
  });

  it("formats human-readable symbol labels in uppercase", () => {
    expect(formatSymbolLabel("trimless")).toBe("TRIMLESS");
    expect(formatSymbolLabel("cob")).toBe("COB");
    expect(formatSymbolLabel("square_cob")).toBe("SQUARE COB");
    expect(formatSymbolLabel("rectangle_cob")).toBe("RECTENGLE COB");
    expect(formatSymbolLabel("downlight")).toBe("DOWN LIGHT");
    expect(formatSymbolLabel("surface")).toBe("SURFACE LIGHT");
    expect(formatSymbolLabel("magnetic_track")).toBe("MAGNETIC TRACK LIGHT");
    expect(formatSymbolLabel("wall_washer")).toBe("WALL WASHER");
    expect(formatSymbolLabel("laser_blade")).toBe("LASER BLADE (LINEAR LIGHT)");
    expect(formatSymbolLabel("spot")).toBe("COB");
    expect(formatSymbolLabel("batten")).toBe("LASER BLADE (LINEAR LIGHT)");
  });

  it("normalizes wattage lists, sorting and de-duplicating", () => {
    expect(normalizeWattages([12, 7, 7, 9])).toEqual([7, 9, 12]);
    expect(normalizeWattages(15)).toEqual([15]);
    expect(normalizeWattages(["7", 9])).toEqual([7, 9]);
    expect(normalizeWattages([-3, 0, Number.NaN])).toEqual([]);
    expect(formatWattages([5, 7, 9])).toBe("5 W, 7 W, 9 W");
  });

  it("creates a new fixture variant with valid defaults", () => {
    const created = createFixtureVariant({
      series: "06 CORE SERIES",
      model: "PD-20W",
      description: "Modern brass pendant",
      wattages: [20, 30],
      symbol: "cob",
    });

    expect(created.id).toMatch(/^fix_/);
    expect(created.model).toBe("PD-20W");
    expect(created.series).toBe("06 CORE SERIES");
    expect(created.family).toBe("06 CORE SERIES");
    expect(created.wattages).toEqual([20, 30]);
    expect(created.isArchived).toBe(false);
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBeTruthy();
    // Library-level finish / CCT / colour / automation were intentionally removed.
    expect(created).not.toHaveProperty("finish");
    expect(created).not.toHaveProperty("cct");
    expect(created).not.toHaveProperty("color");
    expect(created).not.toHaveProperty("automationEligible");
  });

  it("duplicates an existing fixture variant", () => {
    const original = DEFAULT_LIBRARY_FIXTURES[0];
    const duplicated = duplicateFixtureVariant(original);

    expect(duplicated.id).not.toBe(original.id);
    expect(duplicated.model).toBe(`${original.model} (Copy)`);
    expect(duplicated.wattages).toEqual(original.wattages);
    expect(duplicated.series).toBe(original.series);
    expect(duplicated.symbol).toBe(original.symbol);
  });

  it("parses valid fixture library entries safely", () => {
    const raw = {
      id: "custom-1",
      family: "Linear",
      model: "LN-36W",
      wattage: 36,
      finish: "Anodized Black",
      cct: "4000K",
      color: "#111827",
      symbol: "batten",
      automationEligible: true,
    };

    const parsed = parseFixtureLibraryEntry(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.id).toBe("custom-1");
    expect(parsed?.model).toBe("LN-36W");
    // Legacy scalar wattage migrates to a one-item array.
    expect(parsed?.wattages).toEqual([36]);
    // Legacy family resolves to the canonical series.
    expect(parsed?.series).toBe("03 NOWA SERIES");
    // Legacy symbol resolves to canonical symbol.
    expect(parsed?.symbol).toBe("laser_blade");
    // Removed library-level fields are not carried forward.
    expect(parsed).not.toHaveProperty("finish");
    expect(parsed).not.toHaveProperty("cct");
    expect(parsed).not.toHaveProperty("color");
    expect(parsed).not.toHaveProperty("automationEligible");
  });

  it("migrates multi-wattage arrays and keeps every variant", () => {
    const parsed = parseFixtureLibraryEntry({
      id: "custom-2",
      series: "01 THEO SERIES",
      model: "DL-Multi",
      wattages: [9, 12, 15],
      symbol: "downlight",
    });

    expect(parsed?.wattages).toEqual([9, 12, 15]);
    expect(parsed?.series).toBe("01 THEO SERIES");
  });

  it("rejects invalid or missing entries", () => {
    expect(parseFixtureLibraryEntry(null)).toBeNull();
    expect(parseFixtureLibraryEntry({})).toBeNull();
    expect(parseFixtureLibraryEntry({ id: "x" })).toBeNull(); // missing model
  });

  it("parses library array and starts empty on empty or corrupt input", () => {
    expect(parseFixtureLibrary("not-json")).toEqual([]);
    expect(parseFixtureLibrary("null")).toEqual([]);
    expect(parseFixtureLibrary("[]")).toEqual([]);
  });

  it("migrates a legacy library payload without losing fixture records", () => {
    const legacy = JSON.stringify([
      {
        id: "legacy-1",
        family: "Track & Spotlights",
        model: "SP-12W",
        description: "Old spot",
        wattage: 12,
        finish: "White",
        cct: "3000K",
        color: "#E11D48",
        symbol: "spot",
        automationEligible: true,
        isArchived: false,
        createdAt: "2025-01-01T00:00:00.000Z",
        updatedAt: "2025-01-01T00:00:00.000Z",
      },
    ]);

    const parsed = parseFixtureLibrary(legacy);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].id).toBe("legacy-1");
    expect(parsed[0].model).toBe("SP-12W");
    expect(parsed[0].wattages).toEqual([12]);
    expect(parsed[0].series).toBe("02 MIKRO SERIES");
    expect(parsed[0].symbol).toBe("cob");
    expect(parsed[0].createdAt).toBe("2025-01-01T00:00:00.000Z");
  });
});
