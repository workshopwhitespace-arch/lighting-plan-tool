/**
 * Snapping and alignment engine for the Line Tool.
 *
 * Provides real-time magnetic snapping and temporary alignment reference guides
 * while drawing or editing lines on the floor plan:
 * - Existing fixture centers
 * - Other line endpoints and segments
 * - Rectangle corners, centers, and edges
 * - Polygon vertices and edges
 * - Ortho lock (horizontal & vertical relative to start point)
 */

import { roundPlanCoord } from "@/lib/editor/geometry";
import type { AreaShape } from "@/lib/editor/types";
import type { FixtureInstance } from "@/lib/editor/types";
import type { AlignmentGuide, AlignmentGuideType } from "@/lib/editor/snapping";

export interface SnapLinePointOptions {
  /** The point being moved or placed (plan coordinates). */
  point: { x: number; y: number };
  /** Start point of the line if dragging end point (enables ortho lock). */
  startPoint?: { x: number; y: number };
  /** Static fixtures on canvas. */
  fixtures?: readonly FixtureInstance[];
  /** Static area shapes on canvas (rectangles, polygons, lines). */
  areas?: readonly AreaShape[];
  /** Ignore an area ID when editing an existing line. */
  ignoreAreaId?: string;
  /** Tolerance in screen pixels (default 8). */
  toleranceScreenPx?: number;
  /** Plan units per screen pixel (default 1). */
  planPerPixel?: number;
  /** Whether snapping is enabled (defaults to true). */
  snapEnabled?: boolean;
}

export type LineSnapTargetType =
  | "fixture"
  | "endpoint"
  | "corner"
  | "vertex"
  | "edge"
  | "ortho";

export interface SnapLinePointResult {
  point: { x: number; y: number };
  guides: AlignmentGuide[];
  snappedX: boolean;
  snappedY: boolean;
  snapTargetType?: LineSnapTargetType;
}

interface TargetPoint {
  x: number;
  y: number;
  type: LineSnapTargetType;
  label?: string;
}

interface TargetLineX {
  x: number;
  yMin: number;
  yMax: number;
  type: AlignmentGuideType;
  targetType: LineSnapTargetType;
}

interface TargetLineY {
  y: number;
  xMin: number;
  xMax: number;
  type: AlignmentGuideType;
  targetType: LineSnapTargetType;
}

interface TargetSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  targetType: LineSnapTargetType;
}

/**
 * Project point (px, py) onto segment (x1, y1) -> (x2, y2).
 */
function projectPointToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { projX: number; projY: number; dist: number; t: number } {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    const d = Math.hypot(px - x1, py - y1);
    return { projX: x1, projY: y1, dist: d, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  const dist = Math.hypot(px - projX, py - projY);
  return { projX, projY, dist, t };
}

/**
 * Extracts alignment points, orthogonal reference lines, and edge segments
 * from fixtures, existing lines, rectangles, and polygons.
 */
function extractLineSnapTargets(
  fixtures: readonly FixtureInstance[] = [],
  areas: readonly AreaShape[] = [],
  startPoint?: { x: number; y: number },
  ignoreAreaId?: string,
) {
  const targetPoints: TargetPoint[] = [];
  const linesX: TargetLineX[] = [];
  const linesY: TargetLineY[] = [];
  const segments: TargetSegment[] = [];

  // 1. Fixture centers
  for (const f of fixtures) {
    targetPoints.push({ x: f.x, y: f.y, type: "fixture", label: "Fixture" });
    linesX.push({
      x: f.x,
      yMin: f.y - 50,
      yMax: f.y + 50,
      type: "center-x",
      targetType: "fixture",
    });
    linesY.push({
      y: f.y,
      xMin: f.x - 50,
      xMax: f.x + 50,
      type: "center-y",
      targetType: "fixture",
    });
  }

  // 2. Area shapes (lines, rectangles, polygons)
  for (const area of areas) {
    if (ignoreAreaId && area.id === ignoreAreaId) {
      continue;
    }

    if (area.type === "line") {
      const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
      const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };

      targetPoints.push(
        { x: p1.x, y: p1.y, type: "endpoint", label: "Line Endpoint" },
        { x: p2.x, y: p2.y, type: "endpoint", label: "Line Endpoint" },
      );

      const minY = Math.min(p1.y, p2.y);
      const maxY = Math.max(p1.y, p2.y);
      const minX = Math.min(p1.x, p2.x);
      const maxX = Math.max(p1.x, p2.x);

      linesX.push(
        { x: p1.x, yMin: minY, yMax: maxY, type: "vertex", targetType: "endpoint" },
        { x: p2.x, yMin: minY, yMax: maxY, type: "vertex", targetType: "endpoint" },
      );
      linesY.push(
        { y: p1.y, xMin: minX, xMax: maxX, type: "vertex", targetType: "endpoint" },
        { y: p2.y, xMin: minX, xMax: maxX, type: "vertex", targetType: "endpoint" },
      );

      segments.push({
        x1: p1.x,
        y1: p1.y,
        x2: p2.x,
        y2: p2.y,
        targetType: "endpoint",
      });
    } else if (area.type === "rectangle") {
      const { x, y, width, height } = area;
      const right = x + width;
      const bottom = y + height;
      const centerX = x + width / 2;
      const centerY = y + height / 2;

      // 4 corners + center
      targetPoints.push(
        { x, y, type: "corner" },
        { x: right, y, type: "corner" },
        { x: right, y: bottom, type: "corner" },
        { x, y: bottom, type: "corner" },
        { x: centerX, y: centerY, type: "corner" },
      );

      linesX.push(
        { x, yMin: y, yMax: bottom, type: "left", targetType: "corner" },
        { x: right, yMin: y, yMax: bottom, type: "right", targetType: "corner" },
        { x: centerX, yMin: y, yMax: bottom, type: "center-x", targetType: "corner" },
      );

      linesY.push(
        { y, xMin: x, xMax: right, type: "top", targetType: "corner" },
        { y: bottom, xMin: x, xMax: right, type: "bottom", targetType: "corner" },
        { y: centerY, xMin: x, xMax: right, type: "center-y", targetType: "corner" },
      );

      segments.push(
        { x1: x, y1: y, x2: right, y2: y, targetType: "edge" },
        { x1: right, y1: y, x2: right, y2: bottom, targetType: "edge" },
        { x1: right, y1: bottom, x2: x, y2: bottom, targetType: "edge" },
        { x1: x, y1: bottom, x2: x, y2: y, targetType: "edge" },
      );
    } else if (area.type === "polygon" && area.points && area.points.length > 0) {
      const pts = area.points;
      const n = pts.length;
      let minY = Infinity;
      let maxY = -Infinity;
      let minX = Infinity;
      let maxX = -Infinity;

      for (let i = 0; i < n; i++) {
        const p = pts[i];
        targetPoints.push({ x: p.x, y: p.y, type: "vertex" });
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }

      for (let i = 0; i < n; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];

        linesX.push({
          x: p1.x,
          yMin: Math.min(p1.y, p2.y, minY),
          yMax: Math.max(p1.y, p2.y, maxY),
          type: "vertex",
          targetType: "vertex",
        });
        linesY.push({
          y: p1.y,
          xMin: Math.min(p1.x, p2.x, minX),
          xMax: Math.max(p1.x, p2.x, maxX),
          type: "vertex",
          targetType: "vertex",
        });

        segments.push({
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          targetType: "edge",
        });
      }
    }
  }

  // 3. Ortho reference lines from start point (horizontal & vertical lock)
  if (startPoint) {
    linesX.push({
      x: startPoint.x,
      yMin: startPoint.y - 100,
      yMax: startPoint.y + 100,
      type: "center-x",
      targetType: "ortho",
    });
    linesY.push({
      y: startPoint.y,
      xMin: startPoint.x - 100,
      xMax: startPoint.x + 100,
      type: "center-y",
      targetType: "ortho",
    });
  }

  return { targetPoints, linesX, linesY, segments };
}

/**
 * Computes magnetic snapping and temporary alignment guides for line drawing.
 */
