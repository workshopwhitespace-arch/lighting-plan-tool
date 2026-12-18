import {
  loadProjects as loadLocalProjects,
  saveProjects as saveLocalProjects,
  parseArea,
  type Project,
  type Floor,
  type FloorBackground,
} from "@/lib/projects";
import type { FixtureInstance, PlanRotation } from "@/lib/editor/types";
import { normalizePlanRotation } from "@/lib/editor/plan-rotation";
import {
  DEFAULT_PALETTE_COLOR,
  findPaletteColorByHex,
  getPaletteColorByIndex,
  resolveLastColorSequence,
} from "@/lib/editor/palette";
import { normalizeSymbolType, toLegacyDatabaseSymbol, VALID_SYMBOLS, type SymbolType } from "@/lib/fixtures/library";
import { getBrowserSupabase, isCloudConfigured } from "@/lib/supabase/client";
import { upsertDrawingMetadata } from "@/lib/supabase/drawings-sync";
import type { Database } from "@/lib/supabase/types";

type DbProject = Database["public"]["Tables"]["projects"]["Row"];
type DbFloor = Database["public"]["Tables"]["floors"]["Row"];
type DbDrawing = Database["public"]["Tables"]["drawings"]["Row"];
type DbFixtureInstance = Database["public"]["Tables"]["fixture_instances"]["Row"];

export interface CloudSyncResult {
  success: boolean;
  revision?: number;
  updatedAt?: string;
  error?: string;
}

interface FloorMetaPayload {
  areas?: Floor["areas"];
  modelColors?: Floor["modelColors"];
  colorSequence?: Floor["colorSequence"];
  sheetOrientation?: Floor["sheetOrientation"];
  planRotation?: PlanRotation;
  backgroundOpacity?: Floor["backgroundOpacity"];
  plan?: FloorBackground["plan"];
  crop?: FloorBackground["crop"];
  displayMode?: FloorBackground["displayMode"];
  grayscaleIntensity?: FloorBackground["grayscaleIntensity"];
  locked?: FloorBackground["locked"];
  deletedFixtureIds?: Floor["deletedFixtureIds"];
}

/**
 * Parses raw Supabase database records into the frontend Project data structure.
 */
