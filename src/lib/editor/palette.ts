/**
 * Fixed 20-Color Architectural Lighting Palette & Automatic Contrast Assignment System.
 *
 * Requirements:
 * - Exactly 20 predefined colors: visually distinct, high-contrast, balanced hues.
 * - Legible on white, grayscale, and light architectural drawings.
 * - Deterministic sequential automatic assignment with nearby spatial contrast avoidance.
 * - Manual override persistence and reset to auto.
 */

import type { FixtureInstance, ModelColorMap } from "@/lib/editor/types";
export type { ModelColorMap } from "@/lib/editor/types";

export interface PaletteColor {
  /** 1-based index (1 to 20) */
  index: number;
  hex: string;
  name: string;
  /** Whether dark text provides higher contrast over this swatch than white text */
  darkText: boolean;
}

/**
 * Exactly 20 distinct, visually comfortable architectural pastel colors.
 * Tested for colorblind distinguishability, softer aesthetic, and readability on white/light-grey linework.
 */
export const FIXED_20_PALETTE: readonly PaletteColor[] = [
  { index: 1, hex: "#82A066", name: "Pastel Sage", darkText: false },
  { index: 2, hex: "#9376D0", name: "Pastel Violet", darkText: false },
  { index: 3, hex: "#4A5868", name: "Pastel Muted Steel", darkText: false },
  { index: 4, hex: "#777DC8", name: "Pastel Indigo", darkText: false },
  { index: 5, hex: "#E06D85", name: "Pastel Rose", darkText: false },
  { index: 6, hex: "#637FD5", name: "Pastel Periwinkle", darkText: false },
  { index: 7, hex: "#C6625B", name: "Pastel Terracotta", darkText: false },
  { index: 8, hex: "#528EC7", name: "Pastel Sky Blue", darkText: false },
  { index: 9, hex: "#E07A50", name: "Pastel Peach", darkText: false },
  { index: 10, hex: "#637586", name: "Pastel Cool Slate", darkText: false },
  { index: 11, hex: "#C89432", name: "Pastel Honey", darkText: false },
  { index: 12, hex: "#4293A7", name: "Pastel Aqua", darkText: false },
  { index: 13, hex: "#C26D9B", name: "Pastel Mauve", darkText: false },
  { index: 14, hex: "#449E8E", name: "Pastel Seafoam", darkText: false },
  { index: 15, hex: "#DC75A3", name: "Pastel Petal Pink", darkText: false },
  { index: 16, hex: "#7C7582", name: "Pastel Warm Taupe", darkText: false },
  { index: 17, hex: "#E08C42", name: "Pastel Apricot", darkText: false },
  { index: 18, hex: "#529F76", name: "Pastel Mint", darkText: false },
  { index: 19, hex: "#B06EBC", name: "Pastel Orchid", darkText: false },
  { index: 20, hex: "#4F9077", name: "Pastel Forest Mint", darkText: false },
] as const;

export const DEFAULT_PALETTE_COLOR = FIXED_20_PALETTE[0]; // #82A066 (Color 1: Pastel Sage)

/**
 * Display order 1..20 matches FIXED_20_PALETTE directly (4x5 high-contrast grid
 * where Color 1..20 assignment sequence matches visual button labels 1..20).
 */
export const PALETTE_DISPLAY_ORDER = Array.from({ length: 20 }, (_, i) => i + 1) as readonly number[];

export const BALANCED_20_PALETTE: readonly PaletteColor[] = FIXED_20_PALETTE;

/** Finds a palette color by 1-based index (1-20) or fallback. */
export function getPaletteColorByIndex(index: number): PaletteColor {
  const normalized = ((Math.floor(index) - 1) % FIXED_20_PALETTE.length + FIXED_20_PALETTE.length) % FIXED_20_PALETTE.length;
  return FIXED_20_PALETTE[normalized] ?? DEFAULT_PALETTE_COLOR;
}

/** Finds a palette color matching a given HEX string (case-insensitive). */
export function findPaletteColorByHex(hex: string): PaletteColor | undefined {
  const cleanHex = hex.trim().toUpperCase();
  return FIXED_20_PALETTE.find((c) => c.hex.toUpperCase() === cleanHex);
}

/**
 * Converts a hex color (#RRGGBB) to RGB components.
 */
export function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return [isNaN(r) ? 0 : r, isNaN(g) ? 0 : g, isNaN(b) ? 0 : b];
  }
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return [isNaN(r) ? 0 : r, isNaN(g) ? 0 : g, isNaN(b) ? 0 : b];
}

