"use client";

import * as React from "react";
import {
  buildProject,
  loadProjects,
  saveProjects,
  loadDeletedProjectIds,
  markProjectAsDeleted,
  clearDeletedProject,
  isProjectMarkedAsDeleted,
  clearInMemoryDeletedProjects,
  type Project,
  type Floor,
  type ProjectInput,
} from "@/lib/projects";
import {
  fetchProjectsFromCloud,
  fetchProjectByIdFromCloud,
  syncProjectToCloudWithResult,
  deleteProjectFromCloud,
  isUserAuthenticated,
  type CloudSyncResult,
} from "@/lib/repositories/projects-repository";

export type { CloudSyncResult };
import { removeFloorDrawing } from "@/lib/editor/drawing-loader";
import { isCloudConfigured, getBrowserSupabase } from "@/lib/supabase/client";

/**
 * Subscription-based store for projects.
 * Supports Local Mode, Supabase Cloud Synchronization, Offline Deletion Queue,
 * and Supabase Realtime multi-PC deletion reflection.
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

/* ── Cloud Sync Queue & Deletion Tombstones (In-Memory Only; No Local Storage) ── */

function loadPendingSyncIds(): Set<string> {
  return new Set();
}

function persistPendingSyncIds(_set: Set<string>): void {
  void _set;
}

function loadPendingDeleteProjectIds(): Set<string> {
  return new Set();
}

function persistPendingDeleteProjectIds(_set: Set<string>): void {
  void _set;
}

const inFlightSync = new Map<string, Promise<void>>();
const queuedSync = new Map<string, Project>();
const syncRetryTimers = new Map<string, ReturnType<typeof setTimeout>>();
const syncRetryCounts = new Map<string, number>();
const MAX_AUTO_SYNC_RETRIES = 6;
const projectMutationEpochs = new Map<string, number>();
const projectSyncGenerations = new Map<string, number>();
const pendingSyncIds = loadPendingSyncIds();
const pendingDeleteProjectIds = loadPendingDeleteProjectIds();

function clearSyncRetryTimer(projectId: string): void {
  const existing = syncRetryTimers.get(projectId);
  if (existing !== undefined) {
    clearTimeout(existing);
    syncRetryTimers.delete(projectId);
  }
}

function scheduleSyncRetry(project: Project): void {
  if (typeof window === "undefined" || !isCloudConfigured()) return;
  if (
    isProjectMarkedAsDeleted(project.id) ||
    pendingDeleteProjectIds.has(project.id) ||
    !pendingSyncIds.has(project.id)
  ) {
    return;
  }
  const isOffline =
    typeof navigator !== "undefined" && navigator.onLine === false;
  if (isOffline) return;

  const attempt = syncRetryCounts.get(project.id) ?? 0;
  if (attempt >= MAX_AUTO_SYNC_RETRIES) return;

  clearSyncRetryTimer(project.id);
  const delayMs = Math.min(30000, 2000 * Math.pow(2, attempt));
  syncRetryCounts.set(project.id, attempt + 1);

  const timer = setTimeout(() => {
    syncRetryTimers.delete(project.id);
    if (
      isProjectMarkedAsDeleted(project.id) ||
      pendingDeleteProjectIds.has(project.id) ||
      !pendingSyncIds.has(project.id)
    ) {
      return;
    }
    const latest = (cache ?? EMPTY).find((p) => p.id === project.id) ?? project;
    queueProjectCloudSync(latest, { preserveRetryCount: true });
  }, delayMs);

  syncRetryTimers.set(project.id, timer);
}

function bumpProjectMutationEpoch(projectId: string): number {
  const next = (projectMutationEpochs.get(projectId) ?? 0) + 1;
  projectMutationEpochs.set(projectId, next);
  return next;
}

function getProjectMutationEpoch(projectId: string): number {
  return projectMutationEpochs.get(projectId) ?? 0;
}

function bumpProjectSyncGeneration(projectId: string): number {
  const next = (projectSyncGenerations.get(projectId) ?? 0) + 1;
  projectSyncGenerations.set(projectId, next);
  return next;
}

function getProjectSyncGeneration(projectId: string): number {
  return projectSyncGenerations.get(projectId) ?? 0;
}

function markPendingSync(projectId: string): void {
  pendingSyncIds.add(projectId);
  persistPendingSyncIds(pendingSyncIds);
}

function clearPendingSync(projectId: string): void {
  pendingSyncIds.delete(projectId);
  persistPendingSyncIds(pendingSyncIds);
}

function markPendingDelete(projectId: string): void {
  pendingDeleteProjectIds.add(projectId);
  persistPendingDeleteProjectIds(pendingDeleteProjectIds);
}

