import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import { calculateProjectMetrics } from "@/lib/fixtures/calculations";
import {
  resolveVariantThumbnail,
  resolveLibraryEntryImageDataUrl,
  type ResolvedFixtureThumbnail,
} from "@/lib/export/fixture-image-resolver";
import type { SymbolType, FixtureInstance } from "@/lib/editor/types";
import { DEFAULT_PALETTE_COLOR, FIXED_20_PALETTE } from "@/lib/editor/palette";
import { getProjectExportSettings, type ExportOptions, type ExportQuality } from "@/lib/export/types";

export interface CustomLegendDefinition {
  readonly id: "m10_magnetic_track" | "m20_magnetic_track" | "profile_light" | "cove_light";
  readonly label: string;
  readonly color: string;
}

export const CUSTOM_LEGEND_DEFINITIONS: readonly CustomLegendDefinition[] = [
  {
    id: "m10_magnetic_track",
    label: "M10 MAGNETIC TRACK",
    color: "#8E1523",
  },
  {
    id: "m20_magnetic_track",
    label: "M20 MAGNETIC TRACK",
    color: "#CE4F2F",
  },
  {
    id: "profile_light",
    label: "PROFILE LIGHT",
    color: "#2F4A63",
  },
  {
    id: "cove_light",
    label: "COVE LIGHT",
    color: "#FFCB3D",
  },
] as const;

export type CustomLegendId = (typeof CUSTOM_LEGEND_DEFINITIONS)[number]["id"];

export type CustomLegendSelections = Partial<Record<string, boolean>>;

export function isCustomLegendItemEnabled(
  customLegend: CustomLegendSelections | undefined,
  id: string,
): boolean {
  if (!customLegend) return false;
  if (customLegend[id] === true) return true;
  // Also check camelCase variant, e.g. "m10MagneticTrack" for "m10_magnetic_track"
  const camelCase = id.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
  if (customLegend[camelCase] === true) return true;
  return false;
}

export interface LegendItem {
  label: string;
  model: string;
  color: string;
  symbol: SymbolType;
  wattageText: string;
  isLineOnly?: boolean;
}

/**
 * Resolves the actual fixture drawing color and symbol from project data for a given model or option.
 */
export function resolveFixtureDrawingColorAndSymbol(
  modelName: string,
  libraryFixtureId: string | undefined,
  project: Project,
  currentFloor: Floor | undefined,
  libraryMap: ReadonlyMap<string, FixtureLibraryEntry> | undefined,
  fallbackColor = "#F59E0B",
  fallbackSymbol: SymbolType = "downlight",
): { color: string; symbol: SymbolType } {
  const norm = modelName.trim().toLowerCase();
  const libId = libraryFixtureId?.trim().toLowerCase();

  // 1. Search current floor fixtures first
  if (currentFloor?.fixtures) {
    const f = currentFloor.fixtures.find(
      (fx) =>
        fx.model?.trim().toLowerCase() === norm ||
        (libId && fx.typeId?.trim().toLowerCase() === libId),
    );
    if (f) {
      return {
        color: f.color || fallbackColor,
        symbol: (f.symbol as SymbolType) || fallbackSymbol,
      };
    }
  }

  // 2. Search all floors in project
  for (const fl of project.floors ?? []) {
    if (fl.id === currentFloor?.id) continue;
    const f = fl.fixtures?.find(
      (fx) =>
        fx.model?.trim().toLowerCase() === norm ||
        (libId && fx.typeId?.trim().toLowerCase() === libId),
    );
    if (f) {
      return {
        color: f.color || fallbackColor,
        symbol: (f.symbol as SymbolType) || fallbackSymbol,
      };
    }
  }

  // 3. Search modelColors on current floor and all floors
  if (currentFloor?.modelColors) {
    for (const [key, val] of Object.entries(currentFloor.modelColors)) {
      if (key.trim().toLowerCase() === norm || (libId && key.trim().toLowerCase() === libId)) {
        if (val?.hex) {
          const sym =
            (libraryFixtureId && libraryMap?.get(libraryFixtureId)?.symbol) ||
            libraryMap?.get(modelName)?.symbol ||
            fallbackSymbol;
          return { color: val.hex, symbol: sym as SymbolType };
        }
      }
    }
  }
  for (const fl of project.floors ?? []) {
    if (fl.id === currentFloor?.id || !fl.modelColors) continue;
    for (const [key, val] of Object.entries(fl.modelColors)) {
      if (key.trim().toLowerCase() === norm || (libId && key.trim().toLowerCase() === libId)) {
        if (val?.hex) {
          const sym =
            (libraryFixtureId && libraryMap?.get(libraryFixtureId)?.symbol) ||
            libraryMap?.get(modelName)?.symbol ||
            fallbackSymbol;
          return { color: val.hex, symbol: sym as SymbolType };
        }
      }
    }
  }

  // 4. Search libraryMap for symbol
  const libEntry =
    (libraryFixtureId && libraryMap?.get(libraryFixtureId)) ||
    libraryMap?.get(modelName) ||
    Array.from(libraryMap?.values() ?? []).find(
      (f) => f.model.toLowerCase() === norm,
    );

  const symbol = (libEntry?.symbol as SymbolType) || fallbackSymbol;
  return { color: fallbackColor, symbol };
}

/**
 * Builds the complete deduplicated list of legend items directly from finalContent (single source of truth).
 * Combines all options belonging to the same parent entry into a single horizontal legend row separated by " / "
 * with one indicator per parent entry, while keeping different parent entries as separate rows.
 */
