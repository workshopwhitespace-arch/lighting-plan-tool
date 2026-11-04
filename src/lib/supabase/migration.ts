import { loadProjects, loadDeletedProjectIds, type Project, type Floor } from "@/lib/projects";
import {
  CLEANUP_DELETED_MODELS,
  loadFixtureLibrary,
  DEFAULT_LIBRARY_FIXTURES,
  toLegacyDatabaseSymbol,
  type FixtureLibraryEntry,
  type SymbolType,
} from "@/lib/fixtures/library";
import { listAllDrawings, clearAllDrawings } from "@/lib/editor/idb";
import { getFixtureImage } from "@/lib/fixtures/fixture-images";
import { getBrowserSupabase, isCloudConfigured } from "./client";
import {
  DRAWINGS_BUCKET,
  sanitizeStorageName,
  MAX_DRAWING_BYTES,
  uploadFixtureImageToCloud,
  normalizeFixtureStoragePath,
} from "./storage";

export interface LocalDataInventory {
  projects: Project[];
  projectCount: number;
  floorCount: number;
  fixtureCount: number;
  customVariants: FixtureLibraryEntry[];
  customVariantCount: number;
  drawings: { floorId: string; blob: Blob }[];
  drawingCount: number;
  totalDrawingBytes: number;
  hasData: boolean;
}

export interface FailedItem {
  id: string;
  type: "project" | "floor" | "fixture" | "drawing" | "library";
  name: string;
  operation?: string;
  error: string;
  code?: string;
  details?: string;
  hint?: string;
}

// Concurrency lock to prevent simultaneous migrations for the same user
const activeMigrationLocks = new Set<string>();

export function acquireMigrationLock(userId: string): boolean {
  if (activeMigrationLocks.has(userId)) return false;
  activeMigrationLocks.add(userId);
  return true;
}

export function releaseMigrationLock(userId: string): void {
  activeMigrationLocks.delete(userId);
}

export function isMigrationRunningForUser(userId: string): boolean {
  return activeMigrationLocks.has(userId);
}

/**
 * Retries an asynchronous operation with controlled retries and exponential backoff.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  options: { retries?: number; initialDelayMs?: number; factor?: number } = {},
): Promise<T> {
  const retries = options.retries ?? 2;
  const initialDelay = options.initialDelayMs ?? 200;
  const factor = options.factor ?? 2;

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const delay = initialDelay * Math.pow(factor, attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

/**
 * Formats any Supabase / PostgREST / Storage / Network error into structured details,
 * completely preventing "[object Object]" and ensuring operation, message, code, details,
 * and hints are clearly exposed without leaking secrets or tokens.
 */
export function formatSupabaseError(
  operation: string,
  err: unknown,
): {
  error: string;
  operation: string;
  code?: string;
  details?: string;
  hint?: string;
} {
  let message = "Unknown error";
  let code: string | undefined;
  let details: string | undefined;
  let hint: string | undefined;

  if (err && typeof err === "object") {
    const record = err as Record<string, unknown>;
    if (typeof record.message === "string" && record.message.trim().length > 0) {
      message = record.message.trim();
    } else if (
      typeof record.error_description === "string" &&
      record.error_description.trim().length > 0
    ) {
      message = record.error_description.trim();
    } else if (err instanceof Error && err.message) {
      message = err.message;
    }

    if (typeof record.code === "string" && record.code.trim().length > 0) {
      code = record.code.trim();
    } else if (typeof record.code === "number") {
      code = String(record.code);
    } else if (
      typeof record.statusCode === "string" ||
      typeof record.statusCode === "number"
    ) {
      code = String(record.statusCode);
    } else if (typeof record.status === "number") {
      code = String(record.status);
    }

    if (typeof record.details === "string" && record.details.trim().length > 0) {
      details = record.details.trim();
    }

    if (typeof record.hint === "string" && record.hint.trim().length > 0) {
      hint = record.hint.trim();
    }
  } else if (typeof err === "string" && err.trim().length > 0) {
    message = err.trim();
  } else if (err !== null && err !== undefined) {
    message = String(err);
  }

  // Construct a clear, descriptive summary string
  const summaryParts: string[] = [`${operation} failed: ${message}`];
  if (code) summaryParts.push(`(Code: ${code})`);
  if (details && details !== "null") summaryParts.push(`- Details: ${details}`);
  if (hint && hint !== "null") summaryParts.push(`- Hint: ${hint}`);

  const formatted = summaryParts.join(" ");

  // Preserve the original error object in developer logs for debugging (never logs secrets)
  console.error(`[Migration Error] ${operation}:`, {
    message,
    code,
    details,
    hint,
    raw: err,
  });

  return {
    error: formatted,
    operation,
    code,
    details: details && details !== "null" ? details : undefined,
    hint: hint && hint !== "null" ? hint : undefined,
  };
}

