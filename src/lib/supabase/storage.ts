import { getBrowserSupabase, isCloudConfigured } from "./client";

export const DRAWINGS_BUCKET =
  process.env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET_DRAWINGS || "drawings";
export const EXPORTS_BUCKET =
  process.env.NEXT_PUBLIC_SUPABASE_STORAGE_BUCKET_EXPORTS || "exports";

export const MAX_DRAWING_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_EXPORT_BYTES = 100 * 1024 * 1024; // 100 MB

export const ALLOWED_DRAWING_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/svg+xml",
  "application/pdf",
]);

export interface UploadResult {
  storagePath: string;
  bucket: string;
  sizeBytes: number;
}

/**
 * Normalizes a full signed URL, public URL, or raw storage path into a clean,
 * relative Supabase Storage path:
 * e.g. "b9a69b9d-4fa4-4f82-860a-e89997126365/fixtures/fix_mw0bdbth_c86z4t.webp"
 */
export function normalizeFixtureStoragePath(
  urlOrPath: string | null | undefined,
): string | null {
  if (!urlOrPath || typeof urlOrPath !== "string") {
    return null;
  }
  const clean = urlOrPath.trim();
  if (
    !clean ||
    clean.startsWith("data:") ||
    clean.startsWith("blob:") ||
    clean === "null" ||
    clean === "undefined"
  ) {
    return null;
  }

  // 1. Full Supabase Storage URL containing /drawings/...
  // (matches both signed and public URLs with or without query tokens)
  const drawingsMatch = clean.match(/\/drawings\/([^?#]+)/);
  if (drawingsMatch && drawingsMatch[1]) {
    return decodeURIComponent(drawingsMatch[1]);
  }

  // 2. Prefixed with bucket name e.g. "drawings/userId/fixtures/..."
  if (clean.startsWith(`${DRAWINGS_BUCKET}/`)) {
    const withoutBucket = clean
      .slice(`${DRAWINGS_BUCKET}/`.length)
      .split("?")[0]
      .split("#")[0];
    return decodeURIComponent(withoutBucket);
  }

  // 3. Other third-party external HTTP URLs (not Supabase storage)
  if (clean.startsWith("http://") || clean.startsWith("https://")) {
    return null;
  }

  // 4. Clean relative path e.g. "userId/fixtures/filename.png"
  const stripped = clean.split("?")[0].split("#")[0];
  return decodeURIComponent(stripped);
}

/** Sanitize path tokens to prevent directory traversal */
export function sanitizeStorageName(name: string): string {
  // Strip path traversal attempts and keep safe characters only
  const base = name.replace(/^.*[\\/]/, "");
  return base.replace(/[^a-zA-Z0-9._-]/g, "_");
}

/**
 * Uploads a floor plan drawing blob/file to the private Supabase storage bucket.
 * Files are path-scoped by user ID to satisfy storage RLS policies:
 * `{userId}/{floorId}/{timestamp}_{filename}`
 */
export async function uploadDrawingToCloud(
  floorId: string,
  file: Blob | File,
  filename: string,
): Promise<UploadResult | null> {
  if (!isCloudConfigured()) {
    return null;
  }

  // Pre-flight file size check
  if (file.size > MAX_DRAWING_BYTES) {
    throw new Error(
      `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the maximum allowed limit of 50 MB.`,
    );
  }

  // Pre-flight MIME validation if type is known
  if (file.type && !ALLOWED_DRAWING_MIMES.has(file.type)) {
    throw new Error(
      `Invalid drawing file type (${file.type}). Allowed formats: JPG, PNG, WebP, SVG, and PDF.`,
    );
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("You must be signed in to upload drawings to Supabase Cloud.");
  }

  const cleanFloorId = sanitizeStorageName(floorId);
  const cleanName = sanitizeStorageName(filename || "drawing.png");
  const timestamp = Date.now();
  const path = `${user.id}/${cleanFloorId}/${timestamp}_${cleanName}`;

  const { error } = await supabase.storage
    .from(DRAWINGS_BUCKET)
    .upload(path, file, {
      cacheControl: "3600",
      upsert: true,
      contentType: file.type || "application/octet-stream",
    });

  if (error) {
    throw new Error(`Cloud storage upload failed: ${error.message}`);
  }

  return {
    storagePath: path,
    bucket: DRAWINGS_BUCKET,
    sizeBytes: file.size,
  };
}

/**
 * Downloads a private drawing file from Supabase Cloud Storage.
 */
export async function downloadDrawingFromCloud(
  storagePath: string,
): Promise<Blob | null> {
  if (!isCloudConfigured() || !storagePath) {
    return null;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase.storage
    .from(DRAWINGS_BUCKET)
    .download(storagePath);

  if (error || !data) {
    throw new Error(`Failed to download drawing from cloud: ${error?.message || "File not found"}`);
  }

  return data;
}

/**
 * Generates a short-lived signed URL for a private drawing in Supabase Storage.
 */
export async function getSignedDrawingUrl(
  storagePath: string,
  expiresInSeconds = 3600,
): Promise<string | null> {
  if (!isCloudConfigured() || !storagePath) {
    return null;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase.storage
    .from(DRAWINGS_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

/**
 * Uploads a generated export file (PPTX or PDF) to the private exports bucket.
 */
export async function uploadExportToCloud(
  projectId: string,
  blob: Blob,
  filename: string,
): Promise<UploadResult | null> {
  if (!isCloudConfigured()) {
    return null;
  }

  if (blob.size > MAX_EXPORT_BYTES) {
    throw new Error(
      `Export file size (${(blob.size / (1024 * 1024)).toFixed(1)} MB) exceeds maximum limit of 100 MB.`,
    );
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return null;
  }

  const cleanProjId = sanitizeStorageName(projectId);
  const cleanName = sanitizeStorageName(filename);
  const path = `${user.id}/${cleanProjId}/${Date.now()}_${cleanName}`;

  const { error } = await supabase.storage
    .from(EXPORTS_BUCKET)
    .upload(path, blob, {
      cacheControl: "3600",
      upsert: true,
      contentType: blob.type || "application/octet-stream",
    });

  if (error) {
    throw new Error(`Export cloud upload failed: ${error.message}`);
  }

  return {
    storagePath: path,
    bucket: EXPORTS_BUCKET,
    sizeBytes: blob.size,
  };
}

/**
 * Uploads a fixture product image to the private Supabase storage bucket under:
 * `{userId}/fixtures/{cleanFixtureId}.png`
 */
export async function uploadFixtureImageToCloud(
  fixtureId: string,
  blob: Blob,
  filename?: string,
): Promise<UploadResult | null> {
  if (!isCloudConfigured()) {
    return null;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("You must be signed in to upload fixture images to Supabase Cloud.");
  }

  const cleanFixtureId = sanitizeStorageName(fixtureId);
  const ext = blob.type === "image/webp" ? "webp" : "png";
  const safeFilename = filename ? sanitizeStorageName(filename) : `${cleanFixtureId}.${ext}`;
  const path = `${user.id}/fixtures/${safeFilename}`;

  const { error } = await supabase.storage
    .from(DRAWINGS_BUCKET)
    .upload(path, blob, {
      cacheControl: "86400",
      upsert: true,
      contentType: blob.type || "image/png",
    });

  if (error) {
    throw new Error(`Cloud fixture image upload failed: ${error.message}`);
  }

  return {
    storagePath: path,
    bucket: DRAWINGS_BUCKET,
    sizeBytes: blob.size,
  };
}

/**
 * Resolves a signed URL for a private fixture image stored in Supabase Storage.
 * Accepts either a clean relative storage path, a legacy signed URL, or a bucket-prefixed path.
 */
export async function getSignedFixtureImageUrl(
  storagePathOrUrl: string,
  expiresInSeconds = 86400 * 7,
): Promise<string | null> {
  if (!isCloudConfigured() || !storagePathOrUrl) {
    return null;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return null;
  }

  const cleanPath = normalizeFixtureStoragePath(storagePathOrUrl) || storagePathOrUrl;
  const { data, error } = await supabase.storage
    .from(DRAWINGS_BUCKET)
    .createSignedUrl(cleanPath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }

  return data.signedUrl;
}

/**
 * Deletes a fixture image from the private Supabase storage bucket.
 */
export async function deleteFixtureImageFromCloud(
  storagePathOrUrl: string,
): Promise<boolean> {
  if (!isCloudConfigured() || !storagePathOrUrl) {
    return true;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return true;
  }

  const cleanPath = normalizeFixtureStoragePath(storagePathOrUrl) || storagePathOrUrl;
  const { error } = await supabase.storage
    .from(DRAWINGS_BUCKET)
    .remove([cleanPath]);

  if (error) {
    console.warn(`Could not delete fixture image from cloud (${cleanPath}):`, error);
    return false;
  }

  return true;
}
