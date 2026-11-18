import type { Project, Floor } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import { calculateProjectMetrics } from "@/lib/fixtures/calculations";
import {
  resolveVariantThumbnail,
  type ResolvedFixtureThumbnail,
} from "@/lib/export/fixture-image-resolver";
import type { SymbolType } from "@/lib/editor/types";
import { FIXED_20_PALETTE } from "@/lib/editor/palette";
import { getProjectExportSettings, type ExportOptions, type ExportQuality } from "@/lib/export/types";

export interface LegendItem {
  label: string;
  model: string;
  color: string;
  symbol: SymbolType;
  wattageText: string;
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
): LegendItem[] {
  const legendItems: LegendItem[] = [];
  const seenLegendKeys = new Set<string>();

  // Map of project fixtures and modelColors for fast lookup
  const projectFixtureMap = new Map<string, { color: string; symbol: SymbolType }>();
  const projectModelColorMap = new Map<string, string>();

  for (const fl of project.floors ?? []) {
    if (fl.modelColors) {
      for (const [key, val] of Object.entries(fl.modelColors)) {
        if (val?.hex) {
          projectModelColorMap.set(key.toLowerCase().trim(), val.hex);
        }
      }
    }
    for (const f of fl.fixtures ?? []) {
      if (f.model) {
        const k = f.model.trim().toLowerCase();
        if ((currentFloor && fl.id === currentFloor.id) || !projectFixtureMap.has(k)) {
          projectFixtureMap.set(k, {
            color: f.color || "#F59E0B",
            symbol: (f.symbol as SymbolType) || "downlight",
          });
        }
      }
      if (f.typeId) {
        const k = f.typeId.trim().toLowerCase();
        if ((currentFloor && fl.id === currentFloor.id) || !projectFixtureMap.has(k)) {
          projectFixtureMap.set(k, {
            color: f.color || "#F59E0B",
            symbol: (f.symbol as SymbolType) || "downlight",
          });
        }
      }
    }
  }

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

    // Resolve color and symbol for this parent entry (from first option or entry)
    const firstOpt = optionsList[0];
    const firstOptModel = firstOpt?.name?.trim() || entry.title?.trim() || "";
    const firstOptKey = firstOptModel.toLowerCase();
    const firstLibIdKey = firstOpt?.libraryFixtureId?.toLowerCase();

    const libEntry =
      (firstOpt?.libraryFixtureId && libraryMap?.get(firstOpt.libraryFixtureId)) ||
      libraryMap?.get(firstOptModel) ||
      Array.from(libraryMap?.values() ?? []).find(
        (f) => f.model.toLowerCase() === firstOptKey,
      );

    const matchedFixture =
      (firstLibIdKey && projectFixtureMap.get(firstLibIdKey)) ||
      projectFixtureMap.get(firstOptKey);

    const matchedModelColor =
      (firstLibIdKey && projectModelColorMap.get(firstLibIdKey)) ||
      projectModelColorMap.get(firstOptKey);

    // Resolve color:
    // Prioritize:
    // 1. Project placed fixture color or floor modelColor (actual drawing color)
    // 2. Explicit non-default entry color or option color
    // 3. Fallback sequential pastel palette color
    const paletteColor = FIXED_20_PALETTE[entryIdx % FIXED_20_PALETTE.length]?.hex ?? "#E06D85";
    const parentColor: string =
      matchedFixture?.color ||
      matchedModelColor ||
      firstOpt?.color ||
      (entry.color && entry.color !== "#F59E0B" ? entry.color : undefined) ||
      paletteColor;

    // Resolve symbol:
    // Prioritize:
    // 1. Placed fixture symbol
    // 2. Library entry symbol
    // 3. Option symbol
    // 4. Entry symbol
    // 5. "downlight"
    const parentSymbol: SymbolType =
      matchedFixture?.symbol ||
      (libEntry?.symbol as SymbolType) ||
      firstOpt?.symbol ||
      entry.symbol ||
      "downlight";

    // Build the formatted label for each option under this parent entry
    // Format: "7W EVAN", "7W YOHAN" -> combined: "7W EVAN / 7W YOHAN"
    const optionLabels: string[] = [];
    const optionModels: string[] = [];

    for (let optIdx = 0; optIdx < optionsList.length; optIdx++) {
      const opt = optionsList[optIdx];
      const optModel = opt.name?.trim() || (optionsList.length === 1 ? entry.title?.trim() : `Option ${optIdx + 1}`) || "Unknown Fixture";
      optionModels.push(optModel);

      // Resolve option wattage if individually specified, else inherit entry wattage
      let optRawWattage = (opt.wattage ? opt.wattage.trim() : "").trim();
      if (!optRawWattage && ratedWattage) {
        if (ratedWattage.includes(" / ")) {
          const wParts = ratedWattage.split(" / ").map((p) => p.trim());
          optRawWattage = wParts[optIdx] || wParts[0];
        } else {
          optRawWattage = ratedWattage;
        }
      }

      const pureNumMatch = /^(\d+(?:\.\d+)?)$/.exec(optRawWattage);
      const withWMatch = /^(\d+(?:\.\d+)?)\s*[wW]$/.exec(optRawWattage);
      const cleanWattage = pureNumMatch
        ? `${pureNumMatch[1]}W`
        : withWMatch
          ? `${withWMatch[1]}W`
          : optRawWattage;
      const wattageText = cleanWattage
        ? (cleanWattage.toLowerCase().endsWith("w") ? cleanWattage : `${cleanWattage}W`)
        : "";

      const optLabel = !wattageText
        ? optModel
        : optModel.toLowerCase().startsWith(wattageText.toLowerCase() + " ")
          ? optModel
          : `${wattageText} ${optModel}`;

      optionLabels.push(optLabel);
    }

    // Combine all options belonging to the same parent entry on a single horizontal legend row
    const combinedLabel = optionLabels.join(" / ");
    const primaryModel = optionModels.join(" / ") || entry.title;

    // Deduplication key: ensure identical fixtures deduplicate into single legend row
    const dedupKey = `${combinedLabel.toLowerCase()}__${parentColor.toLowerCase().trim()}__${parentSymbol}`;
    if (!seenLegendKeys.has(dedupKey)) {
      seenLegendKeys.add(dedupKey);
      legendItems.push({
        label: combinedLabel,
        model: primaryModel,
        color: parentColor,
        symbol: parentSymbol,
        wattageText: ratedWattage,
      });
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
  finish?: string;
  cct?: string;
  quantity: number | string;
  description?: string;
  specs?: string;
  notes?: string;
  options: FinalPageOption[];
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
}

export interface FinalPageTemplate {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  content: FinalPageContent;
}

const TEMPLATE_STORAGE_KEY = "lighting_tool_final_page_templates";

export function deriveEntryTitle(options: FinalPageOption[]): string {
  const names = options.map((opt) => opt.name.trim()).filter(Boolean);
  return names.length > 0 ? names.join(" / ") : "Fixture";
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
  const projectMetrics = calculateProjectMetrics(project, libraryMap);
  const { includeFinish, includeCct } = getProjectExportSettings(project, options);
  const quality: ExportQuality = options?.quality ?? "small";

  // Natural floor appearance ordering (preserves floor fixture placement order)
  const floorOrderMap = new Map<string, number>();
  let rank = 0;
  for (const floor of project.floors ?? []) {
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
    const libEntry = libraryMap.get(v.model) || Array.from(libraryMap.values()).find((f) => f.model === v.model);

    const initialOption: FinalPageOption = {
      id: `opt_${v.model}_${idx}`,
      name: v.model,
      series: libEntry?.series,
      description: libEntry?.description,
      wattage: v.wattageLabel || (v.wattage > 0 ? `${v.wattage} W` : ""),
      imageDataUrl: thumb?.dataUrl ?? null,
      imageFormat: thumb?.format ?? "PNG",
      imageWidth: thumb?.width ?? 100,
      imageHeight: thumb?.height ?? 100,
      libraryFixtureId: libEntry?.id,
      color: v.color,
      symbol: v.symbol,
    };

    return {
      id: `entry_${idx + 1}`,
      srNumber: idx + 1,
      title: v.model,
      color: v.color,
      symbol: v.symbol,
      wattage: v.wattageLabel || (v.wattage > 0 ? `${v.wattage} W` : ""),
      finish: v.finish,
      cct: v.cct,
      quantity: v.quantity,
      description: libEntry?.description,
      options: [initialOption],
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

/* ── Template Storage Helpers ─────────────────────────────────────────── */

function getStorage(): Storage | null {
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  if (typeof localStorage !== "undefined") {
    return localStorage;
  }
  return null;
}

export function getFinalPageTemplates(): FinalPageTemplate[] {
  const storage = getStorage();
  if (!storage) {
    return [];
  }
  try {
    const raw = storage.getItem(TEMPLATE_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (e) {
    console.warn("Failed to load final page templates:", e);
    return [];
  }
}

export function saveFinalPageTemplate(
  name: string,
  content: FinalPageContent,
  overwrite = false,
): { success: boolean; template?: FinalPageTemplate; error?: string; conflict?: boolean } {
  const storage = getStorage();
  if (!storage) {
    return { success: false, error: "LocalStorage is not available." };
  }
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

  try {
    storage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(nextList));
    return { success: true, template };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : "Failed to save template to localStorage.",
    };
  }
}

export function deleteFinalPageTemplate(id: string): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    const existing = getFinalPageTemplates();
    const filtered = existing.filter((t) => t.id !== id);
    storage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(filtered));
    return true;
  } catch {
    return false;
  }
}
