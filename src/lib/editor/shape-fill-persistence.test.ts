import { describe, it, expect, vi, beforeEach } from "vitest";
import { parseArea, parseProjects, saveProjects, loadProjects, type Project } from "@/lib/projects";
import {
  syncProjectToCloudWithResult,
  fetchProjectsFromCloud,
} from "@/lib/repositories/projects-repository";

// In-memory mock storage
let store: Record<string, string> = {};

let savedProjectRow: Record<string, unknown> | null = null;
let savedFloors: Record<string, unknown>[] = [];
let savedDrawings: Record<string, unknown>[] = [];

const mockSupabase = {
  auth: {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: "user_test_456" } },
    }),
  },
  from: vi.fn((table: string) => {
    if (table === "projects") {
      return {
        upsert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          savedProjectRow = payload;
          return {
            select: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { updated_at: "2026-11-24T14:45:00.000Z" },
                error: null,
              }),
            }),
          };
        }),
        select: vi.fn().mockReturnValue({
          order: vi.fn().mockImplementation(() =>
            Promise.resolve({
              data: savedProjectRow ? [savedProjectRow] : [],
              error: null,
            }),
          ),
        }),
      };
    }
    if (table === "floors") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ data: savedFloors, error: null }),
          in: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: savedFloors, error: null }),
          }),
        }),
        upsert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          savedFloors = [payload];
          return Promise.resolve({ error: null });
        }),
        delete: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    if (table === "drawings") {
      return {
        select: vi.fn().mockReturnValue({
          in: vi.fn().mockImplementation(() => Promise.resolve({ data: savedDrawings, error: null })),
        }),
        upsert: vi.fn().mockImplementation((payload: Record<string, unknown>) => {
          savedDrawings = [payload];
          return Promise.resolve({ error: null });
        }),
        delete: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    if (table === "fixture_instances") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          in: vi.fn().mockReturnValue({
            order: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        }),
        delete: vi.fn().mockReturnValue({
          in: vi.fn().mockResolvedValue({ error: null }),
        }),
      };
    }
    return {};
  }),
};

vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: () => true,
  getBrowserSupabase: () => mockSupabase,
}));

beforeEach(() => {
  store = {};
  savedProjectRow = null;
  savedFloors = [];
  savedDrawings = [];
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, val: string) => {
        store[key] = val;
      },
      removeItem: (key: string) => {
        delete store[key];
      },
    },
  });
});

