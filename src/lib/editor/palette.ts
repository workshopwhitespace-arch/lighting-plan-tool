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
  /** Optional project-wide floors to keep wattage-to-color mapping and sequence consistent across all floors */
  projectFloors?: readonly {
    fixtures?: readonly FixtureInstance[];
    modelColors?: ModelColorMap;
    colorSequence?: number;
  }[];
  /** Explicit monotonic sequence counter of the last assigned drawing color */
  lastColorSequence?: number;
  /** Project-wide monotonic color sequence counter */
  projectColorSequence?: number;
}

export interface AssignedColorResult {
  hex: string;
  paletteIndex: number;
  colorMode: "auto";
  /** Stable model key this assignment was resolved for */
  modelKey?: string;
  /** Updated floor model colors mapping */
  modelColors?: ModelColorMap;
  /** Updated monotonic sequence counter after this assignment */
  nextColorSequence?: number;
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
    wattages?: readonly number[];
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
    } else if (
      Array.isArray(item.wattages) &&
      item.wattages.length > 0 &&
      typeof item.wattages[0] === "number" &&
      item.wattages[0] > 0
    ) {
      wattagePart = String(item.wattages[0]);
    }
  }

  return wattagePart ? `${base}::${wattagePart}` : base;
}

/**
 * Resolves or reconstructs the active model+wattage-to-color mapping for a floor or document.
 * Prunes abandoned variant keys (whose fixture instances were all deleted, replaced, or changed
 * to another wattage) so re-adding an abandoned variant advances cleanly in sequence rather than
 * jumping backward to an old color.
 */
