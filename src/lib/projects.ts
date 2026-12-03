import type {
  AreaShape,
  AreaShapeType,
  CropBox,
  DrawingDisplayMode,
  FixtureInstance,
  ModelColorMap,
  PlanRotation,
} from "@/lib/editor/types";
import type { ProjectExportSettings } from "@/lib/export/types";
import type { FinalPageContent } from "@/lib/export/final-page-types";
import type { PlanCalibration, PlanLayout, SheetOrientation } from "@/lib/editor/sheet";
import { parseCalibration, parsePlanLayout } from "@/lib/editor/sheet";
import { DEFAULT_PALETTE_COLOR } from "@/lib/editor/palette";
import { normalizeSymbolType } from "@/lib/fixtures/library";

export interface Project {
  id: string;
  name: string;
  client: string;
  notes: string;
  /** ISO timestamp */
  createdAt: string;
  /** ISO timestamp of last modification */
  updatedAt?: string;
  /** Monotonically increasing revision counter to avoid stale overwrite */
  revision?: number;
  /**
   * Floors of the project (Phase 2). Optional so Phase 1 records keep
   * parsing unchanged; treat a missing/empty array as "no floors yet".
   */
  floors?: Floor[];
  /** Export visibility settings (e.g. Body Finish & CCT column inclusion) */
  exportSettings?: ProjectExportSettings;
  /** Authoritative Final Page Editor content (Phase 2 Server-First) */
  finalPageContent?: FinalPageContent;
}

export interface ProjectInput {
  name: string;
  client: string;
  notes: string;
}

/**
 * Metadata about an imported background drawing.
 *
 * The drawing bytes themselves are NOT persisted (localStorage cannot hold
 * large files reliably) — only this metadata is stored. After a reload the
 * editor shows the fixture layout and asks the user to re-import the source
 * file to see the drawing again.
 */
export interface FloorBackground {
  /** "image" for JPG/PNG, "pdf" for a rendered PDF page. */
  kind: "image" | "pdf";
  /** Original file name. */
  name: string;
  mime: string;
  sizeBytes: number;
  /** Natural pixel size of the rendered drawing (= plan-unit size). */
  width: number;
  height: number;
  /** PDF only: number of pages and the imported page (1-based). */
  pageCount?: number;
  page?: number;
  /** Optional Supabase private cloud storage path */
  storagePath?: string;
  /** ISO timestamp of the import. */
  importedAt: string;
  /** Drawing display mode: original color or black & white (Phase 8E) */
  displayMode?: DrawingDisplayMode;
  /** Grayscale intensity (0 to 100%, default 100% when bw) */
  grayscaleIntensity?: number;
  /** Non-destructive drawing crop boundaries in plan units (Phase 8E) */
  crop?: CropBox | null;
  /** Whether white background conversion is enabled (converts dark CAD/blueprints to clean white background) */
  whiteBackground?: boolean;
  /** Floor plan drawing opacity (0.0 to 1.0, default 1.0) */
  opacity?: number;
  /**
   * Placement of the drawing inside the fixed A3 sheet (fit/fill, scale,
   * offset). Absent on legacy floors, which keep their original 1:1
   * placement so existing fixture positions stay aligned.
   */
  plan?: PlanLayout;
  /** Optional real-world scale calibration captured by the user. */
  calibration?: PlanCalibration;
  /** Whether the floor plan is locked to prevent moving, resizing, or cropping */
  locked?: boolean;
  /** Rotation of the floor plan in degrees clockwise (0, 90, 180, 270) */
  rotation?: PlanRotation;
}

export interface Floor {
  id: string;
  name: string;
  /** Background drawing metadata (bytes are session-only). */
  background?: FloorBackground;
  /** Fixed A3 sheet orientation for this floor (default landscape). */
  sheetOrientation?: SheetOrientation;
  /** Complete plan rotation in degrees clockwise (0, 90, 180, 270). */
  rotation?: PlanRotation;
  /** Direct floor plan background opacity override (0.0 to 1.0) */
  backgroundOpacity?: number;
  /** Fixture layout in plan units. */
  fixtures: FixtureInstance[];
  /** Custom area marking overlays (Phase 8E) */
  areas?: AreaShape[];
  /** Model-to-color assignments for automatic fixture coloring */
  modelColors?: ModelColorMap;
  /** Deleted fixture IDs preserved as tombstones to prevent resurrection */
  deletedFixtureIds?: string[];
}

