import {
  loadProjects as loadLocalProjects,
  saveProjects as saveLocalProjects,
  type Project,
  type Floor,
  type FloorBackground,
} from "@/lib/projects";
import type { FixtureInstance } from "@/lib/editor/types";
import { findPaletteColorByHex, DEFAULT_PALETTE_COLOR } from "@/lib/editor/palette";
import { normalizeSymbolType, toLegacyDatabaseSymbol, VALID_SYMBOLS, type SymbolType } from "@/lib/fixtures/library";
import { getBrowserSupabase, isCloudConfigured } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/types";

type DbDrawing = Database["public"]["Tables"]["drawings"]["Row"];
type DbFixtureInstance = Database["public"]["Tables"]["fixture_instances"]["Row"];

/**
 * Maps Supabase database records to the frontend Project data structure.
 */
export async function fetchProjectsFromCloud(): Promise<Project[] | null> {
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
    return null;
  }

  // 1. Fetch user projects
  const { data: dbProjects, error: projErr } = await supabase
    .from("projects")
    .select("*")
    .order("created_at", { ascending: false });

  if (projErr || !dbProjects) {
    console.warn("Failed to fetch cloud projects:", projErr);
    return null;
  }

  if (dbProjects.length === 0) {
    return [];
  }

  const projectIds = dbProjects.map((p) => p.id);

  // 2. Fetch floors for these projects
  const { data: dbFloors } = await supabase
    .from("floors")
    .select("*")
    .in("project_id", projectIds)
    .order("sort_order", { ascending: true });

  const floorIds = (dbFloors || []).map((f) => f.id);

  // 3. Fetch drawings and fixture instances
  let dbDrawings: DbDrawing[] = [];
  let dbFixtures: DbFixtureInstance[] = [];

  if (floorIds.length > 0) {
    const [drawingsRes, fixturesRes] = await Promise.all([
      supabase.from("drawings").select("*").in("floor_id", floorIds),
      supabase
        .from("fixture_instances")
        .select("*")
        .in("floor_id", floorIds)
        .order("created_at", { ascending: true }),
    ]);
    dbDrawings = drawingsRes.data || [];
    dbFixtures = fixturesRes.data || [];
  }

  // Group drawings by floor_id
  const drawingsByFloor = new Map<string, FloorBackground>();
  for (const d of dbDrawings) {
    const bg: FloorBackground = {
      kind: d.kind,
      name: d.name,
      mime: d.mime,
      sizeBytes: Number(d.size_bytes),
      width: Number(d.width),
      height: Number(d.height),
      storagePath: d.storage_path,
      importedAt: d.imported_at,
    };
    if (d.page_count) bg.pageCount = d.page_count;
    if (d.page) bg.page = d.page;
    drawingsByFloor.set(d.floor_id, bg);
  }

  // Group fixtures by floor_id
  const fixturesByFloor = new Map<string, FixtureInstance[]>();
  for (const f of dbFixtures) {
    const list = fixturesByFloor.get(f.floor_id) || [];
    const color = f.color || DEFAULT_PALETTE_COLOR.hex;
    const match = findPaletteColorByHex(color);
    let canonicalSymbol = normalizeSymbolType(f.symbol);
    if (typeof f.cct === "string" && f.cct.startsWith("{")) {
      try {
        const parsed = JSON.parse(f.cct);
        if (parsed.symbol && VALID_SYMBOLS.has(parsed.symbol)) {
          canonicalSymbol = normalizeSymbolType(parsed.symbol);
        }
      } catch {
        // Ignore JSON parse error
      }
    }
    list.push({
      id: f.id,
      typeId: f.type_id,
      model: f.model,
      wattage: Number(f.wattage),
      finish: f.finish,
      cct: f.cct,
      color,
      symbol: canonicalSymbol,
      x: Number(f.x),
      y: Number(f.y),
      isAutomated: f.is_automated,
      colorMode: "auto",
      paletteIndex: match ? match.index : undefined,
      creationIndex: list.length + 1,
    });
    fixturesByFloor.set(f.floor_id, list);
  }

  // Group floors by project_id
  const floorsByProject = new Map<string, Floor[]>();
  for (const f of dbFloors || []) {
    const list = floorsByProject.get(f.project_id) || [];
    const floor: Floor = {
      id: f.id,
      name: f.name,
      fixtures: fixturesByFloor.get(f.id) || [],
    };
    const bg = drawingsByFloor.get(f.id);
    if (bg) {
      floor.background = bg;
    }
    list.push(floor);
    floorsByProject.set(f.project_id, list);
  }

  // Assemble full projects
  const projects: Project[] = dbProjects.map((p) => ({
    id: p.id,
    name: p.name,
    client: p.client || "",
    notes: p.notes || "",
    createdAt: p.created_at,
    updatedAt: p.updated_at || p.created_at,
    floors: floorsByProject.get(p.id) || [],
  }));

  return projects;
}