export function buildLegendItemsFromFinalContent(
  finalContent: FinalPageContent,
  project: Project,
  currentFloor?: Floor,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
  scopeFloorIds?: readonly string[],
): LegendItem[] {
  // Sets of placed fixtures on currentFloor vs other floors
  const currentFloorModels = new Set<string>();
  const currentFloorTypeIds = new Set<string>();
  const otherFloorModels = new Set<string>();
  const otherFloorTypeIds = new Set<string>();

  const currentFloorFixtures = currentFloor?.fixtures ?? [];
  for (const f of currentFloorFixtures) {
    if (f.model) currentFloorModels.add(f.model.trim().toLowerCase());
    if (f.typeId) currentFloorTypeIds.add(f.typeId.trim().toLowerCase());
  }

  for (const fl of project.floors ?? []) {
    if (currentFloor && fl.id === currentFloor.id) continue;
    for (const f of fl.fixtures ?? []) {
      if (f.model) otherFloorModels.add(f.model.trim().toLowerCase());
      if (f.typeId) otherFloorTypeIds.add(f.typeId.trim().toLowerCase());
    }
  }

  // Build separate lookup maps for relevant/current floor vs other floors so current-floor fixture colors always win
  type PlacedFixtureInfo = { color: string; symbol: SymbolType; wattage?: number; wattageLabel?: string };
  const relevantPlacedMap = new Map<string, PlacedFixtureInfo>();
  const fallbackPlacedMap = new Map<string, PlacedFixtureInfo>();

  const relevantFloors = currentFloor
    ? [currentFloor]
    : scopeFloorIds && scopeFloorIds.length > 0
      ? (project.floors ?? []).filter((f) => scopeFloorIds.includes(f.id))
      : project.floors ?? [];
  const relevantFloorIds = new Set(relevantFloors.map((fl) => fl.id));

  for (const fl of project.floors ?? []) {
    const targetMap = relevantFloorIds.has(fl.id) ? relevantPlacedMap : fallbackPlacedMap;
    for (const f of fl.fixtures ?? []) {
      const modelKey = (f.model || "").trim().toLowerCase();
      const typeIdKey = (f.typeId || "").trim().toLowerCase();
      const info: PlacedFixtureInfo = {
        color: f.color || DEFAULT_PALETTE_COLOR.hex,
        symbol: (f.symbol as SymbolType) || "downlight",
        wattage: f.wattage,
        wattageLabel: f.wattageLabel,
      };
      const wattageCandidates = [
        formatWattage(f.wattageLabel),
        formatWattage(f.wattage),
      ].filter(Boolean);
      const wattageKeys = new Set<string>();
      for (const wkNorm of wattageCandidates) {
        wattageKeys.add(wkNorm.toLowerCase());
        const stripped = wkNorm.replace(/\s*w$/i, "").trim().toLowerCase();
        if (stripped) wattageKeys.add(stripped);
      }

      if (modelKey) {
        for (const wk of wattageKeys) {
          targetMap.set(`${modelKey}::${wk}`, info);
        }
        targetMap.set(modelKey, info);
      }
      if (typeIdKey) {
        for (const wk of wattageKeys) {
          targetMap.set(`${typeIdKey}::${wk}`, info);
        }
        targetMap.set(typeIdKey, info);
      }
    }
  }

  const relevantModelColorMap = new Map<string, string>();
  const fallbackModelColorMap = new Map<string, string>();
  for (const fl of project.floors ?? []) {
    if (!fl.modelColors) continue;
    const targetColorMap = relevantFloorIds.has(fl.id) ? relevantModelColorMap : fallbackModelColorMap;
    for (const [key, val] of Object.entries(fl.modelColors)) {
      if (val?.hex) {
        targetColorMap.set(key.trim().toLowerCase(), val.hex);
      }
    }
  }

  const legendItems: LegendItem[] = [];
  const seenLegendKeys = new Set<string>();

  for (let entryIdx = 0; entryIdx < (finalContent.entries ?? []).length; entryIdx++) {
    const entry = finalContent.entries[entryIdx];
    const ratedWattage = entry.wattage ? entry.wattage.trim() : "";

    let optionsList: Array<{
      name: string;
      wattage?: string;
      libraryFixtureId?: string;
      color?: string;
      symbol?: SymbolType;
    }> = [];

    if (entry.options && entry.options.length > 0) {
      optionsList = entry.options;
    } else if (entry.title && entry.title.includes(" / ")) {
      const parts = entry.title.split(" / ").map((p) => p.trim()).filter(Boolean);
      optionsList = parts.map((part) => ({
        name: part,
        wattage: entry.wattage,
        libraryFixtureId: undefined,
      }));
    } else {
      optionsList = [
        {
          name: entry.title,
          wattage: entry.wattage,
          libraryFixtureId: undefined,
        },
      ];
    }

    const titleParts = (entry.title || "").split(" / ").map((p) => p.trim().toLowerCase());
    const optionNames = optionsList.map((o) => (o.name || "").trim().toLowerCase());
    const optionLibIds = optionsList.map((o) => (o.libraryFixtureId || "").trim().toLowerCase());
    const allIdentifiers = [...titleParts, ...optionNames, ...optionLibIds];

    // Floor Plan page filtering when currentFloor is defined:
    if (currentFloor) {
      const isPlacedOnCurrentFloor = allIdentifiers.some(
        (k) => currentFloorModels.has(k) || currentFloorTypeIds.has(k),
      );

      if (!isPlacedOnCurrentFloor) {
        const isPlacedOnOtherFloors = allIdentifiers.some(
          (k) => otherFloorModels.has(k) || otherFloorTypeIds.has(k),
        );
        // If it's placed on another floor, exclude from this floor's legend!
        if (isPlacedOnOtherFloors) {
          continue;
        }

        // If not placed on any floor: only include if explicitly manual/custom
        const isManualOrCustom =
          entry.isManualEntry === true ||
          !entry.isPlanFixture ||
          !entry.id.startsWith("entry_v_");
        if (!isManualOrCustom) {
          continue;
        }
      }
    } else if (scopeFloorIds && scopeFloorIds.length > 0) {
      // In scoped mode without specific floor: exclude if placed only on excluded floors
      const scopeFloors = (project.floors ?? []).filter((f) => scopeFloorIds.includes(f.id));
      const scopeModels = new Set(scopeFloors.flatMap((f) => (f.fixtures ?? []).map((fx) => (fx.model || "").trim().toLowerCase())));
      const scopeTypeIds = new Set(scopeFloors.flatMap((f) => (f.fixtures ?? []).map((fx) => (fx.typeId || "").trim().toLowerCase())));
      const isPlacedInScope = allIdentifiers.some((k) => scopeModels.has(k) || scopeTypeIds.has(k));
      const isPlacedOnOther = allIdentifiers.some((k) => otherFloorModels.has(k) || otherFloorTypeIds.has(k));
      if (!isPlacedInScope && isPlacedOnOther) {
        continue;
      }
    }

    // Resolve color and symbol from placed fixture data (strictly prioritize relevant/current floor first, then fallback floors)
    const rawWattageCandidate = formatWattage(ratedWattage.split(" / ")[0]) || formatWattage(optionsList[0]?.wattage);
    const normalizedEntryWattage = rawWattageCandidate
      ? rawWattageCandidate.replace(/\s*w$/i, "").trim().toLowerCase()
      : "";

    const lookupInMaps = (
      pMap: Map<string, PlacedFixtureInfo>,
      cMap: Map<string, string>,
    ): { fixture?: PlacedFixtureInfo; modelColor?: string } | null => {
      if (normalizedEntryWattage) {
        for (const key of allIdentifiers) {
          if (!key) continue;
          const variantKey = `${key}::${normalizedEntryWattage}`;
          const fx = pMap.get(variantKey);
          if (fx) return { fixture: fx };
        }
      }
      for (const key of allIdentifiers) {
        if (!key) continue;
        const fx = pMap.get(key);
        if (fx) return { fixture: fx };
      }
      if (normalizedEntryWattage) {
        for (const key of allIdentifiers) {
          if (!key) continue;
          const mc = cMap.get(`${key}::${normalizedEntryWattage}`);
          if (mc) return { modelColor: mc };
        }
      }
      for (const key of allIdentifiers) {
        if (!key) continue;
        const mc = cMap.get(key);
        if (mc) return { modelColor: mc };
      }
      return null;
    };

    const resolvedMatch =
      lookupInMaps(relevantPlacedMap, relevantModelColorMap) ??
      lookupInMaps(fallbackPlacedMap, fallbackModelColorMap);
    const matchedFixture = resolvedMatch?.fixture;
    const matchedModelColor = resolvedMatch?.modelColor;

    const firstOpt = optionsList[0];
    const firstOptModel = firstOpt?.name?.trim() || entry.title?.trim() || "";
    const firstOptKey = firstOptModel.toLowerCase();

    const libEntry =
      (firstOpt?.libraryFixtureId && libraryMap?.get(firstOpt.libraryFixtureId)) ||
      libraryMap?.get(firstOptModel) ||
      Array.from(libraryMap?.values() ?? []).find(
        (f) => f.model.toLowerCase() === firstOptKey,
      );

    const parentColor: string =
      matchedFixture?.color ||
      matchedModelColor ||
      entry.color ||
      firstOpt?.color ||
      DEFAULT_PALETTE_COLOR.hex;

    const parentSymbol: SymbolType =
      matchedFixture?.symbol ||
      entry.symbol ||
      (libEntry?.symbol as SymbolType) ||
      firstOpt?.symbol ||
      "downlight";

    // Build the formatted label for each option under this parent entry
    const optionLabels: string[] = [];
    const optionModels: string[] = [];
    let resolvedOptionWattageText = "";

    for (let optIdx = 0; optIdx < optionsList.length; optIdx++) {
      const opt = optionsList[optIdx];
      const optModel =
        opt.name?.trim() ||
        (optionsList.length === 1 ? entry.title?.trim() : `Option ${optIdx + 1}`) ||
        "Unknown Fixture";
      optionModels.push(optModel);

      // Resolve option wattage via one shared normalizer; fall back to entry/placed instance wattage if missing
      let optWattage = formatWattage(opt.wattage);
      if (!optWattage && ratedWattage) {
        if (ratedWattage.includes(" / ")) {
          const wParts = ratedWattage.split(" / ").map((p) => p.trim());
          optWattage = formatWattage(wParts[optIdx] ?? "");
        } else {
          optWattage = formatWattage(ratedWattage);
        }
      }

      if (!optWattage && !entry.customWattage) {
        const optPlaced =
          (opt.libraryFixtureId && (relevantPlacedMap.get(opt.libraryFixtureId.trim().toLowerCase()) ?? fallbackPlacedMap.get(opt.libraryFixtureId.trim().toLowerCase()))) ||
          relevantPlacedMap.get(optModel.toLowerCase()) ||
          fallbackPlacedMap.get(optModel.toLowerCase()) ||
          matchedFixture;
        if (optPlaced) {
          optWattage = formatWattage(optPlaced.wattageLabel) || formatWattage(optPlaced.wattage);
        }
      }

      if (optIdx === 0) {
        resolvedOptionWattageText = optWattage;
      }

      const optLabel = formatFixtureLegendLabel(optModel, optWattage);
      optionLabels.push(optLabel);
    }

    // Combine all options belonging to the same parent entry on a single horizontal legend row
    const combinedLabel = optionLabels.join(" / ");
    const primaryModel = optionModels.join(" / ") || entry.title;
    const entryWattageText = resolvedOptionWattageText || formatWattage(ratedWattage);

    // Deduplication key: ensure identical fixtures deduplicate into single legend row
    const dedupKey = `${combinedLabel.toLowerCase()}__${parentColor.toLowerCase().trim()}__${parentSymbol}`;
    if (!seenLegendKeys.has(dedupKey)) {
      seenLegendKeys.add(dedupKey);
      legendItems.push({
        label: combinedLabel,
        model: primaryModel,
        color: parentColor,
        symbol: parentSymbol,
        wattageText: entryWattageText,
      });
    }
  }

  // Safety net: ensure every placed fixture variant on the active scope floors appears identically in Editor and PDF
  const safetyNetFixtures = currentFloor
    ? currentFloorFixtures
    : relevantFloors.flatMap((fl) => fl.fixtures ?? []);

  for (const f of safetyNetFixtures) {
    const fModel = (f.model || "").trim();
    if (!fModel) continue;
    const fKey = fModel.toLowerCase();
    const fWattage = formatWattage(f.wattageLabel) || formatWattage(f.wattage);
    const fColor = (f.color || DEFAULT_PALETTE_COLOR.hex).toLowerCase().trim();
    const alreadyIncluded = legendItems.some((item) => {
      const itemModels = item.model
        .toLowerCase()
        .split(" / ")
        .map((s) => s.trim())
        .filter(Boolean);
      const modelMatches = item.model.toLowerCase() === fKey || itemModels.includes(fKey);
      if (!modelMatches) return false;

      // Combined multi-option entries (e.g. "7W EVAN / 7W YOHAN") already cover all constituent options
      const isCombined = item.model.includes(" / ") || (item.label && item.label.includes(" / "));
      if (isCombined) return true;

      // Compare normalized wattages strictly so distinct wattage variants (e.g. 1W vs 3W vs unassigned) stay separate
      const normItemW = formatWattage(item.wattageText).toLowerCase().replace(/\s*w$/i, "").trim();
      const normFW = fWattage.toLowerCase().replace(/\s*w$/i, "").trim();
      if (normItemW !== normFW) {
        return false;
      }
      if (item.color.toLowerCase().trim() !== fColor) {
        return false;
      }
      return true;
    });
    if (!alreadyIncluded) {
      const fColorOrig = f.color || DEFAULT_PALETTE_COLOR.hex;
      const fSymbol = (f.symbol as SymbolType) || "downlight";
      const fLabel = formatFixtureLegendLabel(fModel, fWattage);
      const dedupKey = `${fLabel.toLowerCase()}__${fColor}__${fSymbol}`;
      if (!seenLegendKeys.has(dedupKey)) {
        seenLegendKeys.add(dedupKey);
        legendItems.push({
          label: fLabel,
          model: fModel,
          color: fColorOrig,
          symbol: fSymbol,
          wattageText: fWattage,
        });
      }
    }
  }

  // ── Append Custom Legend Items (Page-specific selections stored on finalContent) ──
  if (finalContent.customLegend) {
    for (const def of CUSTOM_LEGEND_DEFINITIONS) {
      if (isCustomLegendItemEnabled(finalContent.customLegend, def.id)) {
        legendItems.push({
          label: def.label,
          model: def.label,
          color: def.color,
          symbol: "magnetic_track",
          wattageText: "",
          isLineOnly: true,
        });
      }
    }
  }

  return legendItems;
}