function clearPendingDelete(projectId: string): void {
  pendingDeleteProjectIds.delete(projectId);
  persistPendingDeleteProjectIds(pendingDeleteProjectIds);
}

export interface ProjectSyncStatus {
  status: "synced" | "pending" | "error";
  error?: string;
  lastSyncedAt?: string;
}

const projectSyncStatuses = new Map<string, ProjectSyncStatus>();

export function getProjectSyncStatus(projectId: string): ProjectSyncStatus {
  const existing = projectSyncStatuses.get(projectId);
  if (existing) return existing;
  if (pendingSyncIds.has(projectId)) {
    return { status: "pending" };
  }
  return { status: "synced" };
}

export function getPendingSyncProjectIds(): Set<string> {
  return new Set(pendingSyncIds);
}

export function getPendingDeleteProjectIds(): Set<string> {
  return new Set(pendingDeleteProjectIds);
}

export async function waitForPendingSync(projectId?: string): Promise<void> {
  if (projectId) {
    while (inFlightSync.has(projectId) || queuedSync.has(projectId)) {
      const current = inFlightSync.get(projectId);
      if (current) {
        await current;
      } else {
        break;
      }
    }
    return;
  }
  while (inFlightSync.size > 0 || queuedSync.size > 0) {
    const all = Array.from(inFlightSync.values());
    if (all.length > 0) {
      await Promise.all(all);
    } else {
      break;
    }
  }
}

