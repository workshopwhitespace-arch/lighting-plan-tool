// IndexedDB helper for persisting floor background files (image or PDF) locally.
// This module provides simple async APIs to save, retrieve, and delete a Blob
// associated with a specific floor ID. The stored blob can later be turned into
// an object URL via URL.createObjectURL().

const DB_NAME = "lumen-drawings-db";
const STORE_NAME = "drawings";
const DB_VERSION = 1;

type DrawingRecord = {
  floorId: string;
  blob: Blob;
};

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      return reject(new Error("IndexedDB is not available in this environment"));
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "floorId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Save a drawing blob for a specific floor. Overwrites any existing entry. */
export async function saveDrawing(floorId: string, blob: Blob): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const record: DrawingRecord = { floorId, blob };
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export function setMemoryDrawingBlobForTest(blob: Blob | null): void {
  (globalThis as { __memoryDrawingBlob?: Blob | null }).__memoryDrawingBlob = blob;
}

/** Retrieve a previously saved drawing blob for a floor. Returns null if missing. */
export async function getDrawing(floorId: string): Promise<Blob | null> {
  const memBlob = (globalThis as { __memoryDrawingBlob?: Blob | null }).__memoryDrawingBlob;
  if (memBlob) return memBlob;
  if (typeof indexedDB === "undefined") return null;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.get(floorId);
    request.onsuccess = () => {
      const result = request.result as DrawingRecord | undefined;
      resolve(result?.blob ?? null);
    };
    request.onerror = () => reject(request.error);
  });
}

/** Delete a stored drawing for a floor. */
export async function deleteDrawing(floorId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.delete(floorId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/** List all stored drawing records across all floors (used during migration). */
export async function listAllDrawings(): Promise<{ floorId: string; blob: Blob }[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const request = store.getAll();
    request.onsuccess = () => resolve((request.result as DrawingRecord[]) || []);
    request.onerror = () => reject(request.error);
  });
}

/** Clear all stored drawings in IndexedDB (only after verified migration). */
export async function clearAllDrawings(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const request = store.clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
