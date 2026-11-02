"use client";

import * as React from "react";
import {
  buildProject,
  loadProjects,
  saveProjects,
  type Project,
  type Floor,
  type ProjectInput,
} from "@/lib/projects";
import {
  fetchProjectsFromCloud,
  syncProjectToCloud,
  deleteProjectFromCloud,
} from "@/lib/repositories/projects-repository";
import { removeFloorDrawing } from "@/lib/editor/drawing-loader";
import { isCloudConfigured } from "@/lib/supabase/client";

/**
 * A tiny subscription-based store so every component (dashboard, projects
 * page, dialogs) shares one project list backed by local storage.
 *
 * Phase 1 keeps data in the browser; a future phase can swap `loadProjects`
 * / `saveProjects` for API calls without touching consumers.
 */

const EMPTY: Project[] = [];

let cache: Project[] | null = null;
let serverCache: Project[] = EMPTY;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): Project[] {
  return cache ?? EMPTY;
}

function getServerSnapshot(): Project[] {
  return serverCache;
}

/* ── Cloud Sync Queue & Serialization ────────────────────────────────── */

const PENDING_SYNC_KEY = "lumen.plan.pending_sync.v1";

function loadPendingSyncIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(PENDING_SYNC_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function persistPendingSyncIds(set: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PENDING_SYNC_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // Ignore storage quota/availability issues
  }
}

const inFlightSync = new Map<string, Promise<void>>();
const queuedSync = new Map<string, Project>();
const pendingSyncIds = loadPendingSyncIds();

function markPendingSync(projectId: string): void {
  pendingSyncIds.add(projectId);
  persistPendingSyncIds(pendingSyncIds);
}

function clearPendingSync(projectId: string): void {
  pendingSyncIds.delete(projectId);
  persistPendingSyncIds(pendingSyncIds);
}

export function getPendingSyncProjectIds(): Set<string> {
  return new Set(pendingSyncIds);
}

export async function waitForPendingSync(projectId?: string): Promise<void> {
  if (projectId) {
    const current = inFlightSync.get(projectId);
    if (current) await current;
    return;
  }
  const all = Array.from(inFlightSync.values());
  await Promise.all(all);
}

export function queueProjectCloudSync(project: Project): void {
  if (!isCloudConfigured()) return;

  markPendingSync(project.id);

  if (inFlightSync.has(project.id)) {
    queuedSync.set(project.id, project);
    return;
  }

  const runSync = async (projToSync: Project): Promise<void> => {
    try {
      const ok = await syncProjectToCloud(projToSync);
      if (ok) {
        if (!queuedSync.has(projToSync.id)) {
          clearPendingSync(projToSync.id);
        }
      }
    } catch (err) {
      console.warn("Cloud sync error for project:", projToSync.id, err);
    } finally {
      inFlightSync.delete(projToSync.id);
      const nextQueued = queuedSync.get(projToSync.id);
      if (nextQueued) {
        queuedSync.delete(projToSync.id);
        const p = runSync(nextQueued);
        inFlightSync.set(projToSync.id, p);
      }
    }
  };

  const promise = runSync(project);
  inFlightSync.set(project.id, promise);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    if (isCloudConfigured() && cache) {
      for (const id of pendingSyncIds) {
        const proj = cache.find((p) => p.id === id);
        if (proj) {
          queueProjectCloudSync(proj);
        }
      }
    }
  });
}