/**
 * Persists a project and its nested floors and fixture instances to Supabase.
 */
export async function syncProjectToCloud(project: Project): Promise<boolean> {
  if (!isCloudConfigured()) {
    return false;
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return false;
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return false;
  }

  try {
    const updatedAt = project.updatedAt || new Date().toISOString();

    // 1. Upsert project
    const { error: projErr } = await supabase.from("projects").upsert(
      {
        id: project.id,
        user_id: user.id,
        name: project.name,
        client: project.client || "",
        notes: project.notes || "",
        created_at: project.createdAt,
        updated_at: updatedAt,
      },
      { onConflict: "id" },
    );

    if (projErr) throw projErr;

    // 2. Sync floors
    const floors = project.floors ?? [];
    const currentFloorIds = new Set(floors.map((f) => f.id));

    // Delete any floors from Supabase that are no longer in project.floors
    const { data: dbExistingFloors } = await supabase
      .from("floors")
      .select("id")
      .eq("project_id", project.id);

    if (dbExistingFloors && dbExistingFloors.length > 0) {
      const removedFloorIds = dbExistingFloors
        .map((f) => f.id)
        .filter((id) => !currentFloorIds.has(id));

      if (removedFloorIds.length > 0) {
        await supabase.from("fixture_instances").delete().in("floor_id", removedFloorIds);
        await supabase.from("drawings").delete().in("floor_id", removedFloorIds);
        await supabase.from("floors").delete().in("id", removedFloorIds);
      }
    }

    // 3. Upsert current floors and their fixtures/drawings
    for (let i = 0; i < floors.length; i++) {
      const floor = floors[i];
      const { error: floorErr } = await supabase.from("floors").upsert(
        {
          id: floor.id,
          project_id: project.id,
          name: floor.name,
          sort_order: i,
          updated_at: updatedAt,
        },
        { onConflict: "id" },
      );

      if (floorErr) throw floorErr;

      // Upsert drawing metadata if present
      if (floor.background && floor.background.storagePath) {
        await supabase.from("drawings").upsert(
          {
            id: floor.id,
            floor_id: floor.id,
            kind: floor.background.kind,
            name: floor.background.name,
            mime: floor.background.mime,
            size_bytes: floor.background.sizeBytes,
            width: floor.background.width,
            height: floor.background.height,
            page_count: floor.background.pageCount ?? null,
            page: floor.background.page ?? null,
            storage_path: floor.background.storagePath,
            imported_at: floor.background.importedAt,
            updated_at: updatedAt,
          },
          { onConflict: "floor_id" },
        );
      } else {
        // If drawing removed, delete drawing record from Supabase
        await supabase.from("drawings").delete().eq("floor_id", floor.id);
      }

      // Sync fixture instances
      const fixtures = floor.fixtures ?? [];
      const currentFixtureIds = new Set(fixtures.map((f) => f.id));
      const tombstonedIds = new Set(floor.deletedFixtureIds ?? []);

      // Fetch existing fixtures in Supabase for this floor to detect deletions
      const { data: dbExistingFixtures, error: fetchFixErr } = await supabase
        .from("fixture_instances")
        .select("id")
        .eq("floor_id", floor.id);

      if (fetchFixErr) {
        throw new Error(`Failed to query existing cloud fixtures for deletion: ${fetchFixErr.message}`);
      }

      const toDeleteIds = new Set<string>();
      if (dbExistingFixtures && dbExistingFixtures.length > 0) {
        for (const f of dbExistingFixtures) {
          if (!currentFixtureIds.has(f.id) || tombstonedIds.has(f.id)) {
            toDeleteIds.add(f.id);
          }
        }
      }
      for (const id of tombstonedIds) {
        toDeleteIds.add(id);
      }

      if (toDeleteIds.size > 0) {
        const { error: delErr } = await supabase
          .from("fixture_instances")
          .delete()
          .in("id", Array.from(toDeleteIds));
        if (delErr) {
          throw new Error(`Failed to delete removed fixture instances in cloud: ${delErr.message}`);
        }
      }

      // Upsert current fixtures (strictly filtering out any tombstoned IDs)
      const validFixtures = fixtures.filter((f) => !tombstonedIds.has(f.id));
      for (const fix of validFixtures) {
        let { error: upsertErr } = await supabase.from("fixture_instances").upsert(
          {
            id: fix.id,
            floor_id: floor.id,
            type_id: fix.typeId,
            model: fix.model,
            wattage: fix.wattage || 0,
            finish: fix.finish || "",
            cct: fix.cct || "",
            color: fix.color || DEFAULT_PALETTE_COLOR.hex,
            symbol: fix.symbol,
            x: fix.x || 0,
            y: fix.y || 0,
            is_automated: Boolean(fix.isAutomated),
            updated_at: updatedAt,
          },
          { onConflict: "id" },
        );

        if (
          upsertErr &&
          (upsertErr.code === "23514" ||
            upsertErr.message?.includes("symbol_check") ||
            upsertErr.message?.includes("check constraint"))
        ) {
          const legacySymbol = toLegacyDatabaseSymbol(fix.symbol);
          const retryRes = await supabase.from("fixture_instances").upsert(
            {
              id: fix.id,
              floor_id: floor.id,
              type_id: fix.typeId,
              model: fix.model,
              wattage: fix.wattage || 0,
              finish: fix.finish || "",
              cct: fix.cct || "",
              color: fix.color || DEFAULT_PALETTE_COLOR.hex,
              symbol: legacySymbol as SymbolType,
              x: fix.x || 0,
              y: fix.y || 0,
              is_automated: Boolean(fix.isAutomated),
              updated_at: updatedAt,
            },
            { onConflict: "id" },
          );
          upsertErr = retryRes.error;
        }

        if (upsertErr) {
          throw new Error(`Failed to upsert fixture instance in cloud: ${upsertErr.message}`);
        }
      }
    }

    return true;
  } catch (err) {
    console.warn("Failed to sync project to cloud:", err);
    return false;
  }
}

