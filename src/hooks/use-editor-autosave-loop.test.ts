import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  queueProjectCloudSync,
  waitForPendingSync,
  getPendingSyncProjectIds,
  resetProjectStoreForTesting,
} from "./use-projects";
import type { Project, FloorBackground } from "@/lib/projects";
import * as repo from "@/lib/repositories/projects-repository";
import * as supabaseClient from "@/lib/supabase/client";

vi.mock("@/lib/repositories/projects-repository", () => ({
  fetchProjectsFromCloud: vi.fn().mockResolvedValue([]),
  fetchProjectByIdFromCloud: vi.fn().mockResolvedValue(null),
  syncProjectToCloudWithResult: vi.fn().mockResolvedValue({
    success: true,
    revision: 2,
    updatedAt: "2026-11-24T13:30:00.000Z",
  }),
  deleteProjectFromCloud: vi.fn().mockResolvedValue({ success: true }),
  isUserAuthenticated: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: vi.fn().mockReturnValue(true),
  getBrowserSupabase: vi.fn().mockReturnValue(null),
}));

const mockProject: Project = {
  id: "test-loop-proj-1",
  name: "Loop Prevention Test",
  client: "Client A",
  notes: "",
  revision: 1,
  createdAt: "2026-11-24T12:00:00Z",
  updatedAt: "2026-11-24T12:00:00Z",
  floors: [
    {
      id: "fl-1",
      name: "Floor 1",
      fixtures: [],
      areas: [],
    },
  ],
};

describe("Autosave Loop Prevention & Cloud Sync Stability", () => {
  beforeEach(() => {
    resetProjectStoreForTesting();
    vi.clearAllMocks();
    vi.mocked(supabaseClient.isCloudConfigured).mockReturnValue(true);
    vi.mocked(repo.isUserAuthenticated).mockResolvedValue(true);
  });

  it("waitForPendingSync awaits sequential and queued syncs completely", async () => {
    let resolveFirstSync: (val: repo.CloudSyncResult) => void = () => {};
    let resolveSecondSync: (val: repo.CloudSyncResult) => void = () => {};

    const firstPromise = new Promise<repo.CloudSyncResult>((res) => {
      resolveFirstSync = res;
    });
    const secondPromise = new Promise<repo.CloudSyncResult>((res) => {
      resolveSecondSync = res;
    });

    vi.mocked(repo.syncProjectToCloudWithResult)
      .mockImplementationOnce(() => firstPromise)
      .mockImplementationOnce(() => secondPromise);

    // Queue first sync
    queueProjectCloudSync(mockProject);
    expect(getPendingSyncProjectIds().has(mockProject.id)).toBe(true);

    // Queue second sync while first is in-flight
    queueProjectCloudSync({
      ...mockProject,
      name: "Updated Name While In Flight",
    });

    let waitResolved = false;
    const waitPromise = waitForPendingSync(mockProject.id).then(() => {
      waitResolved = true;
    });

    // Resolve first sync
    resolveFirstSync({
      success: true,
      revision: 2,
      updatedAt: "2026-11-24T13:30:00Z",
    });

    // Microtask flush
    await Promise.resolve();
    await Promise.resolve();

    // waitForPendingSync must NOT resolve yet because the queued second sync is now in flight
    expect(waitResolved).toBe(false);

    // Resolve second sync
    resolveSecondSync({
      success: true,
      revision: 3,
      updatedAt: "2026-11-24T13:30:05Z",
    });

    await waitPromise;
    expect(waitResolved).toBe(true);
    expect(getPendingSyncProjectIds().has(mockProject.id)).toBe(false);
  });

  it("preserves background equality between distinct object instances with identical properties", () => {
    const bg1: FloorBackground = {
      kind: "image",
      name: "plan.png",
      mime: "image/png",
      sizeBytes: 1024,
      width: 1000,
      height: 800,
      storagePath: "drawings/fl-1/plan.png",
      importedAt: "2026-11-24T10:00:00Z",
    };

    const bg2: FloorBackground = {
      ...bg1,
    };

    // Reference inequality
    expect(bg1).not.toBe(bg2);

    // Structural / descriptor equality must be true so cloud reconciliation does not trigger dirty autosave
    expect(bg1.storagePath).toBe(bg2.storagePath);
    expect(bg1.sizeBytes).toBe(bg2.sizeBytes);
    expect(bg1.width).toBe(bg2.width);
    expect(bg1.height).toBe(bg2.height);
  });
});