export interface FinalPageOption {
  id: string;
  name: string;
  series?: string;
  description?: string;
  wattage?: string;
  quantity?: number | string;
  specs?: string;
  caption?: string;
  notes?: string;
  imageDataUrl?: string | null;
  imageFormat?: "JPEG" | "PNG" | "WEBP";
  imageWidth?: number;
  imageHeight?: number;
  libraryFixtureId?: string;
  color?: string;
  symbol?: SymbolType;
}

export interface FinalPageEntry {
  id: string;
  srNumber?: number;
  title: string;
  customTitle?: boolean;
  color: string;
  symbol?: SymbolType;
  wattage: string;
  customWattage?: boolean;
  finish?: string;
  cct?: string;
  quantity: number | string;
  customQuantity?: boolean;
  description?: string;
  specs?: string;
  notes?: string;
  options: FinalPageOption[];
  isPlanFixture?: boolean;
  isManualEntry?: boolean;
}

export interface FinalPageCustomText {
  id: string;
  text: string;
  fontSize?: number;
  fontWeight?: "normal" | "bold";
  align?: "left" | "center" | "right";
  color?: string;
  section?: "header" | "table_top" | "table_bottom" | "footer" | "notes";
}

export interface FinalPageContent {
  title: string;
  subtitle?: string;
  entries: FinalPageEntry[];
  customTexts?: FinalPageCustomText[];
  includeFinish?: boolean;
  includeCct?: boolean;
  notes?: string;
  customLegend?: CustomLegendSelections;
}

export interface FinalPageTemplate {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  content: FinalPageContent;
}

export function deriveEntryTitle(options: FinalPageOption[]): string {
  const names = options.map((opt) => opt.name.trim()).filter(Boolean);
  return names.length > 0 ? names.join(" / ") : "Fixture";
}

/**
 * Formats an individual wattage value cleanly with a 'W' suffix.
 * Rejects unassigned, zero, or invalid placeholders ("0", "0W", "undefinedW", "nullW", "—").
 */
export function formatWattage(wattage: string | number | undefined | null): string {
  if (wattage === undefined || wattage === null) return "";
  if (typeof wattage === "number") {
    if (!Number.isFinite(wattage) || wattage <= 0) return "";
    return `${wattage}W`;
  }
  const s = String(wattage).trim();
  if (!s) return "";
  const lower = s.toLowerCase();
  if (
    lower === "—" ||
    lower === "-" ||
    lower === "n/a" ||
    lower === "none" ||
    lower === "undefined" ||
    lower === "undefinedw" ||
    lower === "null" ||
    lower === "nullw" ||
    lower === "nan" ||
    lower === "nanw"
  ) {
    return "";
  }
  const pureNum = /^(\d+(?:\.\d+)?)$/.exec(s);
  if (pureNum) {
    const val = Number(pureNum[1]);
    return Number.isFinite(val) && val > 0 ? `${pureNum[1]}W` : "";
  }
  const withW = /^(\d+(?:\.\d+)?)\s*w$/i.exec(s);
  if (withW) {
    const val = Number(withW[1]);
    return Number.isFinite(val) && val > 0 ? s : "";
  }
  return s;
}

/**
 * Formats a consistent Fixture Legend label (`<wattage> <model>` when wattage is assigned,
 * or `<model>` alone when wattage is optional / unassigned).
 */
export function formatFixtureLegendLabel(
  model: string,
  wattage?: string | number | null,
  customWattageLabel?: string | null,
): string {
  const cleanModel = (model || "").trim() || "Fixture";
  const rawWattage = formatWattage(customWattageLabel) || formatWattage(wattage);
  if (!rawWattage) return cleanModel;
  const compactMatch = /^(\d+(?:\.\d+)?)\s*w$/i.exec(rawWattage);
  const wattageText = compactMatch ? `${compactMatch[1]}W` : rawWattage;
  if (cleanModel.toLowerCase().startsWith(`${wattageText.toLowerCase()} `)) {
    return cleanModel;
  }
  return `${wattageText} ${cleanModel}`;
}

/**
 * Derives combined entry wattage for a fixture entry.
 * If multiple options exist, displays each option's wattage joined with " / " (e.g. "12W / 15W").
 * Never uses parent wattage for options with their own wattage.
 * Returns clean dash "—" if genuinely unavailable.
 */
export function deriveEntryWattage(
  options?: FinalPageOption[],
  fallbackWattage?: string,
): string {
  if (!options || options.length === 0) {
    return formatWattage(fallbackWattage) || "—";
  }
  if (options.length === 1) {
    const w = formatWattage(options[0].wattage) || formatWattage(fallbackWattage);
    return w || "—";
  }
  const parts = options.map((opt) => formatWattage(opt.wattage) || "—");
  if (parts.every((p) => p === "—")) {
    return formatWattage(fallbackWattage) || "—";
  }
  return parts.join(" / ");
}

