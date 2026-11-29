import { describe, it, expect, beforeEach, vi } from "vitest";
import * as fs from "fs";
import * as path from "path";

const mockState = vi.hoisted(() => ({
  currentUser: { id: "user-owner-1", email: "owner@example.com" } as {
    id: string;
    email?: string;
  } | null,
  projects: [] as Array<Record<string, unknown>>,
  floors: [] as Array<Record<string, unknown>>,
  drawings: [] as Array<Record<string, unknown>>,
  fixtures: [] as Array<Record<string, unknown>>,
  storageObjects: new Map<string, { size: number; type: string }>(),
  localProjects: [] as Array<Record<string, unknown>>,
  deletedProjectIds: new Set<string>(),
  localDrawings: [] as Array<{ floorId: string; blob: Blob }>,
  simulateMissingProjectIdColumn: false,
  removedStoragePaths: [] as string[],
}));

/**
 * Simulates PostgreSQL RLS enforcement on public.projects, public.floors,
 * public.drawings, and storage.objects ('drawings' bucket) matching
 * 20261128000001_harden_drawings_project_ownership_rls.sql.
 */
function canAccessProject(userId: string | null, projectId: string): boolean {
  if (!userId) return false;
  return mockState.projects.some((p) => p.id === projectId && p.user_id === userId);
}

function canAccessFloor(userId: string | null, floorId: string): boolean {
  if (!userId) return false;
  const floor = mockState.floors.find((f) => f.id === floorId);
  if (!floor) return false;
  return canAccessProject(userId, String(floor.project_id));
}

function canAccessDrawingRow(
  userId: string | null,
  floorId: string,
  projectId: string | null | undefined,
): boolean {
  if (!userId || !projectId) return false;
  const floor = mockState.floors.find((f) => f.id === floorId);
  if (!floor) return false;
  if (floor.project_id !== projectId) return false;
  return canAccessProject(userId, projectId);
}

function rlsError(table: string, message?: string) {
  return {
    message: message || `new row violates row-level security policy for table "${table}"`,
    code: "42501",
    details: null,
    hint: null,
  };
}

