"use client";

import * as React from "react";
import {
  CLEANUP_DELETED_MODELS,
  createFixtureVariant,
  duplicateFixtureVariant,
  FIXTURE_SERIES,
  formatWattages,
  loadFixtureLibrary,
  normalizeSeries,
  normalizeWattages,
  resetInMemoryFixtureLibraryForTesting,
  saveFixtureLibrary,
  STARTER_FIXTURE_IDS,
  type FixtureLibraryEntry,
  type FixtureLibraryInput,
  type FixtureSeries,
} from "@/lib/fixtures/library";
import {
  deleteFixtureModelFromCloud,
  fetchCustomFixturesFromCloudWithStatus,
  convertCloudFixtureRow,
} from "@/lib/repositories/fixtures-repository";
import { getBrowserSupabase, isCloudConfigured } from "@/lib/supabase/client";
import {
  enqueueFixtureSync,
  isFixturePending,
  processFixtureSyncQueue,
  resetFixtureSyncQueueForTesting,
} from "@/lib/fixtures/fixture-image-sync-queue";
import {
  getFixtureImage,
  saveFixtureImage,
  deleteFixtureImage,
} from "@/lib/fixtures/fixture-images";
import {
  downloadDrawingFromCloud,
  normalizeFixtureStoragePath,
} from "@/lib/supabase/storage";
import { refreshFixtureImages } from "@/hooks/use-fixture-images";

const EMPTY: FixtureLibraryEntry[] = [];

let cache: FixtureLibraryEntry[] | null = null;
let serverCache: FixtureLibraryEntry[] = [];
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

function getSnapshot(): FixtureLibraryEntry[] {
  return cache ?? EMPTY;
}

function getServerSnapshot(): FixtureLibraryEntry[] {
  return serverCache;
}

const deletedFixtureIdsMemory = new Set<string>();

export function loadDeletedFixtureIds(): Set<string> {
  return new Set(deletedFixtureIdsMemory);
}

export function saveDeletedFixtureIds(ids: Set<string>): void {
  deletedFixtureIdsMemory.clear();
  for (const id of ids) {
    deletedFixtureIdsMemory.add(id);
  }
}

let isCloudSyncing = false;
let lastSyncedUserId: string | null = null;
let lastCloudSyncFailed = false;
let initialCloudSyncAttempted = false;
let inFlightCloudSync: Promise<void> | null = null;
let realtimeSubscribed = false;
let realtimeChannel: unknown = null;
let authListenerSubscribed = false;
let authSubscription: { unsubscribe?: () => void } | null = null;
let windowListenersRegistered = false;
let cleanupModelsTriggered = false;

export function cleanupFixtureRealtimeSubscription(): void {
  realtimeSubscribed = false;
  if (typeof window === "undefined" || !isCloudConfigured()) {
    realtimeChannel = null;
    return;
  }
  const supabase = getBrowserSupabase();
  if (supabase && realtimeChannel && typeof supabase.removeChannel === "function") {
    try {
      void supabase.removeChannel(realtimeChannel as Parameters<typeof supabase.removeChannel>[0]);
    } catch {
      // Ignore cleanup errors
    }
  }
  realtimeChannel = null;
}

