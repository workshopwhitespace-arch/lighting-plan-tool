import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  enqueueFixtureSync,
  isFixturePending,
  getSyncStatusSnapshot,
  subscribeToSyncStatus,
  processFixtureSyncQueue,
} from "./fixture-image-sync-queue";
import { convertCloudFixtureRow } from "@/lib/repositories/fixtures-repository";

describe("Fixture Cloud Auto-Sync & Realtime Queue", () => {
  let storage: Record<string, string> = {};

  beforeEach(() => {
    storage = {};
    const mockLocalStorage = {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, val: string) => {
        storage[key] = val;
      },
      removeItem: (key: string) => {
        delete storage[key];
      },
      clear: () => {
        storage = {};
      },
    };

    const listeners: Record<string, Array<() => void>> = {};
    const mockWindow = {
      localStorage: mockLocalStorage,
      addEventListener: (event: string, cb: () => void) => {
        listeners[event] = listeners[event] || [];
        listeners[event].push(cb);
      },
      removeEventListener: (event: string, cb: () => void) => {
        if (listeners[event]) {
          listeners[event] = listeners[event].filter((f) => f !== cb);
        }
      },
    };

    vi.stubGlobal("window", mockWindow);
    vi.stubGlobal("localStorage", mockLocalStorage);
    vi.stubGlobal("navigator", { onLine: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("enqueues upsert sync and marks fixture as pending", () => {
    enqueueFixtureSync("auto-sync-test-1", "upsert");

    expect(isFixturePending("auto-sync-test-1")).toBe(true);
    expect(isFixturePending("other-id")).toBe(false);
  });

  it("updates existing queue entry when same fixture is modified again before sync finishes", () => {
    enqueueFixtureSync("auto-sync-test-1", "upsert");
    enqueueFixtureSync("auto-sync-test-1", "upsert");

    expect(isFixturePending("auto-sync-test-1")).toBe(true);
  });

  it("enqueues delete sync operation", () => {
    enqueueFixtureSync("delete-test-id", "delete");

    expect(isFixturePending("delete-test-id")).toBe(true);
  });

  it("notifies sync status subscribers on status updates", () => {
    const snapshots: Array<{ status: string; pendingCount: number }> = [];
    const unsubscribe = subscribeToSyncStatus(() => {
      snapshots.push(getSyncStatusSnapshot());
    });

    enqueueFixtureSync("notify-test-id", "upsert");

    unsubscribe();
    expect(snapshots.length).toBeGreaterThan(0);
    expect(snapshots[snapshots.length - 1].pendingCount).toBeGreaterThan(0);
  });

  it("correctly converts cloud fixture rows into canonical FixtureLibraryEntry", () => {
    const rawRow = {
      id: "cloud-row-1",
      model: "CUSTOM-LUM",
      family: "01 THEO SERIES",
      symbol: "TRIMLESS",
      wattages: [3, 7],
      cct: JSON.stringify({
        symbol: "TRIMLESS",
        wattageLabels: { 7: "3.5 × 2W" },
      }),
      image_url: "fixtures/org-1/cloud-row-1.webp",
      is_archived: false,
      created_at: "2026-11-01T00:00:00.000Z",
      updated_at: "2026-11-01T12:00:00.000Z",
    };

    const entry = convertCloudFixtureRow(rawRow);
    expect(entry).not.toBeNull();
    expect(entry?.id).toBe("cloud-row-1");
    expect(entry?.model).toBe("CUSTOM-LUM");
    expect(entry?.series).toBe("01 THEO SERIES");
    expect(entry?.symbol).toBe("trimless");
    expect(entry?.wattages).toEqual([3, 7]);
    expect(entry?.wattageLabels).toEqual({ 7: "3.5 × 2W" });
    expect(entry?.imageUrl).toBe("fixtures/org-1/cloud-row-1.webp");
    expect(entry?.isArchived).toBe(false);
  });

  it("handles offline state gracefully without crashing or throwing", async () => {
    vi.stubGlobal("navigator", { onLine: false });

    enqueueFixtureSync("offline-test-1", "upsert");

    // When offline, queue processor should return 0 success count and exit cleanly
    const result = await processFixtureSyncQueue();
    expect(result.successCount).toBe(0);
  });
});