function parseSingleCloudProject(
  p: DbProject,
  dbFloors: DbFloor[],
  dbDrawings: DbDrawing[],
  dbFixtures: DbFixtureInstance[],
): Project {
  let userNotes = p.notes || "";
  let revision = 1;
  let projectColorSequence: number | undefined = undefined;
  let floorsMeta: Record<string, FloorMetaPayload> = {};
  let finalPageContent: Project["finalPageContent"] = undefined;
  let exportSettings: Project["exportSettings"] = undefined;

  if (typeof p.notes === "string" && p.notes.startsWith('{"__lumen_v1":true')) {
    try {
      const env = JSON.parse(p.notes);
      userNotes = env.userNotes ?? "";
      revision = env.revision ?? 1;
      if (typeof env.colorSequence === "number" && Number.isFinite(env.colorSequence) && env.colorSequence > 0) {
        projectColorSequence = Math.floor(env.colorSequence);
      }
      floorsMeta = (env.floorsMeta as Record<string, FloorMetaPayload>) ?? {};
      finalPageContent = env.finalPageContent ?? undefined;
      exportSettings = env.exportSettings ?? undefined;
    } catch {
      userNotes = p.notes;
    }
  }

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

  const fixturesByFloor = new Map<string, FixtureInstance[]>();
  for (const f of dbFixtures) {
    const list = fixturesByFloor.get(f.floor_id) || [];
    let canonicalSymbol = normalizeSymbolType(f.symbol);
    let cctValue = f.cct || "";
    let rotation = 0;
    let scale = 1.0;
    let wattageLabel: string | undefined = undefined;
    let colorMode: "auto" | "manual" = "auto";
    let parsedPaletteIndex: number | undefined = undefined;
    let parsedCreationIndex: number | undefined = undefined;

    if (typeof f.cct === "string" && f.cct.startsWith("{")) {
      try {
        const parsed = JSON.parse(f.cct);
        if (typeof parsed.cct === "string") cctValue = parsed.cct;
        if (parsed.symbol && VALID_SYMBOLS.has(parsed.symbol)) {
          canonicalSymbol = normalizeSymbolType(parsed.symbol);
        }
        if (typeof parsed.rotation === "number") rotation = parsed.rotation;
        if (typeof parsed.scale === "number") scale = parsed.scale;
        if (typeof parsed.wattageLabel === "string") wattageLabel = parsed.wattageLabel;
        if (parsed.colorMode === "manual" || parsed.colorMode === "auto") {
          colorMode = parsed.colorMode;
        }
        if (typeof parsed.paletteIndex === "number") {
          parsedPaletteIndex = parsed.paletteIndex;
        }
        if (typeof parsed.creationIndex === "number" && parsed.creationIndex >= 1) {
          parsedCreationIndex = parsed.creationIndex;
        }
      } catch {
        // Ignore JSON parse error
      }
    }

    const fallbackHex =
      typeof parsedPaletteIndex === "number" && parsedPaletteIndex >= 1
        ? getPaletteColorByIndex(parsedPaletteIndex).hex
        : DEFAULT_PALETTE_COLOR.hex;
    const rawColor = typeof f.color === "string" && f.color.trim() ? f.color.trim() : fallbackHex;
    const match = findPaletteColorByHex(rawColor);
    const color = match ? match.hex : rawColor;

    list.push({
      id: f.id,
      typeId: f.type_id,
      model: f.model,
      wattage: Number(f.wattage),
      wattageLabel,
      finish: f.finish,
      cct: cctValue,
      color,
      symbol: canonicalSymbol,
      rotation,
      scale,
      x: Number(f.x),
      y: Number(f.y),
      isAutomated: f.is_automated,
      colorMode,
      paletteIndex: match ? match.index : parsedPaletteIndex,
      creationIndex: parsedCreationIndex ?? list.length + 1,
    });
    fixturesByFloor.set(f.floor_id, list);
  }

  const floors: Floor[] = dbFloors.map((f) => {
    const floorMeta = floorsMeta[f.id];
    const rawAreas = Array.isArray(floorMeta?.areas) ? floorMeta.areas : [];
    const areas: Floor["areas"] = rawAreas
      .map(parseArea)
      .filter((a): a is NonNullable<typeof a> => a !== null);
    const floorRotation =
      floorMeta?.planRotation !== undefined
        ? normalizePlanRotation(floorMeta.planRotation)
        : undefined;
    const floor: Floor = {
      id: f.id,
      name: f.name,
      fixtures: fixturesByFloor.get(f.id) || [],
      areas,
      modelColors: floorMeta?.modelColors,
      ...(typeof floorMeta?.colorSequence === "number" && Number.isFinite(floorMeta.colorSequence)
        ? { colorSequence: floorMeta.colorSequence }
        : {}),
      sheetOrientation: floorMeta?.sheetOrientation,
      ...(floorRotation !== undefined ? { rotation: floorRotation } : {}),
      backgroundOpacity: floorMeta?.backgroundOpacity,
      deletedFixtureIds: floorMeta?.deletedFixtureIds,
    };
    const bg = drawingsByFloor.get(f.id);
    if (bg) {
      floor.background = {
        ...bg,
        plan: floorMeta?.plan,
        crop: floorMeta?.crop,
        displayMode: floorMeta?.displayMode,
        grayscaleIntensity: floorMeta?.grayscaleIntensity,
        opacity: floorMeta?.backgroundOpacity,
        ...(floorRotation !== undefined ? { rotation: floorRotation } : {}),
        ...(typeof floorMeta?.locked === "boolean" ? { locked: floorMeta.locked } : {}),
      };
    }
    return floor;
  });

  const resolvedProjectColorSequence = resolveLastColorSequence({
    projectColorSequence,
    projectFloors: floors,
  });

  return {
    id: p.id,
    name: p.name,
    client: p.client || "",
    notes: userNotes,
    revision,
    ...(resolvedProjectColorSequence > 0 ? { colorSequence: resolvedProjectColorSequence } : {}),
    createdAt: p.created_at,
    updatedAt: p.updated_at || p.created_at,
    floors,
    finalPageContent,
    exportSettings,
  };
}

