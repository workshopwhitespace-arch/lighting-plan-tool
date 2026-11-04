/**
 * A3 drawing sheet and floor-plan placement maths.
 *
 * The editor world is a fixed A3 sheet. World coordinates are expressed in
 * *plan units*, where one plan unit is exactly 0.25 mm on paper
 * (`PLAN_UNITS_PER_MM = 4`). A3 landscape therefore measures 1680 × 1188
 * plan units and portrait 1188 × 1680 plan units — identical on every device,
 * zoom level and export, because nothing here depends on screen pixels.
 *
 * The imported floor-plan image is placed by its own `PlanLayout` (fit/fill,
 * percentage scale and offset). Fixtures and area overlays live in sheet
 * coordinates and are never transformed when the plan is scaled or moved, so
 * plan scaling can never silently move placed fixtures.
 */

import type { Size } from "@/lib/editor/geometry";
import type { AreaShape, FixtureInstance } from "@/lib/editor/types";

export type SheetOrientation = "landscape" | "portrait";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A3 sheet in millimetres. */
export const A3_WIDTH_MM = 420;
export const A3_HEIGHT_MM = 297;

/** Plan units per millimetre of paper (1 plan unit = 0.25 mm). */
export const PLAN_UNITS_PER_MM = 4;
export const MM_PER_PLAN_UNIT = 1 / PLAN_UNITS_PER_MM;

/** Default printable margin around the sheet, in millimetres. */
export const SHEET_MARGIN_MM = 12;

/** Top title and header area height in mm (matches PDF/PPTX export header layout). */
export const SHEET_HEADER_HEIGHT_MM = 28;

/** Bottom page margin in mm. */
export const SHEET_BOTTOM_MARGIN_MM = 10;

/** Left page margin in mm. */
export const SHEET_LEFT_MARGIN_MM = 15;

/** Right page margin in mm. */
export const SHEET_RIGHT_MARGIN_MM = 15;

/** Fixture Legend card width in mm (matches export legendWidth = 55mm). */
export const FIXTURE_LEGEND_WIDTH_MM = 55;

/** Gap between drawing area and Fixture Legend in mm. */
export const DRAWING_LEGEND_GAP_MM = 5;

export const DEFAULT_SHEET_ORIENTATION: SheetOrientation = "landscape";

/** Minimum / maximum plan scale as a percentage of the automatic fit scale. */
export const MIN_PLAN_SCALE_PERCENT = 10;
export const MAX_PLAN_SCALE_PERCENT = 400;

export type PlanFitMode = "fit" | "fill";

/** Persisted placement of the floor-plan image inside the A3 sheet. */
export interface PlanLayout {
  /** "fit" keeps the whole plan visible; "fill" may crop it. */
  fit: PlanFitMode;
  /** Percentage of the automatic fit/fill scale. 100 = automatic. */
  scale: number;
  /** Offset in plan units from the centred position. */
  offsetX: number;
  offsetY: number;
}

export type DistanceUnit = "mm" | "cm" | "ft" | "in";

export interface CalibrationPoint {
  x: number;
  y: number;
}

/** Real-world scale calibration captured from two points on the plan. */
export interface PlanCalibration {
  /** The two points the user picked, in plan units. */
  points: { start: CalibrationPoint; end: CalibrationPoint };
  /** Plan-unit distance between the two points. */
  planUnits: number;
  /** Real-world distance the user entered, converted to millimetres. */
  distanceMm: number;
  /** Real-world millimetres represented by one plan unit. */
  mmPerPlanUnit: number;
  /** Drawing scale denominator: 50 means 1:50. */
  denominator: number;
  /** What the user typed, kept for display/editing. */
  input: { value: number; unit: DistanceUnit };
  calibratedAt: string;
}

export const MM_PER_UNIT: Record<DistanceUnit, number> = {
  mm: 1,
  cm: 10,
  ft: 304.8,
  in: 25.4,
};