function reconcileProjects(localProjects: Project[], cloudProjects: Project[]): Project[] {
  const localMap = new Map(localProjects.map((p) => [p.id, p]));
  const merged: Project[] = [];
  const cloudIds = new Set<string>();

  for (const cloudProj of cloudProjects) {
    cloudIds.add(cloudProj.id);
    const localProj = localMap.get(cloudProj.id);

    if (!localProj) {
      merged.push(cloudProj);
      continue;
    }

    const localTime = new Date(localProj.updatedAt || localProj.createdAt).getTime();
    const cloudTime = new Date(cloudProj.updatedAt || cloudProj.createdAt).getTime();
    const localRevision = localProj.revision ?? 0;
    const cloudRevision = cloudProj.revision ?? 0;
    const hasPendingSync = pendingSyncIds.has(localProj.id);

    // If local version has pending sync, or higher revision, or newer timestamp: keep local!
    const localWins =
      hasPendingSync ||
      localRevision > cloudRevision ||
      (localRevision === cloudRevision && localTime > cloudTime);

    if (localWins) {
      // Reconcile tombstones into local version
      const reconciledFloors = (localProj.floors ?? []).map((localFloor) => {
        const cloudFloor = cloudProj.floors?.find((cf) => cf.id === localFloor.id);
        const deletedIds = new Set([
          ...(localFloor.deletedFixtureIds ?? []),
          ...(cloudFloor?.deletedFixtureIds ?? []),
        ]);
        const cleanFixtures = (localFloor.fixtures ?? []).filter((f) => !deletedIds.has(f.id));
        return {
          ...localFloor,
          fixtures: cleanFixtures,
          ...(deletedIds.size > 0 ? { deletedFixtureIds: Array.from(deletedIds) } : {}),
        };
      });
      const reconciledLocal: Project = {
        ...localProj,
        floors: reconciledFloors,
      };
      merged.push(reconciledLocal);
      queueProjectCloudSync(reconciledLocal);
    } else {
      // Cloud version adopted, but PRESERVE ALL TOMBSTONES and strictly filter deleted fixtures
      const mergedFloors = (cloudProj.floors ?? []).map((cloudFloor) => {
        const localFloor = localProj.floors?.find((lf) => lf.id === cloudFloor.id);
        if (!localFloor) return cloudFloor;

        // Collect all tombstones from local and cloud
        const deletedIds = new Set([
          ...(localFloor.deletedFixtureIds ?? []),
          ...(cloudFloor.deletedFixtureIds ?? []),
        ]);

        // STRICTLY FILTER OUT ANY DELETED FIXTURES
        const cleanCloudFixtures = (cloudFloor.fixtures ?? []).filter(
          (f) => !deletedIds.has(f.id),
        );
        const cleanLocalFixtures = (localFloor.fixtures ?? []).filter(
          (f) => !deletedIds.has(f.id),
        );

        // If local floor recorded deletions, keep local fixture set
        const finalFixtures =
          localFloor.deletedFixtureIds && localFloor.deletedFixtureIds.length > 0
            ? cleanLocalFixtures
            : cleanCloudFixtures;

        const floorResult: Floor = {
          ...cloudFloor,
          fixtures: finalFixtures,
          areas:
            cloudFloor.areas && cloudFloor.areas.length > 0
              ? cloudFloor.areas
              : localFloor.areas ?? [],
          modelColors: localFloor.modelColors ?? cloudFloor.modelColors,
          ...(deletedIds.size > 0 ? { deletedFixtureIds: Array.from(deletedIds) } : {}),
        };

        if (localFloor.background && cloudFloor.background) {
          floorResult.background = {
            ...cloudFloor.background,
            crop: cloudFloor.background.crop ?? localFloor.background.crop,
            displayMode:
              cloudFloor.background.displayMode ??
              localFloor.background.displayMode,
            grayscaleIntensity:
              cloudFloor.background.grayscaleIntensity ??
              localFloor.background.grayscaleIntensity,
          };
        }

        return floorResult;
      });

      merged.push({
        ...cloudProj,
        revision: Math.max(localRevision, cloudRevision),
        floors: mergedFloors,
      });
    }
  }

  // Preserve local projects not in cloud yet
  for (const localProj of localProjects) {
    if (!cloudIds.has(localProj.id)) {
      merged.push(localProj);
      queueProjectCloudSync(localProj);
    }
  }

  return merged;
}

let cloudSyncTriggered = false;

function ensureLoaded(): void {
  if (cache === null) {
    cache = loadProjects();
    serverCache = cache;
    emit();
  }

  if (!cloudSyncTriggered && typeof window !== "undefined" && isCloudConfigured()) {
    cloudSyncTriggered = true;
    fetchProjectsFromCloud()
      .then((cloudProjects) => {
        if (cloudProjects && cloudProjects.length > 0) {
          const currentLocal = cache ?? loadProjects();
          const reconciled = reconcileProjects(currentLocal, cloudProjects);
          cache = reconciled;
          serverCache = reconciled;
          saveProjects(reconciled);
          emit();
        }
      })
      .catch((err) => {
        console.warn("Background cloud projects sync warning:", err);
      });
  }
}

