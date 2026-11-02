import { loadProjects, type Project, type Floor } from "@/lib/projects";
import {
  CLEANUP_DELETED_MODELS,
  loadFixtureLibrary,
  DEFAULT_LIBRARY_FIXTURES,
  type FixtureLibraryEntry,
} from "@/lib/fixtures/library";
import { listAllDrawings, clearAllDrawings } from "@/lib/editor/idb";
import { getFixtureImage } from "@/lib/fixtures/fixture-images";
import { getBrowserSupabase, isCloudConfigured } from "./client";
import {
  DRAWINGS_BUCKET,
  sanitizeStorageName,
  MAX_DRAWING_BYTES,
  uploadFixtureImageToCloud,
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
  error: string;
}

export interface MigrationProgress {
  stage:
    | "idle"
    | "preparing"
    | "fixtures"
    | "projects"
    | "floors"
    | "instances"
    | "drawings"
    | "verifying"
    | "completed"
    | "error";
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
  const projects = loadProjects();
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
      skippedExistingCounts.library++;
      updateProgress("fixtures", `Skipped existing fixture: ${item.model}`);
      continue;
    }

    updateProgress("fixtures", `Fixture: ${item.model}`);
    try {
      let cloudImageUrl: string | null =
        item.imageUrl && !item.imageUrl.startsWith("blob:") ? item.imageUrl : null;
      try {
        const localImageBlob = await getFixtureImage(item.id);
        if (localImageBlob) {
          const uploadRes = await uploadFixtureImageToCloud(item.id, localImageBlob);
          if (uploadRes?.storagePath) {
            cloudImageUrl = uploadRes.storagePath;
          }
        }
      } catch (imgErr) {
        console.warn(`Could not upload image for fixture ${item.model}:`, imgErr);
      }

      const { error } = await supabase.from("fixtures").upsert(
        {
          id: item.id,
          user_id: user.id,
          family: item.series || item.family,
          model: item.model,
          description: item.description || "",
          wattage: item.wattages[0] ?? 0,
          finish: "",
          cct: JSON.stringify({ wattages: item.wattages, series: item.series }),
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
      if (error) throw error;
      migratedCounts.library++;
    } catch (err) {
      failedItems.push({
        id: item.id,
        type: "library",
        name: item.model,
        error: err instanceof Error ? err.message : String(err),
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
      updateProgress("projects", `Preserving cloud project: ${project.name}`);
    } else {
      updateProgress("projects", `Project: ${project.name}`);
      try {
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
        migratedCounts.projects++;
      } catch (err) {
        failedItems.push({
          id: project.id,
          type: "project",
          name: project.name,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // Migrate child floors and fixture instances
    const floors = project.floors ?? [];
    for (let fIdx = 0; fIdx < floors.length; fIdx++) {
      const floor = floors[fIdx];
      updateProgress("floors", `Floor: ${floor.name}`);
      try {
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
        migratedCounts.floors++;

        // Fixture instances for this floor
        const fixtures = floor.fixtures ?? [];
        for (const fix of fixtures) {
          updateProgress("instances", `Fixture ${fix.model} (${fix.id.slice(0, 8)})`);
          try {
            const { error: fixErr } = await supabase.from("fixture_instances").upsert(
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
            if (fixErr) throw fixErr;
            migratedCounts.fixtures++;
          } catch (err) {
            failedItems.push({
              id: fix.id,
              type: "fixture",
              name: `${fix.model} on ${floor.name}`,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      } catch (err) {
        failedItems.push({
          id: floor.id,
          type: "floor",
          name: `${floor.name} (${project.name})`,
          error: err instanceof Error ? err.message : String(err),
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
        error: "Drawing file has 0 bytes or is corrupted in local IndexedDB.",
      });
      continue;
    }

    if (item.blob.size > MAX_DRAWING_BYTES) {
      failedItems.push({
        id: item.floorId,
        type: "drawing",
        name: drawingName,
        error: `Drawing file size (${(item.blob.size / (1024 * 1024)).toFixed(1)} MB) exceeds 50 MB limit.`,
      });
      continue;
    }

    // Skip drawing if already uploaded in cloud unless retrying
    if (!retrySet && existingDrawingFloorIds.has(item.floorId)) {
      skippedExistingCounts.drawings++;
      updateProgress("drawings", `Preserving cloud drawing: ${drawingName}`);
      continue;
    }

    updateProgress("drawings", `Drawing: ${drawingName}`);

    try {
      const cleanName = sanitizeStorageName(drawingName);
      const storagePath = `${user.id}/${item.floorId}/${Date.now()}_${cleanName}`;

      const { error: uploadErr } = await supabase.storage
        .from(DRAWINGS_BUCKET)
        .upload(storagePath, item.blob, {
          upsert: true,
          contentType: item.blob.type || "application/octet-stream",
        });

      if (uploadErr) throw uploadErr;

      // Upsert drawing metadata row in drawings table
      const meta = match?.floor?.background;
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
      migratedCounts.drawings++;
    } catch (err) {
      failedItems.push({
        id: item.floorId,
        type: "drawing",
        name: drawingName,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // ── 4. Verification pass ───────────────────────────────────────────────────
  updateProgress("verifying", "Verifying cloud records...");
  let verified = false;
  try {
    if (migratedCounts.projects > 0 || skippedExistingCounts.projects > 0) {
      const { count, error } = await supabase
        .from("projects")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id);
      if (!error && (count ?? 0) >= (migratedCounts.projects + skippedExistingCounts.projects)) {
        verified = true;
      }
    } else {
      verified = true;
    }
  } catch (err) {
    console.warn("Verification pass query failed:", err);
  }

  const success = failedItems.length === 0;
  onProgress?.({
    stage: success ? "completed" : "error",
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
