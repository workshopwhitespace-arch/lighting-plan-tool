import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadProjects,
  markProjectAsDeleted,
  loadDeletedProjectIds,
  type Project,
} from "@/lib/projects";
import {
  addProject,
  deleteProject,
  resetProjectStoreForTesting,
  resetInMemoryProjectCacheForTesting,
  triggerBackgroundCloudSync,
  getPendingDeleteProjectIds,
  getProjectsSnapshotForTesting,
} from "@/hooks/use-projects";
import * as projectsRepo from "@/lib/repositories/projects-repository";
import { inspectLocalData } from "@/lib/supabase/migration";

// Mock localStorage and window
const store = new Map<string, string>();
const localStorageMock = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, value.toString());
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
  clear: () => {
    store.clear();
  },
};

(globalThis as unknown as Record<string, unknown>).window = {
  localStorage: localStorageMock,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
};

(globalThis as unknown as Record<string, unknown>).localStorage = localStorageMock;

// Mock Supabase client
vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: vi.fn(() => true),
  getBrowserSupabase: vi.fn(() => ({
    auth: {
      getUser: vi.fn(async () => ({ data: { user: null }, error: null })),
    },
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn(),
    })),
  })),
}));

describe("Project Deletion & Persistence Bug Fixes", () => {
  beforeEach(() => {
    store.clear();
    resetProjectStoreForTesting();
    vi.restoreAllMocks();
  });

  describe("1. In-Memory Session Deletion (Cloud-Only)", () => {
    it("deletes project from session cache and never persists to localStorage", async () => {
      // Unauthenticated user (session memory only, zero local persistence)
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(false);

      // Create a test project
      const proj = addProject({
        name: "Sunset Villa",
        client: "Client A",
        notes: "Initial project note",
      });

      // Verify project exists in active session cache and nothing is written to localStorage
      expect(getProjectsSnapshotForTesting().some((p) => p.id === proj.id)).toBe(true);
      expect(store.size).toBe(0);

      // Delete the project
      const res = await deleteProject(proj.id);
      expect(res.success).toBe(true);

      // Verify project is removed from memory store and never written to localStorage
      expect(getProjectsSnapshotForTesting().some((p) => p.id === proj.id)).toBe(false);
      expect(loadProjects()).toEqual([]);
      expect(store.size).toBe(0);

      // Verify it is recorded in in-memory deletedProjectIds tombstone
      const deletedIds = loadDeletedProjectIds();
      expect(deletedIds.has(proj.id)).toBe(true);

      // Simulate page refresh / new application session (clears in-memory cache)
      resetInMemoryProjectCacheForTesting();
      expect(getProjectsSnapshotForTesting()).toEqual([]);
    });

    it("does not delete unrelated projects when deleting a target project", async () => {
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(false);

      const p1 = addProject({ name: "Project One", client: "Client 1", notes: "" });
      const p2 = addProject({ name: "Project Two", client: "Client 2", notes: "" });
      const p3 = addProject({ name: "Project Three", client: "Client 3", notes: "" });

      // Delete only Project Two
      const res = await deleteProject(p2.id);
      expect(res.success).toBe(true);

      const current = getProjectsSnapshotForTesting();
      expect(current.map((p) => p.id)).toEqual([p3.id, p1.id]);
      expect(current.some((p) => p.id === p2.id)).toBe(false);
    });
  });

  describe("2. Cloud Mode Deletion & Offline Queue", () => {
    it("deletes from Supabase Cloud when authenticated and online", async () => {
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(true);
      const deleteCloudSpy = vi.spyOn(projectsRepo, "deleteProjectFromCloud").mockResolvedValue({ success: true });

      const proj = addProject({ name: "Skyline Hotel", client: "Skyline Corp", notes: "" });

      // Ensure online
      Object.defineProperty(navigator, "onLine", { value: true, configurable: true });

      // Delete while online
      const res = await deleteProject(proj.id);
      expect(res.success).toBe(true);
      expect(deleteCloudSpy).toHaveBeenCalledWith(proj.id);
      expect(getPendingDeleteProjectIds().has(proj.id)).toBe(false);

      // Ensure project does not return
      expect(loadProjects().some((p) => p.id === proj.id)).toBe(false);
    });

    it("queues cloud deletion in pendingDeleteProjectIds when offline and syncs when online", async () => {
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(true);
      const deleteCloudSpy = vi.spyOn(projectsRepo, "deleteProjectFromCloud").mockResolvedValue({ success: true });

      // Simulate offline browser
      const originalOnLine = navigator.onLine;
      Object.defineProperty(navigator, "onLine", { value: false, configurable: true });

      const proj = addProject({ name: "Mountain Lodge", client: "Summit LLC", notes: "" });

      // Delete while offline
      const res = await deleteProject(proj.id);
      expect(res.success).toBe(true);

      // In-memory state is immediately clean
      expect(getProjectsSnapshotForTesting().some((p) => p.id === proj.id)).toBe(false);

      // Cloud deletion is queued
      expect(getPendingDeleteProjectIds().has(proj.id)).toBe(true);
      expect(deleteCloudSpy).not.toHaveBeenCalled();

      // Restore online status
      Object.defineProperty(navigator, "onLine", { value: originalOnLine, configurable: true });

      // Simulate triggerBackgroundCloudSync running when back online
      vi.spyOn(projectsRepo, "fetchProjectsFromCloud").mockResolvedValue([]);
      await triggerBackgroundCloudSync();

      // Verify deletion was executed against cloud and queue was cleared
      expect(deleteCloudSpy).toHaveBeenCalledWith(proj.id);
      expect(getPendingDeleteProjectIds().has(proj.id)).toBe(false);
    });
  });

  describe("3. Multi-PC Deletion & Anti-Resurrection", () => {
    it("does not resurrect a cloud-deleted project on a second PC with stale session cache", async () => {
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(true);

      const staleProject: Project = {
        id: "proj-deleted-on-pc-a",
        name: "Old Project Deleted on PC A",
        client: "Client A",
        notes: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      const cloudActiveProject: Project = {
        id: "proj-active-in-cloud",
        name: "Active Cloud Project",
        client: "Client B",
        notes: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      // Step 1: PC B initially fetches both projects into its session cache
      const fetchSpy = vi
        .spyOn(projectsRepo, "fetchProjectsFromCloud")
        .mockResolvedValue([staleProject, cloudActiveProject]);
      await triggerBackgroundCloudSync();
      expect(getProjectsSnapshotForTesting().some((p) => p.id === "proj-deleted-on-pc-a")).toBe(true);

      // Step 2: PC A deletes staleProject in cloud, so subsequent cloud fetch excludes it
      fetchSpy.mockResolvedValue([cloudActiveProject]);
      const syncSpy = vi.spyOn(projectsRepo, "syncProjectToCloud");

      // PC B syncs with cloud again
      await triggerBackgroundCloudSync();

      const projects = getProjectsSnapshotForTesting();
      // Only active project should be present
      expect(projects.some((p) => p.id === "proj-active-in-cloud")).toBe(true);
      // Stale deleted project must NOT be resurrected
      expect(projects.some((p) => p.id === "proj-deleted-on-pc-a")).toBe(false);
      // Stale project must NOT be re-synced to cloud
      expect(syncSpy).not.toHaveBeenCalledWith(expect.objectContaining({ id: "proj-deleted-on-pc-a" }));
      // Stale project must be tombstoned
      expect(loadDeletedProjectIds().has("proj-deleted-on-pc-a")).toBe(true);
    });

    it("auto-migration ignores tombstoned deleted projects and never re-migrates them", async () => {
      // Mark a project as deleted
      markProjectAsDeleted("proj-tombstoned-123");

      // Even if raw local storage somehow had it, inspectLocalData must exclude it
      const inventory = await inspectLocalData();
      expect(inventory.projects.some((p) => p.id === "proj-tombstoned-123")).toBe(false);
    });

    it("queues cloud deletion if Supabase returns a network or server error", async () => {
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(true);
      vi.spyOn(projectsRepo, "deleteProjectFromCloud").mockResolvedValue({
        success: false,
        error: "503 Service Unavailable",
      });

      const proj = addProject({ name: "Harbor View", client: "Harbor LLC", notes: "" });
      const res = await deleteProject(proj.id);

      // Session state still clears immediately
      expect(res.success).toBe(true);
      expect(getProjectsSnapshotForTesting().some((p) => p.id === proj.id)).toBe(false);

      // Queued for automatic retry when connection stabilizes
      expect(getPendingDeleteProjectIds().has(proj.id)).toBe(true);
    });
  });
});
