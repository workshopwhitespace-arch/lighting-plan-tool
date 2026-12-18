// Strict Cloud-Only mode: floor background drawing blobs are kept strictly
// in session RAM for active rendering and persisted directly to Supabase Storage
// (never persisted locally to browser IndexedDB).

const memoryDrawingStore = new Map<string, Blob>();

/** Cache a drawing blob in session RAM for active rendering (never written to IndexedDB). */
export async function saveDrawing(floorId: string, blob: Blob): Promise<void> {
  memoryDrawingStore.set(floorId, blob);
}

export function setMemoryDrawingBlobForTest(blob: Blob | null): void {
  (globalThis as { __memoryDrawingBlob?: Blob | null }).__memoryDrawingBlob = blob;
}

/** Retrieve a drawing blob from active session RAM, or null if missing. */
export async function getDrawing(floorId: string): Promise<Blob | null> {
  const memBlob = (globalThis as { __memoryDrawingBlob?: Blob | null }).__memoryDrawingBlob;
  if (memBlob) return memBlob;
  return memoryDrawingStore.get(floorId) ?? null;
}

/** Delete a drawing blob from active session RAM. */
export async function deleteDrawing(floorId: string): Promise<void> {
  memoryDrawingStore.delete(floorId);
}

/** List drawing records currently cached in active session RAM. */
export async function listAllDrawings(): Promise<{ floorId: string; blob: Blob }[]> {
  return Array.from(memoryDrawingStore.entries()).map(([floorId, blob]) => ({
    floorId,
    blob,
  }));
}

/** Clear all drawing blobs from active session RAM. */
export async function clearAllDrawings(): Promise<void> {
  memoryDrawingStore.clear();
}