export function ensureFixtureRealtimeSubscription(): void {
  if (realtimeSubscribed || typeof window === "undefined" || !isCloudConfigured()) {
    return;
  }

  const supabase = getBrowserSupabase();
  if (!supabase || typeof supabase.channel !== "function") return;

  realtimeSubscribed = true;

  realtimeChannel = supabase
    .channel("lumen-fixtures-realtime-channel")
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "fixtures" },
      async (payload) => {
        try {
          const { eventType, new: newRow, old: oldRow } = payload as {
            eventType: string;
            new: Record<string, unknown>;
            old: Record<string, unknown>;
          };

          if (eventType === "DELETE" && oldRow?.id) {
            const deletedId = String(oldRow.id);
            const deletedSet = loadDeletedFixtureIds();
            deletedSet.add(deletedId);
            saveDeletedFixtureIds(deletedSet);

            const current = cache ?? loadFixtureLibrary();
            const next = current.filter((item) => item.id !== deletedId);
            cache = next;
            serverCache = next;
            saveFixtureLibrary(next);
            emit();

            try {
              await deleteFixtureImage(deletedId);
              await refreshFixtureImages();
            } catch {
              // Ignore
            }
            return;
          }

          if ((eventType === "INSERT" || eventType === "UPDATE") && newRow?.id) {
            const entry = convertCloudFixtureRow(newRow);
            if (!entry) return;

            const deletedIds = loadDeletedFixtureIds();
            if (deletedIds.has(entry.id) || CLEANUP_DELETED_MODELS.has(entry.model.trim().toLowerCase())) {
              return;
            }

            if (isFixturePending(entry.id)) {
              // Local edit is in-flight/pending sync; prioritize local edit
              return;
            }

            const current = cache ?? loadFixtureLibrary();
            const existingIndex = current.findIndex((item) => item.id === entry.id);

            if (existingIndex >= 0) {
              const existing = current[existingIndex];
              const localTime = new Date(existing.updatedAt || existing.createdAt).getTime();
              const cloudTime = new Date(entry.updatedAt || entry.createdAt).getTime();
              if (localTime > cloudTime) {
                // Local is strictly newer than incoming cloud change
                return;
              }
            }

            const next = [...current];
            if (existingIndex >= 0) {
              next[existingIndex] = entry;
            } else {
              next.unshift(entry);
            }

            cache = next;
            serverCache = next;
            saveFixtureLibrary(next);
            emit();

            // Auto-cache incoming product image if clean storage path is available
            const cleanPath = normalizeFixtureStoragePath(entry.imageUrl);
            if (cleanPath) {
              try {
                const localBlob = await getFixtureImage(entry.id);
                if (!localBlob) {
                  const blob = await downloadDrawingFromCloud(cleanPath);
                  if (blob) {
                    await saveFixtureImage(entry.id, blob, blob.type, entry.model);
                    await refreshFixtureImages();
                  }
                }
              } catch (err) {
                console.warn(`Could not cache realtime incoming cloud image for ${entry.model}:`, err);
              }
            }
          }
        } catch (err) {
          console.warn("Realtime fixture event processing error:", err);
        }
      },
    )
    .subscribe();
}

export function mergeFixtureEntries(
  localEntries: readonly FixtureLibraryEntry[],
  cloudEntries: readonly FixtureLibraryEntry[],
  deletedIds: ReadonlySet<string>,
): FixtureLibraryEntry[] {
  const isAllowed = (f: FixtureLibraryEntry) =>
    !STARTER_FIXTURE_IDS.has(f.id) &&
    !deletedIds.has(f.id) &&
    !CLEANUP_DELETED_MODELS.has(f.model.trim().toLowerCase());

  const localCustom = localEntries.filter(isAllowed);
  const cloudCustom = cloudEntries.filter(isAllowed);

  // Merge avoiding ID duplication; ensure local newer or pending edits are NEVER overwritten by stale cloud data
  const map = new Map<string, FixtureLibraryEntry>();
  for (const l of localCustom) {
    map.set(l.id, l);
  }
  for (const c of cloudCustom) {
    const local = map.get(c.id);
    if (!local) {
      map.set(c.id, c);
      continue;
    }
    const localTime = new Date(local.updatedAt || local.createdAt).getTime();
    const cloudTime = new Date(c.updatedAt || c.createdAt).getTime();
    if (isFixturePending(local.id) || localTime >= cloudTime) {
      // Local is pending or newer or equal: preserve local wattages and modifications!
      const mergedWattages =
        Array.isArray(local.wattages) ? local.wattages : c.wattages;
      const mergedImageUrl = c.imageUrl || local.imageUrl;
      map.set(c.id, {
        ...c,
        ...local,
        wattages: mergedWattages,
        wattageLabels: local.wattageLabels ?? c.wattageLabels,
        imageUrl: mergedImageUrl,
      });
    } else {
      // Cloud is strictly newer
      map.set(c.id, c);
    }
  }

  return Array.from(map.values());
}

