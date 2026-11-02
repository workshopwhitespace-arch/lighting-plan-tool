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
 */
export async function getSignedFixtureImageUrl(
  storagePath: string,
  expiresInSeconds = 86400 * 7,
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