export function addProject(input: ProjectInput): Project {
  ensureLoaded();
  const project = buildProject(input);
  const next = [project, ...(cache ?? EMPTY)];
  cache = next;
  serverCache = next;
  saveProjects(next);
  emit();

  // Async sync to Supabase Cloud
  if (isCloudConfigured()) {
    queueProjectCloudSync(project);
  }

  return project;
}

/**
 * Applies an updater to a single project and persists the result.
 * Returns the updated project, or `null` when the id is unknown.
 * The updater must be pure w.r.t. its argument (returns a new object).
 */
export function updateProject(
  id: string,
  updater: (project: Project) => Project,
): Project | null {
  ensureLoaded();
  let updated: Project | null = null;
  const now = new Date().toISOString();
  const next = (cache ?? EMPTY).map((project) => {
    if (project.id !== id) {
      return project;
    }
    const modified = updater(project);
    const nextRevision = (project.revision ?? 0) + 1;
    updated = {
      ...modified,
      updatedAt: now,
      revision: nextRevision,
    };
    return updated;
  });
  if (updated === null) {
    return null;
  }
  cache = next;
  serverCache = next;
  saveProjects(next);
  emit();

  // Queued async sync to Supabase Cloud
  if (isCloudConfigured() && updated) {
    queueProjectCloudSync(updated);
  }

  return updated;
}

export interface DeleteProjectResult {
  success: boolean;
  error?: string;
}

/**
 * Permanently deletes a project, cleans up its associated floor drawings,
 * and synchronizes with local storage and Supabase Cloud.
 * Awaits cloud deletion before mutating local state when cloud sync is enabled.
 */
export async function deleteProject(id: string): Promise<DeleteProjectResult> {
  ensureLoaded();
  const current = cache ?? EMPTY;
  const projectToDelete = current.find((p) => p.id === id);
  if (!projectToDelete) {
    return { success: false, error: "Project not found." };
  }

  // 1. If Supabase Cloud is configured, require successful cloud deletion first
  if (isCloudConfigured()) {
    // If browser is explicitly offline, prevent silent desync
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return {
        success: false,
        error:
          "Cannot delete project while offline because cloud synchronization is enabled. Please connect to the internet to ensure cloud data is also removed.",
      };
    }

    const cloudRes = await deleteProjectFromCloud(id);
    if (!cloudRes.success) {
      return {
        success: false,
        error: `Cloud deletion failed: ${cloudRes.error || "Unknown server error"}`,
      };
    }
  }

  // 2. Cloud deletion succeeded (or running in offline mode) -> clean up drawings
  const floors = projectToDelete.floors ?? [];
  for (const floor of floors) {
    try {
      await removeFloorDrawing(floor.id, floor.background?.storagePath);
    } catch (err) {
      console.warn(`Could not clean drawing for floor ${floor.id}:`, err);
    }
  }

  // 3. Remove from local store cache and clean up sync queue
  pendingSyncIds.delete(id);
  queuedSync.delete(id);
  inFlightSync.delete(id);

  const next = current.filter((p) => p.id !== id);
  cache = next;
  serverCache = next;
  saveProjects(next);
  emit();

  return { success: true };
}

export interface UseProjectsResult {
  projects: Project[];
  isLoaded: boolean;
  addProject: (input: ProjectInput) => Project;
  updateProject: (id: string, updater: (project: Project) => Project) => Project | null;
  deleteProject: (id: string) => Promise<DeleteProjectResult>;
}

export function resetProjectStoreForTesting(): void {
  cache = null;
  serverCache = EMPTY;
  cloudSyncTriggered = false;
  inFlightSync.clear();
  queuedSync.clear();
  pendingSyncIds.clear();
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem(PENDING_SYNC_KEY);
    } catch {
      // ignore
    }
  }
}

export function useProjects(): UseProjectsResult {
  const projects = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const isLoaded = React.useSyncExternalStore(
    subscribe,
    () => cache !== null,
    () => cache !== null,
  );

  React.useEffect(() => {
    ensureLoaded();
  }, []);

  return { projects, isLoaded, addProject, updateProject, deleteProject };
}