async function runCloudFixturesSync(): Promise<void> {
  if (typeof window === "undefined" || !isCloudConfigured()) {
    return;
  }

  isCloudSyncing = true;
  emit();

  try {
    void processFixtureSyncQueue();

    // Delete any targeted cleanup models from Supabase once per session
    if (!cleanupModelsTriggered) {
      cleanupModelsTriggered = true;
      for (const model of CLEANUP_DELETED_MODELS) {
        deleteFixtureModelFromCloud(model).catch(() => {});
      }
    }

    const result = await fetchCustomFixturesFromCloudWithStatus();
    if (result.status === "ok" && result.entries !== null) {
      lastSyncedUserId = result.userId;
      lastCloudSyncFailed = false;
      if (result.entries.length > 0) {
        const deletedIds = loadDeletedFixtureIds();
        const merged = mergeFixtureEntries(cache ?? [], result.entries, deletedIds);
        cache = merged;
        serverCache = merged;
        saveFixtureLibrary(merged);
      }
    } else if (result.status === "unauthenticated") {
      // Do not permanently latch failure: auth listener or later sign-in will sync cleanly
      lastSyncedUserId = null;
      lastCloudSyncFailed = false;
    } else if (result.status === "error") {
      lastCloudSyncFailed = true;
    }
  } catch (err) {
    lastCloudSyncFailed = true;
    console.warn("Background cloud fixtures sync warning:", err);
  } finally {
    isCloudSyncing = false;
    inFlightCloudSync = null;
    emit();
  }
}

export async function refreshFixtureLibraryFromCloud(expectedUserId?: string): Promise<void> {
  if (typeof window === "undefined" || !isCloudConfigured()) {
    return;
  }
  if (inFlightCloudSync) {
    await inFlightCloudSync;
    if (
      expectedUserId !== undefined &&
      lastSyncedUserId === expectedUserId &&
      !lastCloudSyncFailed
    ) {
      return;
    }
  }
  const syncPromise = runCloudFixturesSync();
  inFlightCloudSync = syncPromise;
  await syncPromise;
}

let onlineListenerRef: (() => void) | null = null;
let cacheClearedListenerRef: (() => void) | null = null;

function ensureAuthListener(): void {
  if (authListenerSubscribed || typeof window === "undefined" || !isCloudConfigured()) {
    return;
  }
  const supabase = getBrowserSupabase();
  if (!supabase?.auth || typeof supabase.auth.onAuthStateChange !== "function") {
    return;
  }

  authListenerSubscribed = true;
  const subResult = supabase.auth.onAuthStateChange((event, session) => {
    const sessionUserId = session?.user?.id ?? null;
    if (event === "SIGNED_OUT" || !sessionUserId) {
      lastSyncedUserId = null;
      lastCloudSyncFailed = false;
      cleanupFixtureRealtimeSubscription();
      if (event === "SIGNED_OUT") {
        cache = EMPTY;
        serverCache = EMPTY;
        resetInMemoryFixtureLibraryForTesting();
        emit();
      }
      return;
    }

    ensureFixtureRealtimeSubscription();
    void processFixtureSyncQueue();

    if (lastSyncedUserId !== sessionUserId || lastCloudSyncFailed) {
      void refreshFixtureLibraryFromCloud(sessionUserId);
    }
  });
  authSubscription = subResult?.data?.subscription ?? null;
}

function ensureWindowListeners(): void {
  if (
    windowListenersRegistered ||
    typeof window === "undefined" ||
    typeof window.addEventListener !== "function"
  ) {
    return;
  }
  windowListenersRegistered = true;

  onlineListenerRef = () => {
    if (isCloudConfigured() && (lastCloudSyncFailed || lastSyncedUserId === null)) {
      void refreshFixtureLibraryFromCloud();
    }
  };
  cacheClearedListenerRef = () => {
    cache = loadFixtureLibrary();
    serverCache = cache;
    lastSyncedUserId = null;
    initialCloudSyncAttempted = false;
    emit();
    if (isCloudConfigured()) {
      void refreshFixtureLibraryFromCloud();
    }
  };

  window.addEventListener("online", onlineListenerRef);
  window.addEventListener("lumen:local-cache-cleared", cacheClearedListenerRef);
}