export function queueProjectCloudSync(
  project: Project,
  options?: { preserveRetryCount?: boolean },
): void {
  if (!isCloudConfigured()) return;
  if (isProjectMarkedAsDeleted(project.id) || pendingDeleteProjectIds.has(project.id)) {
    return;
  }

  clearSyncRetryTimer(project.id);
  if (!options?.preserveRetryCount) {
    syncRetryCounts.delete(project.id);
  }
  markPendingSync(project.id);

  if (inFlightSync.has(project.id)) {
    queuedSync.set(project.id, project);
    return;
  }

  const runSync = async (projToSync: Project): Promise<void> => {
    const startEpoch = getProjectMutationEpoch(projToSync.id);
    bumpProjectSyncGeneration(projToSync.id);

    // Abort if project was deleted before sync executed
    if (isProjectMarkedAsDeleted(projToSync.id) || pendingDeleteProjectIds.has(projToSync.id)) {
      clearSyncRetryTimer(projToSync.id);
      syncRetryCounts.delete(projToSync.id);
      clearPendingSync(projToSync.id);
      projectSyncStatuses.delete(projToSync.id);
      return;
    }

    try {
      const isAuth = await isUserAuthenticated();
      if (!isAuth) {
        // Cloud-Only mode: edits remain in active session RAM only until signed into Supabase Cloud
        const isOffline =
          typeof window !== "undefined" &&
          typeof navigator !== "undefined" &&
          navigator.onLine === false;
        projectSyncStatuses.set(projToSync.id, {
          status: isOffline ? "pending" : "error",
          error: isOffline
            ? "Offline — reconnect to save changes to Supabase Cloud."
            : "Sign in to Supabase Cloud to save changes.",
        });
        return;
      }

      console.log(`[CloudSync] Starting sync: project=${projToSync.id}, localRev=${projToSync.revision ?? 0}`);
      const syncRes = await syncProjectToCloudWithResult(projToSync);
      if (syncRes.success) {
        bumpProjectSyncGeneration(projToSync.id);
        clearSyncRetryTimer(projToSync.id);
        syncRetryCounts.delete(projToSync.id);
        console.log(`[CloudSync] Supabase write confirmed: project=${projToSync.id}, serverRev=${syncRes.revision}, updatedAt=${syncRes.updatedAt}`);
        const isLatestMutation =
          getProjectMutationEpoch(projToSync.id) === startEpoch && !queuedSync.has(projToSync.id);
        if (cache) {
          const idx = cache.findIndex((p) => p.id === projToSync.id);
          if (idx >= 0) {
            const currentRev = cache[idx].revision ?? 0;
            const serverRev = syncRes.revision ?? currentRev;
            cache[idx] = {
              ...cache[idx],
              revision: Math.max(currentRev, serverRev),
              ...(isLatestMutation && syncRes.updatedAt ? { updatedAt: syncRes.updatedAt } : {}),
            };
            saveProjects(cache);
          }
        }
        if (isLatestMutation) {
          clearPendingSync(projToSync.id);
          projectSyncStatuses.set(projToSync.id, {
            status: "synced",
            lastSyncedAt: syncRes.updatedAt,
          });
          console.log(`[CloudSync] Queue transition: cleared pendingSync for project=${projToSync.id}`);
        }
      } else {
        console.error(`[CloudSync] Supabase write failed: project=${projToSync.id}, error=${syncRes.error}`);
        const isOffline =
          typeof window !== "undefined" &&
          typeof navigator !== "undefined" &&
          navigator.onLine === false;
        projectSyncStatuses.set(projToSync.id, {
          status: isOffline ? "pending" : "error",
          error: syncRes.error,
        });
        if (!queuedSync.has(projToSync.id)) {
          scheduleSyncRetry(projToSync);
        }
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.warn("Cloud sync error for project:", projToSync.id, err);
      const isOffline =
        typeof window !== "undefined" &&
        typeof navigator !== "undefined" &&
        navigator.onLine === false;
      projectSyncStatuses.set(projToSync.id, {
        status: isOffline ? "pending" : "error",
        error: errorMsg,
      });
      if (!queuedSync.has(projToSync.id)) {
        scheduleSyncRetry(projToSync);
      }
    } finally {
      inFlightSync.delete(projToSync.id);
      const nextQueued = queuedSync.get(projToSync.id);
      if (nextQueued && !isProjectMarkedAsDeleted(nextQueued.id) && !pendingDeleteProjectIds.has(nextQueued.id)) {
        queuedSync.delete(projToSync.id);
        const p = runSync(nextQueued);
        inFlightSync.set(projToSync.id, p);
      }
    }
  };

  const promise = runSync(project);
  inFlightSync.set(project.id, promise);
}

export async function retryProjectCloudSync(projectId: string): Promise<ProjectSyncStatus> {
  if (!isCloudConfigured()) {
    return { status: "error", error: "Cloud not configured." };
  }
  const existing = (cache ?? EMPTY).find((p) => p.id === projectId);
  if (existing && (pendingSyncIds.has(projectId) || getProjectSyncStatus(projectId).status === "error")) {
    if (!inFlightSync.has(projectId) && !queuedSync.has(projectId)) {
      queueProjectCloudSync(existing);
    }
  }
  await waitForPendingSync(projectId);
  return getProjectSyncStatus(projectId);
}

async function cleanProjectDrawings(project: Project): Promise<void> {
  const floors = project.floors ?? [];
  for (const floor of floors) {
    try {
      await removeFloorDrawing(floor.id, floor.background?.storagePath);
    } catch (err) {
      console.warn(`Could not clean drawing for floor ${floor.id}:`, err);
    }
  }
}

let realtimeProjectsSubscribed = false;

function handleRealtimeChange(payload: {
  eventType: string;
  new: Record<string, unknown>;
  old: Record<string, unknown>;
}) {
  try {
    const { eventType, new: newRow, old: oldRow } = payload;
    if (eventType === "DELETE" && oldRow?.id) {
      const deletedId = String(oldRow.id);
      bumpProjectMutationEpoch(deletedId);
      markProjectAsDeleted(deletedId);
      clearPendingSync(deletedId);
      queuedSync.delete(deletedId);
      inFlightSync.delete(deletedId);

      const current = cache ?? loadProjects();
      const projectToDelete = current.find((p) => p.id === deletedId);
      if (projectToDelete) {
        void cleanProjectDrawings(projectToDelete);
      }

      if (current.some((p) => p.id === deletedId)) {
        const next = current.filter((p) => p.id !== deletedId);
        cache = next;
        serverCache = next;
        saveProjects(next);
        emit();
      }
    } else {
      const changedId = String(newRow?.id || "");
      if (changedId && (isProjectMarkedAsDeleted(changedId) || pendingDeleteProjectIds.has(changedId))) {
        return;
      }
      scheduleBackgroundCloudSync();
    }
  } catch (err) {
    console.warn("Realtime change handler error:", err);
  }
}

async function handleRealtimeDrawingChange(payload: {
  eventType: string;
  new: Record<string, unknown>;
  old: Record<string, unknown>;
}): Promise<void> {
  try {
    const isAuth = await isUserAuthenticated();
    if (!isAuth) return;

    const floorId = (payload.new?.floor_id || payload.old?.floor_id || payload.new?.id || payload.old?.id) as
      | string
      | undefined;
    if (!floorId) {
      void triggerBackgroundCloudSync();
      return;
    }

    const currentProjects = cache ?? loadProjects();
    const affectedProject = currentProjects.find((p) =>
      p.floors?.some((f) => f.id === floorId),
    );

    if (affectedProject) {
      if (inFlightSync.has(affectedProject.id) || queuedSync.has(affectedProject.id)) {
        return;
      }
      const epochBefore = getProjectMutationEpoch(affectedProject.id);
      const syncGenBefore = getProjectSyncGeneration(affectedProject.id);
      // Reconcile specifically this project to avoid fetching all projects
      const cloudProj = await fetchProjectByIdFromCloud(affectedProject.id);
      if (
        cloudProj &&
        getProjectMutationEpoch(affectedProject.id) === epochBefore &&
        getProjectSyncGeneration(affectedProject.id) === syncGenBefore &&
        !inFlightSync.has(affectedProject.id) &&
        !queuedSync.has(affectedProject.id)
      ) {
        const latestProjects = cache ?? loadProjects();
        const local = latestProjects.find((p) => p.id === cloudProj.id);
        if (local) {
          const reconciled = reconcileProjects(
            [local],
            [cloudProj],
            new Map([[affectedProject.id, epochBefore]]),
            new Map([[affectedProject.id, syncGenBefore]]),
          );
          if (reconciled.length > 0) {
            const updated = latestProjects.map((p) =>
              p.id === cloudProj.id ? reconciled[0] : p,
            );
            cache = updated;
            serverCache = updated;
            saveProjects(updated);
            emit();
            return;
          }
        }
      } else if (cloudProj) {
        return;
      }
    }

    // Fall back to full sync if project was not in cache or could not be reconciled
    void triggerBackgroundCloudSync();
  } catch (err) {
    console.warn("Realtime drawing change handler error:", err);
  }
}

export function cleanupProjectRealtimeSubscription(): void {
  realtimeProjectsSubscribed = false;
  if (backgroundSyncTimeout) {
    clearTimeout(backgroundSyncTimeout);
    backgroundSyncTimeout = null;
  }
  if (typeof window === "undefined" || !isCloudConfigured()) return;
  const supabase = getBrowserSupabase();
  if (supabase && typeof supabase.getChannels === "function") {
    try {
      const channel = supabase.getChannels().find((ch) => ch.topic === "realtime:lumen-projects-realtime-channel");
      if (channel && typeof supabase.removeChannel === "function") {
        void supabase.removeChannel(channel);
      }
    } catch {
      // ignore
    }
  }
}

export function ensureProjectRealtimeSubscription(): void {
  if (realtimeProjectsSubscribed || typeof window === "undefined" || !isCloudConfigured()) {
    return;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) return;

  realtimeProjectsSubscribed = true;

  supabase
    .channel("lumen-projects-realtime-channel")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "projects" },
      (payload) =>
        handleRealtimeChange(payload as unknown as Parameters<typeof handleRealtimeChange>[0]),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "floors" },
      () => scheduleBackgroundCloudSync(),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "fixture_instances" },
      () => scheduleBackgroundCloudSync(),
    )
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "drawings" },
      (payload) =>
        void handleRealtimeDrawingChange(
          payload as unknown as Parameters<typeof handleRealtimeDrawingChange>[0],
        ),
    )
    .subscribe();
}

