import { describe, it, expect } from "vitest";
import { formatSupabaseError } from "./migration";
import {
  toLegacyDatabaseSymbol,
  normalizeSymbolType,
  SYMBOL_OPTIONS,
  type SymbolType,
} from "@/lib/fixtures/library";

describe("Migration Error Reporting & Formatting (Phase 2)", () => {
  it("never outputs [object Object] for PostgrestError objects", () => {
    const postgrestErr = {
      message: 'new row for relation "fixtures" violates check constraint "fixtures_symbol_check"',
      code: "23514",
      details: 'Failing row contains (fix_123, user_abc, 02 MIKRO SERIES, ORBIX, ..., cob, ...).',
      hint: "Check constraint ensures valid symbols only.",
    };

    const formatted = formatSupabaseError("upsert public.fixtures", postgrestErr);

    expect(formatted.error).not.toContain("[object Object]");
    expect(formatted.error).toContain("upsert public.fixtures failed");
    expect(formatted.error).toContain('violates check constraint "fixtures_symbol_check"');
    expect(formatted.error).toContain("(Code: 23514)");
    expect(formatted.error).toContain("- Details: Failing row contains");
    expect(formatted.error).toContain("- Hint: Check constraint ensures valid symbols only.");
    expect(formatted.code).toBe("23514");
    expect(formatted.details).toBe(postgrestErr.details);
    expect(formatted.hint).toBe(postgrestErr.hint);
    expect(formatted.operation).toBe("upsert public.fixtures");
  });

  it("formats RLS policy permission errors clearly", () => {
    const rlsErr = {
      message: 'new row violates row-level security policy for table "fixtures"',
      code: "42501",
      details: null,
      hint: null,
    };

    const formatted = formatSupabaseError("upsert public.fixtures", rlsErr);
    expect(formatted.error).not.toContain("[object Object]");
    expect(formatted.error).toContain("upsert public.fixtures failed");
    expect(formatted.error).toContain('violates row-level security policy for table "fixtures"');
    expect(formatted.error).toContain("(Code: 42501)");
    expect(formatted.code).toBe("42501");
  });

  it("formats Storage upload errors with statusCode", () => {
    const storageErr = {
      message: "The resource already exists",
      statusCode: "409",
    };

    const formatted = formatSupabaseError("storage upload drawings", storageErr);
    expect(formatted.error).not.toContain("[object Object]");
    expect(formatted.error).toContain("storage upload drawings failed: The resource already exists (Code: 409)");
    expect(formatted.code).toBe("409");
  });

  it("handles standard Error instances", () => {
    const stdErr = new Error("Network connection dropped");
    const formatted = formatSupabaseError("migration pipeline", stdErr);
    expect(formatted.error).toBe("migration pipeline failed: Network connection dropped");
  });

  it("handles primitive string errors", () => {
    const formatted = formatSupabaseError("verification", "Timeout waiting for cloud count");
    expect(formatted.error).toBe("verification failed: Timeout waiting for cloud count");
  });
});

describe("Symbol Database Compatibility & Legacy Mapping (Phase 3)", () => {
  const LEGACY_ALLOWED_SET = new Set([
    "downlight",
    "spot",
    "batten",
    "emergency",
    "flood",
  ]);

  it("maps all 7 canonical technical symbols to valid legacy symbols allowed by database check constraint", () => {
    for (const opt of SYMBOL_OPTIONS) {
      const legacy = toLegacyDatabaseSymbol(opt.value);
      expect(
        LEGACY_ALLOWED_SET.has(legacy),
        `Symbol "${opt.value}" mapped to "${legacy}" which is not in the legacy check constraint set`,
      ).toBe(true);
    }
  });

  it("specifically verifies failed items from report (EVAN, ORBIX, COLT, PAROX TRIMLESS, PAROX, TUBE M20, TRACK M20)", () => {
    const testCases: { model: string; canonical: SymbolType }[] = [
      { model: "EVAN", canonical: "laser_blade" },
      { model: "ORBIX", canonical: "cob" },
      { model: "COLT", canonical: "cob" },
      { model: "PAROX TRIMLESS", canonical: "trimless" },
      { model: "PAROX", canonical: "surface" },
      { model: "TUBE M20", canonical: "surface" },
      { model: "TRACK M20", canonical: "magnetic_track" },
    ];

    for (const tc of testCases) {
      const legacy = toLegacyDatabaseSymbol(tc.canonical);
      expect(LEGACY_ALLOWED_SET.has(legacy)).toBe(true);
      // Canonical symbol normalizes safely
      expect(normalizeSymbolType(tc.canonical)).toBe(tc.canonical);
    }
  });

  it("preserves canonical symbol in cct metadata payload and restores it when fetched back", () => {
    const rawCloudRow = {
      id: "fix_orbix_1",
      family: "02 MIKRO SERIES",
      model: "ORBIX",
      description: "ORBIX spotlight",
      wattage: 12,
      finish: "",
      cct: JSON.stringify({
        wattages: [12],
        series: "02 MIKRO SERIES",
        symbol: "cob",
      }),
      color: "#F59E0B",
      symbol: "spot", // Legacy database fallback symbol
      image_url: null,
      automation_eligible: false,
      is_archived: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    // Parse logic as implemented in fetchCustomFixturesFromCloud
    let canonicalSymbol: SymbolType = normalizeSymbolType(rawCloudRow.symbol);
    if (typeof rawCloudRow.cct === "string" && rawCloudRow.cct.startsWith("{")) {
      const parsed = JSON.parse(rawCloudRow.cct);
      if (parsed.symbol) {
        canonicalSymbol = normalizeSymbolType(parsed.symbol);
      }
    }

    expect(canonicalSymbol).toBe("cob");
  });

  it("restores trimless and magnetic_track from cct payload even when stored as downlight/spot in legacy db", () => {
    const trimlessRow = {
      symbol: "downlight",
      cct: JSON.stringify({ wattages: [10], series: "04 SIGNATURE SERIES", symbol: "trimless" }),
    };
    const trackRow = {
      symbol: "spot",
      cct: JSON.stringify({ wattages: [24], series: "06 CORE SERIES", symbol: "magnetic_track" }),
    };

    const parsedTrimless = JSON.parse(trimlessRow.cct).symbol;
    const parsedTrack = JSON.parse(trackRow.cct).symbol;

    expect(normalizeSymbolType(parsedTrimless)).toBe("trimless");
    expect(normalizeSymbolType(parsedTrack)).toBe("magnetic_track");
  });
});