const STORAGE_KEY = "lumen.plan.projects.v1";

const EMPTY_PROJECTS: Project[] = [];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseFixture(raw: unknown): FixtureInstance | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = asTrimmedString(raw.id) || generateId("fx");
  const typeId =
    asTrimmedString(raw.typeId) ||
    asTrimmedString(raw.type_id) ||
    asTrimmedString(raw.fixture_id) ||
    asTrimmedString(raw.model);
  if (!id || !typeId) {
    return null;
  }
  const symbol = asTrimmedString(raw.symbol);
  const isAutomated = typeof raw.isAutomated === "boolean" ? raw.isAutomated : undefined;
  const colorMode = raw.colorMode === "manual" || raw.colorMode === "auto" ? raw.colorMode : undefined;
  const paletteIndex = typeof raw.paletteIndex === "number" && raw.paletteIndex >= 1 && raw.paletteIndex <= 20 ? raw.paletteIndex : undefined;
  const creationIndex = typeof raw.creationIndex === "number" && raw.creationIndex >= 1 ? raw.creationIndex : undefined;
  const includeFinish = typeof raw.includeFinish === "boolean" ? raw.includeFinish : undefined;
  const includeCct = typeof raw.includeCct === "boolean" ? raw.includeCct : undefined;
  const wattageLabel = asTrimmedString(raw.wattageLabel) || undefined;
  const rotation =
    typeof raw.rotation === "number" && Number.isFinite(raw.rotation)
      ? ((Math.round(raw.rotation) % 360) + 360) % 360
      : undefined;
  const scale =
    typeof raw.scale === "number" && Number.isFinite(raw.scale) && raw.scale > 0
      ? Math.round(Math.max(0.1, Math.min(10, raw.scale)) * 100) / 100
      : undefined;

  return {
    id,
    typeId,
    model: asTrimmedString(raw.model) || typeId,
    wattage: asFiniteNumber(raw.wattage),
    finish: asTrimmedString(raw.finish),
    cct: asTrimmedString(raw.cct),
    color: asTrimmedString(raw.color) || DEFAULT_PALETTE_COLOR.hex,
    symbol: normalizeSymbolType(symbol),
    x: asFiniteNumber(raw.x),
    y: asFiniteNumber(raw.y),
    ...(isAutomated !== undefined ? { isAutomated } : {}),
    ...(colorMode ? { colorMode } : {}),
    ...(paletteIndex ? { paletteIndex } : {}),
    ...(creationIndex ? { creationIndex } : {}),
    ...(includeFinish !== undefined ? { includeFinish } : {}),
    ...(includeCct !== undefined ? { includeCct } : {}),
    ...(wattageLabel ? { wattageLabel } : {}),
    ...(rotation !== undefined ? { rotation } : {}),
    ...(scale !== undefined ? { scale } : {}),
  };
}

function parseCrop(raw: unknown): CropBox | null {
  if (!isRecord(raw)) {
    return null;
  }
  const x = asFiniteNumber(raw.x);
  const y = asFiniteNumber(raw.y);
  const width = asFiniteNumber(raw.width);
  const height = asFiniteNumber(raw.height);
  if (width <= 0 || height <= 0) {
    return null;
  }
  return { x, y, width, height };
}

function parsePlanRotation(raw: unknown): PlanRotation | undefined {
  if (raw === 0 || raw === 90 || raw === 180 || raw === 270) {
    return raw;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const rounded = ((Math.round(raw / 90) * 90) % 360 + 360) % 360;
    if (rounded === 90 || rounded === 180 || rounded === 270 || rounded === 0) {
      return rounded as PlanRotation;
    }
  }
  return undefined;
}

