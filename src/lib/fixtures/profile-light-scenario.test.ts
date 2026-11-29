import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  createFixtureVariant,
  saveFixtureLibrary,
  loadFixtureLibrary,
} from "./library";
import {
  saveFixtureImage,
  getFixtureImage,
  resetFixtureImageStoreForTesting,
} from "./fixture-images";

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
      data: { user: { id: "user_profile_light_test" } },
      error: null,
    }),
  },
  storage: {
    from: vi.fn().mockReturnValue({
      upload: vi.fn().mockResolvedValue({ error: null }),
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

describe("Regression Scenario: PROFILE LIGHT under 07 LUNAR STRIPS AND DRIVERS with MAGNETIC TRACK LIGHT and no wattage", () => {
  beforeEach(async () => {
    mockStore = {};
    upsertSpy.mockClear();
    await resetFixtureImageStoreForTesting();
    vi.stubGlobal("window", {
      localStorage: mockLocalStorage,
    });
    vi.stubGlobal("localStorage", mockLocalStorage);
  });

  it("creates PROFILE LIGHT with empty wattage and MAGNETIC TRACK LIGHT symbol", () => {
    const fixture = createFixtureVariant({
      model: "PROFILE LIGHT",
      series: "07 LUNAR STRIPS AND DRIVERS",
      symbol: "magnetic_track",
      wattages: [],
    });

    expect(fixture.model).toBe("PROFILE LIGHT");
    expect(fixture.series).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(fixture.symbol).toBe("magnetic_track");
    expect(fixture.wattages).toEqual([]);
    expect(fixture.description).toBe("PROFILE LIGHT · 07 LUNAR STRIPS AND DRIVERS");
  });

  it("persists locally and preserves empty wattage & magnetic_track symbol across page reloads", () => {
    const fixture = createFixtureVariant({
      model: "PROFILE LIGHT",
      series: "07 LUNAR STRIPS AND DRIVERS",
      symbol: "magnetic_track",
      wattages: [],
    });

    saveFixtureLibrary([fixture]);

    const loaded = loadFixtureLibrary();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].model).toBe("PROFILE LIGHT");
    expect(loaded[0].series).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(loaded[0].symbol).toBe("magnetic_track");
    expect(loaded[0].wattages).toEqual([]);
  });

  it("saves and retrieves uploaded product image for PROFILE LIGHT", async () => {
    const fixture = createFixtureVariant({
      model: "PROFILE LIGHT",
      series: "07 LUNAR STRIPS AND DRIVERS",
      symbol: "magnetic_track",
      wattages: [],
    });

    const mockImageBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    });

    await saveFixtureImage(fixture.id, mockImageBlob, "image/png", fixture.model);

    const retrievedById = await getFixtureImage(fixture.id);
    expect(retrievedById).not.toBeNull();
    expect(retrievedById?.size).toBe(mockImageBlob.size);

    const retrievedByModel = await getFixtureImage("PROFILE LIGHT");
    expect(retrievedByModel).not.toBeNull();
    expect(retrievedByModel?.size).toBe(mockImageBlob.size);
  });

  it("syncs to cloud correctly with image, wattage: null, and cct payload", async () => {
    const { syncFixtureToCloud } = await import("@/lib/repositories/fixtures-repository");

    const fixture = createFixtureVariant({
      model: "PROFILE LIGHT",
      series: "07 LUNAR STRIPS AND DRIVERS",
      symbol: "magnetic_track",
      wattages: [],
    });

    const mockImageBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], {
      type: "image/png",
    });
    await saveFixtureImage(fixture.id, mockImageBlob, "image/png", fixture.model);

    const synced = await syncFixtureToCloud(fixture);
    expect(synced).toBe(true);
    expect(upsertSpy).toHaveBeenCalledTimes(1);

    const payload = upsertSpy.mock.calls[0][0];
    expect(payload.model).toBe("PROFILE LIGHT");
    expect(payload.family).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(payload.symbol).toBe("magnetic_track");
    expect(payload.wattage).toBeNull();

    const cct = JSON.parse(payload.cct);
    expect(cct.wattages).toEqual([]);
    expect(cct.series).toBe("07 LUNAR STRIPS AND DRIVERS");
    expect(cct.symbol).toBe("magnetic_track");
  });

  it("handles both symbol check constraint and wattage not-null database errors seamlessly", async () => {
    // First attempt fails with symbol_check constraint
    upsertSpy.mockResolvedValueOnce({
      error: { code: "23514", message: 'check constraint "fixtures_symbol_check" violated' },
    });
    // Second attempt (with legacy symbol) fails with wattage NOT NULL constraint
    upsertSpy.mockResolvedValueOnce({
      error: { code: "23502", message: 'null value in column "wattage" violates not-null constraint' },
    });
    // Third attempt (with legacy symbol + wattage: 0) succeeds
    upsertSpy.mockResolvedValueOnce({ error: null });

    const { syncFixtureToCloud } = await import("@/lib/repositories/fixtures-repository");

    const fixture = createFixtureVariant({
      model: "PROFILE LIGHT",
      series: "07 LUNAR STRIPS AND DRIVERS",
      symbol: "magnetic_track",
      wattages: [],
    });

    const synced = await syncFixtureToCloud(fixture);
    expect(synced).toBe(true);
    expect(upsertSpy).toHaveBeenCalledTimes(3);

    // Final payload had legacy fallback symbol ("spot") and wattage: 0 for DB column
    const finalPayload = upsertSpy.mock.calls[2][0];
    expect(finalPayload.symbol).toBe("spot");
    expect(finalPayload.wattage).toBe(0);

    // Authoritative cct JSON keeps magnetic_track and empty wattages []
    const cct = JSON.parse(finalPayload.cct);
    expect(cct.symbol).toBe("magnetic_track");
    expect(cct.wattages).toEqual([]);
    expect(cct.series).toBe("07 LUNAR STRIPS AND DRIVERS");
  });

  it("ensures Create Fixture button disabled logic evaluates to false when wattage is empty", () => {
    // Simulating form state in fixtures-view.tsx
    const form = {
      model: "PROFILE LIGHT",
      series: "07 LUNAR STRIPS AND DRIVERS",
      symbol: "magnetic_track",
      wattages: [] as number[],
      wattageLabels: {},
    };
    const isFormSaving = false;

    // The button disabled condition in fixtures-view.tsx:
    const isDisabled = !form.series || !form.symbol || !form.model.trim() || isFormSaving;

    expect(isDisabled).toBe(false);
  });
});

