import type { FixtureInstance, SymbolType } from "@/lib/editor/types";
import type { Floor, Project } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import { DEFAULT_PALETTE_COLOR } from "@/lib/editor/palette";

/**
 * ── AUTOMATIC FIXTURE CALCULATIONS ──────────────────────────────────────────
 * Core calculation engine for Phase 3:
 * - Aggregates physical counts and automation subsets.
 * - Computes total connected load (W and kW) via quantity × rated wattage.
 * - Prevents double-counting by strictly treating automation as a subset of
 *   placed physical fixtures.
 * - Generates variant, model+wattage, finish+CCT, floor-wise and combined project totals.
 */

export interface VariantQuantityGroup {
  variantId: string;
  model: string;
  series?: string;
  wattage: number;
  wattageLabel?: string;
  finish: string;
  cct: string;
  color: string;
  symbol: SymbolType;
  imageUrl?: string;
  quantity: number;
  automationQuantity: number;
  totalWattage: number;
}

export interface ModelWattageGroup {
  model: string;
  wattage: number;
  wattageLabel?: string;
  quantity: number;
  automationQuantity: number;
  totalWattage: number;
}

export interface FinishCctGroup {
  finish: string;
  cct: string;
  quantity: number;
  automationQuantity: number;
  totalWattage: number;
}

export interface FloorScheduleMetrics {
  floorId: string;
  floorName: string;
  totalQuantity: number;
  totalAutomationQuantity: number;
  totalWattage: number;
  byVariant: VariantQuantityGroup[];
  byModelWattage: ModelWattageGroup[];
  byFinishCct: FinishCctGroup[];
}

export interface ProjectScheduleMetrics {
  projectId: string;
  projectName: string;
  totalQuantity: number;
  totalAutomationQuantity: number;
  totalWattage: number;
  floorMetrics: FloorScheduleMetrics[];
  combinedByVariant: VariantQuantityGroup[];
  combinedByModelWattage: ModelWattageGroup[];
  combinedByFinishCct: FinishCctGroup[];
}

/**
 * Determines if an instance is considered automated.
 *
 * Automation is an editor-level, per-instance decision now (the fixture
 * library no longer carries an automation flag). Older instances that predate
 * the `isAutomated` field default to `false`.
 */
export function isInstanceAutomated(
  fixture: FixtureInstance,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
): boolean {
  // The library map is retained for backward-compatible call sites; automation
  // is now an instance-only decision and is never inherited from the library.
  void libraryMap;
  return fixture.isAutomated === true;
}

