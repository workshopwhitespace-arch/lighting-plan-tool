import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { FixtureLibraryEntry } from "./library";

type AuthCallback = (event: string, session: { user?: { id: string } } | null) => void;

const mockState = {
  cloudConfigured: true,
  getUserResult: { data: { user: null as { id: string } | null }, error: null as unknown },
  getUserThrows: false,
  getSessionResult: { data: { session: null as { user: { id: string } } | null }, error: null as unknown },
  cloudRows: [] as Record<string, unknown>[],
  cloudSelectError: null as unknown,
  authCallbacks: new Set<AuthCallback>(),
};

const mockSupabase = {
  auth: {
    getUser: vi.fn(async () => {
      if (mockState.getUserThrows) {
        throw new Error("Network failure on getUser");
      }
      return mockState.getUserResult;
    }),
    getSession: vi.fn(async () => mockState.getSessionResult),
    onAuthStateChange: vi.fn((cb: AuthCallback) => {
      mockState.authCallbacks.add(cb);
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              mockState.authCallbacks.delete(cb);
            },
          },
        },
      };
    }),
  },
  getChannels: vi.fn(() => []),
  removeChannel: vi.fn(),
  channel: vi.fn(() => ({
    on: vi.fn().mockReturnThis(),
    subscribe: vi.fn().mockReturnThis(),
  })),
  from: vi.fn((table: string) => {
    if (table === "fixtures") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn((_col: string, userId: string) => ({
            order: vi.fn(async () => {
              if (mockState.cloudSelectError) {
                return { data: null, error: mockState.cloudSelectError };
              }
              return {
                data: mockState.cloudRows.filter((r) => r.user_id === userId),
                error: null,
              };
            }),
          })),
        })),
        delete: vi.fn(() => ({
          ilike: vi.fn(() => ({
            eq: vi.fn(async () => ({ error: null })),
          })),
          eq: vi.fn(() => ({
            eq: vi.fn(async () => ({ error: null })),
          })),
        })),
        upsert: vi.fn(async () => ({ error: null })),
      };
    }
    return {
      select: vi.fn().mockReturnThis(),
      upsert: vi.fn(async () => ({ error: null })),
    };
  }),
};

vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: () => mockState.cloudConfigured,
  getBrowserSupabase: () => (mockState.cloudConfigured ? mockSupabase : null),
}));

vi.mock("@/lib/fixtures/fixture-images", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/fixtures/fixture-images")>();
  return {
    ...actual,
    getFixtureImage: vi.fn(async () => null),
    saveFixtureImage: vi.fn(async () => {}),
    deleteFixtureImage: vi.fn(async () => {}),
  };
});

