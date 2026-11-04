/**
 * Local persistence for fixture product images.
 *
 * Product images are binary files, so they are stored as blobs in IndexedDB
 * rather than Base64 strings in localStorage. The library record itself only
 * keeps an optional remote/legacy `imageUrl`; locally uploaded images are
 * resolved by the fixture id.
 *
 * A small in-memory fallback keeps the module usable in tests and in
 * environments without IndexedDB (for example SSR during unit tests).
 */

const DB_NAME = "lumen-fixture-images-db";
const STORE_NAME = "images";
const DB_VERSION = 1;

/** A fixture product image must be small enough to keep the library snappy. */
export const MAX_FIXTURE_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB

export const ALLOWED_FIXTURE_IMAGE_MIMES = ["image/png", "image/webp"] as const;

export interface FixtureImageRecord {
  fixtureId: string;
  blob: Blob;
  mime: string;
  updatedAt: string;
  model?: string;
}

export type FixtureImageValidation =
  | { ok: true; mime: string }
  | { ok: false; error: string };

function extensionOf(name: string): string {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}

function mimeForExtension(extension: string): string | null {
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  return null;
}

/**
 * Validates a fixture product image before it is stored.
 *
 * Only PNG and WebP are accepted. The MIME type is preferred; when a browser
 * supplies an empty type we fall back to the file extension.
 */
export function validateFixtureImageFile(
  file: Pick<File, "type" | "size" | "name"> | null | undefined,
): FixtureImageValidation {
  if (!file) {
    return { ok: false, error: "Choose a PNG or WebP image." };
  }

  const declared = (file.type || "").toLowerCase();
  const extension = extensionOf(file.name || "");
  const mime = declared || mimeForExtension(extension) || "";

  if (!(ALLOWED_FIXTURE_IMAGE_MIMES as readonly string[]).includes(mime)) {
    return {
      ok: false,
      error: "Unsupported image format. Upload a PNG or WebP file.",
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: "The selected image file is empty." };
  }

  if (file.size > MAX_FIXTURE_IMAGE_BYTES) {
    return {
      ok: false,
      error: `Image is too large (${(file.size / (1024 * 1024)).toFixed(1)} MB). Maximum size is 2 MB.`,
    };
  }

  return { ok: true, mime };
}

/* ── IndexedDB plumbing ─────────────────────────────────────────────────── */

const memoryStore = new Map<string, FixtureImageRecord>();

function hasIndexedDB(): boolean {
  return typeof indexedDB !== "undefined";
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "fixtureId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Saves (or replaces) the product image for a fixture. */
export async function saveFixtureImage(
  fixtureId: string,
  blob: Blob,
  mime?: string,
  modelName?: string,
): Promise<void> {
  const record: FixtureImageRecord = {
    fixtureId,
    blob,
    mime: mime || blob.type || "image/png",
    updatedAt: new Date().toISOString(),
    ...(modelName ? { model: modelName.trim() } : {}),
  };

  if (!hasIndexedDB()) {
    memoryStore.set(fixtureId, record);
    return;
  }

  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Reads a fixture product image by id or model name, or null when none is stored. */
export async function getFixtureImage(idOrModel: string): Promise<Blob | null> {
  const query = idOrModel.trim();
  if (!query) return null;

  if (!hasIndexedDB()) {
    const direct = memoryStore.get(query);
    if (direct?.blob) return direct.blob;
    for (const record of memoryStore.values()) {
      if (record.model && record.model.toLowerCase() === query.toLowerCase()) {
        return record.blob;
      }
    }
    return null;
  }

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(query);
    request.onsuccess = () => {
      const result = request.result as FixtureImageRecord | undefined;
      if (result?.blob) {
        resolve(result.blob);
        return;
      }
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const records = (allReq.result as FixtureImageRecord[]) || [];
        const match = records.find(
          (r) => r.model && r.model.toLowerCase() === query.toLowerCase(),
        );
        resolve(match?.blob ?? null);
      };
      allReq.onerror = () => resolve(null);
    };
    request.onerror = () => reject(request.error);
  });
}

