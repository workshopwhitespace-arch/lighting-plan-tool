import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  FIXTURE_SERIES,
  DEFAULT_FIXTURE_SERIES,
  normalizeSeries,
  createFixtureVariant,
  parseFixtureLibraryEntry,
  saveFixtureLibrary,
  loadFixtureLibrary,
  type FixtureLibraryEntry,
} from "./library";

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
      data: { user: { id: "test-user-id" } },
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

describe("07 LUNAR STRIPS AND DRIVERS Series", () => {
  beforeEach(() => {
    mockStore = {};
    upsertSpy.mockClear();
    vi.stubGlobal("window", {
      localStorage: mockLocalStorage,
    });
    vi.stubGlobal("localStorage", mockLocalStorage);
  });

  describe("1. Canonical Series Definition and Ordering", () => {
    it("places 07 LUNAR STRIPS AND DRIVERS immediately after 06 CORE SERIES", () => {
      const coreIndex = FIXTURE_SERIES.indexOf("06 CORE SERIES");
      const lunarIndex = FIXTURE_SERIES.indexOf("07 LUNAR STRIPS AND DRIVERS");

      expect(coreIndex).toBeGreaterThanOrEqual(0);
      expect(lunarIndex).toBe(coreIndex + 1);
      expect(FIXTURE_SERIES[FIXTURE_SERIES.length - 1]).toBe("07 LUNAR STRIPS AND DRIVERS");
    });

    it("preserves exact label, capitalization and numbering", () => {
      const lunarSeries = FIXTURE_SERIES.find((s) => s.includes("LUNAR"));
      expect(lunarSeries).toBe("07 LUNAR STRIPS AND DRIVERS");
    });

    it("does not alter, reorder or remove existing series (01 to 06)", () => {
      expect(FIXTURE_SERIES.slice(0, 6)).toEqual([
        "01 THEO SERIES",
        "02 MIKRO SERIES",
        "03 NOWA SERIES",
        "04 SIGNATURE SERIES",
        "05 CLASSIC SERIES",
        "06 CORE SERIES",
      ]);
      expect(DEFAULT_FIXTURE_SERIES).toBe("01 THEO SERIES");
    });
  });

  describe("2. Normalization & Shorthand Aliases", () => {
    it("normalizes exact name and case variants", () => {
      expect(normalizeSeries("07 LUNAR STRIPS AND DRIVERS")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("07 lunar strips and drivers")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("07 Lunar Strips And Drivers")).toBe("07 LUNAR STRIPS AND DRIVERS");
    });

    it("normalizes legacy / shorthand aliases to 07 LUNAR STRIPS AND DRIVERS", () => {
      expect(normalizeSeries("07")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("7")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("lunar")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("lunar series")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("07 lunar")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("lunar strips")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("lunar strips and drivers")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("strips")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("strips and drivers")).toBe("07 LUNAR STRIPS AND DRIVERS");
    });
  });

  describe("3. Fixture Creation and Deserialization", () => {
    it("creates a new fixture with 07 LUNAR STRIPS AND DRIVERS series", () => {
      const fixture = createFixtureVariant({
        series: "07 LUNAR STRIPS AND DRIVERS",
        model: "LUNAR-24V-IP65",
        description: "24V Lunar LED strip with constant voltage driver",
        wattages: [12, 24],
        symbol: "laser_blade",
      });

      expect(fixture.series).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(fixture.family).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(fixture.model).toBe("LUNAR-24V-IP65");
      expect(fixture.wattages).toEqual([12, 24]);
    });

    it("persists to and reloads from localStorage without losing series", () => {
      const fixture = createFixtureVariant({
        series: "07 LUNAR STRIPS AND DRIVERS",
        model: "LUNAR-DRIVER-100W",
        wattages: [100],
        symbol: "surface",
      });

      saveFixtureLibrary([fixture]);
      const loaded = loadFixtureLibrary();

      expect(loaded).toHaveLength(1);
      expect(loaded[0].series).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(loaded[0].model).toBe("LUNAR-DRIVER-100W");
      expect(loaded[0].wattages).toEqual([100]);
    });

    it("parses raw fixture library payload with series 07", () => {
      const raw = {
        id: "fix_lunar_test_1",
        model: "LUNAR-FLEX-RGB",
        series: "07 LUNAR STRIPS AND DRIVERS",
        family: "07 LUNAR STRIPS AND DRIVERS",
        symbol: "laser_blade",
        wattages: [14.4],
      };

      const parsed = parseFixtureLibraryEntry(raw);
      expect(parsed).not.toBeNull();
      expect(parsed?.series).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(parsed?.family).toBe("07 LUNAR STRIPS AND DRIVERS");
    });
  });

  describe("4. Cloud Persistence & Repository Mapping", () => {
    it("correctly encodes and parses cloud payload for 07 LUNAR STRIPS AND DRIVERS", async () => {
      const { syncFixtureToCloud } = await import("@/lib/repositories/fixtures-repository");

      const fixture: FixtureLibraryEntry = {
        id: "fix_lunar_cloud_1",
        series: "07 LUNAR STRIPS AND DRIVERS",
        family: "07 LUNAR STRIPS AND DRIVERS",
        model: "LUNAR-STRIP-COB",
        description: "COB Strip 24V",
        wattages: [15],
        symbol: "belt_light",
        isArchived: false,
        createdAt: "2026-03-01T00:00:00.000Z",
        updatedAt: "2026-03-01T00:00:00.000Z",
      };

      const result = await syncFixtureToCloud(fixture);
      expect(result).toBe(true);
      expect(upsertSpy).toHaveBeenCalledTimes(1);

      const payload = upsertSpy.mock.calls[0][0];
      expect(payload.family).toBe("07 LUNAR STRIPS AND DRIVERS");
      const cctParsed = JSON.parse(payload.cct);
      expect(cctParsed.series).toBe("07 LUNAR STRIPS AND DRIVERS");
    });
  });

  describe("5. Filtering Support", () => {
    it("filters fixtures by 07 LUNAR STRIPS AND DRIVERS", () => {
      const fixtures: FixtureLibraryEntry[] = [
        createFixtureVariant({
          series: "01 THEO SERIES",
          model: "THEO-1",
          wattages: [7],
          symbol: "downlight",
        }),
        createFixtureVariant({
          series: "07 LUNAR STRIPS AND DRIVERS",
          model: "LUNAR-STRIP-1",
          wattages: [10],
          symbol: "belt_light",
        }),
        createFixtureVariant({
          series: "06 CORE SERIES",
          model: "CORE-1",
          wattages: [12],
          symbol: "cob",
        }),
      ];

      const lunarFiltered = fixtures.filter((f) => f.series === "07 LUNAR STRIPS AND DRIVERS");
      expect(lunarFiltered).toHaveLength(1);
      expect(lunarFiltered[0].model).toBe("LUNAR-STRIP-1");

      const coreFiltered = fixtures.filter((f) => f.series === "06 CORE SERIES");
      expect(coreFiltered).toHaveLength(1);
      expect(coreFiltered[0].model).toBe("CORE-1");
    });
  });
});