/**
 * Checks whether a placed fixture instance matches an entry or option's wattage.
 */
export function matchesFixtureWattage(
  fixture: Partial<FixtureInstance>,
  targetWattage?: string,
): boolean {
  const fRated =
    fixture.wattage != null && Number.isFinite(fixture.wattage) && fixture.wattage > 0
      ? fixture.wattage
      : 0;
  const fHasLabel = Boolean(fixture.wattageLabel && fixture.wattageLabel.trim() !== "");

  const hasTarget = Boolean(
    targetWattage &&
    targetWattage !== "—" &&
    targetWattage.trim() !== "",
  );

  if (!hasTarget) {
    // Empty target wattage only matches if the fixture also has no rated wattage
    return fRated === 0 && !fHasLabel;
  }

  const cleanTargetWattages = targetWattage!
    .split("/")
    .map((w) => w.trim().replace(/[^\d.]/g, ""))
    .filter(Boolean);

  if (cleanTargetWattages.length === 0) {
    return fRated === 0 && !fHasLabel;
  }

  const fWattage = fRated > 0 ? String(fRated).replace(/[^\d.]/g, "") : "";
  const fWattageLabel = fHasLabel
    ? fixture.wattageLabel!.replace(/[^\d.]/g, "")
    : "";

  return (
    (fWattage !== "" && cleanTargetWattages.includes(fWattage)) ||
    (fWattageLabel !== "" && cleanTargetWattages.includes(fWattageLabel))
  );
}

