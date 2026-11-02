import { getFixtureImage } from "@/lib/fixtures/fixture-images";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { VariantQuantityGroup } from "@/lib/fixtures/calculations";
import { getSignedFixtureImageUrl } from "@/lib/supabase/storage";

export interface ResolvedFixtureThumbnail {
  dataUrl: string;
  width: number;
  height: number;
  format: "JPEG" | "PNG" | "WEBP";
  alias: string;
}

/**
 * Converts a Blob to a base64 Data URL.
 * Works seamlessly in both browser (FileReader) and Node/SSR/Vitest environments.
 */
export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error("Failed to convert blob to data URL"));
        }
      };
      reader.onerror = () => reject(reader.error || new Error("FileReader error"));
      reader.readAsDataURL(blob);
    });
  }

  // Node.js / SSR / Vitest environment fallback
  const arrayBuffer = await blob.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const mime = blob.type || "image/png";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

/**
 * Creates an appropriately-sized thumbnail for schedule table cells (max 320x320 px).
 * In 26mm x 18mm table cells, 320px delivers 300+ DPI crispness while keeping memory minimal.
 */
export async function createThumbnailDataUrl(
  sourceDataUrl: string,
  maxDimension = 320,
): Promise<{ dataUrl: string; width: number; height: number; format: "JPEG" | "PNG" | "WEBP" }> {
  // If in non-browser/test environment without Image or canvas, return as-is
  if (typeof document === "undefined" || typeof Image === "undefined") {
    const isJpeg = sourceDataUrl.startsWith("data:image/jpeg") || sourceDataUrl.startsWith("data:image/jpg");
    const isWebp = sourceDataUrl.startsWith("data:image/webp");
    return {
      dataUrl: sourceDataUrl,
      width: 100,
      height: 100,
      format: isJpeg ? "JPEG" : isWebp ? "WEBP" : "PNG",
    };
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const naturalW = img.naturalWidth || 100;
      const naturalH = img.naturalHeight || 100;

      // If already small enough, use directly without resizing
      if (naturalW <= maxDimension && naturalH <= maxDimension) {
        const isJpeg = sourceDataUrl.startsWith("data:image/jpeg") || sourceDataUrl.startsWith("data:image/jpg");
        const isWebp = sourceDataUrl.startsWith("data:image/webp");
        resolve({
          dataUrl: sourceDataUrl,
          width: naturalW,
          height: naturalH,
          format: isJpeg ? "JPEG" : isWebp ? "WEBP" : "PNG",
        });
        return;
      }

      // Compute aspect ratio preserving dimensions
      let thumbW = naturalW;
      let thumbH = naturalH;
      if (naturalW > naturalH) {
        thumbW = maxDimension;
        thumbH = Math.max(1, Math.round((naturalH * maxDimension) / naturalW));
      } else {
        thumbH = maxDimension;
        thumbW = Math.max(1, Math.round((naturalW * maxDimension) / naturalH));
      }

      const canvas = document.createElement("canvas");
      canvas.width = thumbW;
      canvas.height = thumbH;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve({
          dataUrl: sourceDataUrl,
          width: naturalW,
          height: naturalH,
          format: "PNG",
        });
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, thumbW, thumbH);

      const isJpeg = sourceDataUrl.startsWith("data:image/jpeg") || sourceDataUrl.startsWith("data:image/jpg");
      const mime = isJpeg ? "image/jpeg" : "image/png";
      const thumbDataUrl = canvas.toDataURL(mime, 0.90);

      resolve({
        dataUrl: thumbDataUrl,
        width: thumbW,
        height: thumbH,
        format: isJpeg ? "JPEG" : "PNG",
      });
    };
    img.onerror = () => {
      resolve({
        dataUrl: sourceDataUrl,
        width: 100,
        height: 100,
        format: "PNG",
      });
    };
    img.src = sourceDataUrl;
  });
}

/**
 * Resolves the actual product image Data URL for a fixture variant.
 * 
 * Lookup precedence:
 * 1. Locally uploaded image from IndexedDB via `getFixtureImage(variantId)`
 * 2. `entry.imageUrl` from libraryMap
 * 3. `variant.imageUrl`
 * 
 * Returns base64 Data URL or null if no image is available.
 */
export async function resolveVariantImageDataUrl(
  variant: VariantQuantityGroup,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
  cache?: Map<string, Promise<string | null>>,
): Promise<string | null> {
  const typeId = variant.variantId || variant.model;
  if (!typeId) return null;

  if (cache && cache.has(typeId)) {
    return cache.get(typeId)!;
  }

  const promise = (async (): Promise<string | null> => {
    // 1. Check local uploaded image blob from IndexedDB (or memory store)
    if (variant.variantId) {
      try {
        const blob = await getFixtureImage(variant.variantId);
        if (blob && blob.size > 0) {
          return await blobToDataUrl(blob);
        }
      } catch {
        // IndexedDB unavailable or record not found
      }
    }

    if (variant.model) {
      try {
        const blob = await getFixtureImage(variant.model);
        if (blob && blob.size > 0) {
          return await blobToDataUrl(blob);
        }
      } catch {
        // IndexedDB unavailable or record not found
      }
    }

    // 2. Check library catalog entry imageUrl or variant imageUrl
    const entry = variant.variantId && libraryMap ? libraryMap.get(variant.variantId) : undefined;
    const rawUrl = entry?.imageUrl || variant.imageUrl;

    if (rawUrl && !rawUrl.startsWith("blob:")) {
      if (rawUrl.startsWith("data:")) {
        return rawUrl;
      }
      let urlToFetch = rawUrl;
      if (!rawUrl.startsWith("http")) {
        // Resolve private Supabase Storage path
        try {
          const signed = await getSignedFixtureImageUrl(rawUrl);
          if (signed) {
            urlToFetch = signed;
          }
        } catch {
          // Fallback to rawUrl
        }
      }
      if (typeof fetch === "function" && urlToFetch.startsWith("http")) {
        try {
          const resp = await fetch(urlToFetch);
          if (resp.ok) {
            const blob = await resp.blob();
            return await blobToDataUrl(blob);
          }
        } catch {
          // Fetch failed, return urlToFetch as fallback
        }
      }
      return urlToFetch;
    }

    return null;
  })();

  if (cache) {
    cache.set(typeId, promise);
  }

  return promise;
}

/**
 * Resolves an optimized, export-ready thumbnail with pre-computed dimensions and alias.
 * Ensures the image is fetched/decoded once and appropriately downscaled for table cells.
 */
export async function resolveVariantThumbnail(
  variant: VariantQuantityGroup,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
  thumbnailCache?: Map<string, Promise<ResolvedFixtureThumbnail | null>>,
): Promise<ResolvedFixtureThumbnail | null> {
  const typeId = variant.variantId || variant.model;
  if (!typeId) return null;

  if (thumbnailCache && thumbnailCache.has(typeId)) {
    return thumbnailCache.get(typeId)!;
  }

  const promise = (async (): Promise<ResolvedFixtureThumbnail | null> => {
    const rawUrl = await resolveVariantImageDataUrl(variant, libraryMap);
    if (!rawUrl) return null;

    const thumb = await createThumbnailDataUrl(rawUrl, 320);
    const safeAlias = `fx_thumb_${typeId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

    return {
      ...thumb,
      alias: safeAlias,
    };
  })();

  if (thumbnailCache) {
    thumbnailCache.set(typeId, promise);
  }

  return promise;
}
