import { getDrawing, saveDrawing, deleteDrawing } from "./idb";
import {
  downloadDrawingFromCloud,
  uploadDrawingToCloud,
  DRAWINGS_BUCKET,
  type UploadResult,
} from "@/lib/supabase/storage";
import { isCloudConfigured, getBrowserSupabase } from "@/lib/supabase/client";

export interface StoredDrawingData {
  blob: Blob;
  source: "indexeddb" | "cloud";
}

/**
 * Loads a floor drawing file, checking local IndexedDB cache first,
 * and falling back to Supabase Cloud Storage if not in local cache.
 * If `options.forceCloud` is true, fetches fresh bytes directly from cloud storage.
 */
export async function loadFloorDrawing(
  floorId: string,
  storagePath?: string | null,
  options?: { forceCloud?: boolean },
): Promise<StoredDrawingData | null> {
  const forceCloud = options?.forceCloud === true;

  // 1. If forceCloud is requested and storagePath is provided, fetch directly from cloud
  if (forceCloud && storagePath && isCloudConfigured()) {
    try {
      const cloudBlob = await downloadDrawingFromCloud(storagePath);
      if (cloudBlob && cloudBlob.size > 0) {
        // Cache locally in IndexedDB for subsequent renders
        try {
          await saveDrawing(floorId, cloudBlob);
        } catch {
          // Non-fatal if IndexedDB caching fails
        }
        return { blob: cloudBlob, source: "cloud" };
      }
    } catch (err) {
      console.warn("Cloud storage drawing fetch failed (forceCloud):", err);
    }
  }

  // 2. Try local IndexedDB first for fastest response
  try {
    const localBlob = await getDrawing(floorId);
    if (localBlob && localBlob.size > 0) {
      return { blob: localBlob, source: "indexeddb" };
    }
  } catch (err) {
    console.warn("IndexedDB drawing read warning:", err);
  }

  // 3. If not found locally, try downloading from Supabase Cloud Storage
  if (storagePath && isCloudConfigured()) {
    try {
      const cloudBlob = await downloadDrawingFromCloud(storagePath);
      if (cloudBlob && cloudBlob.size > 0) {
        // Cache locally in IndexedDB for subsequent renders
        try {
          await saveDrawing(floorId, cloudBlob);
        } catch {
          // Non-fatal if IndexedDB caching fails
        }
        return { blob: cloudBlob, source: "cloud" };
      }
    } catch (err) {
      console.warn("Cloud storage drawing fetch failed:", err);
    }
  }

  return null;
}

/**
 * Saves a floor plan drawing:
 * 1. Always saves to local IndexedDB for immediate responsiveness and offline operation.
 * 2. If Supabase Cloud is configured and user is signed in, uploads to private cloud storage.
 */
export async function persistFloorDrawing(
  floorId: string,
  file: File | Blob,
  filename: string,
): Promise<{ cloudResult: UploadResult | null }> {
  // 1. Always persist to IndexedDB
  await saveDrawing(floorId, file);

  // 2. Upload to Supabase if configured & user authenticated
  let cloudResult: UploadResult | null = null;
  if (isCloudConfigured()) {
    try {
      const supabase = getBrowserSupabase();
      if (supabase) {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          cloudResult = await uploadDrawingToCloud(floorId, file, filename);
        }
      }
    } catch (err) {
      console.warn("Could not sync drawing to cloud storage:", err);
      // Local copy is still preserved in IndexedDB
    }
  }

  return { cloudResult };
}

/**
 * Removes drawing from both local IndexedDB and cloud storage.
 */
export async function removeFloorDrawing(
  floorId: string,
  storagePath?: string | null,
): Promise<void> {
  await deleteDrawing(floorId);

  if (storagePath && isCloudConfigured()) {
    try {
      const supabase = getBrowserSupabase();
      if (supabase) {
        await supabase.storage.from(DRAWINGS_BUCKET).remove([storagePath]);
      }
    } catch (err) {
      console.warn("Failed to delete cloud drawing file:", err);
    }
  }
}
