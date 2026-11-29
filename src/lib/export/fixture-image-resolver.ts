import { getFixtureImage } from "@/lib/fixtures/fixture-images";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { VariantQuantityGroup } from "@/lib/fixtures/calculations";
import { getSignedFixtureImageUrl } from "@/lib/supabase/storage";
import { type ExportQuality, PDF_QUALITY_PRESETS } from "@/lib/export/types";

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
 * Creates an appropriately-sized thumbnail for schedule table cells.
 * Transcodes opaque photos to compressed JPEG while preserving PNG transparency.
 */
export async function createThumbnailDataUrl(
  sourceDataUrl: string,
  maxDimension?: number,
  quality: ExportQuality = "balanced",
): Promise<{ dataUrl: string; width: number; height: number; format: "JPEG" | "PNG" | "WEBP" }> {
  const config = PDF_QUALITY_PRESETS[quality] ?? PDF_QUALITY_PRESETS.balanced;
  const effectiveMax = maxDimension ?? config.maxThumbnailDimension;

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

      // Compute aspect ratio preserving dimensions
      let thumbW = naturalW;
      let thumbH = naturalH;
      if (naturalW > effectiveMax || naturalH > effectiveMax) {
        if (naturalW > naturalH) {
          thumbW = effectiveMax;
          thumbH = Math.max(1, Math.round((naturalH * effectiveMax) / naturalW));
        } else {
          thumbH = effectiveMax;
          thumbW = Math.max(1, Math.round((naturalW * effectiveMax) / naturalH));
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = thumbW;
      canvas.height = thumbH;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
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
      let hasTransparency = false;

      if (!isJpeg) {
        try {
          const imgData = ctx.getImageData(0, 0, thumbW, thumbH).data;
          // Sample alpha values with stride for high performance
          for (let i = 3; i < imgData.length; i += 16) {
            if (imgData[i] < 250) {
              hasTransparency = true;
              break;
            }
          }
        } catch {
          // If security or canvas error, preserve PNG
          hasTransparency = true;
        }
      }

      if (hasTransparency) {
        // Transparent graphic: preserve PNG
        resolve({
          dataUrl: canvas.toDataURL("image/png"),
          width: thumbW,
          height: thumbH,
          format: "PNG",
        });
      } else {
        // Opaque graphic: redraw over solid white background and encode as compressed JPEG
        const jpgCanvas = document.createElement("canvas");
        jpgCanvas.width = thumbW;
        jpgCanvas.height = thumbH;
        const jpgCtx = jpgCanvas.getContext("2d");
        if (jpgCtx) {
          jpgCtx.fillStyle = "#FFFFFF";
          jpgCtx.fillRect(0, 0, thumbW, thumbH);
          jpgCtx.drawImage(canvas, 0, 0);
          const thumbDataUrl = jpgCanvas.toDataURL("image/jpeg", config.thumbnailJpegQuality);
          resolve({
            dataUrl: thumbDataUrl,
            width: thumbW,
            height: thumbH,
            format: "JPEG",
          });
        } else {
          const thumbDataUrl = canvas.toDataURL("image/jpeg", config.thumbnailJpegQuality);
          resolve({
            dataUrl: thumbDataUrl,
            width: thumbW,
            height: thumbH,
            format: "JPEG",
          });
        }
      }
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
 * 1. Locally uploaded image from IndexedDB via `getFixtureImage(variantId)` or `getFixtureImage(model)`
 * 2. Locally uploaded image in IndexedDB for matching libraryMap entry id
 * 3. `entry.imageUrl` from libraryMap (signed URL or remote HTTPS / data: URL)
 * 4. `variant.imageUrl`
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
    // 1. Check local uploaded image blob from IndexedDB by variantId or model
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
    const entry =
      libraryMap && variant.variantId ? libraryMap.get(variant.variantId) : undefined;
    const fallbackEntry =
      !entry && libraryMap && variant.model
        ? libraryMap.get(variant.model) ||
          Array.from(libraryMap.values()).find(
            (f) => f.model.toLowerCase() === variant.model.toLowerCase(),
          )
        : undefined;

    // Also check local IndexedDB for matching library catalog entry id
    if (entry?.id && entry.id !== variant.variantId) {
      try {
        const blob = await getFixtureImage(entry.id);
        if (blob && blob.size > 0) {
          return await blobToDataUrl(blob);
        }
      } catch {}
    }
    if (fallbackEntry?.id && fallbackEntry.id !== variant.variantId) {
      try {
        const blob = await getFixtureImage(fallbackEntry.id);
        if (blob && blob.size > 0) {
          return await blobToDataUrl(blob);
        }
      } catch {}
    }

    const rawUrl = entry?.imageUrl || fallbackEntry?.imageUrl || variant.imageUrl;

    if (rawUrl) {
      if (rawUrl.startsWith("data:")) {
        return rawUrl;
      }
      if (rawUrl.startsWith("blob:")) {
        if (typeof fetch === "function") {
          try {
            const resp = await fetch(rawUrl);
            if (resp.ok) {
              const blob = await resp.blob();
              return await blobToDataUrl(blob);
            }
          } catch {
            // fetch blob failed
          }
        }
      }
      let urlToFetch = rawUrl;
      if (!rawUrl.startsWith("http://") && !rawUrl.startsWith("https://")) {
        // Resolve private Supabase Storage path to fresh signed URL
        try {
          const signed = await getSignedFixtureImageUrl(rawUrl);
          if (signed) {
            urlToFetch = signed;
          }
        } catch {
          // Fallback
        }
      }
      if (typeof fetch === "function" && (urlToFetch.startsWith("http://") || urlToFetch.startsWith("https://"))) {
        try {
          const resp = await fetch(urlToFetch);
          if (resp.ok) {
            const blob = await resp.blob();
            // Cache locally in IndexedDB for subsequent offline and instant reads
            if (variant.variantId) {
              void getFixtureImage(variant.variantId).then((existing) => {
                if (!existing) {
                  void import("@/lib/fixtures/fixture-images").then(({ saveFixtureImage }) => {
                    void saveFixtureImage(variant.variantId, blob, blob.type, variant.model);
                  });
                }
              });
            }
            return await blobToDataUrl(blob);
          }
        } catch {
          // Fetch failed (e.g. offline or CORS)
        }
      }
      if (urlToFetch.startsWith("http://") || urlToFetch.startsWith("https://")) {
        return urlToFetch;
      }
    }

    return null;
  })();

  if (cache) {
    cache.set(typeId, promise);
  }

  return promise;
}