const FIXTURE_PAGE_SIZE = 1000;
const FLOOR_IN_CHUNK_SIZE = 200;
const FIXTURE_UPSERT_BATCH_SIZE = 100;

async function fetchAllDrawingsForFloors(
  supabase: NonNullable<ReturnType<typeof getBrowserSupabase>>,
  floorIds: string[],
): Promise<{ data: DbDrawing[] | null; error: { message: string } | null }> {
  const rows: DbDrawing[] = [];
  for (let i = 0; i < floorIds.length; i += FLOOR_IN_CHUNK_SIZE) {
    const chunk = floorIds.slice(i, i + FLOOR_IN_CHUNK_SIZE);
    const { data, error } = await supabase
      .from("drawings")
      .select("*")
      .in("floor_id", chunk);
    if (error) {
      return { data: null, error };
    }
    if (data && data.length > 0) {
      rows.push(...data);
    }
  }
  return { data: rows, error: null };
}

async function fetchAllFixtureInstancesForFloors(
  supabase: NonNullable<ReturnType<typeof getBrowserSupabase>>,
  floorIds: string[],
): Promise<{ data: DbFixtureInstance[] | null; error: { message: string } | null }> {
  const byId = new Map<string, DbFixtureInstance>();
  const ordered: DbFixtureInstance[] = [];

  const appendRows = (rows: DbFixtureInstance[]) => {
    for (const row of rows) {
      if (!row?.id) continue;
      if (!byId.has(row.id)) {
        byId.set(row.id, row);
        ordered.push(row);
      }
    }
  };

  for (let i = 0; i < floorIds.length; i += FLOOR_IN_CHUNK_SIZE) {
    const chunk = floorIds.slice(i, i + FLOOR_IN_CHUNK_SIZE);
    let offset = 0;
    while (true) {
      const baseQuery = supabase
        .from("fixture_instances")
        .select("*")
        .in("floor_id", chunk)
        .order("created_at", { ascending: true });

      const maybeRange = (baseQuery as unknown as {
        range?: (
          from: number,
          to: number,
        ) => Promise<{ data: DbFixtureInstance[] | null; error: { message: string } | null }>;
      }).range;

      if (typeof maybeRange === "function") {
        const { data, error } = await maybeRange.call(
          baseQuery,
          offset,
          offset + FIXTURE_PAGE_SIZE - 1,
        );
        if (error) {
          return { data: null, error };
        }
        const pageRows = data || [];
        appendRows(pageRows);
        if (pageRows.length < FIXTURE_PAGE_SIZE) {
          break;
        }
        offset += FIXTURE_PAGE_SIZE;
      } else {
        const { data, error } = await baseQuery;
        if (error) {
          return { data: null, error };
        }
        appendRows(data || []);
        break;
      }
    }
  }

  return { data: ordered, error: null };
}