export function resolveFloorModelColors(floorOrDoc: {
  fixtures?: readonly FixtureInstance[];
  modelColors?: ModelColorMap;
}): ModelColorMap {
  const fixtures = floorOrDoc.fixtures ?? [];
  const activeKeys = new Set<string>();
  for (const f of fixtures) {
    const key = getModelWattageKey(f);
    if (key) {
      activeKeys.add(key);
    }
  }

  const result: ModelColorMap = {};

  // 1. Preserve existing saved mappings ONLY for Model+Wattage variants actively present on this floor
  if (floorOrDoc.modelColors && typeof floorOrDoc.modelColors === "object") {
    for (const [key, val] of Object.entries(floorOrDoc.modelColors)) {
      if (!activeKeys.has(key)) continue;
      if (val && typeof val.hex === "string" && typeof val.paletteIndex === "number") {
        const hexMatch = findPaletteColorByHex(val.hex);
        result[key] = {
          hex: hexMatch ? hexMatch.hex : val.hex,
          paletteIndex: hexMatch ? hexMatch.index : val.paletteIndex,
        };
      }
    }
  }

  // 2. Discover/reconstruct missing Model+Wattage assignments from placed auto-colored fixtures
  const sorted = [...fixtures].sort((a, b) => (a.creationIndex ?? 0) - (b.creationIndex ?? 0));
  for (const f of sorted) {
    if (f.colorMode === "manual") continue;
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
 * Resolves the highest deterministic color sequence number assigned so far so the next
 * color always advances sequentially (lastAssignedSequence + 1 -> 1..20..1) without
 * scanning gaps backwards, using array indices, timestamps, randomness, or manual swatches.
 */
export function resolveLastColorSequence(options: {
  explicitSequence?: number;
  projectColorSequence?: number;
  currentPaletteIndex?: number;
  currentColorMode?: "auto" | "manual";
  existingFixtures?: readonly FixtureInstance[];
  modelColors?: ModelColorMap;
  projectFloors?: readonly {
    fixtures?: readonly FixtureInstance[];
    modelColors?: ModelColorMap;
    colorSequence?: number;
  }[];
}): number {
  let maxSeq = 0;
  const bump = (candidate: number | undefined) => {
    if (typeof candidate === "number" && Number.isFinite(candidate) && candidate > maxSeq) {
      maxSeq = Math.floor(candidate);
    }
  };

  bump(options.projectColorSequence);
  bump(options.explicitSequence);

  if (options.currentColorMode !== "manual") {
    bump(options.currentPaletteIndex);
  }

  const recordAutoOnlyMapMax = (
    map: ModelColorMap | undefined,
    fixtures: readonly FixtureInstance[] | undefined,
  ) => {
    if (!map) return;
    const manualKeys = new Set<string>();
    const activeKeys = new Set<string>();
    for (const f of fixtures ?? []) {
      const k = getModelWattageKey(f);
      if (!k) continue;
      activeKeys.add(k);
      if (f.colorMode === "manual") {
        manualKeys.add(k);
      }
    }
    for (const [key, entry] of Object.entries(map)) {
      if (manualKeys.has(key)) continue;
      if (fixtures && fixtures.length > 0 && !activeKeys.has(key)) continue;
      const match = findPaletteColorByHex(entry.hex);
      const idx = match?.index ?? entry.paletteIndex;
      if (typeof idx === "number" && idx >= 1 && idx <= FIXED_20_PALETTE.length) {
        bump(idx);
      }
    }
  };

  const recordFixturesMax = (fixtures?: readonly FixtureInstance[]) => {
    if (!fixtures) return;
    for (const f of fixtures) {
      if (f.colorMode === "manual") continue;
      const match = f.color ? findPaletteColorByHex(f.color) : undefined;
      const idx = match?.index ?? f.paletteIndex;
      if (typeof idx === "number" && idx >= 1 && idx <= FIXED_20_PALETTE.length) {
        bump(idx);
      }
    }
  };

  recordFixturesMax(options.existingFixtures);
  recordAutoOnlyMapMax(options.modelColors, options.existingFixtures);

  for (const fl of options.projectFloors ?? []) {
    bump(fl.colorSequence);
    recordFixturesMax(fl.fixtures);
    recordAutoOnlyMapMax(fl.modelColors, fl.fixtures);
  }

  return maxSeq;
}

function findActiveVariantColor(
  fixtures: readonly FixtureInstance[] | undefined,
  requestedKey: string,
  requestedModelName: string | undefined,
  resolvedMap: ModelColorMap,
): { hex: string; paletteIndex: number } | undefined {
  if (!requestedKey || !fixtures || fixtures.length === 0) {
    return undefined;
  }
  const normalizedReqModel = requestedModelName?.trim().toLowerCase() || "";
  const matchingFixture = fixtures.find((f) => {
    if (getModelWattageKey(f) !== requestedKey) return false;
    if (normalizedReqModel && f.model?.trim()) {
      return f.model.trim().toLowerCase() === normalizedReqModel;
    }
    return true;
  });
  if (!matchingFixture) {
    return undefined;
  }

  if (matchingFixture.colorMode === "manual" && matchingFixture.color) {
    const match = findPaletteColorByHex(matchingFixture.color);
    return {
      hex: match?.hex ?? matchingFixture.color,
      paletteIndex: match?.index ?? matchingFixture.paletteIndex ?? 0,
    };
  }
  if (resolvedMap[requestedKey]) {
    return resolvedMap[requestedKey];
  }
  if (matchingFixture.color) {
    const match = findPaletteColorByHex(matchingFixture.color);
    return {
      hex: match?.hex ?? matchingFixture.color,
      paletteIndex: match?.index ?? matchingFixture.paletteIndex ?? 0,
    };
  }
  return undefined;
}

/**
 * Deterministically assigns a unique (Model + Wattage)-based palette color in strict
 * monotonic sequential order (1 -> 2 -> ... -> 20 -> 1) based on the last assigned
 * sequence number across the project.
 */
export function computeAutomaticFixtureColor(options: AutoColorOptions): AssignedColorResult {
  const { existingFixtures = [], projectFloors = [] } = options;

  // Resolve current floor active model+wattage color map (pruning abandoned keys)
  const currentModelColors = resolveFloorModelColors({
    fixtures: existingFixtures,
    modelColors: options.modelColors,
  });

  const lastSeq = resolveLastColorSequence({
    projectColorSequence: options.projectColorSequence,
    explicitSequence: options.lastColorSequence,
    existingFixtures,
    modelColors: currentModelColors,
    projectFloors,
  });

  const rawRequested = options.modelKey?.trim() || "";
  const requestedKey = rawRequested
    ? rawRequested.includes("::")
      ? rawRequested
      : getModelWattageKey(
          { id: rawRequested, model: rawRequested },
          options.wattage ?? options.entry?.wattage ?? options.entry?.wattageLabel,
        )
    : getModelWattageKey(options.entry, options.wattage);
  const requestedModelName = options.entry?.model;

  // Only reuse a color if at least one ACTIVE placed fixture in the project currently holds this Model + Wattage.
  // Abandoned/deleted/changed variants never hijack new placements back to an old color.
  let existing = findActiveVariantColor(
    existingFixtures,
    requestedKey,
    requestedModelName,
    currentModelColors,
  );
  if (!existing && requestedKey) {
    for (const fl of projectFloors) {
      const flMap = resolveFloorModelColors({
        fixtures: fl.fixtures,
        modelColors: fl.modelColors,
      });
      existing = findActiveVariantColor(fl.fixtures, requestedKey, requestedModelName, flMap);
      if (existing) break;
    }
  }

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
      nextColorSequence: lastSeq,
      isAllAssigned: false,
    };
  }

  // Strictly advance from the last assigned sequence number (1 -> 2 -> ... -> 20 -> 1)
  const nextSeq = lastSeq + 1;
  const candidateIndex = ((nextSeq - 1) % FIXED_20_PALETTE.length) + 1;
  const candidate = getPaletteColorByIndex(candidateIndex);
  const nextMap: ModelColorMap = { ...currentModelColors };
  if (requestedKey) {
    nextMap[requestedKey] = {
      hex: candidate.hex,
      paletteIndex: candidate.index,
    };
  }

  const wrapped = nextSeq > FIXED_20_PALETTE.length;
  return {
    hex: candidate.hex,
    paletteIndex: candidate.index,
    colorMode: "auto",
    modelKey: requestedKey || undefined,
    modelColors: nextMap,
    nextColorSequence: nextSeq,
    isAllAssigned: wrapped,
    ...(wrapped
      ? { warning: "All 20 configured colors are assigned. Wrapping to next sequential palette color." }
      : {}),
  };
}