function createRlsAwareMockSupabase() {
  return {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: mockState.currentUser },
        error: null,
      })),
    },
    storage: {
      from: vi.fn((bucket: string) => {
        if (bucket !== "drawings") {
          throw new Error(`Unexpected bucket: ${bucket}`);
        }
        return {
          upload: vi.fn(async (storagePath: string, blob: Blob) => {
            const uid = mockState.currentUser?.id;
            const firstSeg = storagePath.split("/")[0];
            if (!uid || firstSeg !== uid) {
              return { error: rlsError("objects") };
            }
            mockState.storageObjects.set(storagePath, {
              size: blob.size,
              type: blob.type || "image/png",
            });
            return { error: null };
          }),
          remove: vi.fn(async (paths: string[]) => {
            const uid = mockState.currentUser?.id;
            for (const p of paths) {
              if (!uid || !p.startsWith(`${uid}/`)) {
                return { error: rlsError("objects") };
              }
              mockState.storageObjects.delete(p);
              mockState.removedStoragePaths.push(p);
            }
            return { error: null };
          }),
        };
      }),
    },
    from: vi.fn((table: string) => {
      const uid = mockState.currentUser?.id ?? null;

      if (table === "projects") {
        return {
          select: vi.fn((_cols: string, opts?: { count?: string; head?: boolean }) => ({
            eq: vi.fn((col: string, val: unknown) => {
              const rows = mockState.projects.filter(
                (p) => p[col] === val && p.user_id === uid,
              );
              const result = opts?.head
                ? { data: null, count: rows.length, error: null }
                : { data: rows, error: null };
              return Object.assign(Promise.resolve(result), {
                maybeSingle: vi.fn(async () => ({
                  data: rows[0] ?? null,
                  error: null,
                })),
              });
            }),
          })),
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            if (!uid || payload.user_id !== uid) {
              return { error: rlsError("projects") };
            }
            const existingIdx = mockState.projects.findIndex((p) => p.id === payload.id);
            if (existingIdx >= 0) {
              if (mockState.projects[existingIdx].user_id !== uid) {
                return { error: rlsError("projects") };
              }
              mockState.projects[existingIdx] = {
                ...mockState.projects[existingIdx],
                ...payload,
              };
            } else {
              mockState.projects.push({ ...payload });
            }
            return { error: null };
          }),
        };
      }

      if (table === "floors") {
        return {
          select: vi.fn(() => {
            const visibleFloors = mockState.floors.filter((f) =>
              canAccessProject(uid, String(f.project_id)),
            );
            const listPromise = Promise.resolve({ data: visibleFloors, error: null });
            return Object.assign(listPromise, {
              eq: vi.fn((col: string, val: unknown) => {
                const filtered = visibleFloors.filter((f) => f[col] === val);
                return Object.assign(Promise.resolve({ data: filtered, error: null }), {
                  maybeSingle: vi.fn(async () => ({
                    data: filtered[0] ?? null,
                    error: null,
                  })),
                });
              }),
            });
          }),
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            if (!canAccessProject(uid, String(payload.project_id))) {
              return { error: rlsError("floors") };
            }
            const existingIdx = mockState.floors.findIndex((f) => f.id === payload.id);
            if (existingIdx >= 0) {
              const existing = mockState.floors[existingIdx];
              if (!canAccessProject(uid, String(existing.project_id))) {
                return { error: rlsError("floors") };
              }
              mockState.floors[existingIdx] = { ...existing, ...payload };
            } else {
              mockState.floors.push({ ...payload });
            }
            return { error: null };
          }),
        };
      }

      if (table === "drawings") {
        return {
          select: vi.fn((_cols: string, opts?: { count?: string; head?: boolean }) => {
            const visibleDrawings = mockState.drawings.filter((d) =>
              canAccessFloor(uid, String(d.floor_id)),
            );
            const listResult = opts?.head
              ? { data: null, count: visibleDrawings.length, error: null }
              : { data: visibleDrawings, error: null };
            return Object.assign(Promise.resolve(listResult), {
              eq: vi.fn((col: string, val: unknown) => {
                const filtered = visibleDrawings.filter((d) => d[col] === val);
                return Object.assign(Promise.resolve({ data: filtered, error: null }), {
                  maybeSingle: vi.fn(async () => ({
                    data: filtered[0] ?? null,
                    error: null,
                  })),
                });
              }),
            });
          }),
          upsert: vi.fn(async (payload: Record<string, unknown>) => {
            if (mockState.simulateMissingProjectIdColumn && "project_id" in payload) {
              return {
                error: {
                  message: "Could not find the 'project_id' column of 'drawings' in the schema cache",
                  code: "PGRST204",
                },
              };
            }

            // Simulate SECURITY INVOKER trigger filling project_id only if omitted AND user can read floor
            const floor = mockState.floors.find((f) => f.id === payload.floor_id);
            let effectiveProjectId = payload.project_id as string | undefined | null;
            if (
              effectiveProjectId === undefined &&
              floor &&
              canAccessProject(uid, String(floor.project_id))
            ) {
              effectiveProjectId = String(floor.project_id);
            }

            const existingIdx = mockState.drawings.findIndex(
              (d) => d.floor_id === payload.floor_id,
            );

            if (existingIdx >= 0) {
              const existing = mockState.drawings[existingIdx];
              // UPDATE RLS: both USING (old row) and WITH CHECK (new row) must pass
              if (
                !canAccessFloor(uid, String(existing.floor_id)) ||
                !canAccessDrawingRow(uid, String(payload.floor_id), effectiveProjectId)
              ) {
                return { error: rlsError("drawings") };
              }
              mockState.drawings[existingIdx] = {
                ...existing,
                ...payload,
                project_id: effectiveProjectId,
              };
              return { error: null };
            }

            // INSERT RLS: WITH CHECK
            if (!canAccessDrawingRow(uid, String(payload.floor_id), effectiveProjectId)) {
              return { error: rlsError("drawings") };
            }
            mockState.drawings.push({ ...payload, project_id: effectiveProjectId });
            return { error: null };
          }),
          delete: vi.fn(() => ({
            eq: vi.fn(async (col: string, val: unknown) => {
              const target = mockState.drawings.find((d) => d[col] === val);
              if (target && !canAccessFloor(uid, String(target.floor_id))) {
                return { error: rlsError("drawings") };
              }
              for (let i = mockState.drawings.length - 1; i >= 0; i--) {
                if (
                  mockState.drawings[i][col] === val &&
                  canAccessFloor(uid, String(mockState.drawings[i].floor_id))
                ) {
                  mockState.drawings.splice(i, 1);
                }
              }
              return { error: null };
            }),
          })),
        };
      }

      if (table === "fixtures") {
        return {
          select: vi.fn((_cols: string, opts?: { count?: string; head?: boolean }) => ({
            eq: vi.fn((col: string, val: unknown) => {
              const rows = mockState.fixtures.filter((f) => f[col] === val && f.user_id === uid);
              const result = opts?.head
                ? { data: null, count: rows.length, error: null }
                : { data: rows, error: null };
              return Object.assign(Promise.resolve(result), {
                maybeSingle: vi.fn(async () => ({ data: rows[0] ?? null, error: null })),
              });
            }),
          })),
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    }),
  };
}