async function fetchExistingFixtureRowsForFloor(
  supabase: NonNullable<ReturnType<typeof getBrowserSupabase>>,
  floorId: string,
): Promise<{ data: { id: string; floor_id?: string }[] | null; error: { message: string } | null }> {
  const byId = new Map<string, { id: string; floor_id?: string }>();
  let offset = 0;
  while (true) {
    const baseQuery = supabase
      .from("fixture_instances")
      .select("id, floor_id")
      .eq("floor_id", floorId);

    const maybeRange = (baseQuery as unknown as {
      range?: (
        from: number,
        to: number,
      ) => Promise<{ data: { id: string; floor_id?: string }[] | null; error: { message: string } | null }>;
    }).range;

    if (typeof maybeRange === "function") {
      const { data, error } = await maybeRange.call(
        baseQuery,
        offset,
        offset + FIXTURE_PAGE_SIZE - 1,
      );
      if (error) {
        return { data: null, error };
      }
      const pageRows = data || [];
      for (const row of pageRows) {
        if (row?.id && !byId.has(row.id)) {
          byId.set(row.id, row);
        }
      }
      if (pageRows.length < FIXTURE_PAGE_SIZE) {
        break;
      }
      offset += FIXTURE_PAGE_SIZE;
    } else {
      const { data, error } = await baseQuery;
      if (error) {
        return { data: null, error };
      }
      for (const row of data || []) {
        if (row?.id && !byId.has(row.id)) {
          byId.set(row.id, row);
        }
      }
      break;
    }
  }

  return { data: Array.from(byId.values()), error: null };
}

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
  const { data: dbFloors, error: floorsErr } = await supabase
    .from("floors")
    .select("*")
    .in("project_id", projectIds)
    .order("sort_order", { ascending: true });

  if (floorsErr) {
    console.warn("Failed to fetch cloud floors:", floorsErr);
    return null;
  }

  const floorIds = (dbFloors || []).map((f) => f.id);

  // 3. Fetch drawings and paginated fixture instances
  let dbDrawings: DbDrawing[] = [];
  let dbFixtures: DbFixtureInstance[] = [];

  if (floorIds.length > 0) {
    const [drawingsRes, fixturesRes] = await Promise.all([
      fetchAllDrawingsForFloors(supabase, floorIds),
      fetchAllFixtureInstancesForFloors(supabase, floorIds),
    ]);
    if (drawingsRes.error || fixturesRes.error) {
      console.warn("Failed to fetch cloud drawings or fixture instances:", {
        drawingsError: drawingsRes.error,
        fixturesError: fixturesRes.error,
      });
      return null;
    }
    dbDrawings = drawingsRes.data || [];
    dbFixtures = fixturesRes.data || [];
  }

  const floorsByProjectId = new Map<string, DbFloor[]>();
  for (const f of dbFloors || []) {
    const list = floorsByProjectId.get(f.project_id) || [];
    list.push(f);
    floorsByProjectId.set(f.project_id, list);
  }

  const projects: Project[] = dbProjects.map((p) => {
    const pFloors = floorsByProjectId.get(p.id) || [];
    const pFloorIds = new Set(pFloors.map((f) => f.id));
    const pDrawings = dbDrawings.filter((d) => pFloorIds.has(d.floor_id));
    const pFixtures = dbFixtures.filter((f) => pFloorIds.has(f.floor_id));
    return parseSingleCloudProject(p, pFloors, pDrawings, pFixtures);
  });

  return projects;
}

/**
 * Direct cloud fetch for a single project by ID.
 * Returns the authoritative server Project, or null if not found.
 */
export async function fetchProjectByIdFromCloud(
  projectId: string,
): Promise<Project | null> {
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

  const { data: dbProject, error: projErr } = await supabase
    .from("projects")
    .select("*")
    .eq("id", projectId)
    .maybeSingle();

  if (projErr || !dbProject) {
    return null;
  }

  const { data: dbFloors, error: floorsErr } = await supabase
    .from("floors")
    .select("*")
    .eq("project_id", projectId)
    .order("sort_order", { ascending: true });

  if (floorsErr) {
    console.warn("Failed to fetch cloud floors for project:", projectId, floorsErr);
    return null;
  }

  const floorIds = (dbFloors || []).map((f) => f.id);
  let dbDrawings: DbDrawing[] = [];
  let dbFixtures: DbFixtureInstance[] = [];

  if (floorIds.length > 0) {
    const [drawingsRes, fixturesRes] = await Promise.all([
      fetchAllDrawingsForFloors(supabase, floorIds),
      fetchAllFixtureInstancesForFloors(supabase, floorIds),
    ]);
    if (drawingsRes.error || fixturesRes.error) {
      console.warn("Failed to fetch cloud drawings or fixture instances for project:", projectId, {
        drawingsError: drawingsRes.error,
        fixturesError: fixturesRes.error,
      });
      return null;
    }
    dbDrawings = drawingsRes.data || [];
    dbFixtures = fixturesRes.data || [];
  }

  return parseSingleCloudProject(
    dbProject,
    dbFloors || [],
    dbDrawings,
    dbFixtures,
  );
}