/**
 * Universal repository loader: Loads from cloud if authenticated,
 * falling back to local storage cache.
 */
export async function getProjects(): Promise<{
  projects: Project[];
  source: "cloud" | "local";
}> {
  if (isCloudConfigured()) {
    try {
      const cloudProjects = await fetchProjectsFromCloud();
      if (cloudProjects !== null) {
        const local = loadLocalProjects();
        const tombstoneMap = new Map<string, Set<string>>();
        for (const lp of local) {
          for (const lf of lp.floors ?? []) {
            if (lf.deletedFixtureIds && lf.deletedFixtureIds.length > 0) {
              tombstoneMap.set(lf.id, new Set(lf.deletedFixtureIds));
            }
          }
        }
        for (const cp of cloudProjects) {
          for (const cf of cp.floors ?? []) {
            const tombstones = tombstoneMap.get(cf.id);
            if (tombstones && tombstones.size > 0) {
              cf.fixtures = (cf.fixtures ?? []).filter((f) => !tombstones.has(f.id));
              cf.deletedFixtureIds = Array.from(
                new Set([...(cf.deletedFixtureIds ?? []), ...tombstones]),
              );
            }
          }
        }
        saveLocalProjects(cloudProjects);
        return { projects: cloudProjects, source: "cloud" };
      }
    } catch (err) {
      console.warn("Cloud load failed, falling back to local storage:", err);
    }
  }

  return { projects: loadLocalProjects(), source: "local" };
}

export interface CloudDeleteResult {
  success: boolean;
  error?: string;
}

/**
 * Checks whether an authenticated user session is active.
 */
export async function isUserAuthenticated(): Promise<boolean> {
  if (!isCloudConfigured()) return false;
  const supabase = getBrowserSupabase();
  if (!supabase) return false;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return Boolean(user);
  } catch {
    return false;
  }
}

/**
 * Permanently removes a project from Supabase.
 * Database foreign key cascade ensures all nested floors, drawings, and
 * fixture instances are also removed.
 */
export async function deleteProjectFromCloud(
  projectId: string,
): Promise<CloudDeleteResult> {
  if (!isCloudConfigured()) {
    return { success: false, error: "Cloud is not configured." };
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return { success: false, error: "Supabase client is not available." };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      error: authError?.message || "You must be signed in to delete cloud projects.",
    };
  }

  try {
    const { error } = await supabase
      .from("projects")
      .delete()
      .eq("id", projectId)
      .eq("user_id", user.id);

    if (error) {
      console.warn("Failed to delete project from cloud:", error);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected cloud error";
    console.warn("Unexpected error deleting project from cloud:", err);
    return { success: false, error: msg };
  }
}

/**
 * Permanently removes a floor from Supabase.
 * Cascades to nested drawings and fixture instances for that floor.
 */
export async function deleteFloorFromCloud(
  floorId: string,
): Promise<CloudDeleteResult> {
  if (!isCloudConfigured()) {
    return { success: false, error: "Cloud is not configured." };
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return { success: false, error: "Supabase client is not available." };
  }

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return {
      success: false,
      error: authError?.message || "You must be signed in to delete cloud floors.",
    };
  }

  try {
    const { error } = await supabase
      .from("floors")
      .delete()
      .eq("id", floorId);

    if (error) {
      console.warn("Failed to delete floor from cloud:", error);
      return { success: false, error: error.message };
    }
    return { success: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unexpected cloud error";
    console.warn("Unexpected error deleting floor from cloud:", err);
    return { success: false, error: msg };
  }
}
