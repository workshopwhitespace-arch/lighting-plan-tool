"use client";

import * as React from "react";
import { listFixtureImages } from "@/lib/fixtures/fixture-images";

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

/** Resolves the best image URL for a library entry (remote first, then local). */
export function resolveFixtureImageUrl(
  entry: { id: string; imageUrl?: string; model?: string },
  images: ReadonlyMap<string, string>,
): string | null {
  if (entry.imageUrl && !entry.imageUrl.startsWith("blob:")) {
    return entry.imageUrl;
  }
  const byId = images.get(entry.id);
  if (byId) return byId;

  if (entry.model) {
    const byModel =
      images.get(entry.model) ?? images.get(entry.model.trim().toLowerCase());
    if (byModel) return byModel;
  }

  return null;
}