export const DISTANCE_UNITS: readonly { value: DistanceUnit; label: string }[] = [
  { value: "mm", label: "mm" },
  { value: "cm", label: "cm" },
  { value: "ft", label: "ft" },
  { value: "in", label: "in" },
];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function asFinite(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** A3 sheet size in plan units for the given orientation. */
export function a3SheetSize(orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION): Size {
  return orientation === "portrait"
    ? { width: A3_HEIGHT_MM * PLAN_UNITS_PER_MM, height: A3_WIDTH_MM * PLAN_UNITS_PER_MM }
    : { width: A3_WIDTH_MM * PLAN_UNITS_PER_MM, height: A3_HEIGHT_MM * PLAN_UNITS_PER_MM };
}

/** The A3 sheet rectangle in world coordinates (always anchored at 0,0). */
export function a3SheetRect(orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION): Rect {
  const size = a3SheetSize(orientation);
  return { x: 0, y: 0, width: size.width, height: size.height };
}

/**
 * Reserved FIXTURE LEGEND rectangle on the A3 sheet in plan units.
 * Exactly matches the exported PDF and PPTX legend placement on the right side.
 */
export function a3LegendRect(
  orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
  options?: { fixtureCount?: number },
): Rect {
  void options;
  const sheet = a3SheetRect(orientation);
  const legendW = FIXTURE_LEGEND_WIDTH_MM * PLAN_UNITS_PER_MM;
  const rightMargin = SHEET_RIGHT_MARGIN_MM * PLAN_UNITS_PER_MM;
  const topY = SHEET_HEADER_HEIGHT_MM * PLAN_UNITS_PER_MM;
  const bottomMargin = SHEET_BOTTOM_MARGIN_MM * PLAN_UNITS_PER_MM;
  const height = Math.max(sheet.height - topY - bottomMargin, 1);
  const x = sheet.width - rightMargin - legendW;
  return {
    x,
    y: topY,
    width: legendW,
    height,
  };
}

/**
 * Dedicated Available Drawing Area rectangle where the floor plan is placed and fitted,
 * strictly outside the reserved FIXTURE LEGEND area and sheet margins.
 */
export function a3DrawingAreaRect(
  orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
  options?: { fixtureCount?: number },
): Rect {
  const sheet = a3SheetRect(orientation);
  const leftX = SHEET_LEFT_MARGIN_MM * PLAN_UNITS_PER_MM;
  const topY = SHEET_HEADER_HEIGHT_MM * PLAN_UNITS_PER_MM;
  const bottomMargin = SHEET_BOTTOM_MARGIN_MM * PLAN_UNITS_PER_MM;
  const legend = a3LegendRect(orientation, options);
  const gap = DRAWING_LEGEND_GAP_MM * PLAN_UNITS_PER_MM;

  const width = Math.max(legend.x - gap - leftX, 1);
  const height = Math.max(sheet.height - topY - bottomMargin, 1);

  return {
    x: leftX,
    y: topY,
    width,
    height,
  };
}

/** Printable area of the sheet, inset by `marginMm` on every side. */
export function a3PrintableRect(
  orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
  marginMm: number = SHEET_MARGIN_MM,
): Rect {
  const sheet = a3SheetRect(orientation);
  const margin = Math.max(0, marginMm) * PLAN_UNITS_PER_MM;
  return {
    x: margin,
    y: margin,
    width: Math.max(sheet.width - margin * 2, 1),
    height: Math.max(sheet.height - margin * 2, 1),
  };
}

/** Default layout used for every newly imported plan: Fit to A3, 100%. */
export const DEFAULT_PLAN_LAYOUT: PlanLayout = {
  fit: "fit",
  scale: 100,
  offsetX: 0,
  offsetY: 0,
};

/**
 * Aspect-preserving automatic placement of the plan inside the usable drawing area
 * (strictly outside the reserved FIXTURE LEGEND area and margins).
 */
export function autoPlanRect(
  image: Size,
  fit: PlanFitMode,
  orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
  customArea?: Rect,
): Rect {
  const area = customArea ?? a3DrawingAreaRect(orientation);
  const width = Math.max(asFinite(image.width, 1), 1);
  const height = Math.max(asFinite(image.height, 1), 1);
  const fitScale = Math.min(area.width / width, area.height / height);
  const fillScale = Math.max(area.width / width, area.height / height);
  const scale = fit === "fill" ? fillScale : fitScale;
  const placedWidth = width * scale;
  const placedHeight = height * scale;
  return {
    x: area.x + (area.width - placedWidth) / 2,
    y: area.y + (area.height - placedHeight) / 2,
    width: placedWidth,
    height: placedHeight,
  };
}

/**
 * Final plan rectangle in sheet coordinates.
 *
 * Legacy floors (no `plan` metadata) keep their historical placement — the
 * image occupies (0,0,width,height) at 1:1 — so existing fixtures stay exactly
 * aligned with the drawing they were placed against.
 */
export function resolvePlanRect(
  image: Size | null,
  layout: PlanLayout | undefined,
  orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
): Rect | null {
  if (!image || image.width <= 0 || image.height <= 0) {
    return null;
  }
  if (!layout) {
    return { x: 0, y: 0, width: image.width, height: image.height };
  }
  const auto = autoPlanRect(image, layout.fit, orientation);
  const factor = clamp(layout.scale, MIN_PLAN_SCALE_PERCENT, MAX_PLAN_SCALE_PERCENT) / 100;
  const width = auto.width * factor;
  const height = auto.height * factor;
  const centerX = auto.x + auto.width / 2 + asFinite(layout.offsetX);
  const centerY = auto.y + auto.height / 2 + asFinite(layout.offsetY);
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  };
}