export type MigrationStage =
  | "idle"
  | "checking"
  | "pending"
  | "migrating-projects"
  | "migrating-floors"
  | "migrating-fixtures"
  | "uploading-drawings"
  | "migrating-library"
  | "verifying"
  | "completed"
  | "completed-with-failures"
  // Legacy aliases for backward compatibility
  | "preparing"
  | "fixtures"
  | "projects"
  | "floors"
  | "instances"
  | "drawings"
  | "error";

export interface MigrationProgress {
  stage: MigrationStage;
  current: number;
  total: number;
  currentName: string;
  percent: number;
}

export interface MigrationResult {
  success: boolean;
  migratedCounts: {
    projects: number;
    floors: number;
    fixtures: number;
    drawings: number;
    library: number;
  };
  skippedExistingCounts: {
    projects: number;
    drawings: number;
    library: number;
  };
  failedItems: FailedItem[];
  verified: boolean;
}

/**
 * Inspects all local browser data (LocalStorage projects, custom fixture library, and IndexedDB drawing blobs).
 */
export async function inspectLocalData(): Promise<LocalDataInventory> {
  const deletedProjectIds = loadDeletedProjectIds();
  const rawProjects = loadProjects();
  const projects = rawProjects.filter((p) => !deletedProjectIds.has(p.id));
  const allLibrary = loadFixtureLibrary();

  const defaultIds = new Set(DEFAULT_LIBRARY_FIXTURES.map((f) => f.id));
  const customVariants = allLibrary.filter(
    (item) =>
      !defaultIds.has(item.id) &&
      !CLEANUP_DELETED_MODELS.has(item.model.trim().toLowerCase()),
  );

  let floorCount = 0;
  let fixtureCount = 0;
  for (const p of projects) {
    const floors = p.floors ?? [];
    floorCount += floors.length;
    for (const f of floors) {
      fixtureCount += (f.fixtures ?? []).length;
    }
  }

  let drawings: { floorId: string; blob: Blob }[] = [];
  if (typeof indexedDB !== "undefined") {
    try {
      drawings = await listAllDrawings();
    } catch (err) {
      console.warn("Could not list local drawings from IndexedDB:", err);
    }
  }

  const totalDrawingBytes = drawings.reduce((sum, d) => sum + (d.blob?.size || 0), 0);
  const hasData =
    projects.length > 0 || customVariants.length > 0 || drawings.length > 0;

  return {
    projects,
    projectCount: projects.length,
    floorCount,
    fixtureCount,
    customVariants,
    customVariantCount: customVariants.length,
    drawings,
    drawingCount: drawings.length,
    totalDrawingBytes,
    hasData,
  };
}

export interface MigrationNeedCheck {
  needed: boolean;
  reason: string;
  inventory: LocalDataInventory;
  pendingCounts: {
    projects: number;
    floors: number;
    fixtures: number;
    drawings: number;
    library: number;
  };
}

/**
 * Checks whether the current user has local data that needs to be migrated to Supabase Cloud.
 */