function parseBackground(raw: unknown): FloorBackground | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const name = asTrimmedString(raw.name);
  const kind = asTrimmedString(raw.kind);
  if (!name || (kind !== "image" && kind !== "pdf")) {
    return undefined;
  }
  const background: FloorBackground = {
    kind,
    name,
    mime: asTrimmedString(raw.mime),
    sizeBytes: asFiniteNumber(raw.sizeBytes),
    width: asFiniteNumber(raw.width),
    height: asFiniteNumber(raw.height),
    importedAt: asTrimmedString(raw.importedAt) || new Date(0).toISOString(),
  };
  const pageCount = asFiniteNumber(raw.pageCount, 0);
  const page = asFiniteNumber(raw.page, 0);
  if (pageCount > 0) {
    background.pageCount = pageCount;
  }
  if (page > 0) {
    background.page = page;
  }
  const storagePath = asTrimmedString(raw.storagePath);
  if (storagePath) {
    background.storagePath = storagePath;
  }
  const displayMode = raw.displayMode === "bw" || raw.displayMode === "color" ? raw.displayMode : undefined;
  if (displayMode) {
    background.displayMode = displayMode;
  }
  const grayscaleIntensity = asFiniteNumber(raw.grayscaleIntensity, -1);
  if (grayscaleIntensity >= 0 && grayscaleIntensity <= 100) {
    background.grayscaleIntensity = grayscaleIntensity;
  }
  const crop = parseCrop(raw.crop);
  if (crop) {
    background.crop = crop;
  }
  if (typeof raw.whiteBackground === "boolean") {
    background.whiteBackground = raw.whiteBackground;
  }
  const rawOpacity = (raw as Record<string, unknown>).opacity ?? (raw as Record<string, unknown>).backgroundOpacity;
  const opacity = asFiniteNumber(rawOpacity, -1);
  if (opacity >= 0 && opacity <= 100) {
    background.opacity = opacity > 1 ? opacity / 100 : opacity;
  }
  const plan = parsePlanLayout(raw.plan);
  if (plan) {
    background.plan = plan;
  }
  const calibration = parseCalibration(raw.calibration);
  if (calibration) {
    background.calibration = calibration;
  }
  if (typeof raw.locked === "boolean") {
    background.locked = raw.locked;
  }
  const bgRotation = parsePlanRotation(raw.rotation);
  if (bgRotation !== undefined) {
    background.rotation = bgRotation;
  }
  return background;
}

