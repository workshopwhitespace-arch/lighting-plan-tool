import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  fetchProjectByIdFromCloud,
  syncProjectToCloudWithResult,
} from "@/lib/repositories/projects-repository";
import {
  saveProjectToServer,
  fetchAndAdoptCloudProject,
} from "@/hooks/use-projects";
import { loadFinalPageDraft } from "@/components/export/export-center-dialog";
import type { Project } from "@/lib/projects";
import type { FinalPageContent } from "@/lib/export/final-page-types";
import * as fs from "fs";
import * as path from "path";

type DbRow = Record<string, unknown>;

// In-memory mock database tables
const mockDbProjects: DbRow[] = [];
const mockDbFloors: DbRow[] = [];
const mockDbDrawings: DbRow[] = [];
const mockDbFixtures: DbRow[] = [];

const mockSupabase = {
  auth: {
    getUser: vi.fn().mockResolvedValue({
      data: { user: { id: "user_test_456", email: "designer@example.com" } },
    }),
  },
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
          eq: vi.fn().mockImplementation((col: string, val: unknown) => ({
            order: vi.fn().mockImplementation(() => {
              const filtered = mockDbFixtures.filter((f) => f[col] === val);
              return Promise.resolve({ data: filtered, error: null });
            }),
          })),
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

describe("Server-First Autosave Architecture (Phases 1 & 2)", () => {
  beforeEach(() => {
    mockDbProjects.length = 0;
    mockDbFloors.length = 0;
    mockDbDrawings.length = 0;
    mockDbFixtures.length = 0;
    vi.clearAllMocks();
  });

  describe("Phase 1: Realtime Publication Migration Preparation", () => {
    it("migration file exists and configures replica identity full and publication idempotently", () => {
      const migrationPath = path.resolve(
        process.cwd(),
        "supabase/migrations/20261121000001_realtime_publication_and_replica_identity.sql",
      );
      expect(fs.existsSync(migrationPath)).toBe(true);

      const content = fs.readFileSync(migrationPath, "utf-8");
      expect(content).toContain("alter table public.projects replica identity full;");
      expect(content).toContain("alter table public.floors replica identity full;");
      expect(content).toContain("alter table public.fixture_instances replica identity full;");
      expect(content).toContain("alter table public.drawings replica identity full;");

      expect(content).toContain("create publication supabase_realtime;");
      expect(content).toContain("alter publication supabase_realtime add table public.projects;");
      expect(content).toContain("alter publication supabase_realtime add table public.floors;");
      expect(content).toContain("alter publication supabase_realtime add table public.fixture_instances;");
      expect(content).toContain("alter publication supabase_realtime add table public.drawings;");
    });
  });

  describe("Phase 2: Server-First Persistence & Direct Cloud Fetch", () => {
    const mockFinalPage: FinalPageContent = {
      title: "Custom Lighting Schedule",
      entries: [
        {
          id: "entry_1",
          title: "SPARK / DION",
          color: "#E06D85",
          wattage: "7W",
          quantity: 12,
          options: [
            {
              id: "opt_1",
              name: "SPARK",
              wattage: "7W",
              quantity: 12,
              imageDataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
            },
          ],
        },
      ],
    };

    const testProject: Project = {
      id: "proj_server_first_1",
      name: "Server First Villa",
      client: "Estate Owner",
      notes: "High priority project",
      createdAt: "2026-11-21T00:00:00.000Z",
      updatedAt: "2026-11-21T00:00:00.000Z",
      revision: 1,
      finalPageContent: mockFinalPage,
      exportSettings: {
        includeFinish: true,
        includeCct: false,
      },
      floors: [
        {
          id: "fl_ground",
          name: "Ground Floor",
          sheetOrientation: "landscape",
          backgroundOpacity: 0.9,
          areas: [
            {
              id: "area_rect_1",
              type: "rectangle",
              color: "#3B82F6",
              opacity: 0.2,
              x: 100,
              y: 100,
              width: 250,
              height: 180,
            },
          ],
          fixtures: [
            {
              id: "fix_1",
              typeId: "type_spark",
              model: "SPARK",
              wattage: 7,
              wattageLabel: "7W",
              color: "#E06D85",
              symbol: "cob",
              finish: "White",
              cct: "3000K",
              x: 150,
              y: 150,
              rotation: 90,
              scale: 1.5,
            },
          ],
        },
      ],
    };

    it("syncProjectToCloudWithResult persists finalPageContent, exportSettings, and areas with verified server confirmation", async () => {
      const syncResult = await syncProjectToCloudWithResult(testProject);
      expect(syncResult.success).toBe(true);
      expect(syncResult.revision).toBe(2);
      expect(syncResult.updatedAt).toBeDefined();

      // Check database state
      expect(mockDbProjects.length).toBe(1);
      const savedProj = mockDbProjects[0];
      expect(savedProj.id).toBe("proj_server_first_1");
      expect(typeof savedProj.notes).toBe("string");

      const envelope = JSON.parse(savedProj.notes as string);
      expect(envelope.__lumen_v1).toBe(true);
      expect(envelope.userNotes).toBe("High priority project");
      expect(envelope.revision).toBe(2);
      expect(envelope.finalPageContent).toBeDefined();
      expect(envelope.finalPageContent.title).toBe("Custom Lighting Schedule");
      expect(envelope.finalPageContent.entries[0].options[0].name).toBe("SPARK");
      expect(envelope.exportSettings.includeFinish).toBe(true);
      expect(envelope.floorsMeta["fl_ground"].areas.length).toBe(1);
    });

    it("fetchProjectByIdFromCloud directly resolves project with finalPageContent and exportSettings from cloud", async () => {
      await syncProjectToCloudWithResult(testProject);

      const fetched = await fetchProjectByIdFromCloud("proj_server_first_1");
      expect(fetched).not.toBeNull();
      expect(fetched?.id).toBe("proj_server_first_1");
      expect(fetched?.name).toBe("Server First Villa");
      expect(fetched?.notes).toBe("High priority project");
      expect(fetched?.revision).toBe(2);

      // Verify finalPageContent and exportSettings reached client
      expect(fetched?.finalPageContent?.title).toBe("Custom Lighting Schedule");
      expect(fetched?.finalPageContent?.entries.length).toBe(1);
      expect(fetched?.finalPageContent?.entries[0].title).toBe("SPARK / DION");
      expect(fetched?.exportSettings?.includeFinish).toBe(true);

      // Verify floor geometry
      expect(fetched?.floors?.length).toBe(1);
      const fl = fetched!.floors![0];
      expect(fl.areas?.length).toBe(1);
      expect(fl.areas![0].id).toBe("area_rect_1");
      expect(fl.fixtures.length).toBe(1);
      expect(fl.fixtures[0].rotation).toBe(90);
      expect(fl.fixtures[0].scale).toBe(1.5);
    });

    it("saveProjectToServer guarantees server-confirmed persistence and updates local cache", async () => {
      const result = await saveProjectToServer(testProject);
      expect(result.success).toBe(true);
      expect(result.project.revision).toBe(2);

      // Verify that loadFinalPageDraft reads from project.finalPageContent
      const draft = loadFinalPageDraft(result.project.id, result.project);
      expect(draft).not.toBeNull();
      expect(draft?.title).toBe("Custom Lighting Schedule");
    });

    it("fetchAndAdoptCloudProject seamlessly adopts remote project into local cache for second PC cold-start", async () => {
      // Server has the project saved by PC A
      await syncProjectToCloudWithResult(testProject);

      // PC B opens with zero prior local cache
      const adopted = await fetchAndAdoptCloudProject("proj_server_first_1");
      expect(adopted).not.toBeNull();
      expect(adopted?.id).toBe("proj_server_first_1");
      expect(adopted?.floors?.length).toBe(1);
      expect(adopted?.finalPageContent?.title).toBe("Custom Lighting Schedule");
    });
  });
});