export async function checkMigrationNeeded(
  user: { id: string },
): Promise<MigrationNeedCheck> {
  const inventory = await inspectLocalData();
  if (!inventory.hasData) {
    return {
      needed: false,
      reason: "No local workspace data found.",
      inventory,
      pendingCounts: { projects: 0, floors: 0, fixtures: 0, drawings: 0, library: 0 },
    };
  }

  if (!isCloudConfigured()) {
    return {
      needed: false,
      reason: "Supabase Cloud is not configured.",
      inventory,
      pendingCounts: { projects: 0, floors: 0, fixtures: 0, drawings: 0, library: 0 },
    };
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return {
      needed: false,
      reason: "Supabase client is unavailable.",
      inventory,
      pendingCounts: { projects: 0, floors: 0, fixtures: 0, drawings: 0, library: 0 },
    };
  }

  try {
    const [existingProjectsRes, existingDrawingsRes, existingFixturesRes] = await Promise.all([
      supabase.from("projects").select("id").eq("user_id", user.id),
      supabase.from("drawings").select("floor_id"),
      supabase.from("fixtures").select("id").eq("user_id", user.id),
    ]);

    const existingProjectIds = new Set((existingProjectsRes.data || []).map((p: { id: string }) => p.id));
    const existingDrawingFloorIds = new Set((existingDrawingsRes.data || []).map((d: { floor_id: string }) => d.floor_id));
    const existingFixtureIds = new Set((existingFixturesRes.data || []).map((f: { id: string }) => f.id));

    const pendingProjects = inventory.projects.filter((p) => !existingProjectIds.has(p.id));
    const pendingDrawings = inventory.drawings.filter((d) => !existingDrawingFloorIds.has(d.floorId));
    const pendingLibrary = inventory.customVariants.filter((f) => !existingFixtureIds.has(f.id));

    let pendingFloors = 0;
    let pendingFixtures = 0;
    for (const p of pendingProjects) {
      pendingFloors += (p.floors ?? []).length;
      for (const f of p.floors ?? []) {
        pendingFixtures += (f.fixtures ?? []).length;
      }
    }

    const totalPending =
      pendingProjects.length +
      pendingFloors +
      pendingFixtures +
      pendingDrawings.length +
      pendingLibrary.length;

    const needed = totalPending > 0;
    return {
      needed,
      reason: needed
        ? `Found ${totalPending} unmigrated item(s) in local workspace.`
        : "All local workspace data is already synchronized with Supabase Cloud.",
      inventory,
      pendingCounts: {
        projects: pendingProjects.length,
        floors: pendingFloors,
        fixtures: pendingFixtures,
        drawings: pendingDrawings.length,
        library: pendingLibrary.length,
      },
    };
  } catch (err) {
    console.warn("Could not check cloud migration status:", err);
    return {
      needed: false,
      reason: "Cloud query failed during migration check.",
      inventory,
      pendingCounts: { projects: 0, floors: 0, fixtures: 0, drawings: 0, library: 0 },
    };
  }
}

/**
 * Safe, idempotent migration of local data to Supabase.
 * - Protects existing cloud records from silent overwrites.
 * - Accurately reports partial failures and allows retries.
 * - Preserves all floor layouts and fixture coordinates.
 * - Never clears local data until explicit user confirmation.
 */