export function parseArea(raw: unknown): AreaShape | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = asTrimmedString(raw.id);
  const type: AreaShapeType =
    raw.type === "polygon"
      ? "polygon"
      : raw.type === "line"
        ? "line"
        : raw.type === "circle"
          ? "circle"
          : raw.type === "arrow"
            ? "arrow"
            : raw.type === "text"
              ? "text"
              : "rectangle";
  if (!id) {
    return null;
  }
  const color =
    type === "arrow"
      ? "#000000"
      : asTrimmedString(raw.color) || DEFAULT_PALETTE_COLOR.hex;
  const opacity =
    type === "arrow"
      ? typeof raw.opacity === "number" && !Number.isNaN(raw.opacity)
        ? Math.min(1.0, Math.max(0.0, raw.opacity))
        : 0.6
      : type === "line" || type === "text"
        ? Math.min(1.0, Math.max(0.05, asFiniteNumber(raw.opacity, 1.0)))
        : Math.min(1.0, Math.max(0.01, asFiniteNumber(raw.opacity, 0.18)));
  const x = asFiniteNumber(raw.x);
  const y = asFiniteNumber(raw.y);
  const width = Math.max(0, asFiniteNumber(raw.width));
  const height = Math.max(0, asFiniteNumber(raw.height));

  const area: AreaShape = {
    id,
    type,
    color,
    opacity,
    x,
    y,
    width,
    height,
    strokeWidth: asFiniteNumber(raw.strokeWidth, type === "line" || type === "arrow" ? 3 : 1.5),
    strokeOpacity: type === "arrow" ? opacity : asFiniteNumber(raw.strokeOpacity, type === "line" ? 1.0 : 0.7),
  };

  // Fill style mode: 'fill' | 'outline' | 'both'
  // For shapes with fill capabilities (rectangle, polygon, circle):
  // Preserve explicit "outline" and "both"; apply "fill" only when a shape genuinely has no saved style (legacy data).
  if (type !== "line" && type !== "arrow" && type !== "text") {
    if (raw.fillStyle === "outline" || raw.fillStyle === "both") {
      area.fillStyle = raw.fillStyle;
    } else {
      area.fillStyle = "fill";
    }
  }

  // Rotation angle in degrees (0–359)
  if (typeof raw.rotation === "number" && !Number.isNaN(raw.rotation)) {
    area.rotation = ((raw.rotation % 360) + 360) % 360;
  }

  const name = asTrimmedString(raw.name);
  if (name) {
    area.name = name;
  }

  if (type === "text") {
    if (raw.text !== undefined) {
      area.text = typeof raw.text === "string" ? raw.text : String(raw.text);
    }
    area.fontSize = typeof raw.fontSize === "number" && raw.fontSize > 0 ? raw.fontSize : 16;
    if (raw.textAlign === "left" || raw.textAlign === "center" || raw.textAlign === "right") {
      area.textAlign = raw.textAlign;
    }
    if (typeof raw.fontFamily === "string") {
      area.fontFamily = raw.fontFamily;
    }
  }

  if ((type === "polygon" || type === "line" || type === "arrow") && Array.isArray(raw.points)) {
    area.points = raw.points
      .filter(isRecord)
      .map((p) => ({ x: asFiniteNumber(p.x), y: asFiniteNumber(p.y) }));
  }

  if (Array.isArray(raw.fixtureIds)) {
    area.fixtureIds = raw.fixtureIds.map(asTrimmedString).filter(Boolean);
  }

  // Corner radius properties
  if (typeof raw.borderRadius === "number") {
    area.borderRadius = Math.max(0, asFiniteNumber(raw.borderRadius));
  }
  if (typeof raw.radiusLinked === "boolean") {
    area.radiusLinked = raw.radiusLinked;
  }
  if (isRecord(raw.cornerRadii)) {
    area.cornerRadii = {
      tl: Math.max(0, asFiniteNumber(raw.cornerRadii.tl)),
      tr: Math.max(0, asFiniteNumber(raw.cornerRadii.tr)),
      br: Math.max(0, asFiniteNumber(raw.cornerRadii.br)),
      bl: Math.max(0, asFiniteNumber(raw.cornerRadii.bl)),
    };
  }

  if (typeof raw.polygonRadius === "number") {
    area.polygonRadius = Math.max(0, asFiniteNumber(raw.polygonRadius));
  }
  if (typeof raw.polygonRadiusLinked === "boolean") {
    area.polygonRadiusLinked = raw.polygonRadiusLinked;
  }
  if (Array.isArray(raw.pointRadii)) {
    area.pointRadii = raw.pointRadii.map((r) => Math.max(0, asFiniteNumber(r)));
  }

  return area;
}

