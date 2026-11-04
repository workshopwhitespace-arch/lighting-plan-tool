"use client";

import * as React from "react";
import {
  listFixtureImages,
  saveFixtureImage,
} from "@/lib/fixtures/fixture-images";
import {
  downloadDrawingFromCloud,
  getSignedFixtureImageUrl,
  normalizeFixtureStoragePath,
} from "@/lib/supabase/storage";

/**
 * Shared, app-wide cache of fixture product image object URLs.
 *
 * Blobs live in IndexedDB; this hook turns them into short-lived object URLs
 * once and reuses them across the library table, the editor palette and the
 * properties inspector. `refresh` reloads the cache after an upload/removal.
 */

const EMPTY: ReadonlyMap<string, string> = new Map();

let imageUrls: ReadonlyMap<string, string> = EMPTY;
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

/** In-memory cache for resolved signed URLs for cloud images */
const signedUrls = new Map<string, string>();
const pendingSignedRequests = new Set<string>();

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

function revokeAll(): void {
  if (typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") {
    return;
  }
  for (const url of imageUrls.values()) {
    if (url.startsWith("blob:")) {
      URL.revokeObjectURL(url);
    }
  }
}

/**
 * Requests and caches a fresh signed URL for a fixture whose image is stored
 * in private Supabase Storage, and initiates a background download to cache
 * the blob into local IndexedDB for subsequent offline and fast loading.
 */
export function requestSignedFixtureUrl(
  fixtureId: string,
  storagePathOrUrl: string,
  modelName?: string,
): void {
  const cleanPath = normalizeFixtureStoragePath(storagePathOrUrl);
  if (!cleanPath) return;

  const key = `${fixtureId}:${cleanPath}`;
  if (pendingSignedRequests.has(key)) return;
  pendingSignedRequests.add(key);

  getSignedFixtureImageUrl(cleanPath)
    .then(async (signedUrl) => {
      if (signedUrl) {
        signedUrls.set(cleanPath, signedUrl);
        signedUrls.set(fixtureId, signedUrl);
        if (modelName) {
          signedUrls.set(modelName.trim().toLowerCase(), signedUrl);
        }
        emit();

        // Download blob in background to populate local IndexedDB cache
        try {
          const blob = await downloadDrawingFromCloud(cleanPath);
          if (blob) {
            await saveFixtureImage(fixtureId, blob, blob.type, modelName);
            // Refresh local object URLs so future reads use local blob URL
            await refreshFixtureImages();
          }
        } catch {
          // Cloud download failed or offline; signed URL remains active
        }
      }
    })
    .catch(() => {})
    .finally(() => {
      pendingSignedRequests.delete(key);
    });
}

/**
 * Handles image loading failures (e.g. expired signed URLs or network issues).
 * Clears stale signed URLs and requests a fresh signed URL from Supabase Storage.
 */
export function handleFixtureImageError(
  fixtureId: string,
  storagePathOrUrl?: string | null,
  modelName?: string,
): void {
  if (storagePathOrUrl) {
    const cleanPath = normalizeFixtureStoragePath(storagePathOrUrl);
    if (cleanPath) {
      signedUrls.delete(cleanPath);
    }
  }
  signedUrls.delete(fixtureId);
  if (modelName) {
    signedUrls.delete(modelName.trim().toLowerCase());
  }

  if (storagePathOrUrl) {
    requestSignedFixtureUrl(fixtureId, storagePathOrUrl, modelName);
  }
}

async function loadImages(): Promise<void> {
  if (loaded) {
    return;
  }
  if (loading) {
    return loading;
  }

  loading = (async () => {
    try {
      const records = await listFixtureImages();
      const next = new Map<string, string>();
      if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        for (const record of records) {
          const url = URL.createObjectURL(record.blob);
          next.set(record.fixtureId, url);
          if (record.model) {
            next.set(record.model, url);
            next.set(record.model.toLowerCase(), url);
          }
        }
      }
      revokeAll();
      imageUrls = next;
      loaded = true;
      emit();
    } catch (error) {
      console.warn("Could not load fixture product images:", error);
      loaded = true;
      emit();
    } finally {
      loading = null;
    }
  })();

  return loading;
}

/** Reloads the image cache (call after saving or deleting an image). */
export async function refreshFixtureImages(): Promise<void> {
  revokeAll();
  imageUrls = EMPTY;
  loaded = false;
  emit();
  await loadImages();
}

export interface UseFixtureImagesResult {
  images: ReadonlyMap<string, string>;
  isLoaded: boolean;
  refresh: () => Promise<void>;
}

export function useFixtureImages(): UseFixtureImagesResult {
  const images = React.useSyncExternalStore(
    subscribe,
    () => imageUrls,
    () => EMPTY,
  );
  const isLoaded = React.useSyncExternalStore(
    subscribe,
    () => loaded,
    () => false,
  );

  React.useEffect(() => {
    void loadImages();
  }, []);

  return {
    images,
    isLoaded,
    refresh: refreshFixtureImages,
  };
}

/**
 * Resolves the best image URL for a library entry:
 * 1. Fast, offline-first: local IndexedDB blob URL by fixture ID
 * 2. Local IndexedDB blob URL by model name fallback
 * 3. Remote HTTPS / data: URL if provided and not expired
 * 4. Cached signed URL from Supabase Storage
 * 5. On-demand Supabase Storage signed URL resolution and background caching
 */
export function resolveFixtureImageUrl(
  entry: { id: string; imageUrl?: string; model?: string },
  images: ReadonlyMap<string, string>,
): string | null {
  // 1. Direct local IndexedDB blob URL by fixture ID (fastest, offline-ready)
  const byId = images.get(entry.id);
  if (byId) return byId;

  // 2. Direct local IndexedDB blob URL by model name
  if (entry.model) {
    const byModel =
      images.get(entry.model) ?? images.get(entry.model.trim().toLowerCase());
    if (byModel) return byModel;
  }

  // 3. Remote URL or storage path
  if (entry.imageUrl && !entry.imageUrl.startsWith("blob:")) {
    // If it's a persistent data: or external https: URL (or fresh signed URL)
    if (
      entry.imageUrl.startsWith("data:") ||
      entry.imageUrl.startsWith("http://") ||
      entry.imageUrl.startsWith("https://")
    ) {
      return entry.imageUrl;
    }

    // If it's a Supabase storage path (e.g. userId/fixtures/...)
    const cleanPath = normalizeFixtureStoragePath(entry.imageUrl);
    if (cleanPath) {
      const cached =
        signedUrls.get(cleanPath) ||
        signedUrls.get(entry.id) ||
        (entry.model ? signedUrls.get(entry.model.trim().toLowerCase()) : null);
      if (cached) {
        return cached;
      }
      // Trigger on-demand signing & background download
      requestSignedFixtureUrl(entry.id, cleanPath, entry.model);
      return null;
    }
  }

  // 4. Cached signed URL by ID or model
  const cachedById = signedUrls.get(entry.id);
  if (cachedById) return cachedById;

  if (entry.model) {
    const cachedByModel = signedUrls.get(entry.model.trim().toLowerCase());
    if (cachedByModel) return cachedByModel;
  }

  return null;
}