function ensureLoaded(): void {
  if (cache === null) {
    cache = loadFixtureLibrary();
    serverCache = cache;
    emit();
  }

  if (typeof window !== "undefined" && isCloudConfigured()) {
    ensureWindowListeners();
    ensureAuthListener();
    ensureFixtureRealtimeSubscription();

    if (!inFlightCloudSync && (!initialCloudSyncAttempted || (lastSyncedUserId === null && lastCloudSyncFailed))) {
      initialCloudSyncAttempted = true;
      void refreshFixtureLibraryFromCloud();
    }
  }
}

export function resetFixtureLibraryStoreForTesting(): void {
  cleanupFixtureRealtimeSubscription();
  if (authSubscription && typeof authSubscription.unsubscribe === "function") {
    try {
      authSubscription.unsubscribe();
    } catch {
      // ignore
    }
  }
  if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
    if (onlineListenerRef) {
      window.removeEventListener("online", onlineListenerRef);
    }
    if (cacheClearedListenerRef) {
      window.removeEventListener("lumen:local-cache-cleared", cacheClearedListenerRef);
    }
  }
  onlineListenerRef = null;
  cacheClearedListenerRef = null;
  windowListenersRegistered = false;
  authSubscription = null;
  authListenerSubscribed = false;
  cache = null;
  serverCache = [];
  isCloudSyncing = false;
  lastSyncedUserId = null;
  lastCloudSyncFailed = false;
  initialCloudSyncAttempted = false;
  inFlightCloudSync = null;
  cleanupModelsTriggered = false;
  deletedFixtureIdsMemory.clear();
  resetInMemoryFixtureLibraryForTesting();
  resetFixtureSyncQueueForTesting();
}

export async function addFixtureToLibrary(
  input: FixtureLibraryInput,
): Promise<FixtureLibraryEntry> {
  ensureLoaded();
  const created = createFixtureVariant(input);
  const next = [created, ...(cache ?? EMPTY)];
  cache = next;
  serverCache = next;
  saveFixtureLibrary(next);
  emit();

  enqueueFixtureSync(created.id, "upsert");

  return created;
}

export async function updateLibraryFixture(
  id: string,
  patch: Partial<FixtureLibraryInput> & { isArchived?: boolean },
): Promise<FixtureLibraryEntry | null> {
  ensureLoaded();
  let updated: FixtureLibraryEntry | null = null;
  const now = new Date().toISOString();
  const next = (cache ?? EMPTY).map((item) => {
    if (item.id !== id) {
      return item;
    }
    const wattages = patch.wattages !== undefined ? normalizeWattages(patch.wattages) : item.wattages;
    const wattageLabels =
      patch.wattageLabels !== undefined ? patch.wattageLabels : item.wattageLabels;
    const series = patch.series ? normalizeSeries(patch.series) : item.series;
    const model = patch.model !== undefined ? patch.model.trim() : item.model;
    const description =
      patch.description !== undefined
        ? patch.description
        : `${model} · ${wattages.length > 0 ? formatWattages(wattages, wattageLabels) : series}`;
    updated = {
      ...item,
      ...patch,
      model,
      series,
      wattages,
      wattageLabels,
      description,
      updatedAt: now,
    };
    return updated;
  });
  if (!updated) {
    return null;
  }
  cache = next;
  serverCache = next;
  saveFixtureLibrary(next);
  emit();

  enqueueFixtureSync(id, "upsert");

  return updated;
}

export function duplicateLibraryFixture(
  id: string,
  newName?: string,
): FixtureLibraryEntry | null {
  ensureLoaded();
  const existing = (cache ?? EMPTY).find((item) => item.id === id);
  if (!existing) {
    return null;
  }
  const duplicated = duplicateFixtureVariant(existing, newName);
  const next = [duplicated, ...(cache ?? EMPTY)];
  cache = next;
  serverCache = next;
  saveFixtureLibrary(next);
  emit();

  enqueueFixtureSync(duplicated.id, "upsert");

  return duplicated;
}

