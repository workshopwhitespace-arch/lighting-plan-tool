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
 * 1. Holds blob in active session RAM for immediate canvas rendering (never IndexedDB).
 * 2. Uploads directly to Supabase Cloud Storage when authenticated.
 */
export async function persistFloorDrawing(
  floorId: string,
  file: File | Blob,
  filename: string,
): Promise<{ cloudResult: UploadResult | null }> {
  // 1. Keep in session RAM for immediate active-tab rendering
  await saveDrawing(floorId, file);

  // 2. Upload directly to Supabase Storage if configured & user authenticated
  let cloudResult: UploadResult | null = null;
  if (isCloudConfigured()) {
    try {
      const supabase = getBrowserSupabase();
      if (supabase) {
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
        if (user) {
          cloudResult = await uploadDrawingToCloud(floorId, file, filename);
        }
      }
    } catch (err) {
      console.warn("Could not upload drawing to cloud storage:", err);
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