/** True when the plan fits completely inside the sheet. */
export function isPlanInsideSheet(
  rect: Rect | null,
  orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
  tolerance = 0.5,
): boolean {
  if (!rect) {
    return true;
  }
  const sheet = a3SheetRect(orientation);
  return (
    rect.x >= -tolerance &&
    rect.y >= -tolerance &&
    rect.x + rect.width <= sheet.width + tolerance &&
    rect.y + rect.height <= sheet.height + tolerance
  );
}

export interface ExportDrawingGeometry {
  /** Coordinate space that fixtures and areas are expressed in. */
  worldSize: Size;
  /** Where the raster is drawn inside that space (null without a raster). */
  imageRect: Rect | null;
  /** True when the world is the fixed A3 sheet (new floors). */
  usesSheet: boolean;
}

/**
 * Coordinate space used when exporting a floor drawing.
 *
 * Floors with `plan` metadata are exported against the fixed A3 sheet, with
 * the raster placed at its resolved plan rectangle, so the PDF/PPTX sheet
 * matches the editor exactly. Legacy floors (no `plan`) keep their original
 * 1:1 raster coordinate space so existing exports and fixture alignment are
 * unchanged.
 */
export function resolveExportDrawing(
  image: Size | null,
  layout: PlanLayout | undefined,
  orientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
): ExportDrawingGeometry {
  const sheet = a3SheetSize(orientation);
  if (!image || image.width <= 0 || image.height <= 0) {
    return { worldSize: sheet, imageRect: null, usesSheet: true };
  }
  if (!layout) {
    return {
      worldSize: { width: image.width, height: image.height },
      imageRect: { x: 0, y: 0, width: image.width, height: image.height },
      usesSheet: false,
    };
  }
  return {
    worldSize: sheet,
    imageRect: resolvePlanRect(image, layout, orientation),
    usesSheet: true,
  };
}

/** Effective plan scale as a percentage of the automatic fit scale. */
export function planScalePercent(layout: PlanLayout | undefined): number {
  return layout ? clamp(layout.scale, MIN_PLAN_SCALE_PERCENT, MAX_PLAN_SCALE_PERCENT) : 100;
}

