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
  { index: 1, hex: "#E06D85", name: "Pastel Rose", darkText: false },
  { index: 2, hex: "#E07A50", name: "Pastel Peach", darkText: false },
  { index: 3, hex: "#E08C42", name: "Pastel Apricot", darkText: false },
  { index: 4, hex: "#C89432", name: "Pastel Honey", darkText: false },
  { index: 5, hex: "#82A066", name: "Pastel Sage", darkText: false },
  { index: 6, hex: "#529F76", name: "Pastel Mint", darkText: false },
  { index: 7, hex: "#449E8E", name: "Pastel Seafoam", darkText: false },
  { index: 8, hex: "#4293A7", name: "Pastel Aqua", darkText: false },
  { index: 9, hex: "#528EC7", name: "Pastel Sky Blue", darkText: false },
  { index: 10, hex: "#637FD5", name: "Pastel Periwinkle", darkText: false },
  { index: 11, hex: "#777DC8", name: "Pastel Indigo", darkText: false },
  { index: 12, hex: "#9376D0", name: "Pastel Violet", darkText: false },
  { index: 13, hex: "#B06EBC", name: "Pastel Orchid", darkText: false },
  { index: 14, hex: "#C26D9B", name: "Pastel Mauve", darkText: false },
  { index: 15, hex: "#DC75A3", name: "Pastel Petal Pink", darkText: false },
  { index: 16, hex: "#C6625B", name: "Pastel Terracotta", darkText: false },
  { index: 17, hex: "#4F9077", name: "Pastel Forest Mint", darkText: false },
  { index: 18, hex: "#7C7582", name: "Pastel Warm Taupe", darkText: false },
  { index: 19, hex: "#637586", name: "Pastel Cool Slate", darkText: false },
  { index: 20, hex: "#4A5868", name: "Pastel Muted Steel", darkText: false },
] as const;

export const DEFAULT_PALETTE_COLOR = FIXED_20_PALETTE[0]; // #E06D85 (Color 1: Pastel Rose)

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
  entry?: { id?: string; typeId?: string; model?: string } | null;
  /** Existing model-to-color assignments map for this floor/doc */
  modelColors?: ModelColorMap;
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
 * Resolves or reconstructs the model-to-color mapping for a floor or document.
 * Only models active on the floor (or all existing assignments if floor is empty) are retained.
 */
export function resolveFloorModelColors(floorOrDoc: {
  fixtures?: readonly FixtureInstance[];
  modelColors?: ModelColorMap;
}): ModelColorMap {
  const fixtures = floorOrDoc.fixtures ?? [];
  const activeKeys = new Set(fixtures.map((f) => getModelKey(f)).filter(Boolean));

  const result: ModelColorMap = {};

  // 1. Preserve existing assignments if active on floor or if floor is currently empty
  if (floorOrDoc.modelColors && typeof floorOrDoc.modelColors === "object") {
    for (const [key, val] of Object.entries(floorOrDoc.modelColors)) {
      if (val && typeof val.hex === "string" && typeof val.paletteIndex === "number") {
        if (activeKeys.size === 0 || activeKeys.has(key)) {
          result[key] = { hex: val.hex, paletteIndex: val.paletteIndex };
        }
      }
    }
  }

  // 2. Discover/reconstruct missing model assignments from existing fixtures on the floor
  const sorted = [...fixtures].sort((a, b) => (a.creationIndex ?? 0) - (b.creationIndex ?? 0));
  for (const f of sorted) {
    const key = getModelKey(f);
    if (!key || result[key]) continue;

    let idx = f.paletteIndex;
    let hex = f.color;
    if (typeof idx !== "number" || idx < 1 || idx > FIXED_20_PALETTE.length) {
      const match = findPaletteColorByHex(hex);
      if (match) {
        idx = match.index;
        hex = match.hex;
      }
    }
    if (typeof idx === "number" && idx >= 1 && idx <= FIXED_20_PALETTE.length) {
      result[key] = { hex, paletteIndex: idx };
    }
  }

  return result;
}

/**
 * Deterministically assigns a model-based palette color for a fixture.
 *
 * Rules:
 * 1. Assign a color when a new distinct Fixture Model is first introduced on a floor.
 * 2. Every subsequent fixture instance of that same model must reuse its existing assigned color.
 * 3. When a different model is introduced, assign the next unused palette color (1..20).
 * 4. Do not assign colors based on instance count, position, proximity, random selection, or rendering order.
 * 5. Use a stable model identifier (entry.id or fixture.typeId, fallback to model), not editable display names.
 * 6. Different wattage variants of the same model must share the same color.
 * 7. Manually selected Drawing Colors (colorMode: "manual") must be preserved and never overwritten automatically.
 * 8. Deleting one instance must not change the color of other instances of that model.
 * 9. If all 20 colors are assigned to distinct models, show a clear warning rather than randomly reusing colors.
 */
export function computeAutomaticFixtureColor(options: AutoColorOptions): AssignedColorResult {
  const { existingFixtures = [] } = options;

  // Resolve current floor model color map
  const currentModelColors = resolveFloorModelColors({
    fixtures: existingFixtures,
    modelColors: options.modelColors,
  });

  const requestedKey =
    options.modelKey?.trim() ||
    getModelKey(options.entry) ||
    "";

  // RULE 2: If this model is already assigned a color on this floor, reuse it directly!
  if (requestedKey && currentModelColors[requestedKey]) {
    const existing = currentModelColors[requestedKey];
    return {
      hex: existing.hex,
      paletteIndex: existing.paletteIndex,
      colorMode: "auto",
      modelKey: requestedKey,
      modelColors: currentModelColors,
      isAllAssigned: false,
    };
  }

  // Find all palette indices currently used by active models/fixtures on this floor
  const usedIndices = new Set<number>();
  for (const m of Object.values(currentModelColors)) {
    if (m.paletteIndex >= 1 && m.paletteIndex <= FIXED_20_PALETTE.length) {
      usedIndices.add(m.paletteIndex);
    }
  }
  for (const f of existingFixtures) {
    if (typeof f.paletteIndex === "number" && f.paletteIndex >= 1 && f.paletteIndex <= FIXED_20_PALETTE.length) {
      usedIndices.add(f.paletteIndex);
    } else if (f.color) {
      const match = findPaletteColorByHex(f.color);
      if (match) {
        usedIndices.add(match.index);
      }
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

export const getNextSequentialColor = computeAutomaticFixtureColor;

