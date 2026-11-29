import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, DrawingKind } from "./types";

export interface DrawingMetadataUpsertInput {
  id: string;
  floor_id: string;
  project_id?: string | null;
  kind: DrawingKind;
  name: string;
  mime: string;
  size_bytes: number;
  width: number;
  height: number;
  page_count: number | null;
  page: number | null;
  storage_path: string;
  imported_at: string;
  created_at?: string;
  updated_at: string;
}

export interface CloudDrawingSummary {
  id: string;
  floor_id: string;
  project_id?: string | null;
  storage_path?: string | null;
  imported_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

function isMissingProjectIdColumnError(error: {
  code?: string | null;
  message?: string | null;
  details?: string | null;
} | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code ?? "");
  const text = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  return (
    (code === "PGRST204" || code === "42703" || text.includes("schema cache") || text.includes("column")) &&
    text.includes("project_id")
  );
}

/**
 * Parses an ISO timestamp safely to epoch milliseconds, returning null if invalid.
 */
export function parseIsoTimestamp(value?: string | null): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Returns true when an existing cloud drawing record has valid storage backing
 * and is strictly newer than the candidate local drawing/project timestamp.
 */
export function isCloudDrawingNewer(
  cloudRow: Pick<CloudDrawingSummary, "storage_path" | "updated_at" | "imported_at"> | null | undefined,
  localIsoTimestamp?: string | null,
): boolean {
  if (!cloudRow || !cloudRow.storage_path) return false;
  const cloudMs = parseIsoTimestamp(cloudRow.updated_at) ?? parseIsoTimestamp(cloudRow.imported_at);
  const localMs = parseIsoTimestamp(localIsoTimestamp);
  if (cloudMs === null || localMs === null) return false;
  return cloudMs > localMs;
}

/**
 * Upserts a row into `public.drawings` keyed on `floor_id`.
 * Sends `project_id` when available and safely retries without `project_id` if
 * the database schema hasn't had the `project_id` migration applied yet.
 */
export async function upsertDrawingMetadata(
  supabase: SupabaseClient<Database>,
  payload: DrawingMetadataUpsertInput,
): Promise<{ error: { message: string; code?: string; details?: string; hint?: string } | null }> {
  const { error } = await supabase
    .from("drawings")
    .upsert(payload, { onConflict: "floor_id" });

  if (error && payload.project_id !== undefined && isMissingProjectIdColumnError(error)) {
    const legacyPayload = { ...payload };
    delete legacyPayload.project_id;
    const fallbackRes = await supabase
      .from("drawings")
      .upsert(legacyPayload, { onConflict: "floor_id" });
    return { error: fallbackRes.error ?? null };
  }

  return { error: error ?? null };
}