vi.mock("./client", () => ({
  isCloudConfigured: () => true,
  getBrowserSupabase: () => createRlsAwareMockSupabase(),
}));

vi.mock("@/lib/projects", async () => {
  const actual = await vi.importActual<typeof import("@/lib/projects")>("@/lib/projects");
  return {
    ...actual,
    loadProjects: () => mockState.localProjects,
    loadDeletedProjectIds: () => mockState.deletedProjectIds,
  };
});

vi.mock("@/lib/fixtures/library", async () => {
  const actual = await vi.importActual<typeof import("@/lib/fixtures/library")>(
    "@/lib/fixtures/library",
  );
  return {
    ...actual,
    loadFixtureLibrary: () => [...actual.DEFAULT_LIBRARY_FIXTURES],
  };
});

vi.mock("@/lib/editor/idb", () => ({
  listAllDrawings: vi.fn(async () => mockState.localDrawings),
  clearAllDrawings: vi.fn(async () => {
    mockState.localDrawings = [];
  }),
}));

vi.mock("@/lib/fixtures/fixture-images", () => ({
  getFixtureImage: vi.fn(async () => null),
}));

import { checkMigrationNeeded, migrateLocalDataToSupabase } from "./migration";
import { upsertDrawingMetadata } from "./drawings-sync";

function makeDrawingBlob(label = "png-bytes"): Blob {
  return new Blob([label], { type: "image/png" });
}