/** Removes the stored product image for a fixture. */
export async function deleteFixtureImage(fixtureId: string): Promise<void> {
  if (!hasIndexedDB()) {
    memoryStore.delete(fixtureId);
    return;
  }

  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(fixtureId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** Lists every stored fixture image (used by the library/editor UI caches). */
export async function listFixtureImages(): Promise<FixtureImageRecord[]> {
  if (!hasIndexedDB()) {
    return Array.from(memoryStore.values());
  }

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () =>
      resolve((request.result as FixtureImageRecord[]) || []);
    request.onerror = () => reject(request.error);
  });
}

export interface FixtureImagePackageItem {
  fixtureId: string;
  model?: string;
  mime: string;
  size: number;
  dataUrl: string;
}

export interface FixtureImagesPackage {
  version: "1.0";
  exportedAt: string;
  count: number;
  items: FixtureImagePackageItem[];
}

/** Helper to convert a Blob to base64 Data URL */
export function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error("Failed to convert image to data URL"));
        }
      };
      reader.onerror = () => reject(reader.error || new Error("FileReader error"));
      reader.readAsDataURL(blob);
    });
  }
  return Promise.resolve("");
}

/** Helper to convert base64 Data URL back into a binary Blob */
export function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(",");
  const mimeMatch = parts[0]?.match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : "image/webp";
  const bstr = atob(parts[1] || "");
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new Blob([u8arr], { type: mime });
}

/**
 * Exports all local fixture images from IndexedDB into a portable package.
 * Run on PC A to create the transfer recovery bundle.
 */
export async function exportFixtureImagesPackage(): Promise<FixtureImagesPackage> {
  const records = await listFixtureImages();
  const items: FixtureImagePackageItem[] = [];

  for (const record of records) {
    if (!record.blob) continue;
    try {
      const dataUrl = await blobToDataUrl(record.blob);
      if (dataUrl) {
        items.push({
          fixtureId: record.fixtureId,
          model: record.model,
          mime: record.mime || record.blob.type || "image/webp",
          size: record.blob.size,
          dataUrl,
        });
      }
    } catch (err) {
      console.warn(`Could not serialize image for ${record.fixtureId}:`, err);
    }
  }

  return {
    version: "1.0",
    exportedAt: new Date().toISOString(),
    count: items.length,
    items,
  };
}

/**
 * Generates and triggers browser download of the portable image backup package.
 */
export async function downloadFixtureImagesPackageFile(): Promise<number> {
  const pkg = await exportFixtureImagesPackage();
  const jsonStr = JSON.stringify(pkg, null, 2);
  const blob = new Blob([jsonStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `lumen-fixture-images-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return pkg.count;
}

/**
 * Restores product images from an exported package into local IndexedDB.
 * Works on PC B to restore images in Local Mode and prepare them for Supabase sync.
 */
export async function importFixtureImagesPackage(
  bundleOrJson: string | FixtureImagesPackage,
): Promise<{ importedCount: number; errors: string[] }> {
  let pkg: FixtureImagesPackage;
  if (typeof bundleOrJson === "string") {
    try {
      pkg = JSON.parse(bundleOrJson) as FixtureImagesPackage;
    } catch {
      return { importedCount: 0, errors: ["Invalid JSON format in backup file."] };
    }
  } else {
    pkg = bundleOrJson;
  }

  if (!pkg || !Array.isArray(pkg.items)) {
    return { importedCount: 0, errors: ["File does not contain valid fixture image records."] };
  }

  let importedCount = 0;
  const errors: string[] = [];

  for (const item of pkg.items) {
    if (!item.fixtureId || !item.dataUrl) continue;
    try {
      const blob = dataUrlToBlob(item.dataUrl);
      if (blob.size <= 0) continue;
      await saveFixtureImage(item.fixtureId, blob, item.mime || blob.type, item.model);
      importedCount++;
    } catch (err) {
      errors.push(
        `Failed to import image for ${item.model || item.fixtureId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return { importedCount, errors };
}

/** Test helper: clears the in-memory fallback. */
export function resetFixtureImageStoreForTesting(): void {
  memoryStore.clear();
}
