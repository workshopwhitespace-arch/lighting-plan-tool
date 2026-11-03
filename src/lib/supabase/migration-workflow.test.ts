import { describe, it, expect, vi, beforeEach } from "vitest";
import { migrateLocalDataToSupabase } from "./migration";
import { fetchCustomFixturesFromCloud } from "@/lib/repositories/fixtures-repository";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { getBrowserSupabase } from "./client";

// Mock Supabase environment
const mockUser = { id: "user_test_12345", email: "test@example.com" };

type DbRow = Record<string, unknown>;

vi.mock("@/lib/fixtures/library", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fixtures/library")>();
  return {
    ...actual,
    loadFixtureLibrary: vi.fn(() => [
      ...actual.DEFAULT_LIBRARY_FIXTURES,
      ...MOCK_17_CUSTOM_FIXTURES,
    ]),
  };
});

// 17 custom fixtures matching user scenario
const MOCK_17_CUSTOM_FIXTURES: FixtureLibraryEntry[] = [
  { id: "custom_1", series: "03 NOWA SERIES", family: "03 NOWA SERIES", model: "EVAN", description: "Evan linear", wattages: [18, 24], symbol: "laser_blade", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_2", series: "02 MIKRO SERIES", family: "02 MIKRO SERIES", model: "ORBIX", description: "Orbix spotlight", wattages: [12], symbol: "cob", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_3", series: "02 MIKRO SERIES", family: "02 MIKRO SERIES", model: "COLT", description: "Colt compact", wattages: [10], symbol: "cob", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_4", series: "04 SIGNATURE SERIES", family: "04 SIGNATURE SERIES", model: "PAROX TRIMLESS", description: "Parox trimless", wattages: [15], symbol: "trimless", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_5", series: "04 SIGNATURE SERIES", family: "04 SIGNATURE SERIES", model: "PAROX", description: "Parox surface", wattages: [15], symbol: "surface", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_6", series: "04 SIGNATURE SERIES", family: "04 SIGNATURE SERIES", model: "TUBE M20", description: "Tube surface", wattages: [20], symbol: "surface", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_7", series: "06 CORE SERIES", family: "06 CORE SERIES", model: "TRACK M20", description: "Track module", wattages: [24], symbol: "magnetic_track", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_8", series: "05 CLASSIC SERIES", family: "05 CLASSIC SERIES", model: "WALL-10", description: "Wall washer", wattages: [30], symbol: "wall_washer", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_9", series: "01 THEO SERIES", family: "01 THEO SERIES", model: "THEO-DL", description: "Theo downlight", wattages: [7], symbol: "downlight", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_10", series: "02 MIKRO SERIES", family: "02 MIKRO SERIES", model: "NANO-SP", description: "Nano spot", wattages: [5], symbol: "cob", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_11", series: "03 NOWA SERIES", family: "03 NOWA SERIES", model: "LINEA-PRO", description: "Linear multi", wattages: [30], symbol: "laser_blade", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_12", series: "04 SIGNATURE SERIES", family: "04 SIGNATURE SERIES", model: "FLUSH-MINI", description: "Flush mini", wattages: [8], symbol: "trimless", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_13", series: "04 SIGNATURE SERIES", family: "04 SIGNATURE SERIES", model: "DISC-SURF", description: "Disc surface", wattages: [12], symbol: "surface", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_14", series: "05 CLASSIC SERIES", family: "05 CLASSIC SERIES", model: "GRAZE-50", description: "Facade grazer", wattages: [50], symbol: "wall_washer", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_15", series: "06 CORE SERIES", family: "06 CORE SERIES", model: "RAIL-SPOT", description: "Rail spot", wattages: [18], symbol: "magnetic_track", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_16", series: "02 MIKRO SERIES", family: "02 MIKRO SERIES", model: "ZOOM-COB", description: "Zoom cob", wattages: [15], symbol: "cob", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
  { id: "custom_17", series: "03 NOWA SERIES", family: "03 NOWA SERIES", model: "SLIM-BLADE", description: "Slim blade", wattages: [24], symbol: "laser_blade", isArchived: false, createdAt: "2026-02-01T00:00:00.000Z", updatedAt: "2026-02-01T00:00:00.000Z" },
];

describe("Local → Supabase Migration Execution with Fallback (Phase 3 & 4)", () => {
  const cloudDbFixtures = new Map<string, DbRow>();

  const mockSupabase = {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: mockUser }, error: null }),
    },
    from: vi.fn((table: string) => {
      if (table === "projects") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null, count: 0 }),
          }),
          upsert: vi.fn().mockResolvedValue({ error: null }),
        };
      }
      if (table === "drawings") {
        return {
          select: vi.fn().mockResolvedValue({ data: [], error: null }),
          upsert: vi.fn().mockResolvedValue({ error: null }),
        };
      }
      if (table === "fixtures") {
        return {
          select: vi.fn((_cols?: string, options?: { head?: boolean }) => ({
            eq: vi.fn(() => ({
              order: vi.fn().mockImplementation(async () => {
                const list = Array.from(cloudDbFixtures.values()).filter(
                  (f) => f.user_id === mockUser.id,
                );
                return { data: list, error: null };
              }),
            })),
            ...(options?.head
              ? Promise.resolve({
                  count: cloudDbFixtures.size,
                  error: null,
                })
              : {}),
          })),
          upsert: vi.fn(async (payload: DbRow) => {
            // Emulate database check constraint: check (symbol in ('downlight', 'spot', 'batten', 'emergency', 'flood'))
            const allowedInLegacyDb = new Set(["downlight", "spot", "batten", "emergency", "flood"]);
            if (!allowedInLegacyDb.has(payload.symbol as string)) {
              return {
                error: {
                  code: "23514",
                  message: 'new row for relation "fixtures" violates check constraint "fixtures_symbol_check"',
                  details: `Failing row contains (..., ${String(payload.symbol)}, ...).`,
                  hint: null,
                },
              };
            }
            cloudDbFixtures.set(payload.id as string, payload);
            return { error: null };
          }),
        };
      }
      return {
        select: vi.fn().mockResolvedValue({ data: [], error: null }),
        upsert: vi.fn().mockResolvedValue({ error: null }),
      };
    }),
    storage: {
      from: vi.fn().mockReturnValue({
        upload: vi.fn().mockResolvedValue({ error: null }),
      }),
    },
  };

  beforeEach(() => {
    cloudDbFixtures.clear();
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://mock.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "mock-key";
  });

  it("migrates all 17 custom fixtures cleanly despite legacy DB check constraint, with 0 failures", async () => {
    // Mock getBrowserSupabase to return our mockSupabase
    const clientModule = await import("./client");
    vi.spyOn(clientModule, "isCloudConfigured").mockReturnValue(true);
    vi.spyOn(clientModule, "getBrowserSupabase").mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof getBrowserSupabase>,
    );

    const result = await migrateLocalDataToSupabase();

    expect(result.success).toBe(true);
    expect(result.migratedCounts.library).toBe(17);
    expect(result.migratedCounts.projects).toBe(0);
    expect(result.migratedCounts.floors).toBe(0);
    expect(result.migratedCounts.fixtures).toBe(0);
    expect(result.migratedCounts.drawings).toBe(0);
    expect(result.failedItems.length).toBe(0);

    // Verify 17 records actually exist in cloud DB
    expect(cloudDbFixtures.size).toBe(17);

    // Verify user ownership is correctly stored
    for (const record of cloudDbFixtures.values()) {
      expect(record.user_id).toBe(mockUser.id);
    }

    // Now verify fetching records back from cloud preserves original canonical symbols!
    const fetched = await fetchCustomFixturesFromCloud();
    expect(fetched).not.toBeNull();
    expect(fetched?.length).toBe(17);

    const modelToSymbol = new Map(fetched!.map((f) => [f.model, f.symbol]));
    expect(modelToSymbol.get("EVAN")).toBe("laser_blade");
    expect(modelToSymbol.get("ORBIX")).toBe("cob");
    expect(modelToSymbol.get("COLT")).toBe("cob");
    expect(modelToSymbol.get("PAROX TRIMLESS")).toBe("trimless");
    expect(modelToSymbol.get("PAROX")).toBe("surface");
    expect(modelToSymbol.get("TUBE M20")).toBe("surface");
    expect(modelToSymbol.get("TRACK M20")).toBe("magnetic_track");
  });

  it("retry does not duplicate already migrated items", async () => {
    const clientModule = await import("./client");
    vi.spyOn(clientModule, "isCloudConfigured").mockReturnValue(true);
    vi.spyOn(clientModule, "getBrowserSupabase").mockReturnValue(
      mockSupabase as unknown as ReturnType<typeof getBrowserSupabase>,
    );

    // 1st migration: migrates all 17
    await migrateLocalDataToSupabase();
    expect(cloudDbFixtures.size).toBe(17);

    // Pre-flight check in 2nd run: mocks existing fixtures in cloud
    const originalFrom = mockSupabase.from;
    mockSupabase.from = vi.fn((table: string) => {
      if (table === "fixtures") {
        return {
          select: vi.fn((cols?: string) => {
            if (cols === "id") {
              return {
                eq: vi.fn().mockResolvedValue({
                  data: Array.from(cloudDbFixtures.values()).map((f) => ({ id: f.id })),
                  error: null,
                }),
              };
            }
            return {
              eq: vi.fn().mockReturnValue({
                order: vi.fn().mockResolvedValue({
                  data: Array.from(cloudDbFixtures.values()),
                  error: null,
                }),
              }),
            };
          }),
          upsert: vi.fn(async (payload: DbRow) => {
            cloudDbFixtures.set(payload.id as string, payload);
            return { error: null };
          }),
        };
      }
      return originalFrom(table);
    });

    // Run migration again without retryItemIds -> all 17 should be preserved/skipped
    const secondRun = await migrateLocalDataToSupabase();
    expect(secondRun.success).toBe(true);
    expect(secondRun.migratedCounts.library).toBe(0);
    expect(secondRun.skippedExistingCounts.library).toBe(17);
    expect(cloudDbFixtures.size).toBe(17);
  });
});