let backgroundSyncTimeout: ReturnType<typeof setTimeout> | null = null;

export function scheduleBackgroundCloudSync(delayMs = 250): void {
  if (backgroundSyncTimeout) {
    clearTimeout(backgroundSyncTimeout);
  }
  backgroundSyncTimeout = setTimeout(() => {
    backgroundSyncTimeout = null;
    void triggerBackgroundCloudSync();
  }, delayMs);
}

let inFlightBackgroundSync: Promise<void> | null = null;
let queuedBackgroundSync = false;

export async function triggerBackgroundCloudSync(): Promise<void> {
  if (!isCloudConfigured() || typeof window === "undefined") return;

  if (inFlightBackgroundSync) {
    queuedBackgroundSync = true;
    while (inFlightBackgroundSync) {
      await inFlightBackgroundSync;
    }
    return;
  }

  const run = async (): Promise<void> => {
    try {
      const isAuth = await isUserAuthenticated();
      if (!isAuth) return;

      // 1. Process any pending offline deletions first
      if (pendingDeleteProjectIds.size > 0) {
        const idsToDelete = Array.from(pendingDeleteProjectIds);
        for (const id of idsToDelete) {
          try {
            const res = await deleteProjectFromCloud(id);
            if (res.success) {
              clearPendingDelete(id);
            }
          } catch {
            // Will retry next online/sync event
          }
        }
      }

      // 2. Fetch authoritative cloud projects (capture mutation epochs & sync generations to reject stale fetches)
      const epochSnapshot = new Map(projectMutationEpochs);
      const syncGenSnapshot = new Map(projectSyncGenerations);
      const cloudProjects = await fetchProjectsFromCloud();
      if (cloudProjects !== null) {
        const currentLocal = cache ?? loadProjects();
        const reconciled = reconcileProjects(
          currentLocal,
          cloudProjects,
          epochSnapshot,
          syncGenSnapshot,
        );
        cache = reconciled;
        serverCache = reconciled;
        saveProjects(reconciled);
        emit();
      }
    } catch (err) {
      console.warn("Background cloud projects sync warning:", err);
    } finally {
      if (queuedBackgroundSync) {
        queuedBackgroundSync = false;
        inFlightBackgroundSync = run();
      } else {
        inFlightBackgroundSync = null;
      }
    }
  };

  inFlightBackgroundSync = run();
  while (inFlightBackgroundSync) {
    await inFlightBackgroundSync;
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    void triggerBackgroundCloudSync();

    if (isCloudConfigured() && cache) {
      for (const id of pendingSyncIds) {
        if (!isProjectMarkedAsDeleted(id) && !pendingDeleteProjectIds.has(id)) {
          const proj = cache.find((p) => p.id === id);
          if (proj) {
            queueProjectCloudSync(proj);
          }
        }
      }
    }
  });

  window.addEventListener("focus", () => {
    void triggerBackgroundCloudSync();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      void triggerBackgroundCloudSync();
    }
  });
}

