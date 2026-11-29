import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  createFixtureVariant,
  parseFixtureLibraryEntry,
  saveFixtureLibrary,
  loadFixtureLibrary,
  type FixtureLibraryEntry,
} from "./library";
import { calculateFloorMetrics, calculateModelWattageGroups } from "./calculations";
import { formatWattage, deriveEntryWattage } from "@/lib/export/final-page-types";
import type { FixtureInstance, FixtureId } from "@/lib/editor/types";
import type { Floor } from "@/lib/projects";

let mockStore: Record<string, string> = {};

const mockLocalStorage = {
  getItem: (key: string) => mockStore[key] ?? null,
  setItem: (key: string, value: string) => {
    mockStore[key] = String(value);
  },
  removeItem: (key: string) => {
    delete mockStore[key];
  },
  clear: () => {
    mockStore = {};
  },
};

const upsertSpy = vi.fn().mockResolvedValue({ error: null });
const mockSupabase = {
  auth: {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: "test-user-wattage" } },
      error: null,
    }),
  },
  from: vi.fn().mockReturnValue({
    upsert: upsertSpy,
    select: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
  }),
};

vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: () => true,
  getBrowserSupabase: () => mockSupabase,
}));

describe("Optional Wattage Specification (Add Fixture & Full Lifecycle)", () => {
  beforeEach(() => {
    mockStore = {};
    upsertSpy.mockClear();
    vi.stubGlobal("window", {
      localStorage: mockLocalStorage,
    });
    vi.stubGlobal("localStorage", mockLocalStorage);
  });

  describe("1. Creating Fixtures With & Without Wattage", () => {
    it("creates a fixture with no wattage provided (empty array, not defaulted to 10W)", () => {
      const fixture = createFixtureVariant({
        series: "01 THEO SERIES",
        model: "THEO-NO-WATT",
        symbol: "downlight",
      });

      expect(fixture.model).toBe("THEO-NO-WATT");
      expect(fixture.wattages).toEqual([]);
      expect(fixture.description).toBe("THEO-NO-WATT · 01 THEO SERIES");
    });

    it("creates a fixture when explicit empty array [] is passed", () => {
      const fixture = createFixtureVariant({
        series: "02 MIKRO SERIES",
        model: "MIKRO-EMPTY",
        symbol: "cob",
        wattages: [],
      });

      expect(fixture.model).toBe("MIKRO-EMPTY");
      expect(fixture.wattages).toEqual([]);
    });

    it("creates a fixture with standard numeric wattages normally", () => {
      const fixture = createFixtureVariant({
        series: "03 NOWA SERIES",
        model: "NOWA-LINEAR",
        symbol: "laser_blade",
        wattages: [18, 24],
      });

      expect(fixture.model).toBe("NOWA-LINEAR");
      expect(fixture.wattages).toEqual([18, 24]);
      expect(fixture.description).toContain("18 W, 24 W");
    });
  });

  describe("2. LocalStorage Persistence Round-Trip", () => {
    it("persists and reloads a fixture with no wattage without injecting a default", () => {
      const fixture = createFixtureVariant({
        series: "04 SIGNATURE SERIES",
        model: "SIG-CUSTOM-STRIP",
        symbol: "surface",
        wattages: [],
      });

      saveFixtureLibrary([fixture]);
      const loaded = loadFixtureLibrary();

      expect(loaded).toHaveLength(1);
      expect(loaded[0].model).toBe("SIG-CUSTOM-STRIP");
      expect(loaded[0].wattages).toEqual([]);
    });

    it("parses raw payload with empty wattages array as empty array", () => {
      const raw = {
        id: "fix_watt_test_1",
        model: "RAW-NO-WATT",
        series: "05 CLASSIC SERIES",
        symbol: "wall_washer",
        wattages: [],
      };

      const parsed = parseFixtureLibraryEntry(raw);
      expect(parsed).not.toBeNull();
      expect(parsed?.wattages).toEqual([]);
    });
  });

  describe("3. Cloud Persistence & DB Mapping", () => {
    it("stores null for wattage column when fixture has no wattage, and [] in cctPayload", async () => {
      const { syncFixtureToCloud } = await import("@/lib/repositories/fixtures-repository");

      const fixture: FixtureLibraryEntry = {
        id: "fix_cloud_nowatt_1",
        series: "06 CORE SERIES",
        family: "06 CORE SERIES",
        model: "CORE-PENDANT-SHELL",
        description: "Pendant without lamp",
        wattages: [],
        symbol: "cob",
        isArchived: false,
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
      };

      const result = await syncFixtureToCloud(fixture);
      expect(result).toBe(true);
      expect(upsertSpy).toHaveBeenCalledTimes(1);

      const payload = upsertSpy.mock.calls[0][0];
      expect(payload.wattage).toBeNull();
      const cct = JSON.parse(payload.cct);
      expect(cct.wattages).toEqual([]);
    });

    it("stores numeric wattage when fixture has wattage", async () => {
      const { syncFixtureToCloud } = await import("@/lib/repositories/fixtures-repository");

      const fixture: FixtureLibraryEntry = {
        id: "fix_cloud_watt_2",
        series: "07 LUNAR STRIPS AND DRIVERS",
        family: "07 LUNAR STRIPS AND DRIVERS",
        model: "LUNAR-24W-DRIVER",
        description: "24W Constant Voltage Driver",
        wattages: [24],
        symbol: "surface",
        isArchived: false,
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
      };

      const result = await syncFixtureToCloud(fixture);
      expect(result).toBe(true);

      const payload = upsertSpy.mock.calls[0][0];
      expect(payload.wattage).toBe(24);
      const cct = JSON.parse(payload.cct);
      expect(cct.wattages).toEqual([24]);
    });

    it("retries with wattage: 0 if database returns NOT NULL constraint error 23502", async () => {
      upsertSpy.mockResolvedValueOnce({
        error: { code: "23502", message: 'null value in column "wattage" of relation "fixtures" violates not-null constraint' },
      });
      upsertSpy.mockResolvedValueOnce({ error: null });

      const { syncFixtureToCloud } = await import("@/lib/repositories/fixtures-repository");

      const fixture: FixtureLibraryEntry = {
        id: "fix_cloud_notnull_3",
        series: "01 THEO SERIES",
        family: "01 THEO SERIES",
        model: "THEO-RETRY",
        description: "Retry test",
        wattages: [],
        symbol: "downlight",
        isArchived: false,
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
      };

      const result = await syncFixtureToCloud(fixture);
      expect(result).toBe(true);
      expect(upsertSpy).toHaveBeenCalledTimes(2);

      // Second call must have fallen back to wattage: 0 for the DB column
      const secondPayload = upsertSpy.mock.calls[1][0];
      expect(secondPayload.wattage).toBe(0);
      // But cct still has authoritative empty array
      const cct = JSON.parse(secondPayload.cct);
      expect(cct.wattages).toEqual([]);
    });
  });

  describe("4. Calculations & Connected Load Safety", () => {
    it("handles fixtures with no wattage (0 W) safely in totals without NaN", () => {
      const fixtures: FixtureInstance[] = [
        {
          id: "inst_1" as FixtureId,
          typeId: "type_nowatt",
          model: "NO-WATT-MODEL",
          wattage: 0,
          finish: "White",
          cct: "3000K",
          color: "#F59E0B",
          symbol: "downlight",
          x: 10,
          y: 20,
        },
        {
          id: "inst_2" as FixtureId,
          typeId: "type_watt",
          model: "WATT-MODEL",
          wattage: 15,
          finish: "Black",
          cct: "4000K",
          color: "#3B82F6",
          symbol: "cob",
          x: 30,
          y: 40,
        },
      ];

      const metrics = calculateFloorMetrics({
        id: "floor_1",
        name: "Ground",
        fixtures,
      } as unknown as Floor);
      expect(metrics.totalWattage).toBe(15);
      expect(metrics.totalQuantity).toBe(2);

      const groups = calculateModelWattageGroups(fixtures);
      expect(groups).toHaveLength(2);
      const noWattGroup = groups.find((g) => g.model === "NO-WATT-MODEL");
      expect(noWattGroup?.wattage).toBe(0);
      expect(noWattGroup?.totalWattage).toBe(0);

      const wattGroup = groups.find((g) => g.model === "WATT-MODEL");
      expect(wattGroup?.wattage).toBe(15);
      expect(wattGroup?.totalWattage).toBe(15);
    });
  });

  describe("5. Export & Schedule Display Safety", () => {
    it("formats missing wattage cleanly without errors", () => {
      expect(formatWattage(undefined)).toBe("");
      expect(formatWattage(null)).toBe("");
      expect(formatWattage("")).toBe("");
      expect(formatWattage("—")).toBe("");
      expect(formatWattage(12)).toBe("12W");

      expect(deriveEntryWattage([], undefined)).toBe("—");
      expect(deriveEntryWattage([], "15W")).toBe("15W");
    });
  });
});
