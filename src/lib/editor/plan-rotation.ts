/**
 * Complete plan rotation math & immutable document transformations.
 *
 * Rotates the entire plan (background drawing, fixtures, symbols/orientations,
 * text annotations, lines, arrows, shapes, and calibration points) together as
 * one rigid system around the exact center of the complete plan bounds.
 */

import { roundPlanCoord, type Point, type Size } from "@/lib/editor/geometry";
import { getAreaBounds } from "@/lib/editor/area-ops";
import { getFixtureHalfDimensions } from "@/lib/editor/fixture-ops";
import {
  a3SheetRect,
  autoPlanRect,
  DEFAULT_PLAN_LAYOUT,
  DEFAULT_SHEET_ORIENTATION,
  normalizeSheetOrientation,
  resolvePlanRect,
  type PlanCalibration,
  type PlanLayout,
  type Rect,
  type SheetOrientation,
} from "@/lib/editor/sheet";
import type {
  AreaShape,
  CornerRadii,
  EditorDoc,
  FixtureInstance,
  PlanRotation,
} from "@/lib/editor/types";
import type { FloorBackground } from "@/lib/projects";

/** Normalizes any angle to 0 | 90 | 180 | 270 degrees clockwise. */
export function normalizePlanRotation(deg: unknown): PlanRotation {
  if (deg === 0 || deg === 90 || deg === 180 || deg === 270) {
    return deg;
  }
  if (typeof deg !== "number" || !Number.isFinite(deg)) {
    return 0;
  }
  const rounded = Math.round(deg / 90) * 90;
  const mod = ((rounded % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) {
    return mod;
  }
  return 0;
}

/**
 * Rotates a point around `center` by an exact multiple of 90° clockwise
 * in plan coordinates (+X right, +Y down).
 */
export function rotatePointByQuarterTurns(
  point: Point,
  center: Point,
  deltaDegrees: number,
): Point {
  const delta = normalizePlanRotation(deltaDegrees);
  if (delta === 0) {
    return { x: point.x, y: point.y };
  }
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  let nx: number;
  let ny: number;
  if (delta === 90) {
    nx = center.x - dy;
    ny = center.y + dx;
  } else if (delta === 180) {
    nx = center.x - dx;
    ny = center.y - dy;
  } else {
    // 270° CW = 90° CCW
    nx = center.x + dy;
    ny = center.y - dx;
  }
  return {
    x: roundPlanCoord(nx),
    y: roundPlanCoord(ny),
  };
}

/** Rotates an arbitrary point around `center` by any degree angle (used for bounds). */
function rotatePointArbitrary(point: Point, center: Point, degrees: number): Point {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  };
}

/** Effective image dimensions after applying a plan rotation. */
export function getRotatedSize(size: Size, rotation: PlanRotation): Size {
  if (rotation === 90 || rotation === 270) {
    return { width: size.height, height: size.width };
  }
  return { width: size.width, height: size.height };
}

/** Unrotated source drawing dimensions (respecting crop when active). */
export function getSourceImageSize(
  background: FloorBackground | null | undefined,
): Size | null {
  if (!background || background.width <= 0 || background.height <= 0) {
    return null;
  }
  if (background.crop && background.crop.width > 0 && background.crop.height > 0) {
    return { width: background.crop.width, height: background.crop.height };
  }
  return { width: background.width, height: background.height };
}

/** Resolves the current plan rectangle in sheet coordinates accounting for plan rotation. */
export function resolveCurrentPlanRect(
  background: FloorBackground | null | undefined,
  sheetOrientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
  planRotation?: PlanRotation,
): Rect | null {
  const sourceSize = getSourceImageSize(background);
  if (!sourceSize) {
    return null;
  }
  const rot = normalizePlanRotation(planRotation ?? background?.rotation);
  const rotatedSize = getRotatedSize(sourceSize, rot);
  return resolvePlanRect(rotatedSize, background?.plan, sheetOrientation);
}

/**
 * Computes the complete bounding box enclosing the floor plan background (if any),
 * all fixtures, all areas/annotations/lines/arrows/text, and calibration points.
 */