function reconcileProjects(
  localProjects: Project[],
  cloudProjects: Project[],
  epochSnapshot?: ReadonlyMap<string, number>,
  syncGenSnapshot?: ReadonlyMap<string, number>,
): Project[] {
  const deletedIds = loadDeletedProjectIds();
  const pendingDeletes = loadPendingDeleteProjectIds();

  // Strictly filter out any tombstoned / deleted projects
  const activeLocal = localProjects.filter(
    (p) => !deletedIds.has(p.id) && !pendingDeletes.has(p.id),
  );
  const activeCloud = cloudProjects.filter(
    (p) => !deletedIds.has(p.id) && !pendingDeletes.has(p.id),
  );

  const localMap = new Map(activeLocal.map((p) => [p.id, p]));
  const merged: Project[] = [];
  const cloudIds = new Set<string>();

  for (const cloudProj of activeCloud) {
    cloudIds.add(cloudProj.id);
    const localProj = localMap.get(cloudProj.id);

    if (!localProj) {
      merged.push(cloudProj);
      continue;
    }

    const mutatedDuringFetch =
      epochSnapshot !== undefined &&
      getProjectMutationEpoch(localProj.id) !== (epochSnapshot.get(localProj.id) ?? 0);
    const syncedDuringFetch =
      syncGenSnapshot !== undefined &&
      getProjectSyncGeneration(localProj.id) !== (syncGenSnapshot.get(localProj.id) ?? 0);

    if (
      inFlightSync.has(localProj.id) ||
      queuedSync.has(localProj.id) ||
      mutatedDuringFetch ||
      syncedDuringFetch
    ) {
      // Actively syncing, completed sync, or mutated on this device while fetch was in flight: preserve local edits
      merged.push(localProj);
      continue;
    }

    const localRevision = localProj.revision ?? 0;
    const cloudRevision = cloudProj.revision ?? 0;
    const hasPendingSync = pendingSyncIds.has(localProj.id);

    // Determine winner based on authoritative revision and pending sync status.
    // Whenever local has ANY unsynced edits queued in pendingSyncIds, local MUST win
    // so a transient failure or partial cloud state never discards placed fixtures.
    const localWins = localRevision > cloudRevision || hasPendingSync;

    if (localWins) {
      // Reconcile tombstones into local version
      const reconciledFloors = (localProj.floors ?? []).map((localFloor) => {
        const cloudFloor = cloudProj.floors?.find((cf) => cf.id === localFloor.id);
        const deletedFixtureIds = new Set([
          ...(localFloor.deletedFixtureIds ?? []),
          ...(cloudFloor?.deletedFixtureIds ?? []),
        ]);
        const cleanFixtures = (localFloor.fixtures ?? []).filter((f) => !deletedFixtureIds.has(f.id));
        return {
          ...localFloor,
          fixtures: cleanFixtures,
          ...(deletedFixtureIds.size > 0 ? { deletedFixtureIds: Array.from(deletedFixtureIds) } : {}),
        };
      });
      const reconciledSeq = Math.max(localProj.colorSequence ?? 0, cloudProj.colorSequence ?? 0);
      const reconciledLocal: Project = {
        ...localProj,
        ...(reconciledSeq > 0 ? { colorSequence: reconciledSeq } : {}),
        floors: reconciledFloors,
      };
      merged.push(reconciledLocal);
      if (
        hasPendingSync &&
        !inFlightSync.has(reconciledLocal.id) &&
        !queuedSync.has(reconciledLocal.id) &&
        !syncRetryTimers.has(reconciledLocal.id)
      ) {
        queueProjectCloudSync(reconciledLocal, { preserveRetryCount: true });
      }
    } else {
      // Cloud version adopted! Clear any stale pending sync for this project:
      clearPendingSync(localProj.id);

      const mergedFloors = (cloudProj.floors ?? []).map((cloudFloor) => {
        const localFloor = localProj.floors?.find((lf) => lf.id === cloudFloor.id);
        if (!localFloor) return cloudFloor;

        const deletedFixtureIds = new Set([
          ...(localFloor.deletedFixtureIds ?? []),
          ...(cloudFloor.deletedFixtureIds ?? []),
        ]);

        const cleanCloudFixtures = (cloudFloor.fixtures ?? []).filter(
          (f) => !deletedFixtureIds.has(f.id),
        );

        const floorResult: Floor = {
          ...cloudFloor,
          fixtures: cleanCloudFixtures,
          areas: Array.isArray(cloudFloor.areas) ? cloudFloor.areas : (localFloor.areas ?? []),
          modelColors: cloudFloor.modelColors ?? localFloor.modelColors,
          colorSequence: cloudFloor.colorSequence ?? localFloor.colorSequence,
          sheetOrientation: cloudFloor.sheetOrientation ?? localFloor.sheetOrientation,
          backgroundOpacity: cloudFloor.backgroundOpacity ?? localFloor.backgroundOpacity,
          ...(deletedFixtureIds.size > 0 ? { deletedFixtureIds: Array.from(deletedFixtureIds) } : {}),
        };

        if (localFloor.background && cloudFloor.background) {
          floorResult.background = {
            ...cloudFloor.background,
            plan: cloudFloor.background.plan ?? localFloor.background.plan,
            crop: cloudFloor.background.crop ?? localFloor.background.crop,
            displayMode:
              cloudFloor.background.displayMode ??
              localFloor.background.displayMode,
            grayscaleIntensity:
              cloudFloor.background.grayscaleIntensity ??
              localFloor.background.grayscaleIntensity,
            opacity: cloudFloor.background.opacity ?? localFloor.background.opacity,
            locked: cloudFloor.background.locked ?? localFloor.background.locked,
          };
        }

        return floorResult;
      });

      const mergedSeq = cloudProj.colorSequence ?? localProj.colorSequence;
      merged.push({
        ...cloudProj,
        revision: Math.max(localRevision, cloudRevision),
        ...(typeof mergedSeq === "number" && mergedSeq > 0 ? { colorSequence: mergedSeq } : {}),
        floors: mergedFloors,
        finalPageContent: cloudProj.finalPageContent ?? localProj.finalPageContent,
        exportSettings: cloudProj.exportSettings ?? localProj.exportSettings,
      });
    }
  }

  // Handle local projects not found in cloud
  for (const localProj of activeLocal) {
    if (!cloudIds.has(localProj.id)) {
      const mutatedDuringFetch =
        epochSnapshot !== undefined &&
        getProjectMutationEpoch(localProj.id) !== (epochSnapshot.get(localProj.id) ?? 0);
      // If project was created locally while offline, is actively syncing, or mutated during fetch, preserve it!
      if (
        pendingSyncIds.has(localProj.id) ||
        inFlightSync.has(localProj.id) ||
        queuedSync.has(localProj.id) ||
        mutatedDuringFetch
      ) {
        merged.push(localProj);
        if (!inFlightSync.has(localProj.id) && !queuedSync.has(localProj.id)) {
          queueProjectCloudSync(localProj);
        }
      } else {
        // Project was previously synced, but no longer exists in cloud (deleted on another device/browser).
        // Tombstone it locally and clean up drawings so it is never resurrected.
        markProjectAsDeleted(localProj.id);
        void cleanProjectDrawings(localProj);
      }
    }
  }

  return merged;
}