export function withPlanScale(layout: PlanLayout, percent: number): PlanLayout {
  return {
    ...layout,
    scale: Math.round(clamp(percent, MIN_PLAN_SCALE_PERCENT, MAX_PLAN_SCALE_PERCENT) * 10) / 10,
  };
}

export function withPlanFit(layout: PlanLayout, fit: PlanFitMode): PlanLayout {
  return { ...layout, fit, scale: 100, offsetX: 0, offsetY: 0 };
}

export function withPlanOffset(layout: PlanLayout, offsetX: number, offsetY: number): PlanLayout {
  return { ...layout, offsetX, offsetY };
}

export function nudgePlan(layout: PlanLayout, dx: number, dy: number): PlanLayout {
  return {
    ...layout,
    offsetX: Math.round((asFinite(layout.offsetX) + dx) * 100) / 100,
    offsetY: Math.round((asFinite(layout.offsetY) + dy) * 100) / 100,
  };
}

export function centerPlan(layout: PlanLayout): PlanLayout {
  return { ...layout, offsetX: 0, offsetY: 0 };
}

/** Reset scale to the automatic fit while keeping the current fit mode. */
export function resetPlanScale(layout: PlanLayout): PlanLayout {
  return { ...layout, scale: 100, offsetX: 0, offsetY: 0 };
}

export function normalizeSheetOrientation(raw: unknown): SheetOrientation {
  return raw === "portrait" ? "portrait" : DEFAULT_SHEET_ORIENTATION;
}

/**
 * Maps a coordinate from an old plan rectangle to a new plan rectangle
 * so that points placed on architectural features remain anchored to the same
 * relative position on the floor-plan image when it is scaled or moved.
 */
export function mapPointBetweenRects(
  point: { x: number; y: number },
  fromRect: Rect,
  toRect: Rect,
): { x: number; y: number } {
  if (fromRect.width <= 0 || fromRect.height <= 0) {
    return { ...point };
  }
  const relX = (point.x - fromRect.x) / fromRect.width;
  const relY = (point.y - fromRect.y) / fromRect.height;
  return {
    x: toRect.x + relX * toRect.width,
    y: toRect.y + relY * toRect.height,
  };
}

/**
 * Transforms fixture placement coordinates when the floor-plan image is scaled
 * or moved, keeping placed fixtures accurately aligned with the architectural
 * features they were placed on. Fixture symbol sizes remain unchanged.
 */
export function transformFixturesForPlanRectChange(
  fixtures: readonly FixtureInstance[],
  fromRect: Rect,
  toRect: Rect,
): FixtureInstance[] {
  if (fromRect.width <= 0 || fromRect.height <= 0) {
    return [...fixtures];
  }
  return fixtures.map((f) => {
    const pt = mapPointBetweenRects({ x: f.x, y: f.y }, fromRect, toRect);
    return {
      ...f,
      x: Math.round(pt.x * 10) / 10,
      y: Math.round(pt.y * 10) / 10,
    };
  });
}

/**
 * Transforms drawing area shapes (rectangle, polygon, line) when the floor-plan
 * image is scaled or moved, keeping areas aligned with the plan. Line thickness
 * and corner radii remain unchanged.
 */
export function transformAreasForPlanRectChange(
  areas: readonly AreaShape[],
  fromRect: Rect,
  toRect: Rect,
): AreaShape[] {
  if (fromRect.width <= 0 || fromRect.height <= 0) {
    return [...areas];
  }
  const scaleX = toRect.width / fromRect.width;
  const scaleY = toRect.height / fromRect.height;

  return areas.map((area) => {
    const origin = mapPointBetweenRects({ x: area.x, y: area.y }, fromRect, toRect);
    const updated: AreaShape = {
      ...area,
      x: Math.round(origin.x * 10) / 10,
      y: Math.round(origin.y * 10) / 10,
      width: Math.round(area.width * scaleX * 10) / 10,
      height: Math.round(area.height * scaleY * 10) / 10,
    };
    if (area.points && area.points.length > 0) {
      updated.points = area.points.map((p) => {
        const pt = mapPointBetweenRects(p, fromRect, toRect);
        return {
          x: Math.round(pt.x * 10) / 10,
          y: Math.round(pt.y * 10) / 10,
        };
      });
    }
    return updated;
  });
}