/** Formats a numeric wattage into a human-friendly string (e.g. "120 W" or "1.5 kW"). */
export function formatPower(watts: number): string {
  const rounded = Math.round(watts * 10) / 10;
  if (rounded >= 1000) {
    const kw = Math.round((rounded / 1000) * 100) / 100;
    return `${kw} kW`;
  }
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} W`;
}

/** Aggregates placed fixtures into variant groups. */
export function calculateVariantGroups(
  fixtures: readonly FixtureInstance[],
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
): VariantQuantityGroup[] {
  const map = new Map<string, VariantQuantityGroup>();

  for (const f of fixtures) {
    const rawTypeId =
      f.typeId ||
      ((f as unknown as Record<string, unknown>).type_id as string) ||
      ((f as unknown as Record<string, unknown>).fixture_id as string) ||
      "";
    const typeIdStr = typeof rawTypeId === "string" ? rawTypeId.trim() : "";
    const rawModel = (f.model || "").trim();
    const entry =
      (typeIdStr ? libraryMap?.get(typeIdStr) : undefined) ||
      (rawModel ? libraryMap?.get(rawModel) : undefined) ||
      (rawModel
        ? Array.from(libraryMap?.values() ?? []).find(
          (e) => e.model?.toLowerCase() === rawModel.toLowerCase(),
        )
        : undefined);

    const automated = isInstanceAutomated(f, libraryMap);
    const ratedWattage =
      Number.isFinite(f.wattage) && f.wattage > 0
        ? f.wattage
        : 0;
    const wattageLabel = f.wattageLabel || (ratedWattage > 0 ? entry?.wattageLabels?.[ratedWattage] : undefined);
    const resolvedModel = (f.model || entry?.model || typeIdStr || "Fixture").trim();
    const resolvedTypeId = typeIdStr || entry?.id || resolvedModel;
    const resolvedSymbol = f.symbol || entry?.symbol || "downlight";
    const resolvedColor = f.color || DEFAULT_PALETTE_COLOR.hex;

    // A model can offer several wattage variants. They share a model name but
    // must remain separate schedule rows so their connected loads never mix.
    const key = entry?.id
      ? `${entry.id.toLowerCase()}__${ratedWattage}__${wattageLabel ?? ""}`
      : `${resolvedModel.toLowerCase()}__${ratedWattage}__${wattageLabel ?? ""}`;

    let group = map.get(key);
    if (!group) {
      group = {
        variantId: resolvedTypeId,
        model: resolvedModel,
        series: entry?.series,
        wattage: ratedWattage,
        wattageLabel,
        finish: f.finish?.trim() || "Standard",
        cct: f.cct?.trim() || "3000K",
        color: resolvedColor,
        symbol: resolvedSymbol,
        imageUrl: entry?.imageUrl,
        quantity: 0,
        automationQuantity: 0,
        totalWattage: 0,
      };
      map.set(key, group);
    }

    group.quantity += 1;
    if (automated) {
      group.automationQuantity += 1;
    }
    // Formula: total wattage = quantity * rated wattage
    group.totalWattage = Math.round(group.quantity * group.wattage * 10) / 10;
  }

  return Array.from(map.values()).sort((a, b) => a.model.localeCompare(b.model));
}

/** Aggregates placed fixtures by Model & Wattage. */
export function calculateModelWattageGroups(
  fixtures: readonly FixtureInstance[],
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
): ModelWattageGroup[] {
  const map = new Map<string, ModelWattageGroup>();

  for (const f of fixtures) {
    const ratedWattage = Number.isFinite(f.wattage) && f.wattage > 0 ? f.wattage : 0;
    const entry = libraryMap?.get(f.typeId);
    const wattageLabel = f.wattageLabel || entry?.wattageLabels?.[ratedWattage];
    const model = f.model || "Unknown";
    const key = `${model}__${ratedWattage}__${wattageLabel ?? ""}`;
    const automated = isInstanceAutomated(f, libraryMap);

    let group = map.get(key);
    if (!group) {
      group = {
        model,
        wattage: ratedWattage,
        wattageLabel,
        quantity: 0,
        automationQuantity: 0,
        totalWattage: 0,
      };
      map.set(key, group);
    }

    group.quantity += 1;
    if (automated) {
      group.automationQuantity += 1;
    }
    group.totalWattage = Math.round(group.quantity * group.wattage * 10) / 10;
  }

  return Array.from(map.values()).sort((a, b) => a.model.localeCompare(b.model));
}

/** Aggregates placed fixtures by Body Finish & CCT. */
export function calculateFinishCctGroups(
  fixtures: readonly FixtureInstance[],
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
): FinishCctGroup[] {
  const map = new Map<string, FinishCctGroup>();

  for (const f of fixtures) {
    const finish = f.finish || "Standard";
    const cct = f.cct || "3000K";
    const key = `${finish}__${cct}`;
    const ratedWattage = Number.isFinite(f.wattage) && f.wattage > 0 ? f.wattage : 0;
    const automated = isInstanceAutomated(f, libraryMap);

    let group = map.get(key);
    if (!group) {
      group = {
        finish,
        cct,
        quantity: 0,
        automationQuantity: 0,
        totalWattage: 0,
      };
      map.set(key, group);
    }

    group.quantity += 1;
    if (automated) {
      group.automationQuantity += 1;
    }
    group.totalWattage = Math.round((group.totalWattage + ratedWattage) * 10) / 10;
  }

  return Array.from(map.values()).sort((a, b) => a.finish.localeCompare(b.finish));
}

/** Calculates complete metrics for a single floor. */
export function calculateFloorMetrics(
  floor: Floor,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
): FloorScheduleMetrics {
  const fixtures = floor.fixtures ?? [];
  const byVariant = calculateVariantGroups(fixtures, libraryMap);
  const byModelWattage = calculateModelWattageGroups(fixtures, libraryMap);
  const byFinishCct = calculateFinishCctGroups(fixtures, libraryMap);

  let totalWattage = 0;
  let totalAutomationQuantity = 0;

  for (const f of fixtures) {
    const rated = Number.isFinite(f.wattage) && f.wattage > 0 ? f.wattage : 0;
    totalWattage += rated;
    if (isInstanceAutomated(f, libraryMap)) {
      totalAutomationQuantity += 1;
    }
  }

  return {
    floorId: floor.id,
    floorName: floor.name,
    totalQuantity: fixtures.length,
    totalAutomationQuantity,
    totalWattage: Math.round(totalWattage * 10) / 10,
    byVariant,
    byModelWattage,
    byFinishCct,
  };
}

/** Calculates combined project metrics and individual floor breakdowns. */
export function calculateProjectMetrics(
  project: Project,
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
  selectedFloorIds?: readonly string[],
): ProjectScheduleMetrics {
  const allFloors = project.floors ?? [];
  let floors =
    selectedFloorIds && selectedFloorIds.length > 0 && !selectedFloorIds.includes("combined")
      ? allFloors.filter((f) => selectedFloorIds.includes(f.id))
      : allFloors;
  if (floors.length === 0 && allFloors.length > 0) {
    floors = allFloors;
  }
  const allFixtures: FixtureInstance[] = [];
  const floorMetrics: FloorScheduleMetrics[] = [];

  for (const floor of floors) {
    const metric = calculateFloorMetrics(floor, libraryMap);
    floorMetrics.push(metric);
    allFixtures.push(...(floor.fixtures ?? []));
  }

  const combinedByVariant = calculateVariantGroups(allFixtures, libraryMap);
  const combinedByModelWattage = calculateModelWattageGroups(allFixtures, libraryMap);
  const combinedByFinishCct = calculateFinishCctGroups(allFixtures, libraryMap);

  let totalWattage = 0;
  let totalAutomationQuantity = 0;

  for (const f of allFixtures) {
    const rated = Number.isFinite(f.wattage) && f.wattage > 0 ? f.wattage : 0;
    totalWattage += rated;
    if (isInstanceAutomated(f, libraryMap)) {
      totalAutomationQuantity += 1;
    }
  }

  return {
    projectId: project.id,
    projectName: project.name,
    totalQuantity: allFixtures.length,
    totalAutomationQuantity,
    totalWattage: Math.round(totalWattage * 10) / 10,
    floorMetrics,
    combinedByVariant,
    combinedByModelWattage,
    combinedByFinishCct,
  };
}