let cloudSyncTriggered = false;
let projectAuthListenerSubscribed = false;
let projectAuthSubscription: { unsubscribe?: () => void } | null = null;

function ensureProjectAuthListener(): void {
  if (projectAuthListenerSubscribed || typeof window === "undefined" || !isCloudConfigured()) {
    return;
  }
  const supabase = getBrowserSupabase();
  if (!supabase?.auth || typeof supabase.auth.onAuthStateChange !== "function") {
    return;
  }
  projectAuthListenerSubscribed = true;
  const res = supabase.auth.onAuthStateChange((event, session) => {
    const userId = session?.user?.id ?? null;
    if (event === "SIGNED_OUT" || !userId) {
      cloudSyncTriggered = false;
      cleanupProjectRealtimeSubscription();
      if (event === "SIGNED_OUT") {
        for (const timer of syncRetryTimers.values()) {
          clearTimeout(timer);
        }
        syncRetryTimers.clear();
        syncRetryCounts.clear();
        cache = EMPTY;
        serverCache = EMPTY;
        pendingSyncIds.clear();
        pendingDeleteProjectIds.clear();
        projectSyncStatuses.clear();
        emit();
      }
      return;
    }

    ensureProjectRealtimeSubscription();
    if (cache) {
      for (const id of Array.from(pendingSyncIds)) {
        if (!isProjectMarkedAsDeleted(id) && !pendingDeleteProjectIds.has(id)) {
          const proj = cache.find((p) => p.id === id);
          if (proj && !inFlightSync.has(id) && !queuedSync.has(id)) {
            queueProjectCloudSync(proj);
          }
        }
      }
    }
    void triggerBackgroundCloudSync();
  });
  projectAuthSubscription = res?.data?.subscription ?? null;
}