export type PlanResizeHandle = "nw" | "ne" | "se" | "sw" | "n" | "s" | "e" | "w";

/**
 * Resizes the floor-plan rectangle from one of its border handles while preserving aspect ratio.
 */
export function computePlanResizeRect(
  initialRect: Rect,
  handle: PlanResizeHandle,
  dx: number,
  dy: number,
): Rect {
  const aspect = initialRect.width / Math.max(initialRect.height, 1);
  let toRect: Rect = { ...initialRect };

  if (handle === "se") {
    const deltaW = Math.abs(dx) >= Math.abs(dy * aspect) ? dx : dy * aspect;
    const newW = Math.max(50, initialRect.width + deltaW);
    const newH = Math.max(50, newW / aspect);
    toRect = { x: initialRect.x, y: initialRect.y, width: newW, height: newH };
  } else if (handle === "nw") {
    const anchorX = initialRect.x + initialRect.width;
    const anchorY = initialRect.y + initialRect.height;
    const deltaW = Math.abs(dx) >= Math.abs(dy * aspect) ? -dx : -dy * aspect;
    const newW = Math.max(50, initialRect.width + deltaW);
    const newH = Math.max(50, newW / aspect);
    toRect = { x: anchorX - newW, y: anchorY - newH, width: newW, height: newH };
  } else if (handle === "ne") {
    const anchorX = initialRect.x;
    const anchorY = initialRect.y + initialRect.height;
    const deltaW = Math.abs(dx) >= Math.abs(dy * aspect) ? dx : -dy * aspect;
    const newW = Math.max(50, initialRect.width + deltaW);
    const newH = Math.max(50, newW / aspect);
    toRect = { x: anchorX, y: anchorY - newH, width: newW, height: newH };
  } else if (handle === "sw") {
    const anchorX = initialRect.x + initialRect.width;
    const anchorY = initialRect.y;
    const deltaW = Math.abs(dx) >= Math.abs(dy * aspect) ? -dx : dy * aspect;
    const newW = Math.max(50, initialRect.width + deltaW);
    const newH = Math.max(50, newW / aspect);
    toRect = { x: anchorX - newW, y: anchorY, width: newW, height: newH };
  } else if (handle === "e") {
    const newW = Math.max(50, initialRect.width + dx);
    const newH = Math.max(50, newW / aspect);
    const cy = initialRect.y + initialRect.height / 2;
    toRect = { x: initialRect.x, y: cy - newH / 2, width: newW, height: newH };
  } else if (handle === "w") {
    const anchorX = initialRect.x + initialRect.width;
    const newW = Math.max(50, initialRect.width - dx);
    const newH = Math.max(50, newW / aspect);
    const cy = initialRect.y + initialRect.height / 2;
    toRect = { x: anchorX - newW, y: cy - newH / 2, width: newW, height: newH };
  } else if (handle === "s") {
    const newH = Math.max(50, initialRect.height + dy);
    const newW = Math.max(50, newH * aspect);
    const cx = initialRect.x + initialRect.width / 2;
    toRect = { x: cx - newW / 2, y: initialRect.y, width: newW, height: newH };
  } else if (handle === "n") {
    const anchorY = initialRect.y + initialRect.height;
    const newH = Math.max(50, initialRect.height - dy);
    const newW = Math.max(50, newH * aspect);
    const cx = initialRect.x + initialRect.width / 2;
    toRect = { x: cx - newW / 2, y: anchorY - newH, width: newW, height: newH };
  }

  return {
    x: Math.round(toRect.x * 10) / 10,
    y: Math.round(toRect.y * 10) / 10,
    width: Math.round(toRect.width * 10) / 10,
    height: Math.round(toRect.height * 10) / 10,
  };
}