export function getCompletePlanBounds(
  doc: Pick<EditorDoc, "fixtures" | "areas" | "background" | "planRotation" | "sheetOrientation">,
  sheetOrientation?: SheetOrientation,
): Rect {
  const orientation = normalizeSheetOrientation(sheetOrientation ?? doc.sheetOrientation);
  const planRotation = normalizePlanRotation(doc.planRotation ?? doc.background?.rotation);
  const planRect = resolveCurrentPlanRect(doc.background, orientation, planRotation);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const includePoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  };

  const includeRect = (r: Rect) => {
    includePoint(r.x, r.y);
    includePoint(r.x + r.width, r.y + r.height);
  };

  if (planRect) {
    includeRect(planRect);
  }

  for (const f of doc.fixtures ?? []) {
    const dims = getFixtureHalfDimensions(f.symbol, f.rotation);
    const scale = typeof f.scale === "number" && Number.isFinite(f.scale) && f.scale > 0 ? f.scale : 1.0;
    // Use symmetric radius so arbitrary fixture rotation angles keep complete-plan center invariant
    const r = Math.max(dims.halfWidth, dims.halfHeight) * scale;
    includePoint(f.x - r, f.y - r);
    includePoint(f.x + r, f.y + r);
  }

  for (const area of doc.areas ?? []) {
    if (area.type === "text") {
      const fontSize = area.fontSize || 16;
      const lines = (area.text ?? "").split("\n");
      const lineHeight = fontSize * 1.25;
      const estWidth =
        area.width || Math.max(40, Math.max(...lines.map((l) => l.length), 1) * fontSize * 0.6);
      const estHeight = area.height || Math.max(20, lines.length * lineHeight);
      const textAlign = area.textAlign || "left";
      const x0 =
        textAlign === "center"
          ? area.x - estWidth / 2
          : textAlign === "right"
            ? area.x - estWidth
            : area.x;
      const y0 = area.y - fontSize;
      const corners: Point[] = [
        { x: x0, y: y0 },
        { x: x0 + estWidth, y: y0 },
        { x: x0 + estWidth, y: y0 + estHeight },
        { x: x0, y: y0 + estHeight },
      ];
      const rot = area.rotation ?? 0;
      const anchor = { x: area.x, y: area.y };
      for (const c of corners) {
        const rc = rot ? rotatePointArbitrary(c, anchor, rot) : c;
        includePoint(rc.x, rc.y);
      }
    } else {
      includeRect(getAreaBounds(area));
    }
  }

  if (doc.background?.calibration?.points) {
    includePoint(doc.background.calibration.points.start.x, doc.background.calibration.points.start.y);
    includePoint(doc.background.calibration.points.end.x, doc.background.calibration.points.end.y);
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return a3SheetRect(orientation);
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/** Rotates independent rectangle corner radii by multiples of 90° clockwise. */
export function rotateCornerRadii(
  radii: CornerRadii,
  deltaDegrees: number,
): CornerRadii {
  const delta = normalizePlanRotation(deltaDegrees);
  if (delta === 90) {
    return { tl: radii.bl, tr: radii.tl, br: radii.tr, bl: radii.br };
  }
  if (delta === 180) {
    return { tl: radii.br, tr: radii.bl, br: radii.tl, bl: radii.tr };
  }
  if (delta === 270) {
    return { tl: radii.tr, tr: radii.br, br: radii.bl, bl: radii.tl };
  }
  return { ...radii };
}

function rotateAreaForPlan(
  area: AreaShape,
  center: Point,
  delta: PlanRotation,
): AreaShape {
  if (delta === 0) {
    return area;
  }
  const swap = delta === 90 || delta === 270;
  const nextRotation = (((area.rotation ?? 0) + delta) % 360 + 360) % 360;

  if (area.type === "line" || area.type === "arrow") {
    const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
    const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
    const np1 = rotatePointByQuarterTurns(p1, center, delta);
    const np2 = rotatePointByQuarterTurns(p2, center, delta);
    const angle =
      ((Math.round((Math.atan2(np2.y - np1.y, np2.x - np1.x) * 180) / Math.PI) % 360) + 360) % 360;
    return {
      ...area,
      points: [np1, np2],
      x: Math.min(np1.x, np2.x),
      y: Math.min(np1.y, np2.y),
      width: roundPlanCoord(Math.abs(np1.x - np2.x)),
      height: roundPlanCoord(Math.abs(np1.y - np2.y)),
      rotation: angle,
    };
  }

  if (area.type === "polygon") {
    const pts = (area.points ?? []).map((p) => rotatePointByQuarterTurns(p, center, delta));
    const bounds =
      pts.length > 0
        ? getAreaBounds({ ...area, points: pts })
        : (() => {
            const rc = rotatePointByQuarterTurns(
              { x: area.x + area.width / 2, y: area.y + area.height / 2 },
              center,
              delta,
            );
            const nw = swap ? area.height : area.width;
            const nh = swap ? area.width : area.height;
            return {
              x: roundPlanCoord(rc.x - nw / 2),
              y: roundPlanCoord(rc.y - nh / 2),
              width: nw,
              height: nh,
            };
          })();
    return {
      ...area,
      points: pts.length > 0 ? pts : area.points,
      x: roundPlanCoord(bounds.x),
      y: roundPlanCoord(bounds.y),
      width: roundPlanCoord(bounds.width),
      height: roundPlanCoord(bounds.height),
      rotation: nextRotation,
    };
  }

  if (area.type === "text") {
    const pt = rotatePointByQuarterTurns({ x: area.x, y: area.y }, center, delta);
    return {
      ...area,
      x: pt.x,
      y: pt.y,
      rotation: nextRotation,
    };
  }

  // Rectangle or Circle
  const rc = {
    x: area.x + area.width / 2,
    y: area.y + area.height / 2,
  };
  const nrc = rotatePointByQuarterTurns(rc, center, delta);
  const nw = swap ? area.height : area.width;
  const nh = swap ? area.width : area.height;
  return {
    ...area,
    x: roundPlanCoord(nrc.x - nw / 2),
    y: roundPlanCoord(nrc.y - nh / 2),
    width: roundPlanCoord(nw),
    height: roundPlanCoord(nh),
    ...(area.type === "rectangle" && area.cornerRadii
      ? { cornerRadii: rotateCornerRadii(area.cornerRadii, delta) }
      : {}),
    rotation: nextRotation,
  };
}

function rotateFixtureForPlan(
  fixture: FixtureInstance,
  center: Point,
  delta: PlanRotation,
): FixtureInstance {
  if (delta === 0) {
    return fixture;
  }
  const pt = rotatePointByQuarterTurns({ x: fixture.x, y: fixture.y }, center, delta);
  const nextRot = ((Math.round((fixture.rotation ?? 0) + delta) % 360) + 360) % 360;
  return {
    ...fixture,
    x: pt.x,
    y: pt.y,
    rotation: nextRot,
  };
}

function rotateCalibrationForPlan(
  calibration: PlanCalibration | undefined,
  center: Point,
  delta: PlanRotation,
): PlanCalibration | undefined {
  if (
    !calibration ||
    !calibration.points?.start ||
    !calibration.points?.end ||
    delta === 0
  ) {
    return calibration;
  }
  return {
    ...calibration,
    points: {
      start: rotatePointByQuarterTurns(calibration.points.start, center, delta),
      end: rotatePointByQuarterTurns(calibration.points.end, center, delta),
    },
  };
}

/**
 * Computes a PlanLayout that places `rotatedImageSize` at the exact `toRect`
 * rectangle on the A3 sheet.
 */
export function planLayoutFromRect(
  rotatedImageSize: Size,
  toRect: Rect,
  fitMode: PlanLayout["fit"] = "fit",
  sheetOrientation: SheetOrientation = DEFAULT_SHEET_ORIENTATION,
): PlanLayout {
  const auto = autoPlanRect(rotatedImageSize, fitMode, sheetOrientation);
  if (auto.width <= 0 || auto.height <= 0) {
    return { ...DEFAULT_PLAN_LAYOUT, fit: fitMode };
  }
  const newScale = (toRect.width / auto.width) * 100;
  const newOffsetX = toRect.x + toRect.width / 2 - (auto.x + auto.width / 2);
  const newOffsetY = toRect.y + toRect.height / 2 - (auto.y + auto.height / 2);
  return {
    fit: fitMode,
    scale: roundPlanCoord(newScale),
    offsetX: roundPlanCoord(newOffsetX),
    offsetY: roundPlanCoord(newOffsetY),
  };
}

/**
 * Rotates the complete plan document by `deltaDegrees` (multiples of 90° clockwise)
 * around the exact center of the complete plan bounds.
 */
export function rotatePlanDocument(
  doc: EditorDoc,
  deltaDegrees: number,
  sheetOrientation?: SheetOrientation,
): EditorDoc {
  const delta = normalizePlanRotation(deltaDegrees);
  const currentRotation = normalizePlanRotation(doc.planRotation ?? doc.background?.rotation);
  if (delta === 0) {
    return doc;
  }

  const orientation = normalizeSheetOrientation(sheetOrientation ?? doc.sheetOrientation);
  const nextRotation = normalizePlanRotation(currentRotation + delta);

  const bounds = getCompletePlanBounds(doc, orientation);
  const center: Point = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };

  const nextFixtures = doc.fixtures.map((f) => rotateFixtureForPlan(f, center, delta));
  const nextAreas = doc.areas ? doc.areas.map((a) => rotateAreaForPlan(a, center, delta)) : doc.areas;

  let nextBackground = doc.background;
  if (nextBackground) {
    const sourceSize = getSourceImageSize(nextBackground);
    let nextPlan = nextBackground.plan;
    if (sourceSize) {
      const prevRect = resolveCurrentPlanRect(nextBackground, orientation, currentRotation);
      if (prevRect) {
        const prevCenter = {
          x: prevRect.x + prevRect.width / 2,
          y: prevRect.y + prevRect.height / 2,
        };
        const nextCenter = rotatePointByQuarterTurns(prevCenter, center, delta);
        const swap = delta === 90 || delta === 270;
        const nextW = swap ? prevRect.height : prevRect.width;
        const nextH = swap ? prevRect.width : prevRect.height;
        const toRect: Rect = {
          x: nextCenter.x - nextW / 2,
          y: nextCenter.y - nextH / 2,
          width: nextW,
          height: nextH,
        };
        const nextRotatedSize = getRotatedSize(sourceSize, nextRotation);
        nextPlan = planLayoutFromRect(
          nextRotatedSize,
          toRect,
          nextBackground.plan?.fit ?? "fit",
          orientation,
        );
      }
    }

    const nextCalibration = rotateCalibrationForPlan(
      nextBackground.calibration,
      center,
      delta,
    );

    nextBackground = {
      ...nextBackground,
      rotation: nextRotation,
      ...(nextPlan ? { plan: nextPlan } : {}),
      ...(nextCalibration ? { calibration: nextCalibration } : {}),
    };
  }

  return {
    ...doc,
    fixtures: nextFixtures,
    ...(nextAreas !== undefined ? { areas: nextAreas } : {}),
    ...(nextBackground !== undefined ? { background: nextBackground } : {}),
    planRotation: nextRotation,
  };
}