/**
 * Persists a project and its nested floors and fixture instances to Supabase.
 * Returns detailed CloudSyncResult for reliable server persistence confirmation.
 */
export async function syncProjectToCloudWithResult(
  project: Project,
): Promise<CloudSyncResult> {
  if (!isCloudConfigured()) {
    return { success: false, error: "Cloud is not configured." };
  }

  const supabase = getBrowserSupabase();
  if (!supabase) {
    return { success: false, error: "Supabase client not initialized." };
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "User is not authenticated." };
  }

  try {
    const updatedAt = project.updatedAt || new Date().toISOString();
    const floors = project.floors ?? [];

    // Pack floor-level layout metadata (areas, modelColors, sheetOrientation, background opacity & plan rects)
    const floorsMeta: Record<string, unknown> = {};
    for (const fl of floors) {
      const flRotation = normalizePlanRotation(fl.rotation ?? fl.background?.rotation);
      floorsMeta[fl.id] = {
        areas: fl.areas ?? [],
        modelColors: fl.modelColors,
        ...(typeof fl.colorSequence === "number" ? { colorSequence: fl.colorSequence } : {}),
        sheetOrientation: fl.sheetOrientation,
        ...(flRotation !== 0 ? { planRotation: flRotation } : {}),
        backgroundOpacity: fl.backgroundOpacity,
        plan: fl.background?.plan,
        crop: fl.background?.crop,
        displayMode: fl.background?.displayMode,
        grayscaleIntensity: fl.background?.grayscaleIntensity,
        locked: fl.background?.locked,
        deletedFixtureIds: fl.deletedFixtureIds,
      };
    }

    const projectColorSequence = resolveLastColorSequence({
      projectColorSequence: project.colorSequence,
      projectFloors: floors,
    });
    const nextRevision = (project.revision ?? 0) + 1;
    const notesPayload = JSON.stringify({
      __lumen_v1: true,
      userNotes: project.notes || "",
      revision: nextRevision,
      ...(projectColorSequence > 0 ? { colorSequence: projectColorSequence } : {}),
      floorsMeta,
      finalPageContent: project.finalPageContent ?? null,
      exportSettings: project.exportSettings ?? null,
    });

    const upsertProjectRow = async (notes: string) => {
      const upsertQuery = supabase.from("projects").upsert(
        {
          id: project.id,
          user_id: user.id,
          name: project.name,
          client: project.client || "",
          notes,
          created_at: project.createdAt,
          updated_at: updatedAt,
        },
        { onConflict: "id" },
      );

      if (typeof (upsertQuery as unknown as { select?: unknown }).select === "function") {
        const res = await (
          upsertQuery as unknown as {
            select: (cols: string) => {
              maybeSingle: () => Promise<{
                data: { updated_at?: string } | null;
                error: { message: string } | null;
              }>;
            };
          }
        )
          .select("updated_at")
          .maybeSingle();
        return { data: res.data, error: res.error };
      }
      const res = await upsertQuery;
      return { data: null as { updated_at?: string } | null, error: res.error };
    };

    // 1. Ensure parent project exists for brand-new projects (revision <= 1) without regressing
    //    existing cloud revision numbers or triggering spurious intermediate Realtime bounces.
    let preCommittedParent = false;
    if ((project.revision ?? 0) <= 1) {
      const preCommitNotesPayload = JSON.stringify({
        __lumen_v1: true,
        userNotes: project.notes || "",
        revision: 0,
        ...(projectColorSequence > 0 ? { colorSequence: projectColorSequence } : {}),
        floorsMeta,
        finalPageContent: project.finalPageContent ?? null,
        exportSettings: project.exportSettings ?? null,
      });
      const { error: preProjErr } = await upsertProjectRow(preCommitNotesPayload);
      if (preProjErr) throw preProjErr;
      preCommittedParent = true;
    }

    // 2. Sync floors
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
      if (!floor.id) continue;

      let { error: floorErr } = await supabase.from("floors").upsert(
        {
          id: floor.id,
          project_id: project.id,
          name: floor.name,
          sort_order: i,
          updated_at: updatedAt,
        },
        { onConflict: "id" },
      );

      // If parent project didn't exist yet on server (FK 23503), create shell row then retry once
      if (
        floorErr &&
        !preCommittedParent &&
        ((floorErr as { code?: string }).code === "23503" ||
          floorErr.message?.includes("foreign key"))
      ) {
        const shellPayload = JSON.stringify({
          __lumen_v1: true,
          userNotes: project.notes || "",
          revision: 0,
          ...(projectColorSequence > 0 ? { colorSequence: projectColorSequence } : {}),
          floorsMeta,
          finalPageContent: project.finalPageContent ?? null,
          exportSettings: project.exportSettings ?? null,
        });
        const { error: preProjErr } = await upsertProjectRow(shellPayload);
        if (preProjErr) throw preProjErr;
        preCommittedParent = true;
        const retryFloorRes = await supabase.from("floors").upsert(
          {
            id: floor.id,
            project_id: project.id,
            name: floor.name,
            sort_order: i,
            updated_at: updatedAt,
          },
          { onConflict: "id" },
        );
        floorErr = retryFloorRes.error;
      }

      if (floorErr) throw floorErr;

      // Upsert drawing metadata if present
      if (floor.background && floor.background.storagePath) {
        const { error: drawingErr } = await upsertDrawingMetadata(supabase, {
          id: floor.id,
          floor_id: floor.id,
          project_id: project.id,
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
        });
        if (drawingErr) throw drawingErr;
      } else {
        // If drawing removed, delete drawing record from Supabase
        const { error: delDrawErr } = await supabase
          .from("drawings")
          .delete()
          .eq("floor_id", floor.id);
        if (delDrawErr) throw delDrawErr;
      }

      // Sync fixture instances strictly scoped to this floor
      const fixtures = floor.fixtures ?? [];
      const tombstonedIds = new Set(floor.deletedFixtureIds ?? []);
      const validFixtureById = new Map<string, (typeof fixtures)[number]>();
      for (const fix of fixtures) {
        if (fix.id && !tombstonedIds.has(fix.id)) {
          validFixtureById.set(fix.id, fix);
        }
      }
      const validFixtures = Array.from(validFixtureById.values());
      const currentFixtureIds = new Set(validFixtures.map((f) => f.id));
      const otherFloorFixtureIds = new Set<string>();
      for (const other of floors) {
        if (other.id === floor.id) continue;
        for (const ofix of other.fixtures ?? []) {
          otherFloorFixtureIds.add(ofix.id);
        }
      }

      // 3a. Upsert current valid fixtures in atomic batches FIRST so partial/network errors
      // never delete previously committed rows before replacement rows are safely saved.
      const upsertRows = validFixtures.map((fix) => {
        const fixtureMeta = {
          cct: fix.cct || "",
          symbol: fix.symbol,
          rotation: fix.rotation ?? 0,
          scale: fix.scale ?? 1.0,
          wattageLabel: fix.wattageLabel,
          ...(fix.colorMode ? { colorMode: fix.colorMode } : {}),
          ...(typeof fix.paletteIndex === "number" ? { paletteIndex: fix.paletteIndex } : {}),
          ...(typeof fix.creationIndex === "number" ? { creationIndex: fix.creationIndex } : {}),
        };
        return {
          id: fix.id,
          floor_id: floor.id,
          type_id: fix.typeId,
          model: fix.model,
          wattage: fix.wattage || 0,
          finish: fix.finish || "",
          cct: JSON.stringify(fixtureMeta),
          color: fix.color || DEFAULT_PALETTE_COLOR.hex,
          symbol: fix.symbol,
          x: fix.x || 0,
          y: fix.y || 0,
          is_automated: Boolean(fix.isAutomated),
          updated_at: updatedAt,
        };
      });

      for (let batchStart = 0; batchStart < upsertRows.length; batchStart += FIXTURE_UPSERT_BATCH_SIZE) {
        const batch = upsertRows.slice(batchStart, batchStart + FIXTURE_UPSERT_BATCH_SIZE);
        let { error: upsertErr } = await supabase
          .from("fixture_instances")
          .upsert(batch, { onConflict: "id" });

        if (
          upsertErr &&
          (upsertErr.code === "23514" ||
            upsertErr.message?.includes("symbol_check") ||
            upsertErr.message?.includes("check constraint"))
        ) {
          const legacyBatch = batch.map((row) => ({
            ...row,
            symbol: toLegacyDatabaseSymbol(row.symbol) as SymbolType,
          }));
          const retryRes = await supabase
            .from("fixture_instances")
            .upsert(legacyBatch, { onConflict: "id" });
          upsertErr = retryRes.error;
        }

        if (upsertErr) {
          throw new Error(`Failed to upsert fixture instance in cloud: ${upsertErr.message}`);
        }
      }

      // 3b. Only AFTER all upserts on this floor succeed, delete removed/tombstoned rows for this floor
      const { data: dbExistingFixtures, error: fetchFixErr } =
        await fetchExistingFixtureRowsForFloor(supabase, floor.id);

      if (fetchFixErr) {
        throw new Error(`Failed to query existing cloud fixtures for deletion: ${fetchFixErr.message}`);
      }

      const toDeleteIds = new Set<string>();
      if (dbExistingFixtures && dbExistingFixtures.length > 0) {
        for (const f of dbExistingFixtures) {
          if (f.floor_id && f.floor_id !== floor.id) continue;
          if (otherFloorFixtureIds.has(f.id)) continue;
          if (!currentFixtureIds.has(f.id) || tombstonedIds.has(f.id)) {
            toDeleteIds.add(f.id);
          }
        }
      }
      for (const id of tombstonedIds) {
        if (!currentFixtureIds.has(id) && !otherFloorFixtureIds.has(id)) {
          toDeleteIds.add(id);
        }
      }

      if (toDeleteIds.size > 0) {
        const allDeleteIds = Array.from(toDeleteIds);
        for (let delStart = 0; delStart < allDeleteIds.length; delStart += FLOOR_IN_CHUNK_SIZE) {
          const deleteChunk = allDeleteIds.slice(delStart, delStart + FLOOR_IN_CHUNK_SIZE);
          const delQuery = supabase
            .from("fixture_instances")
            .delete()
            .in("id", deleteChunk);
          const { error: delErr } =
            typeof (delQuery as unknown as { eq?: unknown }).eq === "function"
              ? await (delQuery as unknown as {
                  eq: (col: string, val: string) => Promise<{ error: { message: string } | null }>;
                }).eq("floor_id", floor.id)
              : await delQuery;
          if (delErr) {
            throw new Error(`Failed to delete removed fixture instances in cloud: ${delErr.message}`);
          }
        }
      }
    }

    // 4. Finalize project revision & metadata ONLY after all floors, drawings, and fixtures succeeded
    const { data: projData, error: projErr } = await upsertProjectRow(notesPayload);
    if (projErr) throw projErr;
    const confirmedUpdatedAt = projData?.updated_at || updatedAt;

    return {
      success: true,
      revision: nextRevision,
      updatedAt: confirmedUpdatedAt,
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn("Failed to sync project to cloud:", err);
    return {
      success: false,
      error: errorMsg,
    };
  }
}

/**
 * Backward-compatible helper returning boolean success.
 */
export async function syncProjectToCloud(project: Project): Promise<boolean> {
  const result = await syncProjectToCloudWithResult(project);
  return result.success;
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
    if (user) {
      return true;
    }
  } catch {
    // Fall back to cached session if getUser fails transiently
  }
  try {
    if (typeof supabase.auth.getSession === "function") {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      return Boolean(session?.user);
    }
  } catch {
    // ignore
  }
  return false;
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