export function parsePlanLayout(raw: unknown): PlanLayout | undefined {
  if (typeof raw !== "object" || raw === null) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  const fit: PlanFitMode = record.fit === "fill" ? "fill" : "fit";
  return {
    fit,
    scale: clamp(asFinite(record.scale, 100), MIN_PLAN_SCALE_PERCENT, MAX_PLAN_SCALE_PERCENT),
    offsetX: asFinite(record.offsetX, 0),
    offsetY: asFinite(record.offsetY, 0),
  };
}

/** Converts a user-entered distance to millimetres. */
export function distanceToMm(value: number, unit: DistanceUnit): number {
  return Math.max(0, asFinite(value, 0)) * MM_PER_UNIT[unit];
}

/**
 * Builds a calibration record from two picked points and a known distance.
 * Returns `null` when the points coincide or the distance is not positive.
 */
export function createCalibration(
  start: CalibrationPoint,
  end: CalibrationPoint,
  value: number,
  unit: DistanceUnit,
  now: string = new Date().toISOString(),
): PlanCalibration | null {
  const planUnits = Math.hypot(end.x - start.x, end.y - start.y);
  const distanceMm = distanceToMm(value, unit);
  if (!Number.isFinite(planUnits) || planUnits <= 0 || distanceMm <= 0) {
    return null;
  }
  const mmPerPlanUnit = distanceMm / planUnits;
  // One plan unit prints as 0.25 mm, so the scale denominator is the ratio
  // between real-world millimetres and printed millimetres per plan unit.
  const denominator = mmPerPlanUnit / MM_PER_PLAN_UNIT;
  return {
    points: {
      start: { x: start.x, y: start.y },
      end: { x: end.x, y: end.y },
    },
    planUnits,
    distanceMm,
    mmPerPlanUnit,
    denominator,
    input: { value, unit },
    calibratedAt: now,
  };
}

export function parseCalibration(raw: unknown): PlanCalibration | undefined {
  if (typeof raw !== "object" || raw === null) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  const points = record.points as Record<string, unknown> | undefined;
  const start = points?.start as Record<string, unknown> | undefined;
  const end = points?.end as Record<string, unknown> | undefined;
  const input = record.input as Record<string, unknown> | undefined;
  if (!start || !end || !input) {
    return undefined;
  }
  const unit = (["mm", "cm", "ft", "in"] as const).includes(input.unit as DistanceUnit)
    ? (input.unit as DistanceUnit)
    : "mm";
  const calibration: PlanCalibration = {
    points: {
      start: { x: asFinite(start.x), y: asFinite(start.y) },
      end: { x: asFinite(end.x), y: asFinite(end.y) },
    },
    planUnits: asFinite(record.planUnits),
    distanceMm: asFinite(record.distanceMm),
    mmPerPlanUnit: asFinite(record.mmPerPlanUnit),
    denominator: asFinite(record.denominator),
    input: { value: asFinite(input.value), unit },
    calibratedAt:
      typeof record.calibratedAt === "string" ? record.calibratedAt : new Date().toISOString(),
  };
  return calibration.denominator > 0 ? calibration : undefined;
}

/** Formats a scale denominator, e.g. 50 → "1:50". */
export function formatScale(denominator: number): string {
  if (!Number.isFinite(denominator) || denominator <= 0) {
    return "—";
  }
  return `1:${Math.round(denominator * 10) / 10}`;
}

/** Human readable summary of a calibration, e.g. "1:50 · 1 unit = 12.5 mm". */
export function describeCalibration(calibration: PlanCalibration | undefined): string {
  if (!calibration) {
    return "Not calibrated";
  }
  const mm = Math.round(calibration.mmPerPlanUnit * 100) / 100;
  return `${formatScale(calibration.denominator)} · 1 unit = ${mm} mm`;
}