export function setLibraryFixtureArchived(id: string, isArchived: boolean): void {
  updateLibraryFixture(id, { isArchived });
}

export async function deleteLibraryFixture(id: string): Promise<boolean> {
  ensureLoaded();
  const deletedSet = loadDeletedFixtureIds();
  deletedSet.add(id);
  saveDeletedFixtureIds(deletedSet);

  const next = (cache ?? EMPTY).filter((item) => item.id !== id);
  cache = next;
  serverCache = next;
  saveFixtureLibrary(next);
  emit();

  enqueueFixtureSync(id, "delete");

  return true;
}

export function getLibraryFixture(id: string): FixtureLibraryEntry | undefined {
  ensureLoaded();
  return (cache ?? EMPTY).find((item) => item.id === id);
}

export interface UseFixtureLibraryResult {
  fixtures: FixtureLibraryEntry[];
  activeFixtures: FixtureLibraryEntry[];
  /** Legacy category values present in the library. */
  families: string[];
  /** All canonical series, even when a series has no fixtures yet. */
  series: readonly FixtureSeries[];
  isLoaded: boolean;
  isSyncing: boolean;
  refreshFromCloud: () => Promise<void>;
  addFixture: (input: FixtureLibraryInput) => Promise<FixtureLibraryEntry>;
  updateFixture: (
    id: string,
    patch: Partial<FixtureLibraryInput> & { isArchived?: boolean },
  ) => Promise<FixtureLibraryEntry | null>;
  duplicateFixture: (id: string, newName?: string) => FixtureLibraryEntry | null;
  archiveFixture: (id: string, isArchived?: boolean) => void;
  deleteFixture: (id: string) => Promise<boolean>;
  getFixture: (id: string) => FixtureLibraryEntry | undefined;
}

export function useFixtureLibrary(): UseFixtureLibraryResult {
  const fixtures = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const isLoaded = React.useSyncExternalStore(
    subscribe,
    () => cache !== null,
    () => false,
  );
  const isSyncing = React.useSyncExternalStore(
    subscribe,
    () => isCloudSyncing,
    () => false,
  );

  React.useEffect(() => {
    ensureLoaded();
  }, []);

  const activeFixtures = React.useMemo(
    () => fixtures.filter((f) => !f.isArchived),
    [fixtures],
  );

  const families = React.useMemo(() => {
    const set = new Set<string>();
    for (const f of fixtures) {
      if (f.family) {
        set.add(f.family);
      }
    }
    return Array.from(set).sort();
  }, [fixtures]);

  const addFixture = React.useCallback(
    (input: FixtureLibraryInput) => addFixtureToLibrary(input),
    [],
  );

  const updateFixture = React.useCallback(
    (id: string, patch: Partial<FixtureLibraryInput> & { isArchived?: boolean }) =>
      updateLibraryFixture(id, patch),
    [],
  );

  const duplicateFixture = React.useCallback(
    (id: string, newName?: string) => duplicateLibraryFixture(id, newName),
    [],
  );

  const archiveFixture = React.useCallback(
    (id: string, isArchived = true) => setLibraryFixtureArchived(id, isArchived),
    [],
  );

  const deleteFixture = React.useCallback(
    (id: string) => deleteLibraryFixture(id),
    [],
  );

  const getFixture = React.useCallback(
    (id: string) => fixtures.find((f) => f.id === id),
    [fixtures],
  );

  const refreshFromCloud = React.useCallback(
    () => refreshFixtureLibraryFromCloud(),
    [],
  );

  return {
    fixtures,
    activeFixtures,
    families,
    series: FIXTURE_SERIES,
    isLoaded,
    isSyncing,
    refreshFromCloud,
    addFixture,
    updateFixture,
    duplicateFixture,
    archiveFixture,
    deleteFixture,
    getFixture,
  };
}
