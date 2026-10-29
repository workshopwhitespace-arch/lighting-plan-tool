import { describe, expect, it } from "vitest";
import {
  createFixtureVariant,
  DEFAULT_LIBRARY_FIXTURES,
  duplicateFixtureVariant,
  parseFixtureLibrary,
  parseFixtureLibraryEntry,
} from "@/lib/fixtures/library";

describe("Fixture Library (Phase 3)", () => {
  it("provides default starter fixtures", () => {
    expect(DEFAULT_LIBRARY_FIXTURES.length).toBeGreaterThan(4);
    for (const fixture of DEFAULT_LIBRARY_FIXTURES) {
      expect(fixture.id).toBeTruthy();
      expect(fixture.model).toBeTruthy();
      expect(fixture.wattage).toBeGreaterThan(0);
      expect(fixture.symbol).toBeTruthy();
    }
  });

  it("creates a new fixture variant with valid defaults", () => {
    const created = createFixtureVariant({
      family: "Pendants",
      model: "PD-20W",
      description: "Modern brass pendant",
      wattage: 20,
      finish: "Brass",
      cct: "2700K",
      color: "#D97706",
      symbol: "spot",
      automationEligible: true,
    });

    expect(created.id).toMatch(/^fix_/);
    expect(created.model).toBe("PD-20W");
    expect(created.wattage).toBe(20);
    expect(created.isArchived).toBe(false);
    expect(created.createdAt).toBeTruthy();
    expect(created.updatedAt).toBeTruthy();
  });

  it("duplicates an existing fixture variant", () => {
    const original = DEFAULT_LIBRARY_FIXTURES[0];
    const duplicated = duplicateFixtureVariant(original);

    expect(duplicated.id).not.toBe(original.id);
    expect(duplicated.model).toBe(`${original.model} (Copy)`);
    expect(duplicated.wattage).toBe(original.wattage);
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
    expect(parsed?.wattage).toBe(36);
    expect(parsed?.color).toBe("#111827");
  });

  it("rejects invalid or missing entries", () => {
    expect(parseFixtureLibraryEntry(null)).toBeNull();
    expect(parseFixtureLibraryEntry({})).toBeNull();
    expect(parseFixtureLibraryEntry({ id: "x" })).toBeNull(); // missing model
  });

  it("parses library array and falls back on corruption", () => {
    expect(parseFixtureLibrary("not-json")).toEqual([...DEFAULT_LIBRARY_FIXTURES]);
    expect(parseFixtureLibrary("null")).toEqual([...DEFAULT_LIBRARY_FIXTURES]);
    expect(parseFixtureLibrary("[]")).toEqual([...DEFAULT_LIBRARY_FIXTURES]);
  });
});