export function createDefaultOption(
  name = "Fixture Option",
  wattage = "",
  imageDataUrl: string | null = null,
  color?: string,
  symbol?: SymbolType,
): FinalPageOption {
  return {
    id: `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name,
    wattage,
    imageDataUrl,
    imageFormat: "PNG",
    imageWidth: 100,
    imageHeight: 100,
    color,
    symbol,
  };
}

export function createDefaultEntry(
  srNumber = 1,
  title = "New Fixture",
  color?: string,
  symbol: SymbolType = "downlight",
): FinalPageEntry {
  const chosenColor =
    color ||
    FIXED_20_PALETTE[(Math.max(1, srNumber) - 1) % FIXED_20_PALETTE.length].hex;
  const defaultOpt: FinalPageOption = {
    id: `opt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: title,
    wattage: "12W",
    imageDataUrl: null,
    color: chosenColor,
    symbol,
  };
  return {
    id: `entry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    srNumber,
    title,
    color: chosenColor,
    symbol,
    wattage: "12W",
    finish: "White",
    cct: "3000K",
    quantity: 1,
    options: [defaultOpt],
  };
}

/**
 * Initializes FinalPageContent from project calculations and fixture library entries.
 * Does not mutate original project or library objects.
 */
export async function buildFinalPageContentFromProject(
  project: Project,
  libraryMap: ReadonlyMap<string, FixtureLibraryEntry>,
  options?: Partial<ExportOptions>,
): Promise<FinalPageContent> {
  const projectMetrics = calculateProjectMetrics(project, libraryMap, options?.selectedFloorIds);
  const { includeFinish, includeCct } = getProjectExportSettings(project, options);
  const quality: ExportQuality = options?.quality ?? "small";

  const targetFloors =
    options?.selectedFloorIds &&
      options.selectedFloorIds.length > 0 &&
      !options.selectedFloorIds.includes("combined")
      ? (project.floors ?? []).filter((f) => options.selectedFloorIds!.includes(f.id))
      : (project.floors ?? []);
  const effectiveFloors = targetFloors.length > 0 ? targetFloors : (project.floors ?? []);

  // Natural floor appearance ordering (preserves floor fixture placement order)
  const floorOrderMap = new Map<string, number>();
  let rank = 0;
  for (const floor of effectiveFloors) {
    for (const f of floor.fixtures ?? []) {
      const typeKey = (f.typeId || "").toLowerCase();
      if (typeKey && !floorOrderMap.has(typeKey)) {
        floorOrderMap.set(typeKey, rank++);
      }
      const modelKey = (f.model || "").toLowerCase();
      if (modelKey && !floorOrderMap.has(modelKey)) {
        floorOrderMap.set(modelKey, rank++);
      }
    }
  }

  const sortedVariants = projectMetrics.combinedByVariant.slice().sort((a, b) => {
    const rankA =
      floorOrderMap.get((a.variantId || "").toLowerCase()) ??
      floorOrderMap.get((a.model || "").toLowerCase()) ??
      999999;
    const rankB =
      floorOrderMap.get((b.variantId || "").toLowerCase()) ??
      floorOrderMap.get((b.model || "").toLowerCase()) ??
      999999;
    if (rankA !== rankB) return rankA - rankB;
    return a.model.localeCompare(b.model);
  });

  const thumbnailCache = new Map<string, Promise<ResolvedFixtureThumbnail | null>>();
  const resolvedThumbnails = await Promise.all(
    sortedVariants.map((v) =>
      resolveVariantThumbnail(v, libraryMap, thumbnailCache, quality),
    ),
  );

  const entries: FinalPageEntry[] = sortedVariants.map((v, idx) => {
    const thumb = resolvedThumbnails[idx];
    const libEntry =
      (v.variantId ? libraryMap.get(v.variantId) : undefined) ||
      libraryMap.get(v.model) ||
      Array.from(libraryMap.values()).find(
        (f) => f.model.toLowerCase() === v.model.toLowerCase(),
      ) ||
      DEFAULT_LIBRARY_FIXTURES.find(
        (f) =>
          f.model.toLowerCase() === v.model.toLowerCase() ||
          (v.variantId && f.id === v.variantId),
      );

    const safeKey = (v.variantId || v.model).toLowerCase().replace(/[^a-z0-9_-]/g, "_");
    const stableEntryId = `entry_v_${safeKey}_${v.wattage || 0}`;
    const resolvedWattage =
      formatWattage(v.wattageLabel) ||
      (v.wattage > 0 ? `${v.wattage} W` : "");

    const initialOption: FinalPageOption = {
      id: `opt_v_${safeKey}_${v.wattage || 0}`,
      name: v.model,
      series: libEntry?.series || v.series,
      description: libEntry?.description,
      wattage: resolvedWattage,
      quantity: v.quantity,
      imageDataUrl: thumb?.dataUrl ?? null,
      imageFormat: thumb?.format ?? "PNG",
      imageWidth: thumb?.width ?? 100,
      imageHeight: thumb?.height ?? 100,
      libraryFixtureId: libEntry?.id || v.variantId,
      color: v.color,
      symbol: v.symbol,
    };

    return {
      id: stableEntryId,
      srNumber: idx + 1,
      title: v.model,
      color: v.color,
      symbol: v.symbol,
      wattage: resolvedWattage,
      finish: v.finish,
      cct: v.cct,
      quantity: v.quantity,
      description: libEntry?.description,
      options: [initialOption],
      isPlanFixture: true,
    };
  });

  return {
    title: "LIGHTING FIXTURE DETAIL",
    subtitle: "",
    entries,
    includeFinish,
    includeCct,
    customTexts: [],
    notes: project.notes || "",
  };
}

/**
 * Reconciles FinalPageContent against the current project fixture placements.
 */
export async function reconcileFinalPageContentWithProject(
  project: Project,
  libraryMap: ReadonlyMap<string, FixtureLibraryEntry>,
  existingContent?: FinalPageContent | null,
  options?: Partial<ExportOptions>,
): Promise<FinalPageContent> {
  const freshContent = await buildFinalPageContentFromProject(project, libraryMap, options);

  const targetFloors =
    options?.selectedFloorIds &&
      options.selectedFloorIds.length > 0 &&
      !options.selectedFloorIds.includes("combined")
      ? (project.floors ?? []).filter((f) => options.selectedFloorIds!.includes(f.id))
      : (project.floors ?? []);
  const effectiveFloors = targetFloors.length > 0 ? targetFloors : (project.floors ?? []);

  if (!existingContent || !existingContent.entries || existingContent.entries.length === 0) {
    return existingContent?.customLegend
      ? { ...freshContent, customLegend: existingContent.customLegend }
      : freshContent;
  }

  // Filter out completely blank/corrupted entries from existingContent
  const validExistingEntries = existingContent.entries.filter((entry) => {
    const hasTitle = Boolean(entry.title && entry.title.trim());
    const hasOptions =
      Array.isArray(entry.options) &&
      entry.options.some((opt) => Boolean(opt.name && opt.name.trim()));
    return hasTitle || hasOptions;
  });

  const mergedEntries: FinalPageEntry[] = [];
  const coveredFreshIndices = new Set<number>();
  const usedExistingEntryIds = new Set<string>();

  // Helper to find library entry across libraryMap and DEFAULT_LIBRARY_FIXTURES
  function findLibraryEntry(idOrName?: string): FixtureLibraryEntry | undefined {
    if (!idOrName) return undefined;
    const norm = idOrName.trim().toLowerCase();
    return (
      libraryMap.get(idOrName) ||
      Array.from(libraryMap.values()).find(
        (f) => f.id.toLowerCase() === norm || f.model.toLowerCase() === norm,
      ) ||
      DEFAULT_LIBRARY_FIXTURES.find(
        (f) => f.id.toLowerCase() === norm || f.model.toLowerCase() === norm,
      )
    );
  }

  // Pass 1: Match existing entries to fresh placed variants (single source of truth for plan placements)
  for (let fIdx = 0; fIdx < freshContent.entries.length; fIdx++) {
    const freshEntry = freshContent.entries[fIdx];
    const freshModel = freshEntry.title.trim().toLowerCase();
    const freshLibId = (freshEntry.options?.[0]?.libraryFixtureId || "").trim().toLowerCase();
    const freshEntryId = freshEntry.id;

    // Find the best existing entry that corresponds to this fresh placed fixture
    let matchedExisting: FinalPageEntry | undefined = undefined;

    // Match 1: Exact stable ID
    for (const existing of validExistingEntries) {
      if (usedExistingEntryIds.has(existing.id)) continue;
      if (existing.id === freshEntryId) {
        matchedExisting = existing;
        break;
      }
    }

    // Match 2: Primary model title exact match AND wattage match (for multi-variant precision)
    const freshRatedW = freshEntry.options?.[0]?.wattage
      ? Number(String(freshEntry.options[0].wattage).replace(/[^\d.]/g, ""))
      : undefined;
    const freshFixtureSpec = { wattage: freshRatedW };

    if (!matchedExisting) {
      for (const existing of validExistingEntries) {
        if (usedExistingEntryIds.has(existing.id)) continue;
        const existingTitle = (existing.title || "").trim().toLowerCase();
        if (
          existingTitle === freshModel &&
          matchesFixtureWattage(freshFixtureSpec, existing.wattage)
        ) {
          matchedExisting = existing;
          break;
        }
      }
    }

    // Match 3: Primary model title exact match ONLY IF existing entry has unassigned wattage
    if (!matchedExisting) {
      for (const existing of validExistingEntries) {
        if (usedExistingEntryIds.has(existing.id)) continue;
        const existingTitle = (existing.title || "").trim().toLowerCase();
        const existingWattageEmpty =
          !existing.wattage || existing.wattage === "—" || existing.wattage.trim() === "";
        if (existingTitle === freshModel && existingWattageEmpty) {
          matchedExisting = existing;
          break;
        }
      }
    }

    // Match 3B: Fallback single-variant model match when wattage was updated in editor or library
    if (!matchedExisting) {
      const hasMultipleWattageVariantsInFresh =
        freshContent.entries.filter((e) => e.title.trim().toLowerCase() === freshModel).length > 1;
      if (!hasMultipleWattageVariantsInFresh) {
        for (const existing of validExistingEntries) {
          if (usedExistingEntryIds.has(existing.id)) continue;
          const existingTitle = (existing.title || "").trim().toLowerCase();
          if (existingTitle === freshModel && !existing.customWattage) {
            matchedExisting = existing;
            break;
          }
        }
      }
    }

    // Match 4: Primary option name or libraryFixtureId match AND wattage match
    if (!matchedExisting) {
      for (const existing of validExistingEntries) {
        if (usedExistingEntryIds.has(existing.id)) continue;
        const firstOpt = existing.options?.[0];
        const firstOptName = (firstOpt?.name || "").trim().toLowerCase();
        const firstOptLibId = (firstOpt?.libraryFixtureId || "").trim().toLowerCase();
        const optWattage = firstOpt?.wattage || existing.wattage;
        if (
          (firstOptName === freshModel || (freshLibId && firstOptLibId === freshLibId)) &&
          matchesFixtureWattage(freshFixtureSpec, optWattage)
        ) {
          matchedExisting = existing;
          break;
        }
      }
    }

    // Match 4B: Primary option match with unassigned wattage
    if (!matchedExisting) {
      for (const existing of validExistingEntries) {
        if (usedExistingEntryIds.has(existing.id)) continue;
        const firstOpt = existing.options?.[0];
        const firstOptName = (firstOpt?.name || "").trim().toLowerCase();
        const firstOptLibId = (firstOpt?.libraryFixtureId || "").trim().toLowerCase();
        const optWattageEmpty =
          (!firstOpt?.wattage || firstOpt.wattage === "—" || firstOpt.wattage.trim() === "") &&
          (!existing.wattage || existing.wattage === "—" || existing.wattage.trim() === "");
        if ((firstOptName === freshModel || (freshLibId && firstOptLibId === freshLibId)) && optWattageEmpty) {
          matchedExisting = existing;
          break;
        }
      }
    }

    // Phase B: Multi-option combined title or option-level match (only if no exact match found)
    if (!matchedExisting) {
      for (const existing of validExistingEntries) {
        if (usedExistingEntryIds.has(existing.id)) continue;

        // Match 5: Combined title contains this fresh model (e.g. "EVAN / YOHAN" contains "evan")
        const existingTitle = (existing.title || "").trim().toLowerCase();
        const titleParts = existingTitle.split(" / ").map((p) => p.trim());
        if (titleParts.includes(freshModel)) {
          const matchesW =
            matchesFixtureWattage(freshFixtureSpec, existing.wattage) ||
            !existing.wattage ||
            existing.wattage === "—" ||
            existing.wattage.trim() === "";
          if (matchesW) {
            matchedExisting = existing;
            break;
          }
        }

        // Match 6: Any option in existing.options matches this fresh model or libId
        const matchingOpt = existing.options?.find(
          (opt) =>
            (opt.name && opt.name.trim().toLowerCase() === freshModel) ||
            (freshLibId && opt.libraryFixtureId && opt.libraryFixtureId.trim().toLowerCase() === freshLibId),
        );
        if (matchingOpt) {
          const optW = matchingOpt.wattage || existing.wattage;
          const matchesW =
            matchesFixtureWattage(freshFixtureSpec, optW) ||
            !optW ||
            optW === "—" ||
            optW.trim() === "";
          if (matchesW) {
            matchedExisting = existing;
            break;
          }
        }
      }
    }

    if (matchedExisting) {
      usedExistingEntryIds.add(matchedExisting.id);
      coveredFreshIndices.add(fIdx);

      // Reconcile options: each option resolves its OWN image, wattage, and quantity
      const reconciledOptions: FinalPageOption[] =
        matchedExisting.options && matchedExisting.options.length > 0
          ? await Promise.all(
            matchedExisting.options.map(async (opt, optIdx) => {
              const isMatchingPrimary =
                optIdx === 0 ||
                (opt.libraryFixtureId &&
                  opt.libraryFixtureId === freshEntry.options?.[0]?.libraryFixtureId) ||
                (opt.name &&
                  freshEntry.title &&
                  opt.name.trim().toLowerCase() === freshEntry.title.trim().toLowerCase());

              let optDataUrl = opt.imageDataUrl;

              // Stolen parent image protection
              if (
                !isMatchingPrimary &&
                optDataUrl &&
                freshEntry.options?.[0]?.imageDataUrl &&
                optDataUrl === freshEntry.options[0].imageDataUrl
              ) {
                optDataUrl = null;
              }

              // Primary option may inherit freshEntry's thumbnail if it lacks an image
              if (isMatchingPrimary && !optDataUrl) {
                optDataUrl = freshEntry.options?.[0]?.imageDataUrl || null;
              }

              // If non-primary and lacking an image, resolve its OWN image directly from libraryMap
              if (!optDataUrl) {
                const libEntry = findLibraryEntry(opt.libraryFixtureId || opt.name);
                if (libEntry) {
                  try {
                    optDataUrl = await resolveLibraryEntryImageDataUrl(libEntry, libraryMap);
                  } catch {
                    // Fallback
                  }
                }
              }

              // Derive option wattage: for auto-generated single-variant plan rows whose wattage isn't custom-locked,
              // update from the live placed freshEntry wattage only when the placed wattage actually changed (preserving "18W" vs "18 W" formatting).
              const useFreshVariantWattage =
                isMatchingPrimary &&
                matchedExisting.isPlanFixture === true &&
                matchedExisting.customWattage !== true &&
                (matchedExisting.options?.length ?? 0) <= 1 &&
                Boolean(formatWattage(freshEntry.wattage)) &&
                !matchesFixtureWattage(freshFixtureSpec, opt.wattage);
              let optWattage = useFreshVariantWattage
                ? formatWattage(freshEntry.wattage)
                : formatWattage(opt.wattage);
              if (!optWattage) {
                for (const fl of effectiveFloors) {
                  const match = fl.fixtures?.find(
                    (f) =>
                      (opt.libraryFixtureId && f.typeId === opt.libraryFixtureId) ||
                      (opt.name && f.model?.trim().toLowerCase() === opt.name.trim().toLowerCase()),
                  );
                  if (match) {
                    optWattage = formatWattage(match.wattageLabel) || formatWattage(match.wattage);
                    break;
                  }
                }
              }
              if (!optWattage && isMatchingPrimary) {
                optWattage = formatWattage(freshEntry.wattage) || formatWattage(matchedExisting.wattage);
              }

              // Derive option quantity if missing
              let optQuantity = opt.quantity;
              if (isMatchingPrimary) {
                optQuantity = freshEntry.quantity ?? matchedExisting.quantity;
              } else if (
                optQuantity == null ||
                String(optQuantity).trim() === "" ||
                String(optQuantity).trim() === "0" ||
                String(optQuantity).trim() === "—"
              ) {
                let placedCount = 0;
                for (const fl of effectiveFloors) {
                  for (const f of fl.fixtures ?? []) {
                    const fModel = (f.model || "").trim().toLowerCase();
                    const fTypeId = (f.typeId || "").trim().toLowerCase();
                    if (
                      (opt.name && fModel === opt.name.trim().toLowerCase()) ||
                      (opt.libraryFixtureId && fTypeId === opt.libraryFixtureId.trim().toLowerCase())
                    ) {
                      placedCount++;
                    }
                  }
                }
                if (placedCount > 0) {
                  optQuantity = placedCount;
                } else {
                  optQuantity = matchedExisting.quantity ?? freshEntry.quantity;
                }
              }

              return {
                ...opt,
                wattage: optWattage,
                quantity: optQuantity,
                imageDataUrl: optDataUrl || null,
                color: isMatchingPrimary
                  ? freshEntry.color || opt.color || matchedExisting?.color
                  : opt.color || freshEntry.color || matchedExisting?.color,
                symbol: opt.symbol || freshEntry.symbol || matchedExisting?.symbol,
              };
            }),
          )
          : freshEntry.options;

      let effectiveWattage =
        matchedExisting.customWattage && formatWattage(matchedExisting.wattage)
          ? formatWattage(matchedExisting.wattage)
          : deriveEntryWattage(reconciledOptions, formatWattage(freshEntry.wattage) || formatWattage(matchedExisting.wattage));

      if (!effectiveWattage || effectiveWattage === "—") {
        effectiveWattage =
          formatWattage(freshEntry.wattage) ||
          formatWattage(matchedExisting.wattage);
      }

      if (!effectiveWattage || effectiveWattage === "—") {
        for (const fl of effectiveFloors) {
          const match = fl.fixtures?.find(
            (f) =>
              (freshLibId && f.typeId === freshLibId) ||
              (freshModel && f.model?.trim().toLowerCase() === freshModel),
          );
          if (match) {
            effectiveWattage = formatWattage(match.wattageLabel) || formatWattage(match.wattage);
            break;
          }
        }
      }

      let effectiveQuantity: number | string = "—";
      if (
        matchedExisting.customQuantity &&
        matchedExisting.quantity != null &&
        String(matchedExisting.quantity).trim() !== ""
      ) {
        effectiveQuantity = matchedExisting.quantity;
      } else if (freshEntry.quantity != null && Number(freshEntry.quantity) > 0) {
        effectiveQuantity = freshEntry.quantity;
      } else if (
        matchedExisting.quantity != null &&
        String(matchedExisting.quantity).trim() !== "" &&
        String(matchedExisting.quantity).trim() !== "0" &&
        String(matchedExisting.quantity).trim() !== "—"
      ) {
        effectiveQuantity = matchedExisting.quantity;
      } else {
        const count = effectiveFloors.reduce((acc, fl) => {
          return (
            acc +
            (fl.fixtures ?? []).filter(
              (f) =>
                (f.model?.toLowerCase() === freshModel ||
                  (freshLibId && f.typeId?.toLowerCase() === freshLibId)) &&
                matchesFixtureWattage(f, freshEntry.wattage),
            ).length
          );
        }, 0);
        effectiveQuantity = count > 0 ? count : (matchedExisting.quantity ?? "—");
      }

      // Reconcile attributes from fresh placed data while preserving user customizations
      mergedEntries.push({
        ...matchedExisting,
        quantity: effectiveQuantity,
        color: freshEntry.color || matchedExisting.color,
        symbol: freshEntry.symbol || matchedExisting.symbol,
        wattage: effectiveWattage || "—",
        finish: matchedExisting.finish || freshEntry.finish,
        cct: matchedExisting.cct || freshEntry.cct,
        isPlanFixture: true,
        options: reconciledOptions,
      });
    } else {
      // Check if freshEntry is already fully covered as an option of an already merged grouped entry
      const alreadyCoveredInOption = mergedEntries.some((me) => {
        const meTitle = (me.title || "").trim().toLowerCase();
        const titleParts = meTitle.split(" / ").map((p) => p.trim());
        const isCompoundGroup = titleParts.length > 1;
        const isTitleRepresenting = titleParts.includes(freshModel);
        const isOptionRepresenting = (me.options ?? []).some((opt) => {
          const nameMatches =
            (opt.name && opt.name.trim().toLowerCase() === freshModel) ||
            (freshLibId &&
              opt.libraryFixtureId &&
              opt.libraryFixtureId.trim().toLowerCase() === freshLibId);
          if (!nameMatches) return false;
          const freshW =
            freshEntry.options?.[0]?.wattage || freshEntry.wattage;
          if (freshW && freshW !== "—") {
            const optW = opt.wattage || me.wattage;
            return matchesFixtureWattage(
              { wattage: Number(String(freshW).replace(/[^\d.]/g, "")) || 0 },
              optW,
            );
          }
          return true;
        });
        return isCompoundGroup && isTitleRepresenting && isOptionRepresenting;
      });

      if (!alreadyCoveredInOption) {
        coveredFreshIndices.add(fIdx);
        const resolvedFreshWattage = formatWattage(freshEntry.wattage) || "—";
        const resolvedFreshQty =
          freshEntry.quantity && Number(freshEntry.quantity) > 0
            ? freshEntry.quantity
            : (project.floors ?? []).reduce((acc, fl) => {
              return (
                acc +
                (fl.fixtures ?? []).filter(
                  (f) =>
                    f.model?.toLowerCase() === freshModel ||
                    (freshLibId && f.typeId?.toLowerCase() === freshLibId),
                ).length
              );
            }, 0) || 1;
        mergedEntries.push({
          ...freshEntry,
          wattage: resolvedFreshWattage,
          quantity: resolvedFreshQty,
          options: (freshEntry.options ?? []).map((o) => ({
            ...o,
            wattage: o.wattage || resolvedFreshWattage,
          })),
        });
      }
    }
  }

  // Collect fixture models and typeIds placed on the SELECTED scope floors vs excluded floors
  const scopedFloorIdsSet = new Set(effectiveFloors.map((fl) => fl.id));
  const scopedFixtureModels = new Set<string>();
  const scopedFixtureTypeIds = new Set<string>();
  const excludedFixtureModels = new Set<string>();
  const excludedFixtureTypeIds = new Set<string>();

  for (const fl of project.floors ?? []) {
    const isScoped = scopedFloorIdsSet.has(fl.id);
    for (const fx of fl.fixtures ?? []) {
      const mKey = fx.model?.trim().toLowerCase();
      const tKey = fx.typeId?.trim().toLowerCase();
      if (isScoped) {
        if (mKey) scopedFixtureModels.add(mKey);
        if (tKey) scopedFixtureTypeIds.add(tKey);
      } else {
        if (mKey) excludedFixtureModels.add(mKey);
        if (tKey) excludedFixtureTypeIds.add(tKey);
      }
    }
  }

  // Pass 2: Retain manual entries, user-customized entries placed on selected floors (or not tied solely
  // to deselected floors), and entries matching placed fixtures in the selected export scope
  for (const existing of validExistingEntries) {
    if (usedExistingEntryIds.has(existing.id)) continue;

    const existingTitle = (existing.title || "").trim().toLowerCase();
    const titleParts = existingTitle.split(" / ").map((p) => p.trim()).filter(Boolean);
    const optNames = (existing.options ?? []).map((o) => (o.name || "").trim().toLowerCase()).filter(Boolean);
    const optLibIds = (existing.options ?? []).map((o) => (o.libraryFixtureId || "").trim().toLowerCase()).filter(Boolean);
    const firstOpt = existing.options?.[0];
    const firstOptName = optNames[0] ?? "";
    const firstOptLibId = optLibIds[0] ?? "";

    const isPlacedInSelectedScope =
      scopedFixtureModels.has(existingTitle) ||
      titleParts.some((p) => scopedFixtureModels.has(p)) ||
      optNames.some((n) => scopedFixtureModels.has(n)) ||
      optLibIds.some((id) => scopedFixtureTypeIds.has(id));

    const isPlacedOnExcludedFloor =
      excludedFixtureModels.has(existingTitle) ||
      titleParts.some((p) => excludedFixtureModels.has(p)) ||
      optNames.some((n) => excludedFixtureModels.has(n)) ||
      optLibIds.some((id) => excludedFixtureTypeIds.has(id));

    // If a plan fixture or multi-option group belongs exclusively to deselected floors, omit it from scoped export
    if (!isPlacedInSelectedScope && isPlacedOnExcludedFloor && existing.isManualEntry !== true) {
      continue;
    }

    const hasUserCustomization =
      existing.isManualEntry === true ||
      existing.customTitle === true ||
      existing.customWattage === true ||
      existing.customQuantity === true ||
      (existing.options && existing.options.length > 1) ||
      existing.id.startsWith("entry_custom_") ||
      (existing.isPlanFixture !== true &&
        !existing.id.startsWith("entry_v_") &&
        !/^entry_\d+$/.test(existing.id));

    // Drop stale auto-generated plan rows whose model+wattage variant no longer exists in the active scope
    // (e.g. after updating wattage 7W -> 14W or changing a fixture), so Pass 3 emits the live variant & color.
    if (
      !hasUserCustomization &&
      (existing.options?.length ?? 0) <= 1 &&
      existing.wattage &&
      existing.wattage !== "—"
    ) {
      const targetWatt = firstOpt?.wattage || existing.wattage;
      const stillExistsWithVariant = effectiveFloors.some((fl) =>
        (fl.fixtures ?? []).some((fx) => {
          const fxModel = (fx.model || "").trim().toLowerCase();
          const fxType = (fx.typeId || "").trim().toLowerCase();
          const matchesModel =
            (existingTitle && fxModel === existingTitle) ||
            (firstOptName && fxModel === firstOptName) ||
            (firstOptLibId && fxType === firstOptLibId);
          return matchesModel && matchesFixtureWattage(fx, targetWatt);
        }),
      );
      if (!stillExistsWithVariant) {
        continue;
      }
    }

    if (hasUserCustomization || isPlacedInSelectedScope) {
      const reconciledOptions =
        existing.options && existing.options.length > 0
          ? await Promise.all(
            existing.options.map(async (opt) => {
              let optDataUrl = opt.imageDataUrl;
              if (!optDataUrl) {
                const libEntry = findLibraryEntry(opt.libraryFixtureId || opt.name);
                if (libEntry) {
                  try {
                    optDataUrl = await resolveLibraryEntryImageDataUrl(libEntry, libraryMap);
                  } catch {
                    // Fallback
                  }
                }
              }
              let optWattage = formatWattage(opt.wattage);
              if (!optWattage) {
                for (const fl of effectiveFloors) {
                  const match = fl.fixtures?.find(
                    (f) =>
                      (opt.libraryFixtureId && f.typeId === opt.libraryFixtureId) ||
                      (opt.name && f.model?.trim().toLowerCase() === opt.name.trim().toLowerCase()),
                  );
                  if (match) {
                    optWattage = formatWattage(match.wattageLabel) || formatWattage(match.wattage);
                    break;
                  }
                }
              }
              if (!optWattage && existing.options.length === 1) {
                optWattage = formatWattage(existing.wattage);
              }

              let optQuantity = opt.quantity;
              if (
                optQuantity == null ||
                String(optQuantity).trim() === "" ||
                String(optQuantity).trim() === "0" ||
                String(optQuantity).trim() === "—"
              ) {
                let placedCount = 0;
                for (const fl of effectiveFloors) {
                  for (const f of fl.fixtures ?? []) {
                    const fModel = (f.model || "").trim().toLowerCase();
                    const fTypeId = (f.typeId || "").trim().toLowerCase();
                    if (
                      (opt.name && fModel === opt.name.trim().toLowerCase()) ||
                      (opt.libraryFixtureId && fTypeId === opt.libraryFixtureId.trim().toLowerCase())
                    ) {
                      placedCount++;
                    }
                  }
                }
                if (placedCount > 0) {
                  optQuantity = placedCount;
                } else {
                  optQuantity = existing.quantity;
                }
              }

              return {
                ...opt,
                wattage: optWattage,
                quantity: optQuantity,
                imageDataUrl: optDataUrl || null,
                color: opt.color || existing.color,
                symbol: opt.symbol || existing.symbol,
              };
            }),
          )
          : existing.options;

      let effectiveWattage =
        existing.customWattage && formatWattage(existing.wattage)
          ? formatWattage(existing.wattage)
          : deriveEntryWattage(reconciledOptions, existing.wattage);

      if (!effectiveWattage || effectiveWattage === "—") {
        for (const fl of effectiveFloors) {
          const match = fl.fixtures?.find(
            (f) =>
              (firstOptLibId && f.typeId === firstOptLibId) ||
              (firstOptName && f.model?.trim().toLowerCase() === firstOptName) ||
              (existingTitle && f.model?.trim().toLowerCase() === existingTitle),
          );
          if (match) {
            effectiveWattage = formatWattage(match.wattageLabel) || formatWattage(match.wattage);
            break;
          }
        }
      }

      let effectiveQuantity: number | string = "—";
      if (
        existing.quantity != null &&
        String(existing.quantity).trim() !== "" &&
        String(existing.quantity).trim() !== "0" &&
        String(existing.quantity).trim() !== "—"
      ) {
        effectiveQuantity = existing.quantity;
      } else if (
        existing.customQuantity &&
        existing.quantity != null &&
        String(existing.quantity).trim() !== ""
      ) {
        effectiveQuantity = existing.quantity;
      } else if (
        firstOpt?.quantity != null &&
        String(firstOpt.quantity).trim() !== "" &&
        String(firstOpt.quantity).trim() !== "0" &&
        String(firstOpt.quantity).trim() !== "—"
      ) {
        effectiveQuantity = firstOpt.quantity;
      } else {
        const count = effectiveFloors.reduce((acc, fl) => {
          return (
            acc +
            (fl.fixtures ?? []).filter(
              (f) =>
                (f.model?.toLowerCase() === existingTitle ||
                  (firstOptLibId && f.typeId?.toLowerCase() === firstOptLibId) ||
                  (firstOptName && f.model?.toLowerCase() === firstOptName)) &&
                matchesFixtureWattage(f, effectiveWattage),
            ).length
          );
        }, 0);
        if (count > 0) {
          effectiveQuantity = count;
        } else {
          for (const other of mergedEntries) {
            const hasSameOpt = other.options?.some(
              (o) =>
                (o.name && o.name.toLowerCase() === existingTitle) ||
                (firstOptName && o.name && o.name.toLowerCase() === firstOptName),
            );
            if (hasSameOpt && other.quantity != null && String(other.quantity).trim() !== "—") {
              effectiveQuantity = other.quantity;
              break;
            }
          }
        }
      }

      const findLiveColorForOption = (
        optName?: string,
        optLibId?: string,
        optWattage?: string,
      ): string | undefined => {
        const nameNorm = (optName || "").trim().toLowerCase();
        const idNorm = (optLibId || "").trim().toLowerCase();
        for (const fl of effectiveFloors) {
          for (const fx of fl.fixtures ?? []) {
            const matchesModel =
              (idNorm && (fx.typeId || "").trim().toLowerCase() === idNorm) ||
              (nameNorm && (fx.model || "").trim().toLowerCase() === nameNorm);
            if (!matchesModel) continue;
            if (!optWattage || matchesFixtureWattage(fx, optWattage)) {
              if (fx.color) return fx.color;
            }
          }
        }
        return undefined;
      };

      const liveParentColor = findLiveColorForOption(
        firstOpt?.name || existing.title,
        firstOpt?.libraryFixtureId,
        effectiveWattage !== "—" ? effectiveWattage : undefined,
      );

      const syncedOptions = reconciledOptions?.map((opt) => {
        const optLiveColor = findLiveColorForOption(
          opt.name,
          opt.libraryFixtureId,
          opt.wattage,
        );
        return {
          ...opt,
          color: optLiveColor ?? liveParentColor ?? opt.color ?? existing.color,
        };
      });

      mergedEntries.push({
        ...existing,
        color: liveParentColor ?? existing.color ?? DEFAULT_PALETTE_COLOR.hex,
        options: syncedOptions,
        wattage: effectiveWattage || "—",
        quantity: effectiveQuantity,
      });
    }
  }

  // Pass 3: Single Source of Truth Placed Fixtures Guarantee
  // Every distinct fixture placed on the active export scope floors MUST appear in mergedEntries!
  const placedDistinctMap = new Map<
    string,
    { fixture: FixtureInstance; count: number; ratedW: number; wLabel: string }
  >();
  for (const fl of effectiveFloors) {
    for (const fx of fl.fixtures ?? []) {
      const modelName = (fx.model || fx.typeId || "Fixture").trim();
      const ratedW = Number.isFinite(fx.wattage) && fx.wattage > 0 ? fx.wattage : 0;
      const wLabel = fx.wattageLabel || (ratedW > 0 ? `${ratedW}W` : "");
      const variantKey = `${modelName.toLowerCase()}__${(fx.typeId || "").toLowerCase()}__${ratedW}__${wLabel.toLowerCase()}`;
      const existing = placedDistinctMap.get(variantKey);
      if (existing) {
        existing.count += 1;
      } else {
        placedDistinctMap.set(variantKey, { fixture: fx, count: 1, ratedW, wLabel });
      }
    }
  }

  for (const [, { fixture, count, ratedW }] of placedDistinctMap) {
    const modelKey = (fixture.model || fixture.typeId || "Fixture").trim().toLowerCase();
    const typeIdKey = (fixture.typeId || "").trim().toLowerCase();
    const isRepresented = mergedEntries.some((me) => {
      const title = (me.title || "").trim().toLowerCase();
      const parts = title.split(" / ").map((p) => p.trim());
      const modelMatches = title === modelKey || parts.includes(modelKey);
      const optMatches = (me.options || []).some(
        (opt) =>
          (opt.name && opt.name.trim().toLowerCase() === modelKey) ||
          (typeIdKey &&
            opt.libraryFixtureId &&
            opt.libraryFixtureId.trim().toLowerCase() === typeIdKey),
      );
      if (!modelMatches && !optMatches) return false;

      if (ratedW > 0) {
        const entryWattageMatches = matchesFixtureWattage(fixture, me.wattage);
        const optionWattageMatches = (me.options || []).some((opt) => {
          const optMatchesModel =
            (opt.name && opt.name.trim().toLowerCase() === modelKey) ||
            (typeIdKey &&
              opt.libraryFixtureId &&
              opt.libraryFixtureId.trim().toLowerCase() === typeIdKey);
          return optMatchesModel && matchesFixtureWattage(fixture, opt.wattage);
        });
        return entryWattageMatches || optionWattageMatches;
      }

      return matchesFixtureWattage(fixture, me.wattage);
    });

    if (!isRepresented) {
      const libEntry = findLibraryEntry(fixture.typeId || fixture.model);
      const fModel = fixture.model || libEntry?.model || "Fixture";
      const fWattage = formatWattage(fixture.wattageLabel) || formatWattage(fixture.wattage) || "—";
      const fColor = fixture.color || DEFAULT_PALETTE_COLOR.hex;
      const fSymbol = fixture.symbol || (libEntry?.symbol as SymbolType) || "downlight";

      let dataUrl: string | null = null;
      if (libEntry) {
        try {
          dataUrl = await resolveLibraryEntryImageDataUrl(libEntry, libraryMap);
        } catch { }
      }

      const safeKey = (fixture.typeId || fModel).toLowerCase().replace(/[^a-z0-9_-]/g, "_");
      const newOption: FinalPageOption = {
        id: `opt_v_${safeKey}_${fixture.wattage || 0}`,
        name: fModel,
        series: libEntry?.series || (fixture as unknown as { series?: string }).series,
        description: libEntry?.description,
        wattage: fWattage,
        quantity: count,
        imageDataUrl: dataUrl,
        imageFormat: "PNG",
        imageWidth: 100,
        imageHeight: 100,
        libraryFixtureId: libEntry?.id || fixture.typeId,
        color: fColor,
        symbol: fSymbol,
      };

      mergedEntries.push({
        id: `entry_v_${safeKey}_${fixture.wattage || 0}`,
        srNumber: mergedEntries.length + 1,
        title: fModel,
        color: fColor,
        symbol: fSymbol,
        wattage: fWattage,
        quantity: count,
        finish: fixture.finish || "White",
        cct: fixture.cct || "3000K",
        options: [newOption],
        isPlanFixture: true,
      });
    }
  }

  // Sequential srNumber
  mergedEntries.forEach((entry, idx) => {
    entry.srNumber = idx + 1;
  });

  // If options explicitly provides includeFinish/includeCct, respect options; otherwise fallback to existing or fresh
  const includeFinish =
    typeof options?.includeFinish === "boolean"
      ? options.includeFinish
      : typeof existingContent.includeFinish === "boolean"
        ? existingContent.includeFinish
        : (freshContent.includeFinish ?? false);

  const includeCct =
    typeof options?.includeCct === "boolean"
      ? options.includeCct
      : typeof existingContent.includeCct === "boolean"
        ? existingContent.includeCct
        : (freshContent.includeCct ?? false);

  return {
    ...freshContent,
    title: existingContent.title || freshContent.title,
    subtitle: existingContent.subtitle !== undefined ? existingContent.subtitle : freshContent.subtitle,
    entries: mergedEntries,
    includeFinish,
    includeCct,
    customTexts: existingContent.customTexts || freshContent.customTexts || [],
    notes: existingContent.notes !== undefined ? existingContent.notes : freshContent.notes,
    customLegend: existingContent.customLegend ?? freshContent.customLegend,
  };
}

/* ── Template Storage Helpers (Session-Only In-Memory; No LocalStorage) ─ */

let inMemoryTemplates: FinalPageTemplate[] = [];

export function getFinalPageTemplates(): FinalPageTemplate[] {
  return [...inMemoryTemplates];
}

export function saveFinalPageTemplate(
  name: string,
  content: FinalPageContent,
  overwrite = false,
): { success: boolean; template?: FinalPageTemplate; error?: string; conflict?: boolean } {
  const cleanName = name.trim();
  if (!cleanName) {
    return { success: false, error: "Template name cannot be empty." };
  }

  const existing = getFinalPageTemplates();
  const existingIdx = existing.findIndex((t) => t.name.toLowerCase() === cleanName.toLowerCase());

  if (existingIdx >= 0 && !overwrite) {
    return {
      success: false,
      conflict: true,
      error: `A template named "${cleanName}" already exists. Please choose a different name or confirm overwrite.`,
    };
  }

  const now = new Date().toISOString();
  const template: FinalPageTemplate = {
    id: existingIdx >= 0 ? existing[existingIdx].id : `tmpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    createdAt: existingIdx >= 0 ? existing[existingIdx].createdAt : now,
    updatedAt: now,
    content: JSON.parse(JSON.stringify(content)),
  };

  const nextList = [...existing];
  if (existingIdx >= 0) {
    nextList[existingIdx] = template;
  } else {
    nextList.push(template);
  }

  inMemoryTemplates = nextList;
  return { success: true, template };
}

export function deleteFinalPageTemplate(id: string): boolean {
  inMemoryTemplates = inMemoryTemplates.filter((t) => t.id !== id);
  return true;
}

export function resetFinalPageTemplatesForTesting(): void {
  inMemoryTemplates = [];
}