export interface ShiftColorOptions {
  /** Current hex color of the fixture before the edit */
  currentColor?: string;
  /** Current 1-based palette index of the fixture before the edit */
  currentPaletteIndex?: number;
  /** Whether the edited fixture previously had a manual swatch override */
  currentColorMode?: "auto" | "manual";
  /** Other active fixtures on the floor */
  existingFixtures?: readonly FixtureInstance[];
  /** Updated Model + Wattage variant key to record in modelColors */
  modelKey?: string;
  /** Existing modelColors map on the floor */
  modelColors?: ModelColorMap;
  /** Project-wide floors for monotonic sequence lookup */
  projectFloors?: readonly {
    fixtures?: readonly FixtureInstance[];
    modelColors?: ModelColorMap;
    colorSequence?: number;
  }[];
  /** Explicit monotonic sequence counter of the last assigned drawing color */
  lastColorSequence?: number;
  /** Project-wide monotonic color sequence counter */
  projectColorSequence?: number;
}

/**
 * Advances a changed fixture/wattage to the next sequential color (1 -> 2 -> ... -> 20 -> 1)
 * strictly based on the last assigned sequence number in the project.
 */
export function shiftSequentialPaletteColor(options: ShiftColorOptions): AssignedColorResult {
  const colorMatch = options.currentColor ? findPaletteColorByHex(options.currentColor) : undefined;
  const rawIndex = colorMatch?.index ?? options.currentPaletteIndex ?? 0;
  const currentIndex = rawIndex >= 1 && rawIndex <= FIXED_20_PALETTE.length ? rawIndex : 0;

  const baseModelColors = resolveFloorModelColors({
    fixtures: options.existingFixtures,
    modelColors: options.modelColors,
  });

  const lastSeq = resolveLastColorSequence({
    projectColorSequence: options.projectColorSequence,
    explicitSequence: options.lastColorSequence,
    currentPaletteIndex: currentIndex,
    currentColorMode: options.currentColorMode,
    existingFixtures: options.existingFixtures,
    modelColors: baseModelColors,
    projectFloors: options.projectFloors,
  });

  const nextSeq = lastSeq + 1;
  const nextIndex = ((nextSeq - 1) % FIXED_20_PALETTE.length) + 1;
  const nextColor = getPaletteColorByIndex(nextIndex);

  const nextMap: ModelColorMap = { ...baseModelColors };
  if (options.modelKey) {
    nextMap[options.modelKey] = {
      hex: nextColor.hex,
      paletteIndex: nextColor.index,
    };
  }

  const wrapped = nextSeq > FIXED_20_PALETTE.length;
  return {
    hex: nextColor.hex,
    paletteIndex: nextColor.index,
    colorMode: "auto",
    modelKey: options.modelKey,
    modelColors: nextMap,
    nextColorSequence: nextSeq,
    isAllAssigned: wrapped,
    ...(wrapped
      ? { warning: "All 20 configured colors are assigned. Wrapping to next palette color." }
      : {}),
  };
}

export const getNextSequentialColor = computeAutomaticFixtureColor;

