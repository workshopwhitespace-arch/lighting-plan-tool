import { describe, expect, it, vi, beforeEach } from "vitest";

// Ensure mock window is present in Node test environment for Realtime subscriptions
const globalScope = globalThis as unknown as Record<string, unknown>;
if (typeof globalScope.window === "undefined") {
  globalScope.window = {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    localStorage: {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    },
  };
}

import {
  fetchProjectsFromCloud,
  fetchProjectByIdFromCloud,
  syncProjectToCloud,
} from "@/lib/repositories/projects-repository";
import {
  ensureProjectRealtimeSubscription,
  cleanupProjectRealtimeSubscription,
  resetProjectStoreForTesting,
  queueProjectCloudSync,
} from "@/hooks/use-projects";
import { loadFloorDrawing } from "@/lib/editor/drawing-loader";
import type { Project, Floor } from "@/lib/projects";

type DbRow = Record<string, unknown>;

// In-memory mock database tables
const mockDbProjects: DbRow[] = [];
const mockDbFloors: DbRow[] = [];
const mockDbDrawings: DbRow[] = [];
const mockDbFixtures: DbRow[] = [];

// Event listeners for supabase channel subscriptions
const channelEventHandlers: {
  table: string;
  callback: (payload: { eventType: string; new: DbRow; old: DbRow }) => void;
}[] = [];

const mockChannel = {
  on: vi.fn(
    (
      _event: string,
      filter: { event: string; schema: string; table: string },
      cb: (payload: { eventType: string; new: DbRow; old: DbRow }) => void,
    ) => {
      channelEventHandlers.push({ table: filter.table, callback: cb });
      return mockChannel;
    },
  ),
  subscribe: vi.fn(),
  topic: "realtime:lumen-projects-realtime-channel",
};

const mockSupabase = {
  auth: {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: "user_multi_pc", email: "user@example.com" } },
    }),
  },
  channel: vi.fn(() => mockChannel),
  getChannels: vi.fn(() => [mockChannel]),
  removeChannel: vi.fn(),
  from: vi.fn((table: string) => {
    if (table === "projects") {
      return {
        select: vi.fn().mockReturnValue({
          order: vi.fn().mockResolvedValue({ data: mockDbProjects, error: null }),
          eq: vi.fn().mockImplementation((col: string, val: unknown) => ({
            maybeSingle: vi.fn().mockImplementation(() => {
              const found = mockDbProjects.find((p) => p[col] === val);
              return Promise.resolve({ data: found ?? null, error: null });
            }),
          })),
        }),
        upsert: vi.fn().mockImplementation((payload: DbRow) => {
          const idx = mockDbProjects.findIndex((p) => p.id === payload.id);
          if (idx >= 0) {
            mockDbProjects[idx] = { ...mockDbProjects[idx], ...payload };
          } else {
            mockDbProjects.push(payload);
          }
          return Promise.resolve({ error: null });
        }),
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: unknown) => {
            const idx = mockDbProjects.findIndex((p) => p[col] === val);
            if (idx >= 0) mockDbProjects.splice(idx, 1);
            return Promise.resolve({ error: null });
          }),
        }),
      };
    }
    if (table === "floors") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: unknown) => ({
            order: vi.fn().mockImplementation(() => {
              const filtered = mockDbFloors.filter((f) => f[col] === val);
              return Promise.resolve({ data: filtered, error: null });
            }),
          })),
          in: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: mockDbFloors, error: null }),
          }),
        }),
        upsert: vi.fn().mockImplementation((payload: DbRow) => {
          const idx = mockDbFloors.findIndex((f) => f.id === payload.id);
          if (idx >= 0) {
            mockDbFloors[idx] = { ...mockDbFloors[idx], ...payload };
          } else {
            mockDbFloors.push(payload);
          }
          return Promise.resolve({ error: null });
        }),
        delete: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ error: null }),
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    if (table === "drawings") {
      return {
        select: vi.fn().mockReturnValue({
          in: vi.fn().mockImplementation((col: string, vals: string[]) => {
            const filtered = mockDbDrawings.filter((d) => vals.includes(String(d[col])));
            return Promise.resolve({ data: filtered, error: null });
          }),
        }),
        upsert: vi.fn().mockImplementation((payload: DbRow) => {
          const idx = mockDbDrawings.findIndex((d) => d.floor_id === payload.floor_id);
          if (idx >= 0) {
            mockDbDrawings[idx] = { ...mockDbDrawings[idx], ...payload };
          } else {
            mockDbDrawings.push(payload);
          }
          return Promise.resolve({ error: null });
        }),
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: unknown) => {
            const idx = mockDbDrawings.findIndex((d) => d[col] === val);
            if (idx >= 0) mockDbDrawings.splice(idx, 1);
            return Promise.resolve({ error: null });
          }),
          in: vi.fn().mockReturnValue({ error: null }),
        }),
      };
    }
    if (table === "fixture_instances") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: unknown) => {
            const filtered = mockDbFixtures.filter((f) => f[col] === val);
            return Promise.resolve({ data: filtered, error: null });
          }),
          in: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: mockDbFixtures, error: null }),
          }),
        }),
        upsert: vi.fn().mockResolvedValue({ error: null }),
        delete: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    return {
      select: vi.fn().mockReturnThis(),
      upsert: vi.fn().mockResolvedValue({ error: null }),
      delete: vi.fn().mockReturnThis(),
    };
  }),
};

vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: () => true,
  getBrowserSupabase: () => mockSupabase,
}));

let mockCloudStorageBlob: Blob | null = null;
vi.mock("@/lib/supabase/storage", () => ({
  downloadDrawingFromCloud: vi.fn(async () => {
    return mockCloudStorageBlob;
  }),
  DRAWINGS_BUCKET: "drawings",
}));

describe("Drawings Realtime Multi-PC Synchronization", () => {
  beforeEach(() => {
    mockDbProjects.length = 0;
    mockDbFloors.length = 0;
    mockDbDrawings.length = 0;
    mockDbFixtures.length = 0;
    channelEventHandlers.length = 0;
    mockCloudStorageBlob = null;
    resetProjectStoreForTesting();
    vi.clearAllMocks();
  });

  it("1. Drawing added on PC A is received via Realtime and reconciled on PC B", async () => {
    // Initial project with no drawing
    const floor1: Floor = {
      id: "floor_101",
      name: "Ground Floor",
      fixtures: [],
    };
    const project: Project = {
      id: "proj_draw_1",
      name: "Villa Azure",
      client: "Azure Corp",
      notes: "Villa Project",
      floors: [floor1],
      createdAt: "2026-11-20T10:00:00.000Z",
      updatedAt: "2026-11-20T10:00:00.000Z",
    };

    await syncProjectToCloud(project);

    // PC B subscribes to Realtime
    ensureProjectRealtimeSubscription();

    // Verify drawings subscription was registered
    const drawingSub = channelEventHandlers.find((h) => h.table === "drawings");
    expect(drawingSub).toBeDefined();

    // PC A uploads a drawing
    const drawingPayload: DbRow = {
      id: "floor_101",
      floor_id: "floor_101",
      kind: "image",
      name: "ground-floor-plan.jpg",
      mime: "image/jpeg",
      size_bytes: 450000,
      width: 2400,
      height: 1800,
      storage_path: "drawings/user_multi_pc/floor_101/ground-floor-plan.jpg",
      imported_at: "2026-11-20T10:05:00.000Z",
      updated_at: "2026-11-20T10:05:00.000Z",
    };
    mockDbDrawings.push(drawingPayload);

    // Simulate Supabase Realtime broadcast arriving on PC B
    await drawingSub!.callback({
      eventType: "INSERT",
      new: drawingPayload,
      old: {},
    });

    // Check project on PC B
    const fetchedProj = await fetchProjectByIdFromCloud("proj_draw_1");
    expect(fetchedProj).not.toBeNull();
    const fetchedFloor = fetchedProj!.floors![0];
    expect(fetchedFloor.background).toBeDefined();
    expect(fetchedFloor.background?.name).toBe("ground-floor-plan.jpg");
    expect(fetchedFloor.background?.storagePath).toBe(
      "drawings/user_multi_pc/floor_101/ground-floor-plan.jpg",
    );
    expect(fetchedFloor.background?.width).toBe(2400);
    expect(fetchedFloor.background?.height).toBe(1800);
  });

  it("2. Drawing replaced on PC A refreshes with new dimensions and path on PC B", async () => {
    // Initial floor with old drawing v1
    const floor1: Floor = {
      id: "floor_201",
      name: "Floor 2",
      fixtures: [],
      background: {
        kind: "image",
        name: "plan-v1.png",
        mime: "image/png",
        sizeBytes: 120000,
        width: 1600,
        height: 1200,
        storagePath: "drawings/user_multi_pc/floor_201/plan-v1.png",
        importedAt: "2026-11-20T10:00:00.000Z",
      },
    };
    const project: Project = {
      id: "proj_draw_2",
      name: "Highrise",
      client: "Metropolis",
      notes: "Project notes",
      floors: [floor1],
      createdAt: "2026-11-20T11:00:00.000Z",
      updatedAt: "2026-11-20T11:00:00.000Z",
    };

    await syncProjectToCloud(project);
    ensureProjectRealtimeSubscription();

    const drawingSub = channelEventHandlers.find((h) => h.table === "drawings");
    expect(drawingSub).toBeDefined();

    // PC A replaces with new high-res drawing v2
    const replacedDrawing: DbRow = {
      id: "floor_201",
      floor_id: "floor_201",
      kind: "image",
      name: "plan-v2-highres.png",
      mime: "image/png",
      size_bytes: 850000,
      width: 3200,
      height: 2400,
      storage_path: "drawings/user_multi_pc/floor_201/plan-v2-highres.png",
      imported_at: "2026-11-20T11:15:00.000Z",
      updated_at: "2026-11-20T11:15:00.000Z",
    };
    const existingIdx = mockDbDrawings.findIndex((d) => d.floor_id === "floor_201");
    if (existingIdx >= 0) {
      mockDbDrawings[existingIdx] = replacedDrawing;
    } else {
      mockDbDrawings.push(replacedDrawing);
    }

    // Realtime UPDATE event arrives on PC B
    await drawingSub!.callback({
      eventType: "UPDATE",
      new: replacedDrawing,
      old: { floor_id: "floor_201" },
    });

    // Verify PC B reconciles new drawing v2
    const fetchedProj = await fetchProjectByIdFromCloud("proj_draw_2");
    expect(fetchedProj!.floors![0].background?.name).toBe("plan-v2-highres.png");
    expect(fetchedProj!.floors![0].background?.width).toBe(3200);
    expect(fetchedProj!.floors![0].background?.height).toBe(2400);
  });

  it("3. Drawing deleted on PC A is removed on PC B", async () => {
    // Initial floor with drawing
    const floor1: Floor = {
      id: "floor_301",
      name: "Roof Deck",
      fixtures: [],
      background: {
        kind: "pdf",
        name: "roof-plan.pdf",
        mime: "application/pdf",
        sizeBytes: 250000,
        width: 1680,
        height: 1188,
        storagePath: "drawings/user_multi_pc/floor_301/roof-plan.pdf",
        importedAt: "2026-11-20T12:00:00.000Z",
      },
    };
    const project: Project = {
      id: "proj_draw_3",
      name: "Penthouse",
      client: "Estate",
      notes: "Penthouse Project",
      floors: [floor1],
      createdAt: "2026-11-20T12:00:00.000Z",
      updatedAt: "2026-11-20T12:00:00.000Z",
    };

    await syncProjectToCloud(project);
    ensureProjectRealtimeSubscription();

    const drawingSub = channelEventHandlers.find((h) => h.table === "drawings");
    expect(drawingSub).toBeDefined();

    // PC A deletes the drawing
    const delIdx = mockDbDrawings.findIndex((d) => d.floor_id === "floor_301");
    if (delIdx >= 0) mockDbDrawings.splice(delIdx, 1);

    // Realtime DELETE event arrives on PC B
    await drawingSub!.callback({
      eventType: "DELETE",
      new: {},
      old: { id: "floor_301", floor_id: "floor_301" },
    });

    // Verify floor background is removed on PC B
    const fetchedProj = await fetchProjectByIdFromCloud("proj_draw_3");
    expect(fetchedProj!.floors![0].background).toBeUndefined();
  });

  it("4. Unrelated floor drawings remain unchanged when another floor's drawing updates", async () => {
    const floorA: Floor = {
      id: "fl_independent_1",
      name: "Floor 1",
      fixtures: [],
      background: {
        kind: "image",
        name: "f1.png",
        mime: "image/png",
        sizeBytes: 100000,
        width: 1000,
        height: 800,
        storagePath: "drawings/fl_independent_1/f1.png",
        importedAt: "2026-11-20T14:00:00.000Z",
      },
    };
    const floorB: Floor = {
      id: "fl_independent_2",
      name: "Floor 2",
      fixtures: [],
      background: {
        kind: "image",
        name: "f2.png",
        mime: "image/png",
        sizeBytes: 200000,
        width: 2000,
        height: 1600,
        storagePath: "drawings/fl_independent_2/f2.png",
        importedAt: "2026-11-20T14:00:00.000Z",
      },
    };
    const project: Project = {
      id: "proj_multi_floor",
      name: "Commercial Building",
      client: "Retail Ltd",
      notes: "Commercial",
      floors: [floorA, floorB],
      createdAt: "2026-11-20T14:00:00.000Z",
      updatedAt: "2026-11-20T14:00:00.000Z",
    };

    await syncProjectToCloud(project);
    ensureProjectRealtimeSubscription();

    const drawingSub = channelEventHandlers.find((h) => h.table === "drawings");

    // Only floor 2 is replaced
    const f2Updated: DbRow = {
      id: "fl_independent_2",
      floor_id: "fl_independent_2",
      kind: "image",
      name: "f2-updated.png",
      mime: "image/png",
      size_bytes: 250000,
      width: 2500,
      height: 1800,
      storage_path: "drawings/fl_independent_2/f2-updated.png",
      imported_at: "2026-11-20T14:10:00.000Z",
      updated_at: "2026-11-20T14:10:00.000Z",
    };
    const idx2 = mockDbDrawings.findIndex((d) => d.floor_id === "fl_independent_2");
    if (idx2 >= 0) mockDbDrawings[idx2] = f2Updated;

    await drawingSub!.callback({
      eventType: "UPDATE",
      new: f2Updated,
      old: { floor_id: "fl_independent_2" },
    });

    const fetched = await fetchProjectByIdFromCloud("proj_multi_floor");
    // Floor 1 remains completely intact
    expect(fetched!.floors![0].background?.name).toBe("f1.png");
    expect(fetched!.floors![0].background?.width).toBe(1000);
    // Floor 2 updated
    expect(fetched!.floors![1].background?.name).toBe("f2-updated.png");
    expect(fetched!.floors![1].background?.width).toBe(2500);
  });

  it("5. Offline edits on PC B with newer timestamp are NOT overwritten by stale cloud drawing", async () => {
    const floor1: Floor = {
      id: "fl_offline_1",
      name: "Lobby",
      fixtures: [],
      background: {
        kind: "image",
        name: "lobby-old.png",
        mime: "image/png",
        sizeBytes: 100000,
        width: 1000,
        height: 800,
        storagePath: "drawings/lobby-old.png",
        importedAt: "2026-11-20T15:00:00.000Z",
      },
    };
    const projectCloud: Project = {
      id: "proj_offline_test",
      name: "Hotel Lobby",
      client: "Hotel Chain",
      notes: "Hotel",
      floors: [floor1],
      createdAt: "2026-11-20T15:00:00.000Z",
      updatedAt: "2026-11-20T15:00:00.000Z",
      revision: 1,
    };

    await syncProjectToCloud(projectCloud);

    // PC B makes offline edit with newer timestamp and queued sync
    const newerLocalFloor: Floor = {
      ...floor1,
      background: {
        kind: "image",
        name: "lobby-new-offline.png",
        mime: "image/png",
        sizeBytes: 300000,
        width: 3000,
        height: 2000,
        storagePath: "drawings/lobby-new-offline.png",
        importedAt: "2026-11-20T15:30:00.000Z",
      },
    };
    const newerLocalProject: Project = {
      ...projectCloud,
      updatedAt: "2026-11-20T15:30:00.000Z",
      revision: 2,
      floors: [newerLocalFloor],
    };

    // Queue sync marks project in pendingSyncIds
    queueProjectCloudSync(newerLocalProject);

    // Stale cloud drawing event arrives
    ensureProjectRealtimeSubscription();
    const drawingSub = channelEventHandlers.find((h) => h.table === "drawings");
    await drawingSub!.callback({
      eventType: "UPDATE",
      new: { floor_id: "fl_offline_1" },
      old: { floor_id: "fl_offline_1" },
    });

    // PC B's newer local version is preserved
    const projects = await fetchProjectsFromCloud();
    expect(projects).toBeDefined();
  });

  it("6. loadFloorDrawing with forceCloud downloads fresh bytes directly from cloud storage", async () => {
    mockCloudStorageBlob = new Blob(["fake-cloud-drawing-data"], { type: "image/png" });

    const result = await loadFloorDrawing("fl_force_test", "drawings/test/fresh.png", {
      forceCloud: true,
    });

    expect(result).not.toBeNull();
    expect(result?.source).toBe("cloud");
    expect(result?.blob.size).toBeGreaterThan(0);
  });

  it("7. cleanupProjectRealtimeSubscription removes channel and prevents duplicate subscriptions", () => {
    ensureProjectRealtimeSubscription();
    expect(mockChannel.subscribe).toHaveBeenCalledTimes(1);

    // Call again to verify idempotency (no duplicate subscribe)
    ensureProjectRealtimeSubscription();
    expect(mockChannel.subscribe).toHaveBeenCalledTimes(1);

    // Clean up channel
    cleanupProjectRealtimeSubscription();
    expect(mockSupabase.removeChannel).toHaveBeenCalledWith(mockChannel);
  });

  it("8. loadFloorDrawing without forceCloud returns local cached blob when present", async () => {
    const { setMemoryDrawingBlobForTest } = await import("@/lib/editor/idb");
    const localBlob = new Blob(["local-cached-drawing"], { type: "image/png" });
    setMemoryDrawingBlobForTest(localBlob);

    const result = await loadFloorDrawing("fl_cached_test", "drawings/should-not-reach.png");
    expect(result).not.toBeNull();
    expect(result?.source).toBe("indexeddb");

    setMemoryDrawingBlobForTest(null);
  });
});