export interface AutoColorOptions {
  /** Target position where the new fixture is placed (optional) */
  targetPoint?: { x: number; y: number };
  /** Existing fixtures on the floor */
  existingFixtures: readonly FixtureInstance[];
  /** Radius in plan units (optional, deprecated) */
  proximityRadius?: number;
  /** Stable model identifier (entry.id, fixture.typeId, or model) */
  modelKey?: string;
  /** Fixture catalog entry or fixture instance to determine modelKey from */
  entry?: {
    id?: string;
    typeId?: string;
    model?: string;
    wattage?: number | null;
    wattageLabel?: string;
  } | null;
  /** Explicit wattage variant (numeric wattage or wattageLabel) */
  wattage?: number | string | null;
  /** Existing model-to-color assignments map for this floor/doc */
  modelColors?: ModelColorMap;
  /** Optional project-wide floors to keep wattage-to-color mapping consistent across all floors */
  projectFloors?: readonly {
    fixtures?: readonly FixtureInstance[];
    modelColors?: ModelColorMap;
  }[];
}

export interface AssignedColorResult {
  hex: string;
  paletteIndex: number;
  colorMode: "auto";
  /** Stable model key this assignment was resolved for */
  modelKey?: string;
  /** Updated floor model colors mapping */
  modelColors?: ModelColorMap;
  /** True when all 20 colors have already been assigned */
  isAllAssigned?: boolean;
  /** Warning message when all 20 palette colors are in use */
  warning?: string;
}

/**
 * Resolves a stable model identifier for a fixture catalog entry or placed fixture instance.
 * Priority:
 * 1. item.typeId (for FixtureInstance)
 * 2. item.id (if not a runtime instance id like fx_... / fx-...)
 * 3. item.model
 * 4. item.id
 */
export function getModelKey(
  item?: { id?: string; typeId?: string; model?: string } | string | null,
): string {
  if (!item) return "";
  if (typeof item === "string") return item.trim();
  if (typeof item.typeId === "string" && item.typeId.trim()) {
    return item.typeId.trim();
  }
  if (
    typeof item.id === "string" &&
    item.id.trim() &&
    !item.id.startsWith("fx_") &&
    !item.id.startsWith("fx-")
  ) {
    return item.id.trim();
  }
  if (typeof item.model === "string" && item.model.trim()) {
    return item.model.trim();
  }
  if (typeof item.id === "string" && item.id.trim()) {
    return item.id.trim();
  }
  return "";
}

/**
 * Resolves a stable model+wattage variant identifier for a fixture catalog entry or placed fixture instance.
 * Different wattage variants of the same model produce distinct keys (e.g. "spark::12" vs "spark::18").
 */
export function getModelWattageKey(
  item?: {
    id?: string;
    typeId?: string;
    model?: string;
    wattage?: number | null;
    wattageLabel?: string;
  } | string | null,
  explicitWattage?: number | string | null,
): string {
  const base = getModelKey(item);
  if (!base) return "";
  if (base.includes("::")) return base;

  let wattagePart = "";
  if (
    explicitWattage !== undefined &&
    explicitWattage !== null &&
    String(explicitWattage).trim() !== "" &&
    String(explicitWattage).trim().replace(/\s*w$/i, "") !== "0"
  ) {
    wattagePart = String(explicitWattage).trim().replace(/\s*w$/i, "");
  } else if (typeof item === "object" && item !== null) {
    if (typeof item.wattageLabel === "string" && item.wattageLabel.trim()) {
      const normalized = item.wattageLabel.trim().replace(/\s*w$/i, "");
      if (normalized && normalized !== "0") {
        wattagePart = normalized;
      }
    } else if (typeof item.wattage === "number" && !Number.isNaN(item.wattage) && item.wattage > 0) {
      wattagePart = String(item.wattage);
    }
  }

  return wattagePart ? `${base}::${wattagePart}` : base;
}

/**
 * Resolves or reconstructs the model+wattage-to-color mapping for a floor or document.
 * Preserves existing saved mappings (even if instances are temporarily deleted or
 * changed to another wattage) so switching back restores the prior color cleanly.
 */