export function snapLinePoint(options: SnapLinePointOptions): SnapLinePointResult {
  const {
    point,
    startPoint,
    fixtures = [],
    areas = [],
    ignoreAreaId,
    toleranceScreenPx = 8,
    planPerPixel = 1,
    snapEnabled = true,
  } = options;

  if (!snapEnabled) {
    return {
      point: { x: roundPlanCoord(point.x), y: roundPlanCoord(point.y) },
      guides: [],
      snappedX: false,
      snappedY: false,
    };
  }

  const tolerancePlan = Math.max(0.01, toleranceScreenPx * (planPerPixel > 0 ? planPerPixel : 1));
  const linePad = 25 * (planPerPixel > 0 ? planPerPixel : 1);

  const { targetPoints, linesX, linesY, segments } = extractLineSnapTargets(
    fixtures,
    areas,
    startPoint,
    ignoreAreaId,
  );

  // ── Priority 1: Direct 2D Point Snap (Endpoint, Center, Corner, Vertex) ──
  let bestPoint: TargetPoint | null = null;
  let minPointDist = tolerancePlan;

  for (const tp of targetPoints) {
    const dist = Math.hypot(tp.x - point.x, tp.y - point.y);
    if (dist <= minPointDist) {
      minPointDist = dist;
      bestPoint = tp;
    }
  }

  if (bestPoint) {
    const guides: AlignmentGuide[] = [
      {
        id: `line-snap-vx-${roundPlanCoord(bestPoint.x)}`,
        axis: "x",
        type: "vertex",
        coordinate: roundPlanCoord(bestPoint.x),
        x1: roundPlanCoord(bestPoint.x),
        y1: roundPlanCoord(Math.min(point.y, bestPoint.y) - linePad),
        x2: roundPlanCoord(bestPoint.x),
        y2: roundPlanCoord(Math.max(point.y, bestPoint.y) + linePad),
      },
      {
        id: `line-snap-vy-${roundPlanCoord(bestPoint.y)}`,
        axis: "y",
        type: "vertex",
        coordinate: roundPlanCoord(bestPoint.y),
        x1: roundPlanCoord(Math.min(point.x, bestPoint.x) - linePad),
        y1: roundPlanCoord(bestPoint.y),
        x2: roundPlanCoord(Math.max(point.x, bestPoint.x) + linePad),
        y2: roundPlanCoord(bestPoint.y),
      },
    ];

    return {
      point: { x: roundPlanCoord(bestPoint.x), y: roundPlanCoord(bestPoint.y) },
      guides,
      snappedX: true,
      snappedY: true,
      snapTargetType: bestPoint.type,
    };
  }

  // ── Priority 2: Orthogonal Snapping (Independent X & Y alignment) ─────
  let snappedX = point.x;
  let snappedY = point.y;
  let didSnapX = false;
  let didSnapY = false;
  let snapTargetType: LineSnapTargetType | undefined;
  const guides: AlignmentGuide[] = [];

  // Check X alignment (vertical guide line)
  let bestLineX: TargetLineX | null = null;
  let minDeltaX = tolerancePlan;
  for (const line of linesX) {
    const delta = Math.abs(line.x - point.x);
    if (delta <= minDeltaX) {
      minDeltaX = delta;
      bestLineX = line;
    }
  }

  if (bestLineX) {
    snappedX = bestLineX.x;
    didSnapX = true;
    snapTargetType = bestLineX.targetType;
    guides.push({
      id: `line-snap-x-${roundPlanCoord(bestLineX.x)}`,
      axis: "x",
      type: bestLineX.type,
      coordinate: roundPlanCoord(bestLineX.x),
      x1: roundPlanCoord(bestLineX.x),
      y1: roundPlanCoord(Math.min(point.y, bestLineX.yMin) - linePad),
      x2: roundPlanCoord(bestLineX.x),
      y2: roundPlanCoord(Math.max(point.y, bestLineX.yMax) + linePad),
    });
  }

  // Check Y alignment (horizontal guide line)
  let bestLineY: TargetLineY | null = null;
  let minDeltaY = tolerancePlan;
  for (const line of linesY) {
    const delta = Math.abs(line.y - point.y);
    if (delta <= minDeltaY) {
      minDeltaY = delta;
      bestLineY = line;
    }
  }

  if (bestLineY) {
    snappedY = bestLineY.y;
    didSnapY = true;
    snapTargetType = snapTargetType ?? bestLineY.targetType;
    guides.push({
      id: `line-snap-y-${roundPlanCoord(bestLineY.y)}`,
      axis: "y",
      type: bestLineY.type,
      coordinate: roundPlanCoord(bestLineY.y),
      x1: roundPlanCoord(Math.min(point.x, bestLineY.xMin) - linePad),
      y1: roundPlanCoord(bestLineY.y),
      x2: roundPlanCoord(Math.max(point.x, bestLineY.xMax) + linePad),
      y2: roundPlanCoord(bestLineY.y),
    });
  }

  // ── Priority 3: Edge Segment Snap (if not snapped on both axes) ───────
  if ((!didSnapX || !didSnapY) && segments.length > 0) {
    let bestSegment: TargetSegment | null = null;
    let minSegDist = tolerancePlan;
    let bestProj = { projX: snappedX, projY: snappedY };

    for (const seg of segments) {
      const proj = projectPointToSegment(snappedX, snappedY, seg.x1, seg.y1, seg.x2, seg.y2);
      if (proj.dist <= minSegDist) {
        minSegDist = proj.dist;
        bestSegment = seg;
        bestProj = proj;
      }
    }

    if (bestSegment) {
      if (!didSnapX) {
        snappedX = bestProj.projX;
        didSnapX = true;
      }
      if (!didSnapY) {
        snappedY = bestProj.projY;
        didSnapY = true;
      }
      snapTargetType = bestSegment.targetType;
    }
  }

  return {
    point: { x: roundPlanCoord(snappedX), y: roundPlanCoord(snappedY) },
    guides,
    snappedX: didSnapX,
    snappedY: didSnapY,
    snapTargetType,
  };
}

