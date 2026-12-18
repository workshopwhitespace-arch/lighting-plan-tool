import {
  resolveCatalogWattage,
  type FixtureCatalogEntry,
} from "@/lib/fixtures/catalog";
import { roundPlanCoord } from "@/lib/editor/geometry";
import type { EditorDoc, FixtureId, FixtureInstance, SymbolType } from "@/lib/editor/types";
import {
  computeAutomaticFixtureColor,
  DEFAULT_PALETTE_COLOR,
  getModelWattageKey,
  resolveFloorModelColors,
  findPaletteColorByHex,
} from "@/lib/editor/palette";
import type { Floor } from "@/lib/projects";

/**
 * Pure, immutable operations on the editor document. Every function returns
 * a new document and never mutates its input, which keeps undo/redo and
 * testing straightforward.
 */

let idCounter = 0;

/** Generates a stable, unique id for a fixture instance. */
export function createFixtureId(): FixtureId {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `fx_${crypto.randomUUID()}`;
  }
  idCounter += 1;
  return `fx_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface CreateFixtureOptions {
  /** Wattage variant selected in the palette. Defaults to the first variant. */
  wattage?: number | null;
  /** Body finish chosen in the editor. */
  finish?: string;
  /** CCT chosen in the editor. */
  cct?: string;
}

/** Creates a fixture instance from a catalog entry at a plan position. */
export function createFixtureFromCatalog(
  entry: FixtureCatalogEntry,
  at: { x: number; y: number },
  id: FixtureId = createFixtureId(),
  assignedColor?: {
    hex: string;
    paletteIndex?: number;
    colorMode?: "auto" | "manual";
    creationIndex?: number;
  },
  options?: CreateFixtureOptions,
): FixtureInstance {
  const color = assignedColor?.hex ?? DEFAULT_PALETTE_COLOR.hex;
  const wattage = resolveCatalogWattage(entry, options?.wattage);
  const wattageLabel = (entry as { wattageLabels?: Record<number, string> }).wattageLabels?.[wattage];
  return {
    id,
    typeId: entry.id,
    model: entry.model,
    wattage,
    ...(wattageLabel ? { wattageLabel } : {}),
    finish: options?.finish?.trim() || "White",
    cct: options?.cct?.trim() || "3000K",
    color,
    symbol: entry.symbol,
    x: roundPlanCoord(at.x),
    y: roundPlanCoord(at.y),
    // Automation is no longer a fixture-library property; each placed
    // instance can opt in from the properties inspector.
    isAutomated: false,
    ...(assignedColor?.colorMode ? { colorMode: assignedColor.colorMode } : {}),
    ...(assignedColor?.paletteIndex !== undefined ? { paletteIndex: assignedColor.paletteIndex } : {}),
    ...(assignedColor?.creationIndex !== undefined ? { creationIndex: assignedColor.creationIndex } : {}),
  };
}

/** Places a new fixture on the document. Returns the new doc and its id. */
export function addFixture(
  doc: EditorDoc,
  fixture: FixtureInstance,
): { doc: EditorDoc; id: FixtureId } {
  const modelKey = getModelWattageKey(fixture);
  const currentModelColors = doc.modelColors ?? {};
  let nextModelColors = doc.modelColors;
  if (modelKey && fixture.colorMode !== "manual" && !currentModelColors[modelKey]) {
    const paletteIndex =
      fixture.paletteIndex ?? findPaletteColorByHex(fixture.color)?.index ?? 1;
    nextModelColors = {
      ...currentModelColors,
      [modelKey]: { hex: fixture.color, paletteIndex },
    };
  }
  return {
    doc: {
      ...doc,
      fixtures: [...doc.fixtures, fixture],
      ...(nextModelColors ? { modelColors: nextModelColors } : {}),
    },
    id: fixture.id,
  };
}

function mapFixtures(
  doc: EditorDoc,
  ids: ReadonlySet<FixtureId>,
  map: (fixture: FixtureInstance) => FixtureInstance,
): EditorDoc {
  let changed = false;
  const fixtures = doc.fixtures.map((fixture) => {
    if (!ids.has(fixture.id)) {
      return fixture;
    }
    const next = map(fixture);
    changed = changed || next !== fixture;
    return next;
  });
  return changed ? { ...doc, fixtures } : doc;
}

/** Moves the given fixtures by a delta (plan units). */
export function moveFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  dx: number,
  dy: number,
): EditorDoc {
  if (ids.length === 0 || (dx === 0 && dy === 0)) {
    return doc;
  }
  const set = new Set(ids);
  return mapFixtures(doc, set, (fixture) => ({
    ...fixture,
    x: roundPlanCoord(fixture.x + dx),
    y: roundPlanCoord(fixture.y + dy),
  }));
}

/** Applies a partial property patch to one fixture. */
export function updateFixture(
  doc: EditorDoc,
  id: FixtureId,
  patch: Partial<Omit<FixtureInstance, "id">>,
): EditorDoc {
  const set = new Set([id]);
  return mapFixtures(doc, set, (fixture) => ({ ...fixture, ...patch }));
}

/** Applies the same patch to several fixtures (bulk edit). */
export function updateFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  patch: Partial<Omit<FixtureInstance, "id">>,
): EditorDoc {
  if (ids.length === 0) {
    return doc;
  }
  return mapFixtures(doc, new Set(ids), (fixture) => ({ ...fixture, ...patch }));
}

/** Duplicates the given fixtures with new ids, offset by `offset`. */
export function duplicateFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  offset: { x: number; y: number } = { x: 24, y: 24 },
): { doc: EditorDoc; ids: FixtureId[] } {
  const set = new Set(ids);
  const created: FixtureInstance[] = [];
  const workingFixtures = [...doc.fixtures];
  let currentModelColors = resolveFloorModelColors(doc);

  let maxCreationIndex = doc.fixtures.reduce(
    (max, f) => Math.max(max, f.creationIndex ?? 0),
    0,
  );

  for (const fixture of doc.fixtures) {
    if (!set.has(fixture.id)) {
      continue;
    }
    const id = createFixtureId();
    maxCreationIndex += 1;

    // Duplicating a placed fixture preserves its exact assigned drawing color (unchanged model & wattage)
    let assignedHex = fixture.color;
    const colorMatch = assignedHex ? findPaletteColorByHex(assignedHex) : undefined;
    let assignedIndex = colorMatch?.index ?? fixture.paletteIndex ?? 1;
    let colorMode = fixture.colorMode ?? "auto";

    if (!assignedHex) {
      const assigned = computeAutomaticFixtureColor({
        existingFixtures: workingFixtures,
        modelKey: getModelWattageKey(fixture),
        entry: fixture,
        wattage: fixture.wattageLabel || fixture.wattage,
        modelColors: currentModelColors,
      });
      assignedHex = assigned.hex;
      assignedIndex = assigned.paletteIndex;
      colorMode = assigned.colorMode;
      if (assigned.modelColors) {
        currentModelColors = assigned.modelColors;
      }
    }

    const duplicated: FixtureInstance = {
      ...fixture,
      id,
      x: roundPlanCoord(fixture.x + offset.x),
      y: roundPlanCoord(fixture.y + offset.y),
      color: assignedHex,
      paletteIndex: assignedIndex,
      colorMode,
      creationIndex: maxCreationIndex,
    };

    created.push(duplicated);
    workingFixtures.push(duplicated);
  }
  return {
    doc: {
      ...doc,
      fixtures: [...doc.fixtures, ...created],
      modelColors: currentModelColors,
    },
    ids: created.map((fixture) => fixture.id),
  };
}

/** Deletes the given fixtures. */
export function deleteFixtures(doc: EditorDoc, ids: readonly FixtureId[]): EditorDoc {
  if (ids.length === 0) {
    return doc;
  }
  const set = new Set(ids);
  const fixtures = doc.fixtures.filter((fixture) => !set.has(fixture.id));
  if (fixtures.length === doc.fixtures.length) {
    return doc;
  }
  const deletedFixtureIds = Array.from(
    new Set([...(doc.deletedFixtureIds ?? []), ...ids]),
  );
  const modelColors = resolveFloorModelColors({
    fixtures,
    modelColors: doc.modelColors,
  });
  return {
    ...doc,
    fixtures,
    deletedFixtureIds,
    modelColors,
  };
}

/** Nudges the selection with the arrow keys (plan units). */
export function nudgeFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  direction: "up" | "down" | "left" | "right",
  step: number,
): EditorDoc {
  const delta = {
    up: { x: 0, y: -step },
    down: { x: 0, y: step },
    left: { x: -step, y: 0 },
    right: { x: step, y: 0 },
  }[direction];
  return moveFixtures(doc, ids, delta.x, delta.y);
}

/** Drops ids that no longer exist in the document (selection hygiene). */
export function pruneSelection(doc: EditorDoc, selection: readonly FixtureId[]): FixtureId[] {
  const existing = new Set(doc.fixtures.map((fixture) => fixture.id));
  return selection.filter((id) => existing.has(id));
}

export type AlignmentType =
  | "left"
  | "center"
  | "right"
  | "top"
  | "middle"
  | "bottom";

export type DistributionType = "horizontal" | "vertical";

export interface FixtureBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
  centerX: number;
  centerY: number;
}

/**
 * Returns half dimensions and full dimensions for a symbol type.
 * Fixtures are centered around (x, y) on the canvas with these extents.
 * Accounts for 90-degree / 270-degree rotation when applicable.
 */
export function getFixtureHalfDimensions(
  symbol?: SymbolType | string,
  rotation?: number,
): {
  halfWidth: number;
  halfHeight: number;
  width: number;
  height: number;
} {
  let base: { halfWidth: number; halfHeight: number; width: number; height: number };
  switch (symbol) {
    case "spot":
    case "cob":
      base = { halfWidth: 9, halfHeight: 9, width: 18, height: 18 };
      break;
    case "batten":
      base = { halfWidth: 14, halfHeight: 5, width: 28, height: 10 };
      break;
    case "emergency":
      base = { halfWidth: 12, halfHeight: 8, width: 24, height: 16 };
      break;
    case "flood":
    case "wall_washer":
      base = { halfWidth: 11, halfHeight: 7, width: 22, height: 14 };
      break;
    case "trimless":
      base = { halfWidth: 9.5, halfHeight: 9.5, width: 19, height: 19 };
      break;
    case "surface":
      base = { halfWidth: 9, halfHeight: 9, width: 18, height: 18 };
      break;
    case "magnetic_track":
      base = { halfWidth: 15, halfHeight: 7.5, width: 30, height: 15 };
      break;
    case "laser_blade":
      base = { halfWidth: 16, halfHeight: 5.5, width: 32, height: 11 };
      break;
    case "belt_light":
      base = { halfWidth: 15, halfHeight: 6, width: 30, height: 12 };
      break;
    case "point":
      base = { halfWidth: 0, halfHeight: 0, width: 0, height: 0 };
      break;
    case "downlight":
    default:
      base = { halfWidth: 14, halfHeight: 14, width: 28, height: 28 };
      break;
  }

  if (rotation !== undefined) {
    const normalized = Math.abs(Math.round(rotation)) % 180;
    if (normalized === 90) {
      return {
        halfWidth: base.halfHeight,
        halfHeight: base.halfWidth,
        width: base.height,
        height: base.width,
      };
    }
  }

  return base;
}

/**
 * Returns the plan-unit bounding box of a fixture based on its center, symbol dimensions, and rotation.
 */
export function getFixtureBounds(fixture: FixtureInstance): FixtureBounds {
  const rotation = (fixture as { rotation?: number; angle?: number }).rotation ??
    (fixture as { rotation?: number; angle?: number }).angle;
  const { halfWidth, halfHeight, width, height } = getFixtureHalfDimensions(
    fixture.symbol,
    rotation,
  );
  return {
    left: roundPlanCoord(fixture.x - halfWidth),
    right: roundPlanCoord(fixture.x + halfWidth),
    top: roundPlanCoord(fixture.y - halfHeight),
    bottom: roundPlanCoord(fixture.y + halfHeight),
    width,
    height,
    centerX: fixture.x,
    centerY: fixture.y,
  };
}

/**
 * Aligns selected fixtures along a given visual bounding edge or center (plan units).
 * - Align Left: selected fixtures' left edges align to the leftmost edge.
 * - Align Horizontal Center: selected fixtures' horizontal centers align to the bounding box center.
 * - Align Right: selected fixtures' right edges align to the rightmost edge.
 * - Align Top: selected fixtures' top edges align to the topmost edge.
 * - Align Vertical Middle: selected fixtures' vertical centers align to the bounding box middle.
 * - Align Bottom: selected fixtures' bottom edges align to the bottommost edge.
 *
 * Requires at least 2 selected fixtures; otherwise returns doc unchanged.
 * If all fixtures are already aligned, returns doc unchanged (no-op).
 */
export function alignFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  alignment: AlignmentType,
): EditorDoc {
  if (ids.length < 2) {
    return doc;
  }
  const idSet = new Set(ids);
  const targets = doc.fixtures.filter((f) => idSet.has(f.id));
  if (targets.length < 2) {
    return doc;
  }

  const boundsList = targets.map((f) => {
    const bounds = getFixtureBounds(f);
    return {
      fixture: f,
      bounds,
      halfWidth: bounds.width / 2,
      halfHeight: bounds.height / 2,
    };
  });

  const nextPosMap = new Map<FixtureId, { x?: number; y?: number }>();

  switch (alignment) {
    case "left": {
      const minLeft = Math.min(...boundsList.map((b) => b.bounds.left));
      for (const item of boundsList) {
        const nextX = roundPlanCoord(minLeft + item.halfWidth);
        nextPosMap.set(item.fixture.id, { x: nextX });
      }
      break;
    }
    case "center": {
      const minLeft = Math.min(...boundsList.map((b) => b.bounds.left));
      const maxRight = Math.max(...boundsList.map((b) => b.bounds.right));
      const targetCenter = roundPlanCoord((minLeft + maxRight) / 2);
      for (const item of boundsList) {
        nextPosMap.set(item.fixture.id, { x: targetCenter });
      }
      break;
    }
    case "right": {
      const maxRight = Math.max(...boundsList.map((b) => b.bounds.right));
      for (const item of boundsList) {
        const nextX = roundPlanCoord(maxRight - item.halfWidth);
        nextPosMap.set(item.fixture.id, { x: nextX });
      }
      break;
    }
    case "top": {
      const minTop = Math.min(...boundsList.map((b) => b.bounds.top));
      for (const item of boundsList) {
        const nextY = roundPlanCoord(minTop + item.halfHeight);
        nextPosMap.set(item.fixture.id, { y: nextY });
      }
      break;
    }
    case "middle": {
      const minTop = Math.min(...boundsList.map((b) => b.bounds.top));
      const maxBottom = Math.max(...boundsList.map((b) => b.bounds.bottom));
      const targetMiddle = roundPlanCoord((minTop + maxBottom) / 2);
      for (const item of boundsList) {
        nextPosMap.set(item.fixture.id, { y: targetMiddle });
      }
      break;
    }
    case "bottom": {
      const maxBottom = Math.max(...boundsList.map((b) => b.bounds.bottom));
      for (const item of boundsList) {
        const nextY = roundPlanCoord(maxBottom - item.halfHeight);
        nextPosMap.set(item.fixture.id, { y: nextY });
      }
      break;
    }
  }

  let changed = false;
  const fixtures = doc.fixtures.map((fixture) => {
    const pos = nextPosMap.get(fixture.id);
    if (!pos) {
      return fixture;
    }
    const nextX = pos.x !== undefined ? pos.x : fixture.x;
    const nextY = pos.y !== undefined ? pos.y : fixture.y;
    if (nextX === fixture.x && nextY === fixture.y) {
      return fixture;
    }
    changed = true;
    return { ...fixture, x: nextX, y: nextY };
  });

  return changed ? { ...doc, fixtures } : doc;
}

/**
 * Evenly distributes selected fixtures between the outermost items (plan units).
 * Requires at least 3 selected fixtures; otherwise returns doc unchanged.
 * Intermediate fixtures are spaced evenly while outermost fixtures remain fixed.
 * If all fixtures already have the same coordinate, returns doc unchanged (no-op).
 */
export function distributeFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  distribution: DistributionType,
): EditorDoc {
  if (ids.length < 3) {
    return doc;
  }
  const idSet = new Set(ids);
  const targets = doc.fixtures.filter((f) => idSet.has(f.id));
  if (targets.length < 3) {
    return doc;
  }

  const nextPosMap = new Map<FixtureId, number>();

  if (distribution === "horizontal") {
    // Sort by x ascending, breaking ties by y and id
    const sorted = [...targets].sort(
      (a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id),
    );
    const n = sorted.length;
    const minX = sorted[0].x;
    const maxX = sorted[n - 1].x;

    // Outermost fixtures share the same coordinate or span is 0
    if (minX === maxX) {
      return doc;
    }

    const step = (maxX - minX) / (n - 1);
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        nextPosMap.set(sorted[i].id, minX);
      } else if (i === n - 1) {
        nextPosMap.set(sorted[i].id, maxX);
      } else {
        nextPosMap.set(sorted[i].id, roundPlanCoord(minX + i * step));
      }
    }

    let changed = false;
    const fixtures = doc.fixtures.map((fixture) => {
      const nextX = nextPosMap.get(fixture.id);
      if (nextX === undefined || nextX === fixture.x) {
        return fixture;
      }
      changed = true;
      return { ...fixture, x: nextX };
    });

    return changed ? { ...doc, fixtures } : doc;
  } else {
    // Sort by y ascending, breaking ties by x and id
    const sorted = [...targets].sort(
      (a, b) => a.y - b.y || a.x - b.x || a.id.localeCompare(b.id),
    );
    const n = sorted.length;
    const minY = sorted[0].y;
    const maxY = sorted[n - 1].y;

    if (minY === maxY) {
      return doc;
    }

    const step = (maxY - minY) / (n - 1);
    for (let i = 0; i < n; i++) {
      if (i === 0) {
        nextPosMap.set(sorted[i].id, minY);
      } else if (i === n - 1) {
        nextPosMap.set(sorted[i].id, maxY);
      } else {
        nextPosMap.set(sorted[i].id, roundPlanCoord(minY + i * step));
      }
    }

    let changed = false;
    const fixtures = doc.fixtures.map((fixture) => {
      const nextY = nextPosMap.get(fixture.id);
      if (nextY === undefined || nextY === fixture.y) {
        return fixture;
      }
      changed = true;
      return { ...fixture, y: nextY };
    });

    return changed ? { ...doc, fixtures } : doc;
  }
}

/**
 * Rotates the specified fixtures around their respective centers by delta degrees.
 * Clamps result into [0, 360).
 */
export function rotateFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  deltaDegrees: number,
): EditorDoc {
  if (ids.length === 0) {
    return doc;
  }
  const idSet = new Set(ids);
  return mapFixtures(doc, idSet, (fixture) => {
    const currentRot = fixture.rotation ?? 0;
    const nextRot = ((Math.round(currentRot + deltaDegrees) % 360) + 360) % 360;
    if (nextRot === (fixture.rotation ?? 0)) {
      return fixture;
    }
    return {
      ...fixture,
      rotation: nextRot,
    };
  });
}

/**
 * Sets the exact rotation angle for the specified fixtures.
 * Clamps result into [0, 360).
 */
export function setFixturesRotation(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  degrees: number,
): EditorDoc {
  if (ids.length === 0) {
    return doc;
  }
  const idSet = new Set(ids);
  const nextRot = ((Math.round(degrees) % 360) + 360) % 360;
  return mapFixtures(doc, idSet, (fixture) => {
    if ((fixture.rotation ?? 0) === nextRot) {
      return fixture;
    }
    return {
      ...fixture,
      rotation: nextRot,
    };
  });
}

/**
 * Sets the exact uniform scale factor for the specified fixtures.
 * Constrains scale to [0.2, 5.0] (20% to 500%) and rounds to 2 decimal places.
 * Crucially, each fixture scales around its own center; (x, y) coordinates remain unchanged.
 */
export function setFixturesScale(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  scaleFactor: number,
): EditorDoc {
  if (ids.length === 0) {
    return doc;
  }
  const idSet = new Set(ids);
  const clampedScale = Math.round(Math.max(0.2, Math.min(5.0, scaleFactor)) * 100) / 100;
  return mapFixtures(doc, idSet, (fixture) => {
    const currentScale = fixture.scale ?? 1.0;
    if (Math.abs(currentScale - clampedScale) < 0.001) {
      return fixture;
    }
    return {
      ...fixture,
      scale: clampedScale,
    };
  });
}

/**
 * Adjusts the uniform scale of the specified fixtures by a delta factor (e.g. +0.1 for +10%).
 * Constrains resulting scale to [0.2, 5.0] and rounds to 2 decimal places.
 * Each fixture scales around its own center; positions and distance between fixture centers are preserved.
 */
export function scaleFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  deltaFactor: number,
): EditorDoc {
  if (ids.length === 0 || deltaFactor === 0) {
    return doc;
  }
  const idSet = new Set(ids);
  return mapFixtures(doc, idSet, (fixture) => {
    const currentScale = fixture.scale ?? 1.0;
    const nextScale = Math.round(Math.max(0.2, Math.min(5.0, currentScale + deltaFactor)) * 100) / 100;
    if (Math.abs(currentScale - nextScale) < 0.001) {
      return fixture;
    }
    return {
      ...fixture,
      scale: nextScale,
    };
  });
}

export interface VariantColorUpdate {
  hex: string;
  paletteIndex: number;
  colorMode: "auto" | "manual";
}

function findModelColorUpdate(
  updates: Readonly<Record<string, VariantColorUpdate>>,
  fixture: FixtureInstance,
): VariantColorUpdate | undefined {
  const modelKey = getModelWattageKey(fixture);
  return modelKey ? updates[modelKey] : undefined;
}

/**
 * Applies Model + Wattage variant color mappings across all matching instances
 * on an EditorDoc and updates doc.modelColors without affecting other models
 * or other wattage variants.
 */
export function applyVariantColorMappingToDoc(
  doc: EditorDoc,
  variantUpdates: Readonly<Record<string, VariantColorUpdate>>,
): EditorDoc {
  const keys = Object.keys(variantUpdates);
  if (keys.length === 0) {
    return doc;
  }

  const nextModelColors = { ...(doc.modelColors ?? {}) };
  for (const [key, update] of Object.entries(variantUpdates)) {
    nextModelColors[key] = { hex: update.hex, paletteIndex: update.paletteIndex };
  }

  let fixturesChanged = false;
  const nextFixtures = doc.fixtures.map((f) => {
    const update = findModelColorUpdate(variantUpdates, f);
    if (!update) {
      return f;
    }
    if (
      f.color === update.hex &&
      f.paletteIndex === update.paletteIndex &&
      f.colorMode === update.colorMode
    ) {
      return f;
    }
    fixturesChanged = true;
    return {
      ...f,
      color: update.hex,
      paletteIndex: update.paletteIndex,
      colorMode: update.colorMode,
    };
  });

  return {
    ...doc,
    fixtures: fixturesChanged ? nextFixtures : doc.fixtures,
    modelColors: nextModelColors,
  };
}

/**
 * Propagates Model + Wattage variant color mappings to other floors in a project
 * so the same Model + Wattage combination retains one consistent color across all floors.
 */
export function applyVariantColorMappingToOtherFloors(
  floors: readonly Floor[],
  excludeFloorId: string,
  variantUpdates: Readonly<Record<string, VariantColorUpdate>>,
): { floors: Floor[]; changed: boolean } {
  if (Object.keys(variantUpdates).length === 0) {
    return { floors: [...floors], changed: false };
  }

  let changed = false;
  const nextFloors = floors.map((fl) => {
    if (fl.id === excludeFloorId) {
      return fl;
    }

    let floorChanged = false;
    const nextModelColors = { ...(fl.modelColors ?? {}) };
    for (const [key, update] of Object.entries(variantUpdates)) {
      const hasVariantOnFloor =
        Boolean(nextModelColors[key]) ||
        (fl.fixtures ?? []).some((f) => getModelWattageKey(f) === key);
      if (!hasVariantOnFloor) continue;

      const prev = nextModelColors[key];
      if (!prev || prev.hex !== update.hex || prev.paletteIndex !== update.paletteIndex) {
        nextModelColors[key] = { hex: update.hex, paletteIndex: update.paletteIndex };
        floorChanged = true;
      }
    }

    const nextFixtures = (fl.fixtures ?? []).map((f) => {
      const update = findModelColorUpdate(variantUpdates, f);
      if (!update) return f;
      if (
        f.color === update.hex &&
        f.paletteIndex === update.paletteIndex &&
        f.colorMode === update.colorMode
      ) {
        return f;
      }
      floorChanged = true;
      return {
        ...f,
        color: update.hex,
        paletteIndex: update.paletteIndex,
        colorMode: update.colorMode,
      };
    });

    if (!floorChanged) {
      return fl;
    }
    changed = true;
    return {
      ...fl,
      fixtures: nextFixtures,
      modelColors: nextModelColors,
    };
  });

  return { floors: nextFloors, changed };
}