function ensureLoaded(): void {
  if (cache === null) {
    cache = loadProjects();
    serverCache = cache;
    emit();
  }

  if (typeof window !== "undefined" && isCloudConfigured()) {
    ensureProjectAuthListener();
    ensureProjectRealtimeSubscription();

    if (!cloudSyncTriggered) {
      cloudSyncTriggered = true;
      void triggerBackgroundCloudSync();
    }
  }
}

export function addProject(input: ProjectInput): Project {
  ensureLoaded();
  const project = buildProject(input);
  bumpProjectMutationEpoch(project.id);
  clearDeletedProject(project.id);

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
  if (isProjectMarkedAsDeleted(id) || pendingDeleteProjectIds.has(id)) {
    return null;
  }

  let updated: Project | null = null;
  const now = new Date().toISOString();
  bumpProjectMutationEpoch(id);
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

/**
 * Authoritative Server-First Save:
 * Persists directly to Supabase server first.
 * Upon server confirmation, updates the local cache and clears pending sync.
 * If server fails, saves to local cache with pendingSync flag so changes are not lost,
 * and returns success: false with error details.
 */
export async function saveProjectToServer(
  project: Project,
): Promise<{ success: boolean; project: Project; error?: string }> {
  ensureLoaded();
  if (isProjectMarkedAsDeleted(project.id) || pendingDeleteProjectIds.has(project.id)) {
    return { success: false, project, error: "Project has been deleted." };
  }

  if (!isCloudConfigured()) {
    const updated = updateProject(project.id, () => project);
    return { success: true, project: updated ?? project };
  }

  bumpProjectMutationEpoch(project.id);
  bumpProjectSyncGeneration(project.id);
  // 1. Direct cloud sync
  const syncRes = await syncProjectToCloudWithResult(project);
  if (syncRes.success) {
    bumpProjectSyncGeneration(project.id);
    clearPendingSync(project.id);
    const confirmedProject: Project = {
      ...project,
      revision: syncRes.revision ?? (project.revision ?? 0) + 1,
      updatedAt: syncRes.updatedAt ?? new Date().toISOString(),
    };

    const next = (cache ?? EMPTY).map((p) =>
      p.id === project.id ? confirmedProject : p,
    );
    if (!next.some((p) => p.id === project.id)) {
      next.unshift(confirmedProject);
    }
    cache = next;
    serverCache = next;
    saveProjects(next);
    emit();

    return { success: true, project: confirmedProject };
  } else {
    // Flag for background retry and preserve in local cache
    markPendingSync(project.id);
    const fallbackProject: Project = {
      ...project,
      updatedAt: new Date().toISOString(),
    };
    const next = (cache ?? EMPTY).map((p) =>
      p.id === project.id ? fallbackProject : p,
    );
    if (!next.some((p) => p.id === project.id)) {
      next.unshift(fallbackProject);
    }
    cache = next;
    serverCache = next;
    saveProjects(next);
    emit();

    return {
      success: false,
      project: fallbackProject,
      error: syncRes.error || "Failed to persist to Supabase server.",
    };
  }
}

/**
 * Direct cloud fetch for a specific project.
 * Adopts the server project into local store and cache, ensuring cold-starts
 * on other PCs immediately show the authoritative server state.
 */
export async function fetchAndAdoptCloudProject(projectId: string): Promise<Project | null> {
  if (!isCloudConfigured()) return null;

  try {
    ensureLoaded();
    if (
      pendingSyncIds.has(projectId) ||
      inFlightSync.has(projectId) ||
      queuedSync.has(projectId)
    ) {
      return (cache ?? EMPTY).find((p) => p.id === projectId) ?? null;
    }

    const epochBefore = getProjectMutationEpoch(projectId);
    const syncGenBefore = getProjectSyncGeneration(projectId);
    const cloudProj = await fetchProjectByIdFromCloud(projectId);
    if (!cloudProj) return null;

    if (
      pendingSyncIds.has(projectId) ||
      inFlightSync.has(projectId) ||
      queuedSync.has(projectId) ||
      getProjectMutationEpoch(projectId) !== epochBefore ||
      getProjectSyncGeneration(projectId) !== syncGenBefore
    ) {
      return (cache ?? EMPTY).find((p) => p.id === projectId) ?? cloudProj;
    }

    const current = cache ?? EMPTY;
    const exists = current.some((p) => p.id === projectId);
    const next = exists
      ? current.map((p) => (p.id === projectId ? cloudProj : p))
      : [cloudProj, ...current];

    cache = next;
    serverCache = next;
    saveProjects(next);
    clearSyncRetryTimer(projectId);
    syncRetryCounts.delete(projectId);
    clearPendingSync(projectId);
    emit();

    return cloudProj;
  } catch (err) {
    console.warn("fetchAndAdoptCloudProject failed:", err);
    return null;
  }
}

export interface DeleteProjectResult {
  success: boolean;
  error?: string;
}

/**
 * Permanently deletes a project, cleans up its associated floor drawings,
 * and synchronizes with local storage and Supabase Cloud.
 *
 * Local Mode:
 * Deletes immediately from local storage and cache, ensuring persistence across reloads.
 *
 * Cloud Mode:
 * Deletes from Supabase Cloud. If offline, records in a persistent deletion queue.
 * Prevents in-flight and background synchronization from resurrecting deleted projects.
 */
export async function deleteProject(id: string): Promise<DeleteProjectResult> {
  ensureLoaded();
  const current = cache ?? loadProjects();
  const projectToDelete = current.find((p) => p.id === id);

  // 1. Immediately mark project as deleted in persistent tombstone store
  bumpProjectMutationEpoch(id);
  markProjectAsDeleted(id);
  clearSyncRetryTimer(id);
  syncRetryCounts.delete(id);
  clearPendingSync(id);
  queuedSync.delete(id);
  inFlightSync.delete(id);

  // 2. Immediately update local state, memory cache, and localStorage
  const next = current.filter((p) => p.id !== id);
  cache = next;
  serverCache = next;
  saveProjects(next);
  emit();

  // 3. Clean up associated drawings locally from IndexedDB
  if (projectToDelete) {
    void cleanProjectDrawings(projectToDelete);
  }

  // 4. Check if authenticated with Supabase Cloud
  const isAuth = await isUserAuthenticated();

  // In Local Mode (not signed in to Supabase):
  // Local deletion is already completely and permanently finished!
  if (!isAuth) {
    clearPendingDelete(id);
    return { success: true };
  }

  // In Cloud Mode (authenticated user):
  // If browser is offline, record deletion in offline queue for background sync
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    markPendingDelete(id);
    return { success: true };
  }

  // Online: perform deletion on Supabase Cloud
  try {
    const cloudRes = await deleteProjectFromCloud(id);
    if (!cloudRes.success) {
      console.warn("Cloud deletion failed, queuing for offline/background retry:", cloudRes.error);
      markPendingDelete(id);
    } else {
      clearPendingDelete(id);
    }
  } catch (err) {
    console.warn("Unexpected cloud deletion error, queuing for retry:", err);
    markPendingDelete(id);
  }

  return { success: true };
}

