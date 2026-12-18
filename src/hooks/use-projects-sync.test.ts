import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  queueProjectCloudSync,
  waitForPendingSync,
  getProjectSyncStatus,
  getPendingSyncProjectIds,
  resetProjectStoreForTesting,
} from "./use-projects";
import type { Project } from "@/lib/projects";
import * as repo from "@/lib/repositories/projects-repository";
import * as supabaseClient from "@/lib/supabase/client";

vi.mock("@/lib/repositories/projects-repository", () => ({
  fetchProjectsFromCloud: vi.fn().mockResolvedValue([]),
  fetchProjectByIdFromCloud: vi.fn().mockResolvedValue(null),
  syncProjectToCloud: vi.fn().mockResolvedValue(true),
  syncProjectToCloudWithResult: vi.fn().mockResolvedValue({ success: true, updatedAt: "2026-11-24T12:00:00Z" }),
  deleteProjectFromCloud: vi.fn().mockResolvedValue(true),
  isUserAuthenticated: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: vi.fn().mockReturnValue(true),
  getBrowserSupabase: vi.fn().mockReturnValue(null),
}));

const mockProject: Project = {
  id: "test-proj-sync-1",
  name: "Sync Test Project",
  client: "Acme",
  notes: "Test notes",
  createdAt: "2026-11-24T10:00:00Z",
  updatedAt: "2026-11-24T10:00:00Z",
  floors: [],
};

describe("use-projects Cloud Sync Queue & Status Management", () => {
  beforeEach(() => {
    resetProjectStoreForTesting();
    vi.clearAllMocks();
    vi.mocked(supabaseClient.isCloudConfigured).mockReturnValue(true);
  });

  it("returns status 'synced' initially when no sync is queued", () => {
    const status = getProjectSyncStatus("unknown-proj");
    expect(status.status).toBe("synced");
  });

  it("sets status to 'synced' with updatedAt on successful authenticated sync", async () => {
    vi.mocked(repo.isUserAuthenticated).mockResolvedValue(true);
    vi.mocked(repo.syncProjectToCloudWithResult).mockResolvedValue({
      success: true,
      updatedAt: "2026-11-24T12:05:00Z",
    });

    queueProjectCloudSync(mockProject);
    await waitForPendingSync(mockProject.id);

    const status = getProjectSyncStatus(mockProject.id);
    expect(status.status).toBe("synced");
    expect(status.lastSyncedAt).toBe("2026-11-24T12:05:00Z");
    expect(getPendingSyncProjectIds().has(mockProject.id)).toBe(false);
  });

  it("keeps changes pending in memory and requires sign-in when unauthenticated in Cloud-Only mode", async () => {
    vi.mocked(repo.isUserAuthenticated).mockResolvedValue(false);

    queueProjectCloudSync(mockProject);
    await waitForPendingSync(mockProject.id);

    // Cloud-Only mode: pendingSync stays queued in memory so sign-in can flush it, and reports sign-in required
    expect(getPendingSyncProjectIds().has(mockProject.id)).toBe(true);
    const status = getProjectSyncStatus(mockProject.id);
    expect(status.status).toBe("error");
    expect(status.error).toContain("Sign in to Supabase Cloud");
    expect(repo.syncProjectToCloudWithResult).not.toHaveBeenCalled();
  });

  it("sets status to 'error' when authenticated cloud sync fails with error message", async () => {
    vi.mocked(repo.isUserAuthenticated).mockResolvedValue(true);
    vi.mocked(repo.syncProjectToCloudWithResult).mockResolvedValue({
      success: false,
      error: "Supabase database error: permission denied for table projects",
    });

    queueProjectCloudSync(mockProject);
    await waitForPendingSync(mockProject.id);

    const status = getProjectSyncStatus(mockProject.id);
    expect(status.status).toBe("error");
    expect(status.error).toContain("permission denied");
  });

  it("sets status to 'pending' when browser is offline", async () => {
    vi.mocked(repo.isUserAuthenticated).mockResolvedValue(true);
    vi.mocked(repo.syncProjectToCloudWithResult).mockResolvedValue({
      success: false,
      error: "Failed to fetch",
    });

    const originalWindow = (globalThis as unknown as { window?: unknown }).window;
    (globalThis as unknown as { window: unknown }).window = {};
    const originalOnLine = Object.getOwnPropertyDescriptor(globalThis.navigator, "onLine");
    Object.defineProperty(globalThis.navigator, "onLine", {
      value: false,
      configurable: true,
      writable: true,
    });

    try {
      queueProjectCloudSync(mockProject);
      await waitForPendingSync(mockProject.id);

      const status = getProjectSyncStatus(mockProject.id);
      expect(status.status).toBe("pending");
      expect(getPendingSyncProjectIds().has(mockProject.id)).toBe(true);
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as unknown as { window?: unknown }).window;
      } else {
        (globalThis as unknown as { window: unknown }).window = originalWindow;
      }
      if (originalOnLine) {
        Object.defineProperty(globalThis.navigator, "onLine", originalOnLine);
      } else {
        delete (globalThis.navigator as unknown as { onLine?: boolean }).onLine;
      }
    }
  });
});
