import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  fetchProjectsFromCloud,
  syncProjectToCloud,
} from "@/lib/repositories/projects-repository";
import { createFixtureId } from "@/lib/editor/fixture-ops";
import { createAreaId } from "@/lib/editor/area-ops";
import type { Project, Floor } from "@/lib/projects";

type DbRow = Record<string, unknown>;

const mockDbProjects: DbRow[] = [];
const mockDbFloors: DbRow[] = [];
const mockDbDrawings: DbRow[] = [];
const mockDbFixtures: DbRow[] = [];

const mockSupabase = {
  auth: {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: "user_ctrl_drag", email: "designer@example.com" } },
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
          if (idx >= 0) mockDbProjects[idx] = { ...mockDbProjects[idx], ...payload };
          else mockDbProjects.push(payload);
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
          eq: vi.fn().mockImplementation((col: string, val: unknown) =>
            Promise.resolve({
              data: mockDbFloors.filter((f) => f[col] === val),
              error: null,
            }),
          ),
          in: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: mockDbFloors, error: null }),
          }),
        }),
        upsert: vi.fn().mockImplementation((payload: DbRow) => {
          const idx = mockDbFloors.findIndex((f) => f.id === payload.id);
          if (idx >= 0) mockDbFloors[idx] = { ...mockDbFloors[idx], ...payload };
          else mockDbFloors.push(payload);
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
        upsert: vi.fn().mockResolvedValue({ error: null }),
        delete: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ error: null }),
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    if (table === "fixture_instances") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockImplementation((col: string, val: unknown) =>
            Promise.resolve({
              data: mockDbFixtures.filter((f) => f[col] === val),
              error: null,
            }),
          ),
          in: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: mockDbFixtures, error: null }),
          }),
        }),
        upsert: vi.fn().mockImplementation((payload: DbRow | DbRow[]) => {
          const rows = Array.isArray(payload) ? payload : [payload];
          for (const row of rows) {
            const idx = mockDbFixtures.findIndex((f) => f.id === row.id);
            if (idx >= 0) mockDbFixtures[idx] = { ...mockDbFixtures[idx], ...row };
            else mockDbFixtures.push(row);
          }
          return Promise.resolve({ error: null });
        }),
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

describe("Ctrl + Drag Multi-PC Cloud Synchronization", () => {
  beforeEach(() => {
    mockDbProjects.length = 0;
    mockDbFloors.length = 0;
    mockDbDrawings.length = 0;
    mockDbFixtures.length = 0;
    vi.clearAllMocks();
  });

  it("syncs Ctrl + Drag duplicated fixture, shapes, arrow, and text across PCs via Supabase", async () => {
    const origFxId = createFixtureId();
    const dupFxId = createFixtureId();
    const origRectId = createAreaId();
    const dupRectId = createAreaId();
    const origArrowId = createAreaId();
    const dupArrowId = createAreaId();
    const origTextId = createAreaId();
    const dupTextId = createAreaId();

    const floorPcA: Floor = {
      id: "fl_ctrl_sync",
      name: "Ground Floor",
      fixtures: [
        {
          id: origFxId,
          typeId: "dev-spotlight-sp12",
          model: "Spark",
          wattage: 12,
          color: "#E06D85",
          symbol: "spot",
          finish: "White",
          cct: "3000K",
          rotation: 45,
          scale: 1.3,
          x: 100,
          y: 120,
        },
        {
          id: dupFxId,
          typeId: "dev-spotlight-sp12",
          model: "Spark",
          wattage: 12,
          color: "#E06D85",
          symbol: "spot",
          finish: "White",
          cct: "3000K",
          rotation: 45,
          scale: 1.3,
          x: 240,
          y: 220,
        },
      ],
      areas: [
        {
          id: origRectId,
          type: "rectangle",
          x: 20,
          y: 20,
          width: 80,
          height: 80,
          color: "#8E1523",
          opacity: 0.2,
          fillStyle: "outline",
          strokeWidth: 3,
          strokeOpacity: 1,
        },
        {
          id: dupRectId,
          type: "rectangle",
          x: 160,
          y: 140,
          width: 80,
          height: 80,
          color: "#8E1523",
          opacity: 0.2,
          fillStyle: "outline",
          strokeWidth: 3,
          strokeOpacity: 1,
        },
        {
          id: origArrowId,
          type: "arrow",
          x: 300,
          y: 50,
          width: 100,
          height: 0,
          points: [
            { x: 300, y: 50 },
            { x: 400, y: 50 },
          ],
          color: "#000000",
          opacity: 0.6,
          strokeWidth: 4,
          strokeOpacity: 0.6,
        },
        {
          id: dupArrowId,
          type: "arrow",
          x: 340,
          y: 120,
          width: 100,
          height: 0,
          points: [
            { x: 340, y: 120 },
            { x: 440, y: 120 },
          ],
          color: "#000000",
          opacity: 0.6,
          strokeWidth: 4,
          strokeOpacity: 0.6,
        },
        {
          id: origTextId,
          type: "text",
          x: 420,
          y: 200,
          width: 120,
          height: 30,
          text: "Hallway Note",
          fontSize: 18,
          color: "#2F4A63",
          opacity: 1,
        },
        {
          id: dupTextId,
          type: "text",
          x: 520,
          y: 260,
          width: 120,
          height: 30,
          text: "Hallway Note",
          fontSize: 18,
          color: "#2F4A63",
          opacity: 1,
        },
      ],
    };

    const projectPcA: Project = {
      id: "proj_ctrl_drag_sync",
      name: "Ctrl Drag Sync Project",
      client: "",
      notes: "",
      createdAt: "2026-11-28T06:00:00Z",
      floors: [floorPcA],
    };

    const syncRes = await syncProjectToCloud(projectPcA);
    expect(syncRes).toBe(true);

    // PC B fetches from Supabase cloud
    const cloudProjects = await fetchProjectsFromCloud();
    expect(cloudProjects).not.toBeNull();
    expect(cloudProjects!).toHaveLength(1);
    const syncedFloor = cloudProjects![0].floors?.[0];
    expect(syncedFloor?.fixtures).toHaveLength(2);
    expect(syncedFloor?.areas).toHaveLength(6);

    const fetchedOrigFx = syncedFloor?.fixtures?.find((f) => f.id === origFxId);
    const fetchedDupFx = syncedFloor?.fixtures?.find((f) => f.id === dupFxId);
    expect(fetchedOrigFx).toMatchObject({ x: 100, y: 120, rotation: 45, scale: 1.3 });
    expect(fetchedDupFx).toMatchObject({ x: 240, y: 220, rotation: 45, scale: 1.3 });

    const fetchedDupRect = syncedFloor?.areas?.find((a) => a.id === dupRectId);
    expect(fetchedDupRect).toMatchObject({
      type: "rectangle",
      fillStyle: "outline",
      strokeWidth: 3,
      strokeOpacity: 1,
      x: 160,
      y: 140,
    });

    const fetchedDupText = syncedFloor?.areas?.find((a) => a.id === dupTextId);
    expect(fetchedDupText).toMatchObject({
      type: "text",
      text: "Hallway Note",
      fontSize: 18,
      x: 520,
      y: 260,
    });
  });
});