export interface UseProjectsResult {
  projects: Project[];
  isLoaded: boolean;
  addProject: (input: ProjectInput) => Project;
  updateProject: (id: string, updater: (project: Project) => Project) => Project | null;
  deleteProject: (id: string) => Promise<DeleteProjectResult>;
}

export function getProjectsSnapshotForTesting(): Project[] {
  return cache ?? EMPTY;
}

export function resetInMemoryProjectCacheForTesting(): void {
  cache = null;
  serverCache = EMPTY;
  cloudSyncTriggered = false;
}

export function resetProjectStoreForTesting(): void {
  cleanupProjectRealtimeSubscription();
  if (projectAuthSubscription && typeof projectAuthSubscription.unsubscribe === "function") {
    try {
      projectAuthSubscription.unsubscribe();
    } catch {
      // ignore
    }
  }
  projectAuthSubscription = null;
  projectAuthListenerSubscribed = false;
  cache = null;
  serverCache = EMPTY;
  cloudSyncTriggered = false;
  realtimeProjectsSubscribed = false;
  for (const timer of syncRetryTimers.values()) {
    clearTimeout(timer);
  }
  syncRetryTimers.clear();
  syncRetryCounts.clear();
  inFlightSync.clear();
  queuedSync.clear();
  projectMutationEpochs.clear();
  projectSyncGenerations.clear();
  inFlightBackgroundSync = null;
  queuedBackgroundSync = false;
  pendingSyncIds.clear();
  pendingDeleteProjectIds.clear();
  projectSyncStatuses.clear();
  clearInMemoryDeletedProjects();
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
