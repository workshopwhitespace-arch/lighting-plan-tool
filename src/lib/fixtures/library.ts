export type { SymbolType } from "@/lib/editor/types";
import type { SymbolType } from "@/lib/editor/types";

/**
 * Canonical fixture series.
 *
 * Seven canonical series in strict order as required by the technical
 * specification. They are the single source of truth across the fixture library,
 * catalog filters, sorting, grouping and migration.
 */
export const FIXTURE_SERIES = [
  "01 THEO SERIES",
  "02 MIKRO SERIES",
  "03 NOWA SERIES",
  "04 SIGNATURE SERIES",
  "05 CLASSIC SERIES",
  "06 CORE SERIES",
  "07 LUNAR STRIPS AND DRIVERS",
] as const;

export type FixtureSeries = (typeof FIXTURE_SERIES)[number];

export const DEFAULT_FIXTURE_SERIES: FixtureSeries = "01 THEO SERIES";

export const FIXTURE_SYMBOLS = [
  "trimless",
  "cob",
  "square_cob",
  "rectangle_cob",
  "downlight",
  "surface",
  "magnetic_track",
  "wall_washer",
  "laser_blade",
  "belt_light",
] as const;

export const SYMBOL_OPTIONS: readonly { value: SymbolType; label: string }[] = [
  { value: "trimless", label: "TRIMLESS" },
  { value: "cob", label: "COB" },
  { value: "square_cob", label: "SQUARE COB" },
  { value: "rectangle_cob", label: "RECTENGLE COB" },
  { value: "downlight", label: "DOWN LIGHT" },
  { value: "surface", label: "SURFACE LIGHT" },
  { value: "magnetic_track", label: "MAGNETIC TRACK LIGHT" },
  { value: "wall_washer", label: "WALL WASHER" },
  { value: "laser_blade", label: "LASER BLADE (LINEAR LIGHT)" },
  { value: "belt_light", label: "BELT SERIES LIGHT" },
] as const;

export function formatSymbolLabel(symbol?: SymbolType | string): string {
  if (!symbol) return "DOWN LIGHT";
  const found = SYMBOL_OPTIONS.find((opt) => opt.value === symbol);
  if (found) return found.label;
  const normalized = normalizeSymbolType(symbol);
  const match = SYMBOL_OPTIONS.find((opt) => opt.value === normalized);
  return match ? match.label : String(symbol).toUpperCase();
}

