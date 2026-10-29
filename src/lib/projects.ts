import type { FixtureInstance } from "@/lib/editor/types";

export interface Project {
  id: string;
  name: string;
  client: string;
  notes: string;
  /** ISO timestamp */
  createdAt: string;
  /**
   * Floors of the project (Phase 2). Optional so Phase 1 records keep
   * parsing unchanged; treat a missing/empty array as "no floors yet".
   */
  floors?: Floor[];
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
}

export interface Floor {
  id: string;
  name: string;
  /** Background drawing metadata (bytes are session-only). */
  background?: FloorBackground;
  /** Fixture layout in plan units. */
  fixtures: FixtureInstance[];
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

const VALID_SYMBOLS = new Set(["downlight", "spot", "batten", "emergency", "flood"]);

function parseFixture(raw: unknown): FixtureInstance | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = asTrimmedString(raw.id);
  const typeId = asTrimmedString(raw.typeId);
  if (!id || !typeId) {
    return null;
  }
  const symbol = asTrimmedString(raw.symbol);
  const isAutomated = typeof raw.isAutomated === "boolean" ? raw.isAutomated : undefined;
  return {
    id,
    typeId,
    model: asTrimmedString(raw.model) || typeId,
    wattage: asFiniteNumber(raw.wattage),
    finish: asTrimmedString(raw.finish),
    cct: asTrimmedString(raw.cct),
    color: asTrimmedString(raw.color) || "#F59E0B",
    symbol: (VALID_SYMBOLS.has(symbol) ? symbol : "downlight") as FixtureInstance["symbol"],
    x: asFiniteNumber(raw.x),
    y: asFiniteNumber(raw.y),
    ...(isAutomated !== undefined ? { isAutomated } : {}),
  };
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
  return background;
}

function parseFloor(raw: unknown): Floor | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = asTrimmedString(raw.id);
  const name = asTrimmedString(raw.name);
  if (!id || !name) {
    return null;
  }
  const fixtures: FixtureInstance[] = [];
  if (Array.isArray(raw.fixtures)) {
    for (const entry of raw.fixtures) {
      const fixture = parseFixture(entry);
      if (fixture) {
        fixtures.push(fixture);
      }
    }
  }
  const floor: Floor = { id, name, fixtures };
  const background = parseBackground(raw.background);
  if (background) {
    floor.background = background;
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
      const project: Project = {
        id,
        name,
        client: asTrimmedString(entry.client),
        notes: asTrimmedString(entry.notes),
        createdAt: createdAt || new Date(0).toISOString(),
      };
      // Backward compatible: Phase 1 records have no `floors` key at all.
      const floors = parseFloors(entry.floors);
      if (floors) {
        project.floors = floors;
      }
      projects.push(project);
    }
    return projects;
  } catch {
    return EMPTY_PROJECTS;
  }
}

/** Reads projects from local storage. Safe to call on the server (returns []). */
export function loadProjects(): Project[] {
  if (typeof window === "undefined") {
    return EMPTY_PROJECTS;
  }
  try {
    return parseProjects(window.localStorage.getItem(STORAGE_KEY));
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

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Creates a new project entity from user input. */
export function buildProject(input: ProjectInput): Project {
  return {
    id: generateId("project"),
    name: input.name.trim(),
    client: input.client.trim(),
    notes: input.notes.trim(),
    createdAt: new Date().toISOString(),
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