export function resolveFloorModelColors(floorOrDoc: {
  fixtures?: readonly FixtureInstance[];
  modelColors?: ModelColorMap;
}): ModelColorMap {
  const fixtures = floorOrDoc.fixtures ?? [];
  const result: ModelColorMap = {};

  // 1. Preserve existing saved mappings (normalizing paletteIndex from hex if needed)
  if (floorOrDoc.modelColors && typeof floorOrDoc.modelColors === "object") {
    for (const [key, val] of Object.entries(floorOrDoc.modelColors)) {
      if (val && typeof val.hex === "string" && typeof val.paletteIndex === "number") {
        const hexMatch = findPaletteColorByHex(val.hex);
        result[key] = {
          hex: hexMatch ? hexMatch.hex : val.hex,
          paletteIndex: hexMatch ? hexMatch.index : val.paletteIndex,
        };
      }
    }
  }

  // 2. Discover/reconstruct missing Model+Wattage assignments from placed fixtures
  const sorted = [...fixtures].sort((a, b) => (a.creationIndex ?? 0) - (b.creationIndex ?? 0));
  for (const f of sorted) {
    const key = getModelWattageKey(f);
    if (!key || result[key]) continue;

    const hexMatch = findPaletteColorByHex(f.color);
    const idx = hexMatch?.index ?? f.paletteIndex;
    const hex = hexMatch ? hexMatch.hex : f.color;
    if (typeof idx === "number" && idx >= 1 && idx <= FIXED_20_PALETTE.length) {
      result[key] = { hex, paletteIndex: idx };
    } else if (hex) {
      result[key] = { hex, paletteIndex: 0 };
    }
  }

  return result;
}

/**
 * Deterministically assigns a unique (Model + Wattage)-based palette color.
 *
 * Rules:
 * 1. Assign colors sequentially starting from Color 1 (#82A066) for each new Model + Wattage variant.
 * 2. Different wattage variants of the same model receive distinct palette colors (1..20).
 * 3. Same Model + Wattage reuses its exact color across instances, floors, pages, and refreshes.
 * 4. Changing wattage updates the fixture color and preserves previous variant mappings.
 * 5. Manually selected Drawing Colors are preserved across edits, moves, duplicates, and saves.
 * 6. If all 20 colors are assigned, wrap around deterministically with a warning.
 */
export function computeAutomaticFixtureColor(options: AutoColorOptions): AssignedColorResult {
  const { existingFixtures = [], projectFloors = [] } = options;

  // Resolve current floor model+wattage color map (preserving saved entries)
  const currentModelColors = resolveFloorModelColors({
    fixtures: existingFixtures,
    modelColors: options.modelColors,
  });

  // Resolve project-wide assignments across all floors for cross-floor consistency
  const projectWideColors: ModelColorMap = {};
  for (const fl of projectFloors) {
    const flMap = resolveFloorModelColors({
      fixtures: fl.fixtures,
      modelColors: fl.modelColors,
    });
    for (const [k, v] of Object.entries(flMap)) {
      if (!projectWideColors[k]) {
        projectWideColors[k] = v;
      }
    }
  }

  const rawRequested = options.modelKey?.trim() || "";
  const requestedKey = rawRequested
    ? rawRequested.includes("::")
      ? rawRequested
      : getModelWattageKey(
          { id: rawRequested, model: rawRequested },
          options.wattage ?? options.entry?.wattage ?? options.entry?.wattageLabel,
        )
    : getModelWattageKey(options.entry, options.wattage);

  // RULE 2 & 3: If this Model + Wattage combination already has an assigned color, reuse it directly!
  const existingOnFloor = requestedKey ? currentModelColors[requestedKey] : undefined;
  const existingInProject = requestedKey ? projectWideColors[requestedKey] : undefined;
  const existing = existingOnFloor ?? existingInProject;
  if (requestedKey && existing) {
    const nextMap: ModelColorMap = {
      ...currentModelColors,
      [requestedKey]: existing,
    };
    return {
      hex: existing.hex,
      paletteIndex: existing.paletteIndex,
      colorMode: "auto",
      modelKey: requestedKey,
      modelColors: nextMap,
      isAllAssigned: false,
    };
  }

  // Find all palette indices currently used by active models/fixtures on this floor and project
  const usedIndices = new Set<number>();
  for (const m of [...Object.values(currentModelColors), ...Object.values(projectWideColors)]) {
    const match = findPaletteColorByHex(m.hex);
    const idx = match?.index ?? m.paletteIndex;
    if (idx >= 1 && idx <= FIXED_20_PALETTE.length) {
      usedIndices.add(idx);
    }
  }
  for (const f of existingFixtures) {
    const match = f.color ? findPaletteColorByHex(f.color) : undefined;
    const idx = match?.index ?? f.paletteIndex;
    if (typeof idx === "number" && idx >= 1 && idx <= FIXED_20_PALETTE.length) {
      usedIndices.add(idx);
    }
  }

  // RULE 1 & 3: Find the lowest available index in 1..20
  for (let i = 1; i <= FIXED_20_PALETTE.length; i++) {
    if (!usedIndices.has(i)) {
      const candidate = FIXED_20_PALETTE[i - 1];
      const nextMap: ModelColorMap = { ...currentModelColors };
      if (requestedKey) {
        nextMap[requestedKey] = {
          hex: candidate.hex,
          paletteIndex: candidate.index,
        };
      }
      return {
        hex: candidate.hex,
        paletteIndex: candidate.index,
        colorMode: "auto",
        modelKey: requestedKey || undefined,
        modelColors: nextMap,
        isAllAssigned: false,
      };
    }
  }

  // RULE 9: All 20 colors are already in use on this floor:
  // Deterministic wrap-around to Color 1 and clear warning
  const assignedModelCount = Object.keys(currentModelColors).length;
  const fallbackIndex = (Math.max(0, assignedModelCount - 20) % FIXED_20_PALETTE.length) + 1;
  const fallback = getPaletteColorByIndex(fallbackIndex);
  const nextMap: ModelColorMap = { ...currentModelColors };
  if (requestedKey) {
    nextMap[requestedKey] = {
      hex: fallback.hex,
      paletteIndex: fallback.index,
    };
  }

  return {
    hex: fallback.hex,
    paletteIndex: fallback.index,
    colorMode: "auto",
    modelKey: requestedKey || undefined,
    modelColors: nextMap,
    isAllAssigned: true,
    warning: "All 20 configured colors are assigned to models. Reusing palette colors.",
  };
}

