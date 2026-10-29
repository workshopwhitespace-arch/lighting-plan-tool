import type { SymbolType } from "@/lib/editor/types";

export interface FixtureLibraryEntry {
  id: string;
  family: string;
  model: string;
  description: string;
  wattage: number;
  finish: string;
  cct: string;
  color: string;
  symbol: SymbolType;
  imageUrl?: string;
  automationEligible: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export type FixtureLibraryInput = Omit<
  FixtureLibraryEntry,
  "id" | "createdAt" | "updatedAt" | "isArchived"
> & {
  isArchived?: boolean;
};

export const DEFAULT_LIBRARY_FIXTURES: readonly FixtureLibraryEntry[] = [
  {
    id: "dev-downlight-dl7",
    family: "Downlights",
    model: "DL-7W",
    description: "Recessed architectural LED downlight · 7 W",
    wattage: 7,
    finish: "White",
    cct: "3000K",
    color: "#F59E0B",
    symbol: "downlight",
    automationEligible: true,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-spotlight-sp12",
    family: "Track & Spotlights",
    model: "SP-12W",
    description: "Adjustable 3-circuit track spot · 12 W",
    wattage: 12,
    finish: "Black",
    cct: "3000K",
    color: "#1F2937",
    symbol: "spot",
    automationEligible: true,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-batten-ln18",
    family: "Linear Luminaires",
    model: "LN-18W",
    description: "Continuous linear profile luminaire · 18 W",
    wattage: 18,
    finish: "White",
    cct: "4000K",
    color: "#0EA5E9",
    symbol: "batten",
    automationEligible: true,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-emergency-em3",
    family: "Emergency & Safety",
    model: "EM-3W",
    description: "Maintained emergency exit bulkhead · 3 W",
    wattage: 3,
    finish: "White",
    cct: "6500K",
    color: "#10B981",
    symbol: "emergency",
    automationEligible: false,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "dev-floodlight-fl30",
    family: "Exterior & Facade",
    model: "FL-30W",
    description: "IP66 outdoor wide-angle floodlight · 30 W",
    wattage: 30,
    finish: "Grey",
    cct: "5000K",
    color: "#8B5CF6",
    symbol: "flood",
    automationEligible: true,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "lib-downlight-dl15",
    family: "Downlights",
    model: "DL-15W Pro",
    description: "High-output commercial LED downlight · 15 W",
    wattage: 15,
    finish: "White",
    cct: "4000K",
    color: "#EC4899",
    symbol: "downlight",
    automationEligible: true,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "lib-linear-cove24",
    family: "Linear Luminaires",
    model: "COVE-24W",
    description: "High CRI concealed architectural cove light · 24 W",
    wattage: 24,
    finish: "White",
    cct: "2700K",
    color: "#D97706",
    symbol: "batten",
    automationEligible: true,
    isArchived: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
] as const;

export const FIXTURE_STORAGE_KEY = "lumen.plan.fixtures.v1";

const VALID_SYMBOLS = new Set<SymbolType>(["downlight", "spot", "batten", "emergency", "flood"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asTrimmedString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value.trim() : fallback;
}

function asFiniteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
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
  const symbol: SymbolType = VALID_SYMBOLS.has(symbolRaw as SymbolType)
    ? (symbolRaw as SymbolType)
    : "downlight";

  const color = asTrimmedString(raw.color, "#F59E0B");
  const finish = asTrimmedString(raw.finish, "White");
  const cct = asTrimmedString(raw.cct, "3000K");
  const family = asTrimmedString(raw.family, "General");
  const description = asTrimmedString(raw.description, `${model} · ${finish}`);
  const wattage = Math.max(0, asFiniteNumber(raw.wattage, 10));
  const automationEligible = Boolean(raw.automationEligible);
  const isArchived = Boolean(raw.isArchived);
  const createdAt = asTrimmedString(raw.createdAt, new Date().toISOString());
  const updatedAt = asTrimmedString(raw.updatedAt, createdAt);
  const imageUrl = asTrimmedString(raw.imageUrl);

  return {
    id,
    family,
    model,
    description,
    wattage,
    finish,
    cct,
    color: color.startsWith("#") ? color : `#${color}`,
    symbol,
    imageUrl: imageUrl || undefined,
    automationEligible,
    isArchived,
    createdAt,
    updatedAt,
  };
}

export function parseFixtureLibrary(raw: string | null): FixtureLibraryEntry[] {
  if (!raw) {
    return [...DEFAULT_LIBRARY_FIXTURES];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [...DEFAULT_LIBRARY_FIXTURES];
    }
    const fixtures: FixtureLibraryEntry[] = [];
    for (const item of parsed) {
      const fixture = parseFixtureLibraryEntry(item);
      if (fixture) {
        fixtures.push(fixture);
      }
    }
    return fixtures.length > 0 ? fixtures : [...DEFAULT_LIBRARY_FIXTURES];
  } catch {
    return [...DEFAULT_LIBRARY_FIXTURES];
  }
}

export function loadFixtureLibrary(): FixtureLibraryEntry[] {
  if (typeof window === "undefined") {
    return [...DEFAULT_LIBRARY_FIXTURES];
  }
  try {
    const raw = window.localStorage.getItem(FIXTURE_STORAGE_KEY);
    return parseFixtureLibrary(raw);
  } catch {
    return [...DEFAULT_LIBRARY_FIXTURES];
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
  return {
    ...input,
    id,
    description: input.description || `${input.model} · ${input.finish}`,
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
    createdAt: now,
    updatedAt: now,
  };
}
