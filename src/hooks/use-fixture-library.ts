"use client";

import * as React from "react";
import {
  createFixtureVariant,
  DEFAULT_LIBRARY_FIXTURES,
  duplicateFixtureVariant,
  loadFixtureLibrary,
  saveFixtureLibrary,
  type FixtureLibraryEntry,
  type FixtureLibraryInput,
} from "@/lib/fixtures/library";
import {
  fetchCustomFixturesFromCloud,
  syncFixtureToCloud,
} from "@/lib/repositories/fixtures-repository";
import { isCloudConfigured } from "@/lib/supabase/client";

const EMPTY: FixtureLibraryEntry[] = [];

let cache: FixtureLibraryEntry[] | null = null;
let serverCache: FixtureLibraryEntry[] = [...DEFAULT_LIBRARY_FIXTURES];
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

let cloudFixturesSyncTriggered = false;

function ensureLoaded(): void {
  if (cache === null) {
    cache = loadFixtureLibrary();
    serverCache = cache;
    emit();
  }

  if (!cloudFixturesSyncTriggered && typeof window !== "undefined" && isCloudConfigured()) {
    cloudFixturesSyncTriggered = true;
    fetchCustomFixturesFromCloud()
      .then((customCloud) => {
        if (customCloud && customCloud.length > 0) {
          const defaultIds = new Set(DEFAULT_LIBRARY_FIXTURES.map((f) => f.id));
          const localCustom = (cache ?? []).filter((f) => !defaultIds.has(f.id));
          // Merge avoiding ID duplication
          const map = new Map<string, FixtureLibraryEntry>();
          for (const d of DEFAULT_LIBRARY_FIXTURES) map.set(d.id, d);
          for (const l of localCustom) map.set(l.id, l);
          for (const c of customCloud) map.set(c.id, c);

          const merged = Array.from(map.values());
          cache = merged;
          serverCache = merged;
          saveFixtureLibrary(merged);
          emit();
        }
      })
      .catch((err) => {
        console.warn("Background cloud fixtures sync warning:", err);
      });
  }
}

export function addFixtureToLibrary(input: FixtureLibraryInput): FixtureLibraryEntry {
  ensureLoaded();
  const created = createFixtureVariant(input);
  const next = [created, ...(cache ?? EMPTY)];
  cache = next;
  serverCache = next;
  saveFixtureLibrary(next);
  emit();

  if (isCloudConfigured()) {
    syncFixtureToCloud(created).catch((err) => {
      console.warn("Could not sync created fixture to cloud:", err);
    });
  }

  return created;
}

export function updateLibraryFixture(
  id: string,
  patch: Partial<FixtureLibraryInput> & { isArchived?: boolean },
): FixtureLibraryEntry | null {
  ensureLoaded();
  let updated: FixtureLibraryEntry | null = null;
  const now = new Date().toISOString();
  const next = (cache ?? EMPTY).map((item) => {
    if (item.id !== id) {
      return item;
    }
    updated = {
      ...item,
      ...patch,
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

  if (isCloudConfigured() && updated) {
    syncFixtureToCloud(updated).catch((err) => {
      console.warn("Could not sync updated fixture to cloud:", err);
    });
  }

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

  if (isCloudConfigured()) {
    syncFixtureToCloud(duplicated).catch((err) => {
      console.warn("Could not sync duplicated fixture to cloud:", err);
    });
  }

  return duplicated;
}

export function setLibraryFixtureArchived(id: string, isArchived: boolean): void {
  updateLibraryFixture(id, { isArchived });
}

export function deleteLibraryFixture(id: string): void {
  ensureLoaded();
  const next = (cache ?? EMPTY).filter((item) => item.id !== id);
  cache = next;
  serverCache = next;
  saveFixtureLibrary(next);
  emit();
}

export function resetLibraryToDefaults(): void {
  const next = [...DEFAULT_LIBRARY_FIXTURES];
  cache = next;
  serverCache = next;
  saveFixtureLibrary(next);
  emit();
}

export function getLibraryFixture(id: string): FixtureLibraryEntry | undefined {
  ensureLoaded();
  return (cache ?? EMPTY).find((item) => item.id === id);
}

export interface UseFixtureLibraryResult {
  fixtures: FixtureLibraryEntry[];
  activeFixtures: FixtureLibraryEntry[];
  families: string[];
  isLoaded: boolean;
  addFixture: (input: FixtureLibraryInput) => FixtureLibraryEntry;
  updateFixture: (
    id: string,
    patch: Partial<FixtureLibraryInput> & { isArchived?: boolean },
  ) => FixtureLibraryEntry | null;
  duplicateFixture: (id: string, newName?: string) => FixtureLibraryEntry | null;
  archiveFixture: (id: string, isArchived?: boolean) => void;
  deleteFixture: (id: string) => void;
  resetToDefaults: () => void;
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

  const resetToDefaults = React.useCallback(() => resetLibraryToDefaults(), []);

  const getFixture = React.useCallback(
    (id: string) => fixtures.find((f) => f.id === id),
    [fixtures],
  );

  return {
    fixtures,
    activeFixtures,
    families,
    isLoaded,
    addFixture,
    updateFixture,
    duplicateFixture,
    archiveFixture,
    deleteFixture,
    resetToDefaults,
    getFixture,
  };
}