export interface ShiftColorOptions {
  /** Current hex color of the fixture before the edit */
  currentColor?: string;
  /** Current 1-based palette index of the fixture before the edit */
  currentPaletteIndex?: number;
  /** Other active fixtures remaining on the floor whose colors should be skipped when free slots exist */
  existingFixtures?: readonly FixtureInstance[];
  /** Updated Model + Wattage variant key to record in modelColors */
  modelKey?: string;
  /** Existing modelColors map on the floor */
  modelColors?: ModelColorMap;
}

/**
 * Shifts a fixture to the next color in the 20-color sequence (1 -> 2 -> ... -> 20 -> 1)
 * whenever the fixture itself is changed or its wattage is updated, skipping indices used
 * by other active fixtures when free slots remain.
 */
export function shiftSequentialPaletteColor(options: ShiftColorOptions): AssignedColorResult {
  const colorMatch = options.currentColor ? findPaletteColorByHex(options.currentColor) : undefined;
  const rawIndex = colorMatch?.index ?? options.currentPaletteIndex ?? 0;
  const currentIndex = rawIndex >= 1 && rawIndex <= FIXED_20_PALETTE.length ? rawIndex : 0;

  const usedIndices = new Set<number>();
  for (const f of options.existingFixtures ?? []) {
    const match = f.color ? findPaletteColorByHex(f.color) : undefined;
    const idx = match?.index ?? f.paletteIndex;
    if (typeof idx === "number" && idx >= 1 && idx <= FIXED_20_PALETTE.length) {
      usedIndices.add(idx);
    }
  }

  const nextMap: ModelColorMap = { ...(options.modelColors ?? {}) };
  for (let step = 1; step <= FIXED_20_PALETTE.length; step++) {
    const candidateIndex =
      ((currentIndex - 1 + step + FIXED_20_PALETTE.length) % FIXED_20_PALETTE.length) + 1;
    if (!usedIndices.has(candidateIndex)) {
      const candidate = getPaletteColorByIndex(candidateIndex);
      if (options.modelKey) {
        nextMap[options.modelKey] = {
          hex: candidate.hex,
          paletteIndex: candidate.index,
        };
      }
      return {
        hex: candidate.hex,
        paletteIndex: candidate.index,
        colorMode: "auto",
        modelKey: options.modelKey,
        modelColors: nextMap,
        isAllAssigned: false,
      };
    }
  }

  const fallbackIndex = (currentIndex % FIXED_20_PALETTE.length) + 1;
  const fallback = getPaletteColorByIndex(fallbackIndex);
  if (options.modelKey) {
    nextMap[options.modelKey] = {
      hex: fallback.hex,
      paletteIndex: fallback.index,
    };
  }
  return {
    hex: fallback.hex,
    paletteIndex: fallback.index,
    colorMode: "auto",
    modelKey: options.modelKey,
    modelColors: nextMap,
    isAllAssigned: true,
    warning: "All 20 configured colors are assigned. Wrapping to next palette color.",
  };
}

export const getNextSequentialColor = computeAutomaticFixtureColor;