/**
 * Resolves the persistent base64 Data URL for a FixtureLibraryEntry.
 * Checks local IndexedDB first, then resolves remote URLs / Supabase Storage paths.
 */
export async function resolveLibraryEntryImageDataUrl(
  entry: Pick<FixtureLibraryEntry, "id" | "model" | "imageUrl">,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
): Promise<string | null> {
  const variantGroup: VariantQuantityGroup = {
    variantId: entry.id,
    model: entry.model,
    imageUrl: entry.imageUrl,
    wattage: 0,
    wattageLabel: "",
    color: "#000000",
    symbol: "downlight",
    finish: "",
    cct: "",
    quantity: 0,
    automationQuantity: 0,
    totalWattage: 0,
  };
  return resolveVariantImageDataUrl(variantGroup, libraryMap);
}

/**
 * Resolves an optimized, export-ready thumbnail with pre-computed dimensions and alias.
 * Ensures the image is fetched/decoded once and appropriately downscaled for table cells.
 */
export async function resolveVariantThumbnail(
  variant: VariantQuantityGroup,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
  thumbnailCache?: Map<string, Promise<ResolvedFixtureThumbnail | null>>,
  quality: ExportQuality = "balanced",
): Promise<ResolvedFixtureThumbnail | null> {
  const typeId = variant.variantId || variant.model;
  if (!typeId) return null;

  const cacheKey = `${typeId}__q${quality}`;
  if (thumbnailCache && thumbnailCache.has(cacheKey)) {
    return thumbnailCache.get(cacheKey)!;
  }

  const promise = (async (): Promise<ResolvedFixtureThumbnail | null> => {
    const rawUrl = await resolveVariantImageDataUrl(variant, libraryMap);
    if (!rawUrl) return null;

    const thumb = await createThumbnailDataUrl(rawUrl, undefined, quality);
    const safeAlias = `fx_thumb_${typeId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

    return {
      ...thumb,
      alias: safeAlias,
    };
  })();

  if (thumbnailCache) {
    thumbnailCache.set(cacheKey, promise);
  }

  return promise;
}
