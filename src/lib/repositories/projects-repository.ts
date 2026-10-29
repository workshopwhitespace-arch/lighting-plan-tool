import {
  loadProjects as loadLocalProjects,
  saveProjects as saveLocalProjects,
  type Project,
  type Floor,
  type FloorBackground,
} from "@/lib/projects";
import type { FixtureInstance } from "@/lib/editor/types";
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
      supabase.from("fixture_instances").select("*").in("floor_id", floorIds),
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
    list.push({
      id: f.id,
      typeId: f.type_id,
      model: f.model,
      wattage: Number(f.wattage),
      finish: f.finish,
      cct: f.cct,
      color: f.color,
      symbol: f.symbol,
      x: Number(f.x),
      y: Number(f.y),
      isAutomated: f.is_automated,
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
    // 1. Upsert project
    const { error: projErr } = await supabase.from("projects").upsert(
      {
        id: project.id,
        user_id: user.id,
        name: project.name,
        client: project.client || "",
        notes: project.notes || "",
        created_at: project.createdAt,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );

    if (projErr) throw projErr;

    // 2. Upsert floors and fixture instances
    const floors = project.floors ?? [];
    for (let i = 0; i < floors.length; i++) {
      const floor = floors[i];
      const { error: floorErr } = await supabase.from("floors").upsert(
        {
          id: floor.id,
          project_id: project.id,
          name: floor.name,
          sort_order: i,
          updated_at: new Date().toISOString(),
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
            updated_at: new Date().toISOString(),
          },
          { onConflict: "floor_id" },
        );
      }

      // Upsert fixture instances
      const fixtures = floor.fixtures ?? [];
      for (const fix of fixtures) {
        await supabase.from("fixture_instances").upsert(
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
            updated_at: new Date().toISOString(),
          },
          { onConflict: "id" },
        );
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
        // Cache to local storage
        saveLocalProjects(cloudProjects);
        return { projects: cloudProjects, source: "cloud" };
      }
    } catch (err) {
      console.warn("Cloud load failed, falling back to local storage:", err);
    }
  }

  return { projects: loadLocalProjects(), source: "local" };
}