function parseFloor(raw: unknown): Floor | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = asTrimmedString(raw.id);
  if (!id || typeof raw.name !== "string") {
    return null;
  }
  const name = raw.name.trim();
  const fixtures: FixtureInstance[] = [];
  if (Array.isArray(raw.fixtures)) {
    for (const entry of raw.fixtures) {
      const fixture = parseFixture(entry);
      if (fixture) {
        fixtures.push(fixture);
      }
    }
  }
  const areas: AreaShape[] = [];
  if (Array.isArray(raw.areas)) {
    for (const entry of raw.areas) {
      const area = parseArea(entry);
      if (area) {
        areas.push(area);
      }
    }
  }
  const floor: Floor = { id, name, fixtures };
  if (areas.length > 0) {
    floor.areas = areas;
  }
  const background = parseBackground(raw.background);
  if (background) {
    floor.background = background;
  }
  if (raw.sheetOrientation === "portrait" || raw.sheetOrientation === "landscape") {
    floor.sheetOrientation = raw.sheetOrientation;
  }
  const floorRotation = parsePlanRotation(raw.rotation) ?? background?.rotation;
  if (floorRotation !== undefined && floorRotation !== 0) {
    floor.rotation = floorRotation;
  } else if (raw.rotation === 0) {
    floor.rotation = 0;
  }
  const rawBgOpacity = (raw as Record<string, unknown>).backgroundOpacity;
  const bgOpacity = asFiniteNumber(rawBgOpacity, -1);
  if (bgOpacity >= 0 && bgOpacity <= 100) {
    floor.backgroundOpacity = bgOpacity > 1 ? bgOpacity / 100 : bgOpacity;
  }
  if (floor.background && floor.background.opacity === undefined && floor.backgroundOpacity !== undefined) {
    floor.background.opacity = floor.backgroundOpacity;
  }
  if (isRecord(raw.modelColors)) {
    const modelColors: ModelColorMap = {};
    for (const [key, val] of Object.entries(raw.modelColors)) {
      if (isRecord(val) && typeof val.hex === "string" && typeof val.paletteIndex === "number") {
        modelColors[key] = { hex: val.hex, paletteIndex: val.paletteIndex };
      }
    }
    if (Object.keys(modelColors).length > 0) {
      floor.modelColors = modelColors;
    }
  }
  if (Array.isArray(raw.deletedFixtureIds)) {
    const deletedFixtureIds: string[] = [];
    for (const item of raw.deletedFixtureIds) {
      const idStr = asTrimmedString(item);
      if (idStr) {
        deletedFixtureIds.push(idStr);
      }
    }
    if (deletedFixtureIds.length > 0) {
      floor.deletedFixtureIds = Array.from(new Set(deletedFixtureIds));
      // Strictly ensure tombstoned fixtures never exist in the parsed active fixtures list
      const delSet = new Set(deletedFixtureIds);
      floor.fixtures = floor.fixtures.filter((f) => !delSet.has(f.id));
    }
  }
  return floor;
}

function parseFloors(raw: unknown): Floor[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const floors: Floor[] = [];
  for (const entry of raw) {
    const floor = parseFloor(entry);
    if (floor) {
      floors.push(floor);
    }
  }
  return floors;
}

/** Parses raw storage text into a validated list of projects. */
export function parseProjects(raw: string | null): Project[] {
  if (!raw) {
    return EMPTY_PROJECTS;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return EMPTY_PROJECTS;
    }

    const projects: Project[] = [];
    for (const entry of parsed) {
      if (!isRecord(entry)) {
        continue;
      }
      const id = asTrimmedString(entry.id);
      const name = asTrimmedString(entry.name);
      if (!id || !name) {
        continue;
      }
      const createdAt = asTrimmedString(entry.createdAt);
      const updatedAt = asTrimmedString(entry.updatedAt);
      const revision = typeof entry.revision === "number" && entry.revision >= 0 ? entry.revision : 0;
      const project: Project = {
        id,
        name,
        client: asTrimmedString(entry.client),
        notes: asTrimmedString(entry.notes),
        createdAt: createdAt || new Date(0).toISOString(),
        updatedAt: updatedAt || createdAt || new Date(0).toISOString(),
        revision,
      };
      // Backward compatible: Phase 1 records have no `floors` key at all.
      const floors = parseFloors(entry.floors);
      if (floors) {
        project.floors = floors;
      }
      if (isRecord(entry.exportSettings)) {
        project.exportSettings = {
          includeFinish:
            typeof entry.exportSettings.includeFinish === "boolean"
              ? entry.exportSettings.includeFinish
              : undefined,
          includeCct:
            typeof entry.exportSettings.includeCct === "boolean"
              ? entry.exportSettings.includeCct
              : undefined,
        };
      }
      if (isRecord(entry.finalPageContent)) {
        project.finalPageContent = entry.finalPageContent as unknown as FinalPageContent;
      }
      projects.push(project);
    }
    return projects;
  } catch {
    return EMPTY_PROJECTS;
  }
}

export const DELETED_PROJECTS_KEY = "lumen.plan.deleted_projects.v1";

