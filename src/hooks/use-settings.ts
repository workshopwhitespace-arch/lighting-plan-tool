"use client";

import * as React from "react";
import {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  type Settings,
} from "@/lib/settings";

/**
 * Persisted settings live in a tiny module store so multiple components can
 * share them. Draft (unsaved form) state stays local to the hook instance.
 */

let cache: Settings | null = null;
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

function getSnapshot(): Settings {
  return cache ?? DEFAULT_SETTINGS;
}

function getServerSnapshot(): Settings {
  return DEFAULT_SETTINGS;
}

function getIsLoadedSnapshot(): boolean {
  return cache !== null;
}

function getServerIsLoadedSnapshot(): boolean {
  return false;
}

function ensureLoaded(): void {
  if (cache === null) {
    cache = loadSettings();
    emit();
  }
}

function persistSettings(settings: Settings): void {
  cache = settings;
  saveSettings(settings);
  emit();
}

export interface UseSettingsResult {
  /** Effective settings — the draft when editing, otherwise the saved values. */
  settings: Settings;
  isLoaded: boolean;
  isDirty: boolean;
  savedAt: number | null;
  update: (patch: Partial<Settings>) => void;
  save: () => void;
  reset: () => void;
}

export function useSettings(): UseSettingsResult {
  const persisted = React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );
  const isLoaded = React.useSyncExternalStore(
    subscribe,
    getIsLoadedSnapshot,
    getServerIsLoadedSnapshot,
  );
  const [draft, setDraft] = React.useState<Settings | null>(null);
  const [savedAt, setSavedAt] = React.useState<number | null>(null);

  React.useEffect(() => {
    ensureLoaded();
  }, []);

  const settings = draft ?? persisted;
  const isDirty =
    draft !== null && JSON.stringify(draft) !== JSON.stringify(persisted);

  const update = React.useCallback((patch: Partial<Settings>) => {
    setDraft((current) => ({ ...(current ?? getSnapshot()), ...patch }));
  }, []);

  const save = React.useCallback(() => {
    persistSettings(draft ?? getSnapshot());
    setDraft(null);
    setSavedAt(Date.now());
  }, [draft]);

  const reset = React.useCallback(() => {
    persistSettings(DEFAULT_SETTINGS);
    setDraft(null);
    setSavedAt(Date.now());
  }, []);

  return { settings, isLoaded, isDirty, savedAt, update, save, reset };
}