/**
 * Resets the complete plan rotation back to 0° by applying the inverse rotation
 * around the exact center of the complete plan bounds.
 */
export function resetPlanDocumentRotation(
  doc: EditorDoc,
  sheetOrientation?: SheetOrientation,
): EditorDoc {
  const currentRotation = normalizePlanRotation(doc.planRotation ?? doc.background?.rotation);
  if (currentRotation === 0) {
    return doc;
  }
  const inverseDelta = normalizePlanRotation(360 - currentRotation);
  return rotatePlanDocument(doc, inverseDelta, sheetOrientation);
}

/**
 * Returns the SVG transform string to rotate an unrotated `srcW x srcH` element
 * into its rotated `(0, 0, effW, effH)` box.
 */
export function getSvgRotationTransform(
  rotation: PlanRotation,
  srcW: number,
  srcH: number,
): string | undefined {
  if (rotation === 90) {
    return `translate(${srcH} 0) rotate(90)`;
  }
  if (rotation === 180) {
    return `translate(${srcW} ${srcH}) rotate(180)`;
  }
  if (rotation === 270) {
    return `translate(0 ${srcW}) rotate(270)`;
  }
  return undefined;
}

/**
 * Maps a normalized [0..1] crop rectangle drawn in rotated plan space back into
 * unrotated normalized [0..1] source image space.
 */
export function inverseRotateNormalizedCrop(
  relRect: { x: number; y: number; width: number; height: number },
  rotation: PlanRotation,
): { x: number; y: number; width: number; height: number } {
  const { x: rx, y: ry, width: rw, height: rh } = relRect;
  if (rotation === 90) {
    return {
      x: ry,
      y: 1 - (rx + rw),
      width: rh,
      height: rw,
    };
  }
  if (rotation === 180) {
    return {
      x: 1 - (rx + rw),
      y: 1 - (ry + rh),
      width: rw,
      height: rh,
    };
  }
  if (rotation === 270) {
    return {
      x: 1 - (ry + rh),
      y: rx,
      width: rh,
      height: rw,
    };
  }
  return relRect;
}
