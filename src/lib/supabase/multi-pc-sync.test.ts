import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  fetchProjectsFromCloud,
  syncProjectToCloud,
} from "@/lib/repositories/projects-repository";
import type { Project, Floor } from "@/lib/projects";

type DbRow = Record<string, unknown>;

// Mock Supabase client
const mockDbProjects: DbRow[] = [];
const mockDbFloors: DbRow[] = [];
const mockDbDrawings: DbRow[] = [];
const mockDbFixtures: DbRow[] = [];

const mockSupabase = {
  auth: {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: "user_test_123", email: "architect@example.com" } },
    }),
  },
  from: vi.fn((table: string) => {
    if (table === "projects") {
      return {
        select: vi.fn().mockReturnValue({
          order: vi.fn().mockResolvedValue({ data: mockDbProjects, error: null }),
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
          in: vi.fn().mockResolvedValue({ error: null }),
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    if (table === "floors") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: unknown) => {
            const filtered = mockDbFloors.filter((f) => f[col] === val);
            return Promise.resolve({ data: filtered, error: null });
          }),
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
          in: vi.fn().mockResolvedValue({ data: mockDbDrawings, error: null }),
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
          in: vi.fn().mockResolvedValue({ error: null }),
          eq: vi.fn().mockResolvedValue({ error: null }),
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
        upsert: vi.fn().mockImplementation((payload: DbRow | DbRow[]) => {
          const rows = Array.isArray(payload) ? payload : [payload];
          for (const row of rows) {
            const idx = mockDbFixtures.findIndex((f) => f.id === row.id);
            if (idx >= 0) {
              mockDbFixtures[idx] = { ...mockDbFixtures[idx], ...row };
            } else {
              mockDbFixtures.push(row);
            }
          }
          return Promise.resolve({ error: null });
        }),
        delete: vi.fn().mockReturnValue({
          in: vi.fn().mockImplementation((col: string, ids: string[]) => {
            const idSet = new Set(ids);
            for (let i = mockDbFixtures.length - 1; i >= 0; i--) {
              if (idSet.has(String(mockDbFixtures[i].id))) {
                mockDbFixtures.splice(i, 1);
              }
            }
            return Promise.resolve({ error: null });
          }),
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

describe("Multi-PC Project Cloud Synchronization & Reconcile", () => {
  beforeEach(() => {
    mockDbProjects.length = 0;
    mockDbFloors.length = 0;
    mockDbDrawings.length = 0;
    mockDbFixtures.length = 0;
    vi.clearAllMocks();
  });

  it("1. PC A syncs project with fixtures (rotation, scale, symbols, colors) and areas to cloud", async () => {
    const floorA: Floor = {
      id: "fl_pc_a",
      name: "Level 1",
      sheetOrientation: "landscape",
      backgroundOpacity: 0.85,
      areas: [
        {
          id: "area_1",
          type: "rectangle",
          color: "#E06D85",
          opacity: 0.2,
          x: 50,
          y: 50,
          width: 200,
          height: 150,
        },
      ],
      modelColors: {
        EVAN: { hex: "#E06D85", paletteIndex: 0 },
        ORBIX: { hex: "#F59E0B", paletteIndex: 1 },
      },
      fixtures: [
        {
          id: "fix_1",
          typeId: "type_evan",
          model: "EVAN",
          wattage: 7,
          wattageLabel: "7W",
          color: "#E06D85",
          symbol: "cob",
          finish: "White",
          cct: "3000K",
          x: 120,
          y: 180,
          rotation: 45,
          scale: 1.25,
        },
      ],
    };

    const projectA: Project = {
      id: "proj_sync_test",
      name: "Multi-PC Villa",
      client: "Luxury Client",
      notes: "Architectural lighting project",
      floors: [floorA],
      createdAt: "2026-11-19T08:00:00.000Z",
      updatedAt: "2026-11-19T08:30:00.000Z",
    };

    const syncOk = await syncProjectToCloud(projectA);
    expect(syncOk).toBe(true);

    expect(mockDbProjects.length).toBe(1);
    expect(mockDbFloors.length).toBe(1);
    expect(mockDbFixtures.length).toBe(1);

    // Verify PC B fetches the project from cloud and receives exact layout, rotation, scale, and areas
    const fetchedProjects = await fetchProjectsFromCloud();
    expect(fetchedProjects).not.toBeNull();
    expect(fetchedProjects?.length).toBe(1);

    const fetchedProj = fetchedProjects![0];
    expect(fetchedProj.id).toBe("proj_sync_test");
    expect(fetchedProj.notes).toBe("Architectural lighting project");
    expect(fetchedProj.floors?.length).toBe(1);

    const fetchedFloor = fetchedProj.floors![0];
    expect(fetchedFloor.name).toBe("Level 1");
    expect(fetchedFloor.sheetOrientation).toBe("landscape");
    expect(fetchedFloor.backgroundOpacity).toBe(0.85);

    // Check areas preserved
    expect(fetchedFloor.areas?.length).toBe(1);
    expect(fetchedFloor.areas![0].id).toBe("area_1");
    expect(fetchedFloor.areas![0].color).toBe("#E06D85");

    // Check modelColors preserved
    expect(fetchedFloor.modelColors?.EVAN?.hex).toBe("#E06D85");

    // Check fixture preserved with rotation, scale, symbol, and wattage
    expect(fetchedFloor.fixtures.length).toBe(1);
    const fix = fetchedFloor.fixtures[0];
    expect(fix.id).toBe("fix_1");
    expect(fix.model).toBe("EVAN");
    expect(fix.color).toBe("#E06D85");
    expect(fix.symbol).toBe("cob");
    expect(fix.rotation).toBe(45);
    expect(fix.scale).toBe(1.25);
    expect(fix.wattageLabel).toBe("7W");
  });

  it("2. PC A modifies fixture positions; PC B fetches updated positions without data loss", async () => {
    const floorV1: Floor = {
      id: "fl_1",
      name: "Main Floor",
      fixtures: [
        {
          id: "fix_colt",
          typeId: "colt_id",
          model: "COLT",
          wattage: 10,
          color: "#3B82F6",
          symbol: "downlight",
          finish: "Black",
          cct: "4000K",
          x: 100,
          y: 100,
          rotation: 0,
          scale: 1,
        },
      ],
    };

    const projV1: Project = {
      id: "proj_v1",
      name: "Residence",
      client: "Luxury Client",
      notes: "Project notes",
      floors: [floorV1],
      createdAt: "2026-11-19T09:00:00.000Z",
      updatedAt: "2026-11-19T09:00:00.000Z",
    };

    await syncProjectToCloud(projV1);

    // PC A modifies fixture position from (100, 100) to (350, 420)
    const floorV2: Floor = {
      ...floorV1,
      fixtures: [
        {
          ...floorV1.fixtures[0],
          x: 350,
          y: 420,
        },
      ],
    };

    const projV2: Project = {
      ...projV1,
      updatedAt: "2026-11-19T09:15:00.000Z",
      floors: [floorV2],
    };

    await syncProjectToCloud(projV2);

    // PC B fetches latest cloud version
    const fetched = await fetchProjectsFromCloud();
    const updatedProj = fetched?.find((p) => p.id === "proj_v1");
    expect(updatedProj).toBeDefined();
    expect(updatedProj!.floors![0].fixtures[0].x).toBe(350);
    expect(updatedProj!.floors![0].fixtures[0].y).toBe(420);
  });
});