export async function migrateLocalDataToSupabase(
  onProgress?: (progress: MigrationProgress) => void,
  retryItemIds?: string[],
): Promise<MigrationResult> {
  if (!isCloudConfigured()) {
    throw new Error("Supabase Cloud is not configured. Missing environment variables.");
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    throw new Error("Supabase client is not available.");
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    throw new Error("You must be authenticated to migrate local data to the cloud.");
  }

  if (!acquireMigrationLock(user.id)) {
    throw new Error(`Migration is already in progress for user ${user.id}.`);
  }

  try {
    const inventory = await inspectLocalData();
    const retrySet = retryItemIds ? new Set(retryItemIds) : null;

    const failedItems: FailedItem[] = [];
    const migratedCounts = {
      projects: 0,
      floors: 0,
      fixtures: 0,
      drawings: 0,
      library: 0,
    };
    const skippedExistingCounts = {
      projects: 0,
      drawings: 0,
      library: 0,
    };

    // 0. Pre-flight check: query existing cloud records to prevent silent overwrites
    const [existingProjectsRes, existingDrawingsRes, existingFixturesRes] = await Promise.all([
      supabase.from("projects").select("id").eq("user_id", user.id),
      supabase.from("drawings").select("floor_id"),
      supabase.from("fixtures").select("id").eq("user_id", user.id),
    ]);

    const existingProjectIds = new Set((existingProjectsRes.data || []).map((p) => p.id));
    const existingDrawingFloorIds = new Set((existingDrawingsRes.data || []).map((d) => d.floor_id));
    const existingFixtureIds = new Set((existingFixturesRes.data || []).map((f) => f.id));

    const totalSteps =
      inventory.customVariantCount +
      inventory.projectCount +
      inventory.floorCount +
      inventory.fixtureCount +
      inventory.drawingCount +
      1; // 1 for verification step

    let currentStep = 0;
    const updateProgress = (
      stage: MigrationProgress["stage"],
      name: string,
    ) => {
      currentStep++;
      onProgress?.({
        stage,
        current: currentStep,
        total: totalSteps,
        currentName: name,
        percent: Math.min(100, Math.round((currentStep / Math.max(1, totalSteps)) * 100)),
      });
    };

    // ── 1. Migrate custom fixture library ──────────────────────────────────────
    for (const item of inventory.customVariants) {
      if (retrySet && !retrySet.has(item.id)) {
        continue;
      }

      // Protect existing cloud fixtures unless explicitly retrying
      if (!retrySet && existingFixtureIds.has(item.id)) {
        // Even if existing in cloud, check if local device has an image blob
        // that hasn't been uploaded to Supabase Storage yet!
        try {
          const localImageBlob =
            (await getFixtureImage(item.id)) ||
            (item.model ? await getFixtureImage(item.model) : null);
          if (localImageBlob) {
            const { data: cloudRow } = await supabase
              .from("fixtures")
              .select("image_url")
              .eq("id", item.id)
              .maybeSingle();

            if (!cloudRow?.image_url) {
              const uploadRes = await withRetry(() =>
                uploadFixtureImageToCloud(item.id, localImageBlob),
              );
              if (uploadRes?.storagePath) {
                await supabase
                  .from("fixtures")
                  .update({ image_url: uploadRes.storagePath })
                  .eq("id", item.id);
                updateProgress(
                  "migrating-library",
                  `Uploaded image for existing fixture: ${item.model}`,
                );
              }
            }
          }
        } catch {
          // Ignore background upload error for existing fixture
        }

        skippedExistingCounts.library++;
        updateProgress("migrating-library", `Skipped existing fixture: ${item.model}`);
        continue;
      }

      updateProgress("migrating-library", `Fixture: ${item.model}`);
      try {
        let cloudImageUrl: string | null =
          normalizeFixtureStoragePath(item.imageUrl) ||
          (item.imageUrl && !item.imageUrl.startsWith("blob:") ? item.imageUrl : null);
        try {
          const localImageBlob =
            (await getFixtureImage(item.id)) ||
            (item.model ? await getFixtureImage(item.model) : null);
          if (localImageBlob) {
            const uploadRes = await withRetry(() =>
              uploadFixtureImageToCloud(item.id, localImageBlob),
            );
            if (uploadRes?.storagePath) {
              cloudImageUrl = uploadRes.storagePath;
            }
          }
        } catch (imgErr) {
          console.warn(`Could not upload image for fixture ${item.model}:`, imgErr);
        }

        const cctPayload = JSON.stringify({
          wattages: item.wattages,
          series: item.series,
          symbol: item.symbol,
        });

        await withRetry(async () => {
          let { error } = await supabase.from("fixtures").upsert(
            {
              id: item.id,
              user_id: user.id,
              family: item.series || item.family,
              model: item.model,
              description: item.description || "",
              wattage: item.wattages[0] ?? 0,
              finish: "",
              cct: cctPayload,
              color: "#F59E0B",
              symbol: item.symbol,
              image_url: cloudImageUrl,
              automation_eligible: false,
              is_archived: Boolean(item.isArchived),
              created_at: item.createdAt || new Date().toISOString(),
              updated_at: item.updatedAt || new Date().toISOString(),
            },
            { onConflict: "id" },
          );

          // If rejected by database symbol check constraint, retry with legacy database symbol
          if (
            error &&
            (error.code === "23514" ||
              error.message?.includes("symbol_check") ||
              error.message?.includes("check constraint"))
          ) {
            console.warn(
              `[Migration] Fixture ${item.model} symbol "${item.symbol}" rejected by database check constraint. Retrying with legacy fallback symbol...`,
            );
            const legacySymbol = toLegacyDatabaseSymbol(item.symbol);
            const retryRes = await supabase.from("fixtures").upsert(
              {
                id: item.id,
                user_id: user.id,
                family: item.series || item.family,
                model: item.model,
                description: item.description || "",
                wattage: item.wattages[0] ?? 0,
                finish: "",
                cct: cctPayload,
                color: "#F59E0B",
                symbol: legacySymbol as SymbolType,
                image_url: cloudImageUrl,
                automation_eligible: false,
                is_archived: Boolean(item.isArchived),
                created_at: item.createdAt || new Date().toISOString(),
                updated_at: item.updatedAt || new Date().toISOString(),
              },
              { onConflict: "id" },
            );
            error = retryRes.error;
          }

          if (error) throw error;
        });

        migratedCounts.library++;
      } catch (err) {
        const formatted = formatSupabaseError("upsert public.fixtures", err);
        failedItems.push({
          id: item.id,
          type: "library",
          name: item.model,
          ...formatted,
        });
      }
    }

    // ── 2. Migrate projects, floors, and fixture instances ─────────────────────
    for (const project of inventory.projects) {
      if (retrySet && !retrySet.has(project.id)) {
        continue;
      }

      const isProjectInCloud = existingProjectIds.has(project.id);
      if (isProjectInCloud && !retrySet) {
        skippedExistingCounts.projects++;
        updateProgress("migrating-projects", `Preserving cloud project: ${project.name}`);
      } else {
        updateProgress("migrating-projects", `Project: ${project.name}`);
        try {
          await withRetry(async () => {
            const { error: projErr } = await supabase.from("projects").upsert(
              {
                id: project.id,
                user_id: user.id,
                name: project.name,
                client: project.client || "",
                notes: project.notes || "",
                created_at: project.createdAt || new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
              { onConflict: "id" },
            );
            if (projErr) throw projErr;
          });
          migratedCounts.projects++;
        } catch (err) {
          const formatted = formatSupabaseError("upsert public.projects", err);
          failedItems.push({
            id: project.id,
            type: "project",
            name: project.name,
            ...formatted,
          });
        }
      }

      // Migrate child floors and fixture instances
      const floors = project.floors ?? [];
      for (let fIdx = 0; fIdx < floors.length; fIdx++) {
        const floor = floors[fIdx];
        updateProgress("migrating-floors", `Floor: ${floor.name}`);
        try {
          await withRetry(async () => {
            const { error: floorErr } = await supabase.from("floors").upsert(
              {
                id: floor.id,
                project_id: project.id,
                name: floor.name,
                sort_order: fIdx,
                created_at: new Date().toISOString(),
                updated_at: new Date().toISOString(),
              },
              { onConflict: "id" },
            );
            if (floorErr) throw floorErr;
          });
          migratedCounts.floors++;

          // Fixture instances for this floor
          const fixtures = floor.fixtures ?? [];
          for (const fix of fixtures) {
            updateProgress("migrating-fixtures", `Fixture ${fix.model} (${fix.id.slice(0, 8)})`);
            try {
              await withRetry(async () => {
                let { error: fixErr } = await supabase.from("fixture_instances").upsert(
                  {
                    id: fix.id,
                    floor_id: floor.id,
                    type_id: fix.typeId,
                    model: fix.model,
                    wattage: fix.wattage || 0,
                    finish: fix.finish || "",
                    cct: fix.cct || "",
                    color: fix.color || "#F59E0B",
                    symbol: fix.symbol,
                    x: fix.x || 0,
                    y: fix.y || 0,
                    is_automated: Boolean(fix.isAutomated),
                    created_at: new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  },
                  { onConflict: "id" },
                );

                if (
                  fixErr &&
                  (fixErr.code === "23514" ||
                    fixErr.message?.includes("symbol_check") ||
                    fixErr.message?.includes("check constraint"))
                ) {
                  const legacySymbol = toLegacyDatabaseSymbol(fix.symbol);
                  const fallbackRes = await supabase.from("fixture_instances").upsert(
                    {
                      id: fix.id,
                      floor_id: floor.id,
                      type_id: fix.typeId,
                      model: fix.model,
                      wattage: fix.wattage || 0,
                      finish: fix.finish || "",
                      cct: fix.cct || "",
                      color: fix.color || "#F59E0B",
                      symbol: legacySymbol as SymbolType,
                      x: fix.x || 0,
                      y: fix.y || 0,
                      is_automated: Boolean(fix.isAutomated),
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString(),
                    },
                    { onConflict: "id" },
                  );
                  fixErr = fallbackRes.error;
                }

                if (fixErr) throw fixErr;
              });
              migratedCounts.fixtures++;
            } catch (err) {
              const formatted = formatSupabaseError("upsert public.fixture_instances", err);
              failedItems.push({
                id: fix.id,
                type: "fixture",
                name: `${fix.model} on ${floor.name}`,
                ...formatted,
              });
            }
          }
        } catch (err) {
          const formatted = formatSupabaseError("upsert public.floors", err);
          failedItems.push({
            id: floor.id,
            type: "floor",
            name: `${floor.name} (${project.name})`,
            ...formatted,
          });
        }
      }
    }

    // ── 3. Migrate Drawings from IndexedDB to Supabase Storage ─────────────────
    const floorMap = new Map<string, { project: Project; floor: Floor }>();
    for (const p of inventory.projects) {
      for (const f of p.floors ?? []) {
        floorMap.set(f.id, { project: p, floor: f });
      }
    }

    for (const item of inventory.drawings) {
      if (retrySet && !retrySet.has(item.floorId)) {
        continue;
      }

      const match = floorMap.get(item.floorId);
      const drawingName = match?.floor?.background?.name || `drawing-${item.floorId.slice(0, 8)}.png`;

      // Validate missing or corrupt local drawing blob
      if (!item.blob || item.blob.size === 0) {
        failedItems.push({
          id: item.floorId,
          type: "drawing",
          name: drawingName,
          operation: "IndexedDB read blob",
          error: "Drawing file has 0 bytes or is corrupted in local IndexedDB.",
        });
        continue;
      }

      if (item.blob.size > MAX_DRAWING_BYTES) {
        failedItems.push({
          id: item.floorId,
          type: "drawing",
          name: drawingName,
          operation: "validate file size",
          error: `Drawing file size (${(item.blob.size / (1024 * 1024)).toFixed(1)} MB) exceeds 50 MB limit.`,
        });
        continue;
      }

      // Skip drawing if already uploaded in cloud unless retrying
      if (!retrySet && existingDrawingFloorIds.has(item.floorId)) {
        skippedExistingCounts.drawings++;
        updateProgress("uploading-drawings", `Preserving cloud drawing: ${drawingName}`);
        continue;
      }

      updateProgress("uploading-drawings", `Drawing: ${drawingName}`);

      try {
        const cleanName = sanitizeStorageName(drawingName);
        const storagePath = `${user.id}/${item.floorId}/${Date.now()}_${cleanName}`;

        await withRetry(async () => {
          const { error: uploadErr } = await supabase.storage
            .from(DRAWINGS_BUCKET)
            .upload(storagePath, item.blob, {
              upsert: true,
              contentType: item.blob.type || "application/octet-stream",
            });
          if (uploadErr) throw uploadErr;
        });

        // Upsert drawing metadata row in drawings table
        const meta = match?.floor?.background;
        await withRetry(async () => {
          const { error: dbErr } = await supabase.from("drawings").upsert(
            {
              id: item.floorId,
              floor_id: item.floorId,
              kind: meta?.kind || "image",
              name: drawingName,
              mime: item.blob.type || meta?.mime || "image/png",
              size_bytes: item.blob.size || meta?.sizeBytes || 0,
              width: meta?.width || 1200,
              height: meta?.height || 800,
              page_count: meta?.pageCount ?? null,
              page: meta?.page ?? null,
              storage_path: storagePath,
              imported_at: meta?.importedAt || new Date().toISOString(),
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
            { onConflict: "floor_id" },
          );
          if (dbErr) throw dbErr;
        });

        migratedCounts.drawings++;
      } catch (err) {
        const formatted = formatSupabaseError("upload drawing / upsert public.drawings", err);
        failedItems.push({
          id: item.floorId,
          type: "drawing",
          name: drawingName,
          ...formatted,
        });
      }
    }

    // ── 4. Verification pass ───────────────────────────────────────────────────
    updateProgress("verifying", "Verifying cloud records...");
    let verified = false;
    if (failedItems.length === 0) {
      try {
        let projectsOk = true;
        let fixturesOk = true;
        let drawingsOk = true;

        if (migratedCounts.projects > 0 || skippedExistingCounts.projects > 0) {
          const { count, error } = await supabase
            .from("projects")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id);
          if (error || (count !== null && count !== undefined && count < (migratedCounts.projects + skippedExistingCounts.projects))) {
            projectsOk = false;
          }
        }

        if (migratedCounts.library > 0 || skippedExistingCounts.library > 0) {
          const { count, error } = await supabase
            .from("fixtures")
            .select("id", { count: "exact", head: true })
            .eq("user_id", user.id);
          if (error || (count !== null && count !== undefined && count < (migratedCounts.library + skippedExistingCounts.library))) {
            fixturesOk = false;
          }
        }

        if (migratedCounts.drawings > 0 || skippedExistingCounts.drawings > 0) {
          const { count, error } = await supabase
            .from("drawings")
            .select("floor_id", { count: "exact", head: true });
          if (error || (count !== null && count !== undefined && count < (migratedCounts.drawings + skippedExistingCounts.drawings))) {
            drawingsOk = false;
          }
        }

        verified = projectsOk && fixturesOk && drawingsOk;
      } catch (err) {
        console.warn("Verification pass query failed:", err);
      }
    }

    const success = failedItems.length === 0 && verified;
    onProgress?.({
      stage: success ? "completed" : "completed-with-failures",
      current: totalSteps,
      total: totalSteps,
      currentName: success ? "Migration complete" : `${failedItems.length} items failed`,
      percent: 100,
    });

    return {
      success,
      migratedCounts,
      skippedExistingCounts,
      failedItems,
      verified,
    };
  } finally {
    releaseMigrationLock(user.id);
  }
}

/**
 * Safely removes local data after the user explicitly verifies and confirms migration.
 */
export async function clearLocalDataAfterMigration(): Promise<void> {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.removeItem("lumen.plan.projects.v1");
      window.localStorage.removeItem("lumen.plan.fixtures.v1");
    } catch (err) {
      console.warn("Could not remove local storage keys:", err);
    }
  }

  try {
    await clearAllDrawings();
  } catch (err) {
    console.warn("Could not clear IndexedDB drawings:", err);
  }
}
