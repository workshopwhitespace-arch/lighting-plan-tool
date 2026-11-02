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

/** Test helper: clears the in-memory fallback. */
export function resetFixtureImageStoreForTesting(): void {
  memoryStore.clear();
}
