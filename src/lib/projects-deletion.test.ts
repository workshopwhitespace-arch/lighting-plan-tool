import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  loadProjects,
  saveProjects,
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

  describe("1. Local Mode Deletion", () => {
    it("deletes project locally and permanently persists after page reload", async () => {
      // Unauthenticated user (Local Mode)
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(false);

      // Create a test project
      const proj = addProject({
        name: "Sunset Villa",
        client: "Client A",
        notes: "Initial project note",
      });

      // Verify project exists in store and localStorage
      expect(loadProjects().some((p) => p.id === proj.id)).toBe(true);

      // Delete the project
      const res = await deleteProject(proj.id);
      expect(res.success).toBe(true);

      // Verify project is removed from memory store
      expect(loadProjects().some((p) => p.id === proj.id)).toBe(false);

      // Simulate page refresh / new application session
      // Reset in-memory cache without clearing localStorage
      resetInMemoryProjectCacheForTesting();

      // Read from local storage after refresh
      const reloadedProjects = loadProjects();
      expect(reloadedProjects.some((p) => p.id === proj.id)).toBe(false);

      // Verify it is recorded in deletedProjectIds tombstone
      const deletedIds = loadDeletedProjectIds();
      expect(deletedIds.has(proj.id)).toBe(true);
    });

    it("does not delete unrelated projects when deleting a target project", async () => {
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(false);

      const p1 = addProject({ name: "Project One", client: "Client 1", notes: "" });
      const p2 = addProject({ name: "Project Two", client: "Client 2", notes: "" });
      const p3 = addProject({ name: "Project Three", client: "Client 3", notes: "" });

      // Delete only Project Two
      const res = await deleteProject(p2.id);
      expect(res.success).toBe(true);

      const current = loadProjects();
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

      // Local state is immediately clean
      expect(loadProjects().some((p) => p.id === proj.id)).toBe(false);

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
    it("does not resurrect a cloud-deleted project on a second PC with stale local cache", async () => {
      vi.spyOn(projectsRepo, "isUserAuthenticated").mockResolvedValue(true);

      // PC B has an old project in its localStorage from before
      const staleProject: Project = {
        id: "proj-deleted-on-pc-a",
        name: "Old Project Deleted on PC A",
        client: "Client A",
        notes: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      saveProjects([staleProject]);

      // Cloud returns only active projects (staleProject is absent because PC A deleted it)
      const cloudActiveProject: Project = {
        id: "proj-active-in-cloud",
        name: "Active Cloud Project",
        client: "Client B",
        notes: "",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      vi.spyOn(projectsRepo, "fetchProjectsFromCloud").mockResolvedValue([cloudActiveProject]);
      const syncSpy = vi.spyOn(projectsRepo, "syncProjectToCloud");

      // PC B syncs with cloud
      await triggerBackgroundCloudSync();

      const projects = loadProjects();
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

      // Local deletion still succeeds immediately
      expect(res.success).toBe(true);
      expect(loadProjects().some((p) => p.id === proj.id)).toBe(false);

      // Queued for automatic retry when connection stabilizes
      expect(getPendingDeleteProjectIds().has(proj.id)).toBe(true);
    });
  });
});