export function loadDeletedProjectIds(): Set<string> {
  if (typeof window === "undefined") {
    return new Set();
  }
  try {
    const raw = window.localStorage.getItem(DELETED_PROJECTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export function saveDeletedProjectIds(ids: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      DELETED_PROJECTS_KEY,
      JSON.stringify(Array.from(ids)),
    );
  } catch {
    // Ignore quota issues
  }
}

export function markProjectAsDeleted(id: string): void {
  const set = loadDeletedProjectIds();
  set.add(id);
  saveDeletedProjectIds(set);
}

export function clearDeletedProject(id: string): void {
  const set = loadDeletedProjectIds();
  if (set.has(id)) {
    set.delete(id);
    saveDeletedProjectIds(set);
  }
}

export function isProjectMarkedAsDeleted(id: string): boolean {
  return loadDeletedProjectIds().has(id);
}

/** Reads projects from local storage. Safe to call on the server (returns []). Automatically filters out deleted projects. */
export function loadProjects(): Project[] {
  if (typeof window === "undefined") {
    return EMPTY_PROJECTS;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = parseProjects(raw);
    const deletedIds = loadDeletedProjectIds();
    if (deletedIds.size === 0) {
      return parsed;
    }
    const filtered = parsed.filter((p) => !deletedIds.has(p.id));
    if (filtered.length !== parsed.length) {
      // Evict deleted projects from local storage
      saveProjects(filtered);
    }
    return filtered;
  } catch {
    // Storage unavailable (private mode, disabled, etc.)
    return EMPTY_PROJECTS;
  }
}

/** Persists projects to local storage. Fails silently when unavailable. */
export function saveProjects(projects: Project[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(projects));
  } catch {
    // Ignore quota / availability errors
  }
}

export function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Creates a new project entity from user input. */
export function buildProject(input: ProjectInput): Project {
  const now = new Date().toISOString();
  return {
    id: generateId("project"),
    name: input.name.trim(),
    client: input.client.trim(),
    notes: input.notes.trim(),
    createdAt: now,
    updatedAt: now,
    floors: [],
  };
}

/** Creates a new (empty) floor. */
export function buildFloor(name: string): Floor {
  return {
    id: generateId("floor"),
    name: name.trim() || "Untitled floor",
    fixtures: [],
  };
}

/** Finds a floor inside a project. */
export function findFloor(project: Project, floorId: string): Floor | undefined {
  return (project.floors ?? []).find((floor) => floor.id === floorId);
}

/** Updates top-level project metadata (name, client, notes). */
export function updateProjectDetails(
  project: Project,
  input: ProjectInput,
): Project {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    return project;
  }
  return {
    ...project,
    name: trimmedName,
    client: input.client.trim(),
    notes: input.notes.trim(),
  };
}

/** Renames a floor inside a project while preserving all floor data. */
export function renameFloor(
  project: Project,
  floorId: string,
  newName: string,
): Project {
  const trimmed = newName.trim();
  const currentFloors = project.floors ?? [];
  const nextFloors = currentFloors.map((floor) => {
    if (floor.id !== floorId) {
      return floor;
    }
    return { ...floor, name: trimmed };
  });
  return { ...project, floors: nextFloors };
}

export interface DeleteFloorResult {
  updatedProject: Project;
  deletedFloor: Floor | null;
  error?: string;
}

/**
 * Safely removes a floor from a project.
 * Enforces the rule that a project must contain at least one floor.
 */
export function deleteFloor(
  project: Project,
  floorId: string,
): DeleteFloorResult {
  const currentFloors = project.floors ?? [];
  if (currentFloors.length <= 1) {
    return {
      updatedProject: project,
      deletedFloor: null,
      error: "Projects must have at least one floor. You cannot delete the only remaining floor.",
    };
  }

  const target = currentFloors.find((f) => f.id === floorId);
  if (!target) {
    return {
      updatedProject: project,
      deletedFloor: null,
      error: "Floor not found in this project.",
    };
  }

  const nextFloors = currentFloors.filter((f) => f.id !== floorId);
  return {
    updatedProject: { ...project, floors: nextFloors },
    deletedFloor: target,
  };
}
