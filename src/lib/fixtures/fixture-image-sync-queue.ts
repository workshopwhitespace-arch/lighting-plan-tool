"use client";

import { isCloudConfigured, getBrowserSupabase } from "@/lib/supabase/client";
import { getLibraryFixture } from "@/hooks/use-fixture-library";
import {
  syncFixtureToCloud,
  deleteFixtureFromCloud,
} from "@/lib/repositories/fixtures-repository";

export type FixtureSyncStatus = "synced" | "syncing" | "failed" | "local";

export interface FixtureQueueItem {
  id: string;
  action: "upsert" | "delete";
  timestamp: number;
  retryCount: number;
}

function loadQueue(): FixtureQueueItem[] {
  return [];
}

function saveQueue(_queue: FixtureQueueItem[]): void {
  void _queue;
}

export function resetFixtureSyncQueueForTesting(): void {
  inMemoryQueue = [];
  isProcessing = false;
  currentStatus = !isCloudConfigured() ? "local" : "synced";
  notify();
}

let inMemoryQueue: FixtureQueueItem[] = loadQueue();
let currentStatus: FixtureSyncStatus = !isCloudConfigured()
  ? "local"
  : inMemoryQueue.length > 0
    ? "failed"
    : "synced";

export interface FixtureSyncSnapshot {
  status: FixtureSyncStatus;
  pendingCount: number;
}

let cachedSnapshot: FixtureSyncSnapshot = {
  status: currentStatus,
  pendingCount: inMemoryQueue.length,
};

function updateSnapshot(): void {
  if (
    cachedSnapshot.status !== currentStatus ||
    cachedSnapshot.pendingCount !== inMemoryQueue.length
  ) {
    cachedSnapshot = {
      status: currentStatus,
      pendingCount: inMemoryQueue.length,
    };
  }
}

const listeners = new Set<() => void>();

function notify(): void {
  updateSnapshot();
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeToSyncStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getSyncStatusSnapshot(): FixtureSyncSnapshot {
  updateSnapshot();
  return cachedSnapshot;
}

function setStatus(status: FixtureSyncStatus): void {
  if (currentStatus !== status) {
    currentStatus = status;
    notify();
  }
}

export function isFixturePending(id: string): boolean {
  return inMemoryQueue.some((item) => item.id === id);
}

export function enqueueFixtureSync(
  id: string,
  action: "upsert" | "delete" = "upsert",
): void {
  // If already queued with same action, update timestamp
  const existingIndex = inMemoryQueue.findIndex((item) => item.id === id);
  if (existingIndex >= 0) {
    inMemoryQueue[existingIndex] = {
      ...inMemoryQueue[existingIndex],
      action,
      timestamp: Date.now(),
    };
  } else {
    inMemoryQueue.push({
      id,
      action,
      timestamp: Date.now(),
      retryCount: 0,
    });
  }
  saveQueue(inMemoryQueue);
  notify();

  if (!isCloudConfigured()) {
    setStatus("local");
    return;
  }

  // Trigger processing
  void processFixtureSyncQueue();
}

export function dequeueFixtureSync(id: string): void {
  inMemoryQueue = inMemoryQueue.filter((item) => item.id !== id);
  saveQueue(inMemoryQueue);
  notify();
}

let isProcessing = false;

export async function processFixtureSyncQueue(): Promise<{
  successCount: number;
  failureCount: number;
}> {
  if (isProcessing) {
    return { successCount: 0, failureCount: inMemoryQueue.length };
  }

  if (!isCloudConfigured()) {
    setStatus("local");
    return { successCount: 0, failureCount: 0 };
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    setStatus("local");
    return { successCount: 0, failureCount: 0 };
  }

  // Check network connectivity
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    setStatus(inMemoryQueue.length > 0 ? "failed" : "synced");
    return { successCount: 0, failureCount: inMemoryQueue.length };
  }

  // Check user authentication (with getSession fallback if getUser fails transiently)
  try {
    let user: { id: string } | null = null;
    try {
      const res = await supabase.auth.getUser();
      user = res?.data?.user ?? null;
    } catch {
      // Fall back to cached session below
    }
    if (!user && typeof supabase.auth.getSession === "function") {
      const sessionRes = await supabase.auth.getSession();
      user = sessionRes?.data?.session?.user ?? null;
    }

    if (!user) {
      // Local Mode: user not signed in
      setStatus("local");
      return { successCount: 0, failureCount: 0 };
    }
  } catch {
    setStatus("failed");
    return { successCount: 0, failureCount: inMemoryQueue.length };
  }

  if (inMemoryQueue.length === 0) {
    setStatus("synced");
    return { successCount: 0, failureCount: 0 };
  }

  isProcessing = true;
  setStatus("syncing");

  let successCount = 0;
  let failureCount = 0;

  const itemsToProcess = [...inMemoryQueue];

  for (const item of itemsToProcess) {
    try {
      if (item.action === "delete") {
        const ok = await deleteFixtureFromCloud(item.id);
        if (ok) {
          dequeueFixtureSync(item.id);
          successCount++;
        } else {
          item.retryCount++;
          failureCount++;
        }
      } else {
        // Upsert
        const fixture = getLibraryFixture(item.id);
        if (!fixture) {
          // Fixture no longer exists locally; remove from queue
          dequeueFixtureSync(item.id);
          continue;
        }

        const ok = await syncFixtureToCloud(fixture);
        if (ok) {
          dequeueFixtureSync(item.id);
          successCount++;
        } else {
          item.retryCount++;
          failureCount++;
        }
      }
    } catch (err) {
      console.warn(`Sync queue error for item ${item.id}:`, err);
      item.retryCount++;
      failureCount++;
    }
  }

  saveQueue(inMemoryQueue);
  isProcessing = false;

  if (inMemoryQueue.length === 0) {
    setStatus("synced");
  } else {
    setStatus("failed");
  }

  return { successCount, failureCount };
}

// Online reconnection listener
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    if (isCloudConfigured()) {
      void processFixtureSyncQueue();
    }
  });
}