describe("Shape fillStyle Persistence & Normalization (Regression Tests)", () => {
  describe("1. parseArea parser & validator", () => {
    it("preserves explicit fillStyle: 'outline' on rectangle, polygon, and circle", () => {
      const rect = parseArea({
        id: "rect-1",
        type: "rectangle",
        x: 10,
        y: 20,
        width: 100,
        height: 80,
        color: "#EF4444",
        opacity: 0.2,
        fillStyle: "outline",
        strokeWidth: 2.5,
        strokeOpacity: 0.9,
      });
      expect(rect).not.toBeNull();
      expect(rect?.fillStyle).toBe("outline");

      const poly = parseArea({
        id: "poly-1",
        type: "polygon",
        x: 0,
        y: 0,
        width: 50,
        height: 50,
        points: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 25, y: 50 }],
        color: "#3B82F6",
        opacity: 0.3,
        fillStyle: "outline",
      });
      expect(poly?.fillStyle).toBe("outline");

      const circle = parseArea({
        id: "circ-1",
        type: "circle",
        x: 30,
        y: 30,
        width: 60,
        height: 60,
        color: "#10B981",
        opacity: 0.15,
        fillStyle: "outline",
      });
      expect(circle?.type).toBe("circle");
      expect(circle?.fillStyle).toBe("outline");
    });

    it("preserves explicit fillStyle: 'both' on rectangle, polygon, and circle", () => {
      const rect = parseArea({
        id: "rect-both",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 120,
        height: 90,
        color: "#8B5CF6",
        opacity: 0.25,
        fillStyle: "both",
        strokeWidth: 2,
        strokeOpacity: 1,
      });
      expect(rect?.fillStyle).toBe("both");

      const circle = parseArea({
        id: "circ-both",
        type: "circle",
        x: 10,
        y: 10,
        width: 40,
        height: 40,
        color: "#F59E0B",
        opacity: 0.4,
        fillStyle: "both",
      });
      expect(circle?.type).toBe("circle");
      expect(circle?.fillStyle).toBe("both");
    });

    it("preserves explicit fillStyle: 'fill'", () => {
      const rect = parseArea({
        id: "rect-fill",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        color: "#6366F1",
        opacity: 0.18,
        fillStyle: "fill",
      });
      expect(rect?.fillStyle).toBe("fill");
    });

    it("applies 'fill' only when shape genuinely has no saved style (legacy data)", () => {
      const legacyRect = parseArea({
        id: "rect-legacy",
        type: "rectangle",
        x: 5,
        y: 5,
        width: 80,
        height: 60,
        color: "#2563EB",
        opacity: 0.18,
      });
      expect(legacyRect?.fillStyle).toBe("fill");

      const legacyPoly = parseArea({
        id: "poly-legacy",
        type: "polygon",
        x: 0,
        y: 0,
        width: 40,
        height: 40,
        points: [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 20, y: 40 }],
        color: "#10B981",
        opacity: 0.2,
      });
      expect(legacyPoly?.fillStyle).toBe("fill");
    });

    it("does not apply fillStyle to line shapes", () => {
      const line = parseArea({
        id: "line-1",
        type: "line",
        x: 0,
        y: 0,
        width: 100,
        height: 0,
        points: [{ x: 0, y: 0 }, { x: 100, y: 0 }],
        color: "#000000",
        opacity: 1,
        strokeWidth: 3,
      });
      expect(line?.type).toBe("line");
      expect(line?.fillStyle).toBeUndefined();
    });

    it("preserves rotation angle", () => {
      const rotated = parseArea({
        id: "rect-rot",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 50,
        height: 50,
        color: "#2563EB",
        opacity: 0.2,
        fillStyle: "outline",
        rotation: 45,
      });
      expect(rotated?.rotation).toBe(45);
    });
  });

  describe("2. Project Serialization Round-Trip (Cloud-Only, Zero localStorage)", () => {
    it("preserves Outline, Both, and Fill styles via parseProjects without writing localStorage", () => {
      const testProject: Project = {
        id: "proj_shape_test",
        name: "Shape Styles Project",
        client: "Client 1",
        notes: "",
        createdAt: "2026-11-24T10:00:00Z",
        updatedAt: "2026-11-24T10:00:00Z",
        floors: [
          {
            id: "floor_1",
            name: "Ground Floor",
            fixtures: [],
            areas: [
              {
                id: "shape-outline",
                type: "rectangle",
                x: 100,
                y: 100,
                width: 200,
                height: 150,
                color: "#EF4444",
                opacity: 0.18,
                fillStyle: "outline",
                strokeWidth: 2,
                strokeOpacity: 1,
              },
              {
                id: "shape-both",
                type: "rectangle",
                x: 350,
                y: 100,
                width: 180,
                height: 120,
                color: "#8B5CF6",
                opacity: 0.25,
                fillStyle: "both",
                strokeWidth: 2,
                strokeOpacity: 0.8,
              },
              {
                id: "shape-fill",
                type: "rectangle",
                x: 600,
                y: 100,
                width: 150,
                height: 100,
                color: "#10B981",
                opacity: 0.2,
                fillStyle: "fill",
                strokeWidth: 1.5,
                strokeOpacity: 0.7,
              },
            ],
          },
        ],
      };

      // 1. saveProjects is a Cloud-Only no-op and writes nothing locally
      saveProjects([testProject]);
      expect(Object.keys(store)).toHaveLength(0);
      expect(loadProjects()).toEqual([]);

      // 2. Cloud JSON round-trip preserves all area fill styles
      const loaded = parseProjects(JSON.stringify([testProject]));
      expect(loaded.length).toBe(1);

      const floor = loaded[0].floors![0];
      expect(floor.areas?.length).toBe(3);

      const outlineShape = floor.areas?.find((a) => a.id === "shape-outline");
      const bothShape = floor.areas?.find((a) => a.id === "shape-both");
      const fillShape = floor.areas?.find((a) => a.id === "shape-fill");

      // Verify that Outline and Both did NOT reset to "Fill"!
      expect(outlineShape?.fillStyle).toBe("outline");
      expect(bothShape?.fillStyle).toBe("both");
      expect(fillShape?.fillStyle).toBe("fill");

      // Verify geometry and styles are preserved
      expect(outlineShape?.color).toBe("#EF4444");
      expect(outlineShape?.strokeWidth).toBe(2);
      expect(bothShape?.strokeOpacity).toBe(0.8);
    });
  });

  describe("3. Supabase Cloud Sync & Remote Fetch Round-Trip", () => {
    it("preserves Outline, Both, and Fill styles across Supabase cloud save and cloud fetch", async () => {
      const cloudTestProject: Project = {
        id: "proj_cloud_shapes",
        name: "Cloud Shapes Test",
        client: "Client B",
        notes: "",
        createdAt: "2026-11-24T10:00:00Z",
        updatedAt: "2026-11-24T10:00:00Z",
        floors: [
          {
            id: "floor_c1",
            name: "Level 1",
            fixtures: [],
            areas: [
              {
                id: "shape-c-outline",
                type: "rectangle",
                x: 50,
                y: 50,
                width: 150,
                height: 100,
                color: "#3B82F6",
                opacity: 0.18,
                fillStyle: "outline",
                strokeWidth: 2,
                strokeOpacity: 1,
              },
              {
                id: "shape-c-both",
                type: "circle",
                x: 250,
                y: 50,
                width: 120,
                height: 120,
                color: "#10B981",
                opacity: 0.3,
                fillStyle: "both",
                strokeWidth: 2.5,
                strokeOpacity: 0.9,
              },
            ],
          },
        ],
      };

      // 1. Sync to cloud
      const syncResult = await syncProjectToCloudWithResult(cloudTestProject);
      expect(syncResult.success).toBe(true);

      // Verify notes payload includes floorsMeta with fillStyle intact
      expect(savedProjectRow).not.toBeNull();
      const notesJson = JSON.parse(savedProjectRow!.notes as string);
      const floorMeta = notesJson.floorsMeta["floor_c1"];
      expect(floorMeta.areas[0].fillStyle).toBe("outline");
      expect(floorMeta.areas[1].fillStyle).toBe("both");

      // 2. Fetch from cloud (second PC or fresh session)
      const fetchedProjects = await fetchProjectsFromCloud();
      expect(fetchedProjects).not.toBeNull();
      expect(fetchedProjects?.length).toBe(1);

      const fetchedFloor = fetchedProjects![0].floors![0];
      const fetchedOutline = fetchedFloor.areas?.find((a) => a.id === "shape-c-outline");
      const fetchedBoth = fetchedFloor.areas?.find((a) => a.id === "shape-c-both");

      expect(fetchedOutline?.fillStyle).toBe("outline");
      expect(fetchedBoth?.type).toBe("circle");
      expect(fetchedBoth?.fillStyle).toBe("both");
    });

    it("preserves floor background.locked across Supabase sync and fetchProjectsFromCloud", async () => {
      const lockProject: Project = {
        id: "proj-lock-sync",
        name: "Lock Sync Project",
        client: "Client",
        notes: "",
        revision: 1,
        createdAt: "2026-11-27T10:00:00.000Z",
        updatedAt: "2026-11-27T10:05:00.000Z",
        floors: [
          {
            id: "floor-lock-1",
            name: "Ground Floor",
            fixtures: [],
            areas: [],
            background: {
              kind: "image",
              name: "plan.png",
              mime: "image/png",
              sizeBytes: 2048,
              width: 1000,
              height: 800,
              storagePath: "user_test_456/plan.png",
              importedAt: "2026-11-27T10:00:00.000Z",
              locked: true,
            },
          },
        ],
      };

      const syncRes = await syncProjectToCloudWithResult(lockProject);
      expect(syncRes.success).toBe(true);

      const notesJson = JSON.parse(savedProjectRow!.notes as string);
      expect(notesJson.floorsMeta["floor-lock-1"].locked).toBe(true);

      const fetched = await fetchProjectsFromCloud();
      expect(fetched?.[0]?.floors?.[0]?.background?.locked).toBe(true);
    });
  });
});