describe("Drawings RLS Hardening & Cloud Migration Flow", () => {
  beforeEach(() => {
    // Enable listAllDrawings() path inside inspectLocalData() under Node Vitest
    (globalThis as { indexedDB?: unknown }).indexedDB = {};
    mockState.currentUser = { id: "user-owner-1", email: "owner@example.com" };
    mockState.projects = [];
    mockState.floors = [];
    mockState.drawings = [];
    mockState.fixtures = [];
    mockState.storageObjects.clear();
    mockState.localProjects = [];
    mockState.deletedProjectIds = new Set();
    mockState.localDrawings = [];
    mockState.simulateMissingProjectIdColumn = false;
    mockState.removedStoragePaths = [];
  });

  it("SQL migration file enforces authenticated project+floor ownership without USING(true)/WITH CHECK(true)", () => {
    const sqlPath = path.resolve(
      process.cwd(),
      "supabase/migrations/20261128000001_harden_drawings_project_ownership_rls.sql",
    );
    const sql = fs.readFileSync(sqlPath, "utf8").toLowerCase();

    expect(sql).toContain("add column if not exists project_id");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("to authenticated");
    expect(sql).toContain("p.id = drawings.project_id");
    expect(sql).toContain("f.id = drawings.floor_id");
    expect(sql).toContain("p.user_id = auth.uid()");
    expect(sql).not.toContain("using (true)");
    expect(sql).not.toContain("with check (true)");
    expect(sql).not.toContain("drop table");
  });

  it("1. Uploads a drawing as its project owner with matching project_id and floor_id", async () => {
    mockState.localProjects = [
      {
        id: "proj-1",
        name: "Villa Lighting",
        client: "Acme",
        notes: "",
        createdAt: "2026-11-01T10:00:00.000Z",
        updatedAt: "2026-11-20T10:00:00.000Z",
        floors: [
          {
            id: "floor-1",
            name: "Ground Floor",
            fixtures: [],
            background: {
              kind: "image",
              name: "ground-plan.png",
              mime: "image/png",
              sizeBytes: 9,
              width: 1200,
              height: 800,
              importedAt: "2026-11-20T10:00:00.000Z",
            },
          },
        ],
      },
    ];
    mockState.localDrawings = [{ floorId: "floor-1", blob: makeDrawingBlob("ground-plan") }];

    const res = await migrateLocalDataToSupabase();

    expect(res.success).toBe(true);
    expect(res.verified).toBe(true);
    expect(res.failedItems).toHaveLength(0);
    expect(res.migratedCounts.drawings).toBe(1);
    expect(mockState.drawings).toHaveLength(1);
    expect(mockState.drawings[0]).toMatchObject({
      floor_id: "floor-1",
      project_id: "proj-1",
      name: "ground-plan.png",
    });
    expect(String(mockState.drawings[0].storage_path)).toMatch(/^user-owner-1\/floor-1\//);
  });

  it("falls back cleanly when live DB has not yet applied the project_id column migration", async () => {
    mockState.simulateMissingProjectIdColumn = true;
    const supabase = createRlsAwareMockSupabase();

    mockState.projects.push({ id: "proj-legacy", user_id: "user-owner-1", name: "Legacy" });
    mockState.floors.push({ id: "floor-legacy", project_id: "proj-legacy", name: "Floor 1" });

    // Once schema lacks project_id, second upsert without project_id succeeds in legacy mode
    let callCount = 0;
    const drawingsMock = {
      upsert: vi.fn(async (payload: Record<string, unknown>) => {
        callCount++;
        if (callCount === 1 && "project_id" in payload) {
          return {
            error: {
              message: "Could not find the 'project_id' column of 'drawings' in the schema cache",
              code: "PGRST204",
            },
          };
        }
        return { error: null };
      }),
    };
    const fakeClient = {
      ...supabase,
      from: vi.fn(() => drawingsMock),
    } as unknown as Parameters<typeof upsertDrawingMetadata>[0];

    const res = await upsertDrawingMetadata(fakeClient, {
      id: "floor-legacy",
      floor_id: "floor-legacy",
      project_id: "proj-legacy",
      kind: "image",
      name: "legacy.png",
      mime: "image/png",
      size_bytes: 10,
      width: 800,
      height: 600,
      page_count: null,
      page: null,
      storage_path: "user-owner-1/floor-legacy/legacy.png",
      imported_at: "2026-11-20T10:00:00.000Z",
      updated_at: "2026-11-20T10:00:00.000Z",
    });

    expect(res.error).toBeNull();
    expect(callCount).toBe(2);
    expect(drawingsMock.upsert).toHaveBeenNthCalledWith(
      2,
      expect.not.objectContaining({ project_id: expect.anything() }),
      { onConflict: "floor_id" },
    );
  });

  it("2. Upserts existing drawings cleanly and refuses to overwrite newer cloud drawings with stale local data", async () => {
    mockState.projects = [
      { id: "proj-2", user_id: "user-owner-1", name: "Tower" },
    ];
    mockState.floors = [
      { id: "floor-stale", project_id: "proj-2", name: "Old Floor" },
      { id: "floor-newer-local", project_id: "proj-2", name: "Updated Floor" },
    ];
    mockState.drawings = [
      {
        id: "existing-draw-id-1",
        floor_id: "floor-stale",
        project_id: "proj-2",
        name: "cloud-newer.png",
        storage_path: "user-owner-1/floor-stale/cloud-newer.png",
        created_at: "2026-11-01T00:00:00.000Z",
        updated_at: "2026-11-28T12:00:00.000Z",
      },
      {
        id: "existing-draw-id-2",
        floor_id: "floor-newer-local",
        project_id: "proj-2",
        name: "cloud-older.png",
        storage_path: "user-owner-1/floor-newer-local/cloud-older.png",
        created_at: "2026-11-01T00:00:00.000Z",
        updated_at: "2026-11-10T08:00:00.000Z",
      },
    ];
    mockState.localProjects = [
      {
        id: "proj-2",
        name: "Tower",
        client: "",
        notes: "",
        createdAt: "2026-11-01T00:00:00.000Z",
        updatedAt: "2026-11-25T10:00:00.000Z",
        floors: [
          {
            id: "floor-stale",
            name: "Old Floor",
            fixtures: [],
            background: {
              kind: "image",
              name: "stale-local.png",
              mime: "image/png",
              sizeBytes: 11,
              width: 1000,
              height: 800,
              importedAt: "2026-11-20T09:00:00.000Z",
            },
          },
          {
            id: "floor-newer-local",
            name: "Updated Floor",
            fixtures: [],
            background: {
              kind: "image",
              name: "fresh-local.png",
              mime: "image/png",
              sizeBytes: 11,
              width: 1000,
              height: 800,
              importedAt: "2026-11-28T14:00:00.000Z",
            },
          },
        ],
      },
    ];
    mockState.localDrawings = [
      { floorId: "floor-stale", blob: makeDrawingBlob("stale") },
      { floorId: "floor-newer-local", blob: makeDrawingBlob("fresh") },
    ];

    const res = await migrateLocalDataToSupabase(undefined, ["floor-stale", "floor-newer-local"]);

    expect(res.success).toBe(true);
    expect(res.skippedExistingCounts.drawings).toBe(1);
    expect(res.migratedCounts.drawings).toBe(1);

    const staleCloud = mockState.drawings.find((d) => d.floor_id === "floor-stale");
    expect(staleCloud?.name).toBe("cloud-newer.png");

    const updatedCloud = mockState.drawings.find((d) => d.floor_id === "floor-newer-local");
    expect(updatedCloud?.id).toBe("existing-draw-id-2");
    expect(updatedCloud?.created_at).toBe("2026-11-01T00:00:00.000Z");
    expect(updatedCloud?.name).toBe("fresh-local.png");
  });

  it("3. Uploads drawings across multiple floors in a project cleanly", async () => {
    mockState.localProjects = [
      {
        id: "proj-multi",
        name: "Multi-Floor Office",
        client: "Corp",
        notes: "",
        createdAt: "2026-11-20T00:00:00.000Z",
        floors: [
          {
            id: "fl-ground",
            name: "Ground",
            fixtures: [],
            background: {
              kind: "image",
              name: "floor-g.png",
              mime: "image/png",
              sizeBytes: 5,
              width: 1200,
              height: 800,
              importedAt: "2026-11-20T00:00:00.000Z",
            },
          },
          {
            id: "fl-first",
            name: "First",
            fixtures: [],
            background: {
              kind: "pdf",
              name: "floor-1.pdf",
              mime: "application/pdf",
              sizeBytes: 8,
              width: 1200,
              height: 800,
              pageCount: 2,
              page: 1,
              importedAt: "2026-11-20T00:05:00.000Z",
            },
          },
          {
            id: "fl-second",
            name: "Second",
            fixtures: [],
            background: {
              kind: "image",
              name: "floor-2.png",
              mime: "image/png",
              sizeBytes: 6,
              width: 1400,
              height: 900,
              importedAt: "2026-11-20T00:10:00.000Z",
            },
          },
        ],
      },
    ];
    mockState.localDrawings = [
      { floorId: "fl-ground", blob: makeDrawingBlob("g") },
      { floorId: "fl-first", blob: new Blob(["pdf-data"], { type: "application/pdf" }) },
      { floorId: "fl-second", blob: makeDrawingBlob("2") },
    ];

    const res = await migrateLocalDataToSupabase();

    expect(res.success).toBe(true);
    expect(res.verified).toBe(true);
    expect(res.failedItems).toHaveLength(0);
    expect(res.migratedCounts.projects).toBe(1);
    expect(res.migratedCounts.floors).toBe(3);
    expect(res.migratedCounts.drawings).toBe(3);
    expect(mockState.drawings.map((d) => [d.floor_id, d.project_id])).toEqual([
      ["fl-ground", "proj-multi"],
      ["fl-first", "proj-multi"],
      ["fl-second", "proj-multi"],
    ]);
  });

  it("4. Blocks another user from reading, inserting, updating, or deleting owner drawings and prevents storage leaks", async () => {
    // Owner sets up a project, floor, and drawing
    mockState.projects.push({ id: "proj-owned", user_id: "user-owner-1", name: "Private Plan" });
    mockState.floors.push({ id: "floor-owned", project_id: "proj-owned", name: "Basement" });
    mockState.drawings.push({
      id: "floor-owned",
      floor_id: "floor-owned",
      project_id: "proj-owned",
      name: "secret-plan.png",
      storage_path: "user-owner-1/floor-owned/secret-plan.png",
      updated_at: "2026-11-20T00:00:00.000Z",
    });

    // Attacker creates their own project in an attempt to cross-link owner's floor_id
    mockState.projects.push({ id: "proj-attacker", user_id: "user-attacker-2", name: "Attacker" });

    // Switch authenticated session to another user
    mockState.currentUser = { id: "user-attacker-2", email: "attacker@example.com" };
    const attackerClient = createRlsAwareMockSupabase();

    // SELECT blocked (0 rows returned)
    const drawingsQuery = attackerClient.from("drawings") as unknown as {
      select: (cols: string) => Promise<{ data: Array<Record<string, unknown>> }>;
      upsert: (payload: Record<string, unknown>) => Promise<{ error: { code: string } | null }>;
      delete: () => { eq: (col: string, val: unknown) => Promise<{ error: { code: string } | null }> };
    };
    const selectRes = await drawingsQuery.select("*");
    expect(selectRes.data).toHaveLength(0);

    // INSERT/UPSERT into owner's floor even claiming attacker's project_id is blocked with 42501
    const crossLinkRes = await drawingsQuery.upsert({
      id: "forged",
      floor_id: "floor-owned",
      project_id: "proj-attacker",
      name: "hijack.png",
      storage_path: "user-attacker-2/floor-owned/hijack.png",
    });
    expect(crossLinkRes.error?.code).toBe("42501");

    // DELETE blocked with 42501 and owner drawing remains intact
    const delRes = await drawingsQuery.delete().eq("floor_id", "floor-owned");
    expect(delRes.error?.code).toBe("42501");
    expect(mockState.drawings).toHaveLength(1);

    // Migration collision: attacker tries to migrate local copy of owner's project/floor
    mockState.localProjects = [
      {
        id: "proj-owned",
        name: "Private Plan Copy",
        client: "",
        notes: "",
        createdAt: "2026-11-20T00:00:00.000Z",
        floors: [{ id: "floor-owned", name: "Basement", fixtures: [] }],
      },
    ];
    mockState.localDrawings = [{ floorId: "floor-owned", blob: makeDrawingBlob("hijack") }];

    const migrationRes = await migrateLocalDataToSupabase();
    expect(migrationRes.success).toBe(false);
    expect(migrationRes.failedItems.some((f) => f.code === "42501")).toBe(true);
    // Crucial: attacker blob was NOT uploaded to Storage because ownership check failed before upload!
    expect(mockState.storageObjects.size).toBe(0);
  });

  it("5 & 6. Retries previously failed drawing-133eda6.png cleanly (ensuring parent project/floor & handling orphan blobs) and completes with 0 failures", async () => {
    // Subcase A: Floor exists locally without background.name (generating "drawing-133eda6.png"),
    // and only the failed drawing's floorId is passed in retryItemIds.
    mockState.localProjects = [
      {
        id: "proj-retry-1",
        name: "Client Residence",
        client: "Client",
        notes: "",
        createdAt: "2026-11-21T00:00:00.000Z",
        floors: [
          {
            id: "133eda6abcd",
            name: "First Floor",
            fixtures: [],
          },
        ],
      },
    ];
    mockState.localDrawings = [
      { floorId: "133eda6abcd", blob: makeDrawingBlob("drawing-bytes") },
    ];

    const retryRes = await migrateLocalDataToSupabase(undefined, ["133eda6abcd"]);

    expect(retryRes.success).toBe(true);
    expect(retryRes.verified).toBe(true);
    expect(retryRes.failedItems).toHaveLength(0);
    expect(retryRes.migratedCounts.drawings).toBe(1);
    expect(mockState.projects).toHaveLength(1);
    expect(mockState.floors).toHaveLength(1);
    expect(mockState.drawings[0]).toMatchObject({
      floor_id: "133eda6abcd",
      project_id: "proj-retry-1",
      name: "drawing-133eda6a.png",
    });

    // Subcase B: Orphaned IndexedDB blob whose parent project was deleted locally
    // does not trigger pending migration or 42501 RLS errors on retry.
    mockState.localProjects = [];
    mockState.deletedProjectIds = new Set(["deleted-proj-1"]);
    mockState.projects = [];
    mockState.floors = [];
    mockState.drawings = [];
    mockState.storageObjects.clear();
    mockState.localDrawings = [
      { floorId: "133eda6", blob: makeDrawingBlob("orphaned-drawing") },
    ];

    const needCheck = await checkMigrationNeeded({ id: "user-owner-1" });
    expect(needCheck.needed).toBe(false);
    expect(needCheck.pendingCounts.drawings).toBe(0);

    const orphanRetryRes = await migrateLocalDataToSupabase(undefined, ["133eda6"]);
    expect(orphanRetryRes.success).toBe(true);
    expect(orphanRetryRes.verified).toBe(true);
    expect(orphanRetryRes.failedItems).toHaveLength(0);
    expect(mockState.storageObjects.size).toBe(0);
    expect(mockState.drawings).toHaveLength(0);
  });
});