export interface FixtureLibraryEntry {
  id: string;
  /** Required product series. One of the six canonical series. */
  series: FixtureSeries;
  /**
   * Legacy category mirror. Older records and the Supabase `family` column
   * still use this field; new records mirror `series` into it so existing
   * family filters keep working without inventing a second taxonomy.
   */
  family: string;
  model: string;
  description: string;
  /** All wattage variants offered by this model, ascending and unique. */
  wattages: number[];
  /** Optional formatted display labels for multiplier variants (e.g. { 14: "7 × 2W" }). */
  wattageLabels?: Record<number, string>;
  symbol: SymbolType;
  /**
   * Optional remote/legacy product image URL. Locally uploaded images are
   * stored as blobs in IndexedDB (see `fixture-images.ts`) and are not
   * serialised into localStorage.
   */
  imageUrl?: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FixtureLibraryInput {
  series: FixtureSeries;
  family?: string;
  model: string;
  description?: string;
  wattages?: number[];
  wattageLabels?: Record<number, string>;
  symbol: SymbolType;
  imageUrl?: string;
  isArchived?: boolean;
}

export const DEFAULT_LIBRARY_FIXTURES: readonly FixtureLibraryEntry[] = [
  {
    id: "dev-downlight-dl7",
    series: "01 THEO SERIES",
    family: "01 THEO SERIES",
    model: "DL-7W",
    description: "Recessed architectural LED downlight · 7 W, 10 W, 12 W",
    wattages: [7, 10, 12],
    symbol: "downlight",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-spotlight-sp12",
    series: "02 MIKRO SERIES",
    family: "02 MIKRO SERIES",
    model: "SP-12W",
    description: "Architectural compact COB spotlight · 12 W, 15 W",
    wattages: [12, 15],
    symbol: "cob",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-batten-ln18",
    series: "03 NOWA SERIES",
    family: "03 NOWA SERIES",
    model: "LN-18W",
    description: "Linear architectural multi-cell downlight · 18 W, 24 W, 30 W",
    wattages: [18, 24, 30],
    symbol: "laser_blade",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-emergency-em3",
    series: "04 SIGNATURE SERIES",
    family: "04 SIGNATURE SERIES",
    model: "EM-3W",
    description: "Architectural surface emergency / wall luminaire · 3 W, 5 W, 7 W",
    wattages: [3, 5, 7],
    symbol: "surface",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-floodlight-fl30",
    series: "05 CLASSIC SERIES",
    family: "05 CLASSIC SERIES",
    model: "FL-30W",
    description: "Asymmetric architectural wall washer · 30 W, 40 W, 50 W",
    wattages: [30, 40, 50],
    symbol: "wall_washer",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "lib-track-tr24",
    series: "06 CORE SERIES",
    family: "06 CORE SERIES",
    model: "TR-24W",
    description: "Magnetic track light system module · 24 W, 30 W, 36 W",
    wattages: [24, 30, 36],
    symbol: "magnetic_track",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "lib-trimless-tl10",
    series: "04 SIGNATURE SERIES",
    family: "04 SIGNATURE SERIES",
    model: "TL-10W",
    description: "Flush architectural plaster-in trimless downlight · 10 W, 15 W",
    wattages: [10, 15],
    symbol: "trimless",
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
] as const;

export const FIXTURE_STORAGE_KEY = "lumen.plan.fixtures.v1";

export const VALID_SYMBOLS = new Set<SymbolType>([
  "trimless",
  "cob",
  "square_cob",
  "rectangle_cob",
  "downlight",
  "surface",
  "magnetic_track",
  "wall_washer",
  "laser_blade",
  "belt_light",
  "spot",
  "batten",
  "emergency",
  "flood",
]);

const LEGACY_SYMBOL_MAP: Record<string, SymbolType> = {
  trimless: "trimless",
  cob: "cob",
  spot: "cob",
  spotlight: "cob",
  spotlights: "cob",
  square_cob: "square_cob",
  "square cob": "square_cob",
  square: "square_cob",
  rectangle_cob: "rectangle_cob",
  rectengle_cob: "rectangle_cob",
  "rectangle cob": "rectangle_cob",
  "rectengle cob": "rectangle_cob",
  rectangle: "rectangle_cob",
  rectengle: "rectangle_cob",
  downlight: "downlight",
  "down light": "downlight",
  down_light: "downlight",
  surface: "surface",
  "surface light": "surface",
  surface_light: "surface",
  emergency: "surface",
  "magnetic track light": "magnetic_track",
  magnetic_track: "magnetic_track",
  track: "magnetic_track",
  "wall washer": "wall_washer",
  wall_washer: "wall_washer",
  flood: "wall_washer",
  floodlight: "wall_washer",
  "laser blade (linear light)": "laser_blade",
  "laser blade": "laser_blade",
  laser_blade: "laser_blade",
  batten: "laser_blade",
  linear: "laser_blade",
  "belt series light": "belt_light",
  "belt light": "belt_light",
  belt_light: "belt_light",
  belt: "belt_light",
};

export function inferModelSymbol(model: string, existingSymbol: SymbolType): SymbolType {
  const m = model.trim().toUpperCase();
  if (m === "TITAN SQUARE" || m === "SORA SQUARE") {
    return "square_cob";
  }
  if (m === "SORA LINER" || m === "SORA LINEAR") {
    return "rectangle_cob";
  }
  return existingSymbol;
}

export function normalizeSymbolType(raw: unknown): SymbolType {
  const str = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (LEGACY_SYMBOL_MAP[str]) {
    return LEGACY_SYMBOL_MAP[str];
  }
  return VALID_SYMBOLS.has(str as SymbolType) ? (str as SymbolType) : "downlight";
}

/**
 * Maps modern canonical symbols to legacy symbols for backward compatibility with
 * database check constraints: check (symbol in ('downlight', 'spot', 'batten', 'emergency', 'flood'))
 */
export const CANONICAL_TO_LEGACY_SYMBOL_MAP: Record<
  SymbolType,
  "downlight" | "spot" | "batten" | "emergency" | "flood"
> = {
  downlight: "downlight",
  cob: "spot",
  square_cob: "spot",
  rectangle_cob: "spot",
  laser_blade: "batten",
  belt_light: "batten",
  surface: "emergency",
  wall_washer: "flood",
  magnetic_track: "spot",
  trimless: "downlight",
  spot: "spot",
  batten: "batten",
  emergency: "emergency",
  flood: "flood",
};

export function toLegacyDatabaseSymbol(
  symbol: SymbolType | string,
): "downlight" | "spot" | "batten" | "emergency" | "flood" {
  const normalized = normalizeSymbolType(symbol);
  return CANONICAL_TO_LEGACY_SYMBOL_MAP[normalized] ?? "downlight";
}

/**
 * Legacy family names that appeared in older libraries or suggestions mapped
 * to the six canonical series.
 */
const LEGACY_SERIES_ALIASES: Record<string, FixtureSeries> = {
  "01": "01 THEO SERIES",
  "1": "01 THEO SERIES",
  theo: "01 THEO SERIES",
  "theo series": "01 THEO SERIES",
  "01 theo": "01 THEO SERIES",
  "01 theo series": "01 THEO SERIES",
  downlight: "01 THEO SERIES",
  downlights: "01 THEO SERIES",

  "02": "02 MIKRO SERIES",
  "2": "02 MIKRO SERIES",
  mikro: "02 MIKRO SERIES",
  "mikro series": "02 MIKRO SERIES",
  "02 mikro": "02 MIKRO SERIES",
  "02 mikro series": "02 MIKRO SERIES",
  spot: "02 MIKRO SERIES",
  spotlight: "02 MIKRO SERIES",
  spotlights: "02 MIKRO SERIES",
  "track & spotlights": "02 MIKRO SERIES",
  track: "02 MIKRO SERIES",

  "03": "03 NOWA SERIES",
  "3": "03 NOWA SERIES",
  nowa: "03 NOWA SERIES",
  "nowa series": "03 NOWA SERIES",
  "03 nowa": "03 NOWA SERIES",
  "03 nowa series": "03 NOWA SERIES",
  linear: "03 NOWA SERIES",
  "linear luminaires": "03 NOWA SERIES",
  "cove & indirect": "03 NOWA SERIES",
  cove: "03 NOWA SERIES",

  "04": "04 SIGNATURE SERIES",
  "4": "04 SIGNATURE SERIES",
  signature: "04 SIGNATURE SERIES",
  "signature series": "04 SIGNATURE SERIES",
  "04 signature": "04 SIGNATURE SERIES",
  "04 signature series": "04 SIGNATURE SERIES",
  emergency: "04 SIGNATURE SERIES",
  "emergency & safety": "04 SIGNATURE SERIES",

  "05": "05 CLASSIC SERIES",
  "5": "05 CLASSIC SERIES",
  classic: "05 CLASSIC SERIES",
  "classic series": "05 CLASSIC SERIES",
  "05 classic": "05 CLASSIC SERIES",
  "05 classic series": "05 CLASSIC SERIES",
  exterior: "05 CLASSIC SERIES",
  "exterior & facade": "05 CLASSIC SERIES",
  facade: "05 CLASSIC SERIES",

  "06": "06 CORE SERIES",
  "6": "06 CORE SERIES",
  core: "06 CORE SERIES",
  "core series": "06 CORE SERIES",
  "06 core": "06 CORE SERIES",
  "06 core series": "06 CORE SERIES",
  pendant: "06 CORE SERIES",
  pendants: "06 CORE SERIES",
  "pendants & decorative": "06 CORE SERIES",
  decorative: "06 CORE SERIES",

  "07": "07 LUNAR STRIPS AND DRIVERS",
  "7": "07 LUNAR STRIPS AND DRIVERS",
  lunar: "07 LUNAR STRIPS AND DRIVERS",
  "lunar series": "07 LUNAR STRIPS AND DRIVERS",
  "07 lunar": "07 LUNAR STRIPS AND DRIVERS",
  "07 lunar series": "07 LUNAR STRIPS AND DRIVERS",
  "lunar strips": "07 LUNAR STRIPS AND DRIVERS",
  "lunar strips and drivers": "07 LUNAR STRIPS AND DRIVERS",
  "07 lunar strips": "07 LUNAR STRIPS AND DRIVERS",
  "07 lunar strips and drivers": "07 LUNAR STRIPS AND DRIVERS",
  strips: "07 LUNAR STRIPS AND DRIVERS",
  "strips and drivers": "07 LUNAR STRIPS AND DRIVERS",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asTrimmedString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

/** Resolves a user/legacy value to one of the six canonical series. */
export function normalizeSeries(value: unknown): FixtureSeries {
  const raw = asTrimmedString(value);
  if (!raw) {
    return DEFAULT_FIXTURE_SERIES;
  }
  const exact = FIXTURE_SERIES.find(
    (series) => series.toLowerCase() === raw.toLowerCase(),
  );
  if (exact) {
    return exact;
  }
  return LEGACY_SERIES_ALIASES[raw.toLowerCase()] ?? DEFAULT_FIXTURE_SERIES;
}

/**
 * Normalises a wattage list: accepts a single number, numeric strings, or an
 * array of either. Keeps only positive finite values, sorts ascending and
 * removes duplicates.
 */
export function normalizeWattages(value: unknown): number[] {
  const values = Array.isArray(value) ? value : [value];
  const seen = new Set<number>();
  for (const item of values) {
    const parsed = typeof item === "string" ? Number(item) : item;
    if (typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0) {
      seen.add(Math.round(parsed * 100) / 100);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/** Formats all wattage variants for display, e.g. "5 W, 7 W, 9 W" or "7 × 2W". */
export function formatWattages(
  wattages: readonly number[],
  labels?: Record<number, string>,
): string {
  if (!wattages || wattages.length === 0) return "";
  return wattages.map((value) => labels?.[value] ?? `${value} W`).join(", ");
}

/** Extracts positive wattage numbers from text patterns like "7 W, 12 W, 18 W". */
export function extractWattagesFromText(text: string): number[] {
  if (!text) return [];
  const matches = text.match(/\b\d+(?:\.\d+)?\s*W\b/gi);
  if (!matches) return [];
  const numbers = matches.map((m) => parseFloat(m));
  return normalizeWattages(numbers);
}

export function parseFixtureLibraryEntry(raw: unknown): FixtureLibraryEntry | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = asTrimmedString(raw.id);
  const model = asTrimmedString(raw.model);
  if (!id || !model) {
    return null;
  }
  const symbolRaw = asTrimmedString(raw.symbol);
  const symbol: SymbolType = inferModelSymbol(model, normalizeSymbolType(symbolRaw));

  const series = normalizeSeries(raw.series ?? raw.family);
  const family = asTrimmedString(raw.family, series);

  // Extract wattages with full fidelity across array, JSON cct payload, description, and scalar
  let wattages: number[] = [];
  let wattageLabels: Record<number, string> | undefined = undefined;

  if (isRecord(raw.wattageLabels)) {
    wattageLabels = {};
    for (const [k, v] of Object.entries(raw.wattageLabels)) {
      const num = Number(k);
      if (Number.isFinite(num) && typeof v === "string") {
        wattageLabels[num] = v;
      }
    }
  }

  let hasExplicitWattages = false;
  if (Array.isArray(raw.wattages)) {
    wattages = normalizeWattages(raw.wattages);
    hasExplicitWattages = true;
  } else if (raw.wattages !== undefined && raw.wattages !== null) {
    wattages = normalizeWattages(raw.wattages);
    hasExplicitWattages = true;
  } else if (typeof raw.cct === "string" && raw.cct.startsWith("{")) {
    try {
      const parsedCct = JSON.parse(raw.cct);
      if (Array.isArray(parsedCct.wattages)) {
        wattages = normalizeWattages(parsedCct.wattages);
        hasExplicitWattages = true;
      }
      if (isRecord(parsedCct.wattageLabels)) {
        wattageLabels = { ...(wattageLabels ?? {}), ...parsedCct.wattageLabels };
      }
    } catch {
      // Ignore JSON parse error
    }
  }

  if (!hasExplicitWattages) {
    if (typeof raw.description === "string") {
      const extracted = extractWattagesFromText(raw.description);
      if (extracted.length > 0) {
        wattages = extracted;
      }
    }
    if (wattages.length === 0 && raw.wattage !== undefined && raw.wattage !== null && Number(raw.wattage) > 0) {
      wattages = normalizeWattages(raw.wattage);
    }
  }

  const formattedWatts = formatWattages(wattages, wattageLabels);
  const defaultDesc = formattedWatts ? `${model} · ${formattedWatts}` : `${model} · ${series}`;
  const description = asTrimmedString(raw.description, defaultDesc);

  const isArchived = Boolean(raw.isArchived);
  const createdAt = asTrimmedString(raw.createdAt, new Date().toISOString());
  const updatedAt = asTrimmedString(raw.updatedAt, createdAt);
  const imageUrl = asTrimmedString(raw.imageUrl);

  return {
    id,
    series,
    family: family || series,
    model,
    description,
    wattages,
    wattageLabels,
    symbol,
    imageUrl: imageUrl || undefined,
    isArchived,
    createdAt,
    updatedAt,
  };
}

export const STARTER_FIXTURE_IDS = new Set<string>(
  DEFAULT_LIBRARY_FIXTURES.map((f) => f.id),
);

/**
 * Fixture models marked for removal per cleanup specification.
 * Any entry matching these model names (case-insensitive) is purged.
 */
export const CLEANUP_DELETED_MODELS = new Set<string>([
  "qa multi-watt test",
  "dl-7wfgmdfgm",
  "dl-15w pro",
]);

export function parseFixtureLibrary(raw: string | null): FixtureLibraryEntry[] {
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const fixtures: FixtureLibraryEntry[] = [];
    for (const item of parsed) {
      const fixture = parseFixtureLibraryEntry(item);
      if (
        fixture &&
        !STARTER_FIXTURE_IDS.has(fixture.id) &&
        !CLEANUP_DELETED_MODELS.has(fixture.model.trim().toLowerCase())
      ) {
        fixtures.push(fixture);
      }
    }
    return fixtures;
  } catch {
    return [];
  }
}

export function loadFixtureLibrary(): FixtureLibraryEntry[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(FIXTURE_STORAGE_KEY);
    const parsed = parseFixtureLibrary(raw);
    // If starter fixtures or cleanup models existed in localStorage, clean them out permanently
    if (raw !== null) {
      try {
        const json = JSON.parse(raw);
        if (
          Array.isArray(json) &&
          json.some(
            (item) =>
              isRecord(item) &&
              (STARTER_FIXTURE_IDS.has(String(item.id)) ||
                CLEANUP_DELETED_MODELS.has(String(item.model ?? "").trim().toLowerCase())),
          )
        ) {
          saveFixtureLibrary(parsed);
        }
      } catch {
        // Ignore read errors
      }
    }
    return parsed;
  } catch {
    return [];
  }
}

export function saveFixtureLibrary(fixtures: readonly FixtureLibraryEntry[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(FIXTURE_STORAGE_KEY, JSON.stringify(fixtures));
  } catch {
    // Ignore storage quota errors
  }
}

export function createFixtureVariant(input: FixtureLibraryInput): FixtureLibraryEntry {
  const now = new Date().toISOString();
  const id = `fix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const wattages = normalizeWattages(input.wattages);
  const series = normalizeSeries(input.series);
  const family = (input.family ?? "").trim() || series;
  const imageUrl = (input.imageUrl ?? "").trim();
  const symbol = inferModelSymbol(input.model, input.symbol);
  return {
    id,
    series,
    family,
    model: input.model.trim(),
    description:
      (input.description ?? "").trim() ||
      `${input.model.trim()} · ${wattages.length > 0 ? formatWattages(wattages, input.wattageLabels) : series}`,
    wattages,
    wattageLabels: input.wattageLabels,
    symbol,
    ...(imageUrl ? { imageUrl } : {}),
    isArchived: input.isArchived ?? false,
    createdAt: now,
    updatedAt: now,
  };
}

export function duplicateFixtureVariant(
  original: FixtureLibraryEntry,
  newName?: string,
): FixtureLibraryEntry {
  const now = new Date().toISOString();
  const id = `fix_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    ...original,
    id,
    model: newName ?? `${original.model} (Copy)`,
    wattages: [...original.wattages],
    wattageLabels: original.wattageLabels ? { ...original.wattageLabels } : undefined,
    symbol: inferModelSymbol(newName ?? original.model, original.symbol),
    createdAt: now,
    updatedAt: now,
  };
}