async function flushAsync(ticks = 6): Promise<void> {
  for (let i = 0; i < ticks; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

describe("Fixture Library Sync Recovery & Auth Lifecycle", () => {
  let storage = new Map<string, string>();
  let listeners = new Map<string, Set<(ev?: unknown) => void>>();

  beforeEach(async () => {
    storage = new Map<string, string>();
    listeners = new Map<string, Set<(ev?: unknown) => void>>();

    mockState.cloudConfigured = true;
    mockState.getUserResult = { data: { user: null }, error: null };
    mockState.getUserThrows = false;
    mockState.getSessionResult = { data: { session: null }, error: null };
    mockState.cloudRows = [];
    mockState.cloudSelectError = null;
    mockState.authCallbacks.clear();

    const mockLocalStorage = {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, String(v));
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    };

    const mockWindow = {
      localStorage: mockLocalStorage,
      addEventListener: (type: string, cb: (ev?: unknown) => void) => {
        const set = listeners.get(type) ?? new Set();
        set.add(cb);
        listeners.set(type, set);
      },
      removeEventListener: (type: string, cb: (ev?: unknown) => void) => {
        listeners.get(type)?.delete(cb);
      },
      dispatchEvent: (ev: { type: string }) => {
        const set = listeners.get(ev.type);
        if (set) {
          for (const cb of set) cb(ev);
        }
        return true;
      },
    };

    vi.stubGlobal("window", mockWindow);
    vi.stubGlobal("localStorage", mockLocalStorage);
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal(
      "CustomEvent",
      class CustomEventShim {
        type: string;
        constructor(type: string) {
          this.type = type;
        }
      },
    );

    const store = await import("@/hooks/use-fixture-library");
    store.resetFixtureLibraryStoreForTesting();
    vi.clearAllMocks();
  });

  afterEach(async () => {
    const store = await import("@/hooks/use-fixture-library");
    store.resetFixtureLibraryStoreForTesting();
    vi.unstubAllGlobals();
  });

  it("loads cloud fixtures when auth transitions from signed-out to SIGNED_IN after initial load", async () => {
    const store = await import("@/hooks/use-fixture-library");

    mockState.cloudRows = [
      {
        id: "fix_cloud_1",
        user_id: "user_1",
        family: "01 THEO SERIES",
        model: "THEO-MINI",
        description: "THEO-MINI · 7 W, 10 W",
        wattage: 7,
        cct: JSON.stringify({ wattages: [7, 10], series: "01 THEO SERIES", symbol: "downlight" }),
        symbol: "downlight",
        is_archived: false,
        created_at: "2026-06-01T00:00:00.000Z",
        updated_at: "2026-06-01T00:00:00.000Z",
      },
    ];

    // Initial load while unauthenticated returns empty without permanently locking cloud sync
    expect(store.getLibraryFixture("fix_cloud_1")).toBeUndefined();
    await flushAsync();
    expect(store.getLibraryFixture("fix_cloud_1")).toBeUndefined();

    // User signs in afterward
    mockState.getUserResult = { data: { user: { id: "user_1" } }, error: null };
    mockState.getSessionResult = { data: { session: { user: { id: "user_1" } } }, error: null };
    for (const cb of mockState.authCallbacks) {
      cb("SIGNED_IN", { user: { id: "user_1" } });
    }

    await flushAsync();

    const loaded = store.getLibraryFixture("fix_cloud_1");
    expect(loaded).toBeDefined();
    expect(loaded?.model).toBe("THEO-MINI");
    expect(loaded?.wattages).toEqual([7, 10]);
  });

  it("falls back to getSession() when getUser() fails transiently", async () => {
    const repo = await import("@/lib/repositories/fixtures-repository");

    mockState.getUserThrows = true;
    mockState.getSessionResult = { data: { session: { user: { id: "user_session_1" } } }, error: null };
    mockState.cloudRows = [
      {
        id: "fix_session_1",
        user_id: "user_session_1",
        family: "02 MIKRO SERIES",
        model: "ORBIX-7",
        description: "ORBIX-7 · 7 W",
        wattage: 7,
        cct: JSON.stringify({ wattages: [7], series: "02 MIKRO SERIES", symbol: "cob" }),
        symbol: "cob",
        is_archived: false,
        created_at: "2026-06-01T00:00:00.000Z",
        updated_at: "2026-06-01T00:00:00.000Z",
      },
    ];

    const res = await repo.fetchCustomFixturesFromCloudWithStatus();
    expect(res.status).toBe("ok");
    expect(res.entries).toHaveLength(1);
    expect(res.entries?.[0].model).toBe("ORBIX-7");
  });

  it("retries cloud fixture fetch on online event after an initial query error", async () => {
    const store = await import("@/hooks/use-fixture-library");

    mockState.getUserResult = { data: { user: { id: "user_retry_1" } }, error: null };
    mockState.cloudSelectError = { message: "Temporary outage" };
    mockState.cloudRows = [
      {
        id: "fix_retry_1",
        user_id: "user_retry_1",
        family: "03 NOWA SERIES",
        model: "BLADE-18",
        description: "BLADE-18 · 18 W",
        wattage: 18,
        cct: JSON.stringify({ wattages: [18], series: "03 NOWA SERIES", symbol: "laser_blade" }),
        symbol: "laser_blade",
        is_archived: false,
        created_at: "2026-06-01T00:00:00.000Z",
        updated_at: "2026-06-01T00:00:00.000Z",
      },
    ];

    // Initial load hits error
    expect(store.getLibraryFixture("fix_retry_1")).toBeUndefined();
    await flushAsync();
    expect(store.getLibraryFixture("fix_retry_1")).toBeUndefined();

    // Connection recovers and online event fires
    mockState.cloudSelectError = null;
    for (const cb of listeners.get("online") ?? []) {
      cb();
    }
    await flushAsync();

    const recovered = store.getLibraryFixture("fix_retry_1");
    expect(recovered).toBeDefined();
    expect(recovered?.model).toBe("BLADE-18");
  });

  it("refreshes fixture library from cloud when local cache is cleared after migration", async () => {
    const store = await import("@/hooks/use-fixture-library");
    const { clearLocalDataAfterMigration } = await import("@/lib/supabase/migration");

    mockState.getUserResult = { data: { user: { id: "user_clear_1" } }, error: null };
    mockState.cloudRows = [
      {
        id: "fix_cloud_persisted",
        user_id: "user_clear_1",
        family: "04 SIGNATURE SERIES",
        model: "SIG-10",
        description: "SIG-10 · 10 W",
        wattage: 10,
        cct: JSON.stringify({ wattages: [10], series: "04 SIGNATURE SERIES", symbol: "trimless" }),
        symbol: "trimless",
        is_archived: false,
        created_at: "2026-06-01T00:00:00.000Z",
        updated_at: "2026-06-01T00:00:00.000Z",
      },
    ];

    // Trigger initial load so window listener is active
    store.getLibraryFixture("fix_cloud_persisted");
    await flushAsync();
    expect(store.getLibraryFixture("fix_cloud_persisted")).toBeDefined();

    // Simulate clearing local browser cache
    await clearLocalDataAfterMigration();
    await flushAsync();

    // Cloud sync restores the persisted entry automatically
    expect(store.getLibraryFixture("fix_cloud_persisted")?.model).toBe("SIG-10");
  });

  it("preserves pending local fixture edits over stale or newer cloud timestamps", async () => {
    const store = await import("@/hooks/use-fixture-library");
    const queue = await import("@/lib/fixtures/fixture-image-sync-queue");

    const localEntry: FixtureLibraryEntry = {
      id: "fix_pending_1",
      series: "01 THEO SERIES",
      family: "01 THEO SERIES",
      model: "LOCAL-EDITED",
      description: "LOCAL-EDITED · 12 W",
      wattages: [12],
      symbol: "downlight",
      isArchived: false,
      createdAt: "2026-06-01T00:00:00.000Z",
      updatedAt: "2026-06-01T01:00:00.000Z",
    };
    const staleCloudEntry: FixtureLibraryEntry = {
      ...localEntry,
      model: "OLD-CLOUD-NAME",
      wattages: [7],
      updatedAt: "2026-06-01T02:00:00.000Z",
    };

    // Offline so enqueue leaves item pending in queue
    vi.stubGlobal("navigator", { onLine: false });
    queue.enqueueFixtureSync("fix_pending_1", "upsert");
    expect(queue.isFixturePending("fix_pending_1")).toBe(true);

    const merged = store.mergeFixtureEntries([localEntry], [staleCloudEntry], new Set());
    expect(merged).toHaveLength(1);
    expect(merged[0].model).toBe("LOCAL-EDITED");
    expect(merged[0].wattages).toEqual([12]);
  });
});
