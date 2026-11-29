/**
 * Shape-to-Shape snapping engine for Rectangle Area and Polygon Area tools.
 *
 * Exclusively snaps area shapes to other area shapes (corners, vertices, and edges).
 * Never snaps to fixtures, background drawings, or artificial grid lines.
 */

import type { AreaShape, AreaPoint, ResizeHandle } from "@/lib/editor/types";
import type { AlignmentGuide, AlignmentGuideType } from "@/lib/editor/snapping";

export interface SnapPointToAreaOptions {
  point: { x: number; y: number };
  staticAreas: readonly AreaShape[];
  ignoreAreaId?: string;
  toleranceScreenPx?: number;
  planPerPixel?: number;
  snapEnabled?: boolean;
}

export interface SnapPointResult {
  point: { x: number; y: number };
  guides: AlignmentGuide[];
  snappedX: boolean;
  snappedY: boolean;
}

export interface SnapRectangleToAreaOptions {
  rect: { x: number; y: number; width: number; height: number };
  staticAreas: readonly AreaShape[];
  ignoreAreaId?: string;
  toleranceScreenPx?: number;
  planPerPixel?: number;
  snapEnabled?: boolean;
}

export interface SnapRectangleResult {
  rect: { x: number; y: number; width: number; height: number };
  snapDelta: { dx: number; dy: number };
  guides: AlignmentGuide[];
  snappedX: boolean;
  snappedY: boolean;
}

export interface SnapResizeHandleOptions {
  initial: AreaShape;
  handle: ResizeHandle;
  dx: number;
  dy: number;
  staticAreas: readonly AreaShape[];
  toleranceScreenPx?: number;
  planPerPixel?: number;
  snapEnabled?: boolean;
  minSize?: number;
  bounds?: { width: number; height: number };
}

export interface ResizeAreaRectangleResult {
  x: number;
  y: number;
  width: number;
  height: number;
  guides: AlignmentGuide[];
}

export interface SnapPolygonMoveOptions {
  polygon: AreaShape;
  dx: number;
  dy: number;
  staticAreas: readonly AreaShape[];
  toleranceScreenPx?: number;
  planPerPixel?: number;
  snapEnabled?: boolean;
}

export interface SnapPolygonMoveResult {
  points: AreaPoint[];
  guides: AlignmentGuide[];
  effectiveDx: number;
  effectiveDy: number;
}

interface ReferenceVertex {
  x: number;
  y: number;
  areaId: string;
  type: "corner" | "vertex";
}

interface ReferenceLineX {
  x: number;
  yMin: number;
  yMax: number;
  type: AlignmentGuideType;
  areaId: string;
}

interface ReferenceLineY {
  y: number;
  xMin: number;
  xMax: number;
  type: AlignmentGuideType;
  areaId: string;
}

interface ReferenceSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  areaId: string;
}

interface ExtractedAreaReferences {
  vertices: ReferenceVertex[];
  xLines: ReferenceLineX[];
  yLines: ReferenceLineY[];
  segments: ReferenceSegment[];
}

/**
 * Extracts geometric reference points, orthogonal lines, and segments from existing static areas.
 */
export function extractAreaReferences(
  staticAreas: readonly AreaShape[],
  ignoreAreaId?: string,
): ExtractedAreaReferences {
  const vertices: ReferenceVertex[] = [];
  const xLines: ReferenceLineX[] = [];
  const yLines: ReferenceLineY[] = [];
  const segments: ReferenceSegment[] = [];

  for (const area of staticAreas) {
    if (ignoreAreaId && area.id === ignoreAreaId) {
      continue;
    }

    if (area.type === "rectangle" || area.type === "circle") {
      const { x, y, width, height } = area;
      const right = x + width;
      const bottom = y + height;

      // 4 Corners
      vertices.push(
        { x, y, areaId: area.id, type: "corner" },
        { x: right, y, areaId: area.id, type: "corner" },
        { x: right, y: bottom, areaId: area.id, type: "corner" },
        { x, y: bottom, areaId: area.id, type: "corner" },
      );

      // Vertical edges
      xLines.push(
        { x, yMin: y, yMax: bottom, type: "left", areaId: area.id },
        { x: right, yMin: y, yMax: bottom, type: "right", areaId: area.id },
      );

      // Horizontal edges
      yLines.push(
        { y, xMin: x, xMax: right, type: "top", areaId: area.id },
        { y: bottom, xMin: x, xMax: right, type: "bottom", areaId: area.id },
      );

      // Segments
      segments.push(
        { x1: x, y1: y, x2: right, y2: y, areaId: area.id },
        { x1: right, y1: y, x2: right, y2: bottom, areaId: area.id },
        { x1: right, y1: bottom, x2: x, y2: bottom, areaId: area.id },
        { x1: x, y1: bottom, x2: x, y2: y, areaId: area.id },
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
        vertices.push({ x: p.x, y: p.y, areaId: area.id, type: "vertex" });
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }

      for (let i = 0; i < n; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];

        // Polygon vertex vertical & horizontal reference lines
        xLines.push({
          x: p1.x,
          yMin: Math.min(p1.y, p2.y, minY),
          yMax: Math.max(p1.y, p2.y, maxY),
          type: "vertex",
          areaId: area.id,
        });
        yLines.push({
          y: p1.y,
          xMin: Math.min(p1.x, p2.x, minX),
          xMax: Math.max(p1.x, p2.x, maxX),
          type: "vertex",
          areaId: area.id,
        });

        // Polygon edge segment
        segments.push({
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          areaId: area.id,
        });
      }
    }
  }

  return { vertices, xLines, yLines, segments };
}

/**
 * Project a point onto a line segment. Returns projection point and perpendicular distance.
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
 * Snaps a single 2D point (such as a polygon vertex or rectangle corner draft)
 * to existing area shapes (corners, vertices, edges).
 */
export function snapPointToAreaShapes(options: SnapPointToAreaOptions): SnapPointResult {
  const {
    point,
    staticAreas,
    ignoreAreaId,
    toleranceScreenPx = 8,
    planPerPixel = 1,
    snapEnabled = true,
  } = options;

  if (!snapEnabled || staticAreas.length === 0) {
    return {
      point: { x: Math.round(point.x), y: Math.round(point.y) },
      guides: [],
      snappedX: false,
      snappedY: false,
    };
  }

  const tolerancePlan = Math.max(0.01, toleranceScreenPx * (planPerPixel > 0 ? planPerPixel : 1));
  const { vertices, xLines, yLines, segments } = extractAreaReferences(staticAreas, ignoreAreaId);

  // 1. Check direct 2D snap to a corner or vertex first (highest priority)
  let bestVertex: ReferenceVertex | null = null;
  let minVertexDist = tolerancePlan;

  for (const v of vertices) {
    const dist = Math.hypot(v.x - point.x, v.y - point.y);
    if (dist <= minVertexDist) {
      minVertexDist = dist;
      bestVertex = v;
    }
  }

  if (bestVertex) {
    const pad = 30 * (planPerPixel > 0 ? planPerPixel : 1);
    const guides: AlignmentGuide[] = [
      {
        id: `area-snap-vx-${bestVertex.x}`,
        axis: "x",
        type: bestVertex.type === "corner" ? "left" : "vertex",
        coordinate: bestVertex.x,
        x1: bestVertex.x,
        y1: Math.min(point.y, bestVertex.y) - pad,
        x2: bestVertex.x,
        y2: Math.max(point.y, bestVertex.y) + pad,
      },
      {
        id: `area-snap-vy-${bestVertex.y}`,
        axis: "y",
        type: bestVertex.type === "corner" ? "top" : "vertex",
        coordinate: bestVertex.y,
        x1: Math.min(point.x, bestVertex.x) - pad,
        y1: bestVertex.y,
        x2: Math.max(point.x, bestVertex.x) + pad,
        y2: bestVertex.y,
      },
    ];

    return {
      point: { x: Math.round(bestVertex.x), y: Math.round(bestVertex.y) },
      guides,
      snappedX: true,
      snappedY: true,
    };
  }

  // 2. Check X and Y axis independent alignment
  let snappedX = point.x;
  let snappedY = point.y;
  let didSnapX = false;
  let didSnapY = false;
  const guides: AlignmentGuide[] = [];
  const pad = 30 * (planPerPixel > 0 ? planPerPixel : 1);

  // X alignment (vertical guide line)
  let bestXLine: ReferenceLineX | null = null;
  let minXDelta = tolerancePlan;
  for (const line of xLines) {
    const delta = Math.abs(line.x - point.x);
    if (delta <= minXDelta) {
      minXDelta = delta;
      bestXLine = line;
    }
  }

  if (bestXLine) {
    snappedX = bestXLine.x;
    didSnapX = true;
    guides.push({
      id: `area-snap-x-${bestXLine.x}`,
      axis: "x",
      type: bestXLine.type,
      coordinate: bestXLine.x,
      x1: bestXLine.x,
      y1: Math.min(point.y, bestXLine.yMin) - pad,
      x2: bestXLine.x,
      y2: Math.max(point.y, bestXLine.yMax) + pad,
    });
  }

  // Y alignment (horizontal guide line)
  let bestYLine: ReferenceLineY | null = null;
  let minYDelta = tolerancePlan;
  for (const line of yLines) {
    const delta = Math.abs(line.y - point.y);
    if (delta <= minYDelta) {
      minYDelta = delta;
      bestYLine = line;
    }
  }

  if (bestYLine) {
    snappedY = bestYLine.y;
    didSnapY = true;
    guides.push({
      id: `area-snap-y-${bestYLine.y}`,
      axis: "y",
      type: bestYLine.type,
      coordinate: bestYLine.y,
      x1: Math.min(point.x, bestYLine.xMin) - pad,
      y1: bestYLine.y,
      x2: Math.max(point.x, bestYLine.xMax) + pad,
      y2: bestYLine.y,
    });
  }

  // 3. If neither axis snapped, check proximity to diagonal edge segments
  if (!didSnapX && !didSnapY) {
    let bestSegment: ReferenceSegment | null = null;
    let minSegDist = tolerancePlan;
    let bestProj = { projX: point.x, projY: point.y };

    for (const seg of segments) {
      const proj = projectPointToSegment(point.x, point.y, seg.x1, seg.y1, seg.x2, seg.y2);
      if (proj.dist <= minSegDist && proj.t > 0 && proj.t < 1) {
        minSegDist = proj.dist;
        bestSegment = seg;
        bestProj = proj;
      }
    }

    if (bestSegment) {
      snappedX = bestProj.projX;
      snappedY = bestProj.projY;
      didSnapX = true;
      didSnapY = true;
      // Guide along the segment
      guides.push({
        id: `area-snap-seg-${bestSegment.x1}-${bestSegment.y1}`,
        axis: "x",
        type: "edge",
        coordinate: snappedX,
        x1: bestSegment.x1,
        y1: bestSegment.y1,
        x2: bestSegment.x2,
        y2: bestSegment.y2,
      });
    }
  }

  return {
    point: { x: Math.round(snappedX), y: Math.round(snappedY) },
    guides,
    snappedX: didSnapX,
    snappedY: didSnapY,
  };
}

/**
 * Snaps a moving rectangle to other area shapes.
 * Checks edge-to-edge and edge-to-corner alignment along both axes.
 */
export function snapRectangleToAreaShapes(
  options: SnapRectangleToAreaOptions,
): SnapRectangleResult {
  const {
    rect,
    staticAreas,
    ignoreAreaId,
    toleranceScreenPx = 8,
    planPerPixel = 1,
    snapEnabled = true,
  } = options;

  if (!snapEnabled || staticAreas.length === 0) {
    return {
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      },
      snapDelta: { dx: 0, dy: 0 },
      guides: [],
      snappedX: false,
      snappedY: false,
    };
  }

  const tolerancePlan = Math.max(0.01, toleranceScreenPx * (planPerPixel > 0 ? planPerPixel : 1));
  const { xLines, yLines } = extractAreaReferences(staticAreas, ignoreAreaId);

  const movingLeft = rect.x;
  const movingRight = rect.x + rect.width;
  const movingTop = rect.y;
  const movingBottom = rect.y + rect.height;

  let bestDeltaX = 0;
  let minDeltaXAbs = tolerancePlan + 1;
  let bestXGuide: AlignmentGuide | null = null;
  let didSnapX = false;

  const pad = 30 * (planPerPixel > 0 ? planPerPixel : 1);

  // X Candidates: align moving left or right edge to target X lines
  for (const line of xLines) {
    // 1. moving.left -> line.x (flush left-to-left or left-to-right)
    const deltaLeft = line.x - movingLeft;
    if (Math.abs(deltaLeft) <= tolerancePlan && Math.abs(deltaLeft) < minDeltaXAbs) {
      minDeltaXAbs = Math.abs(deltaLeft);
      bestDeltaX = deltaLeft;
      didSnapX = true;
      bestXGuide = {
        id: `area-rect-x-${line.x}`,
        axis: "x",
        type: line.type,
        coordinate: line.x,
        x1: line.x,
        y1: Math.min(movingTop, line.yMin) - pad,
        x2: line.x,
        y2: Math.max(movingBottom, line.yMax) + pad,
      };
    }

    // 2. moving.right -> line.x (flush right-to-right or right-to-left)
    const deltaRight = line.x - movingRight;
    if (Math.abs(deltaRight) <= tolerancePlan && Math.abs(deltaRight) < minDeltaXAbs) {
      minDeltaXAbs = Math.abs(deltaRight);
      bestDeltaX = deltaRight;
      didSnapX = true;
      bestXGuide = {
        id: `area-rect-x-${line.x}`,
        axis: "x",
        type: line.type,
        coordinate: line.x,
        x1: line.x,
        y1: Math.min(movingTop, line.yMin) - pad,
        x2: line.x,
        y2: Math.max(movingBottom, line.yMax) + pad,
      };
    }
  }

  // Y Candidates: align moving top or bottom edge to target Y lines
  let bestDeltaY = 0;
  let minDeltaYAbs = tolerancePlan + 1;
  let bestYGuide: AlignmentGuide | null = null;
  let didSnapY = false;

  for (const line of yLines) {
    // 1. moving.top -> line.y (flush top-to-top or top-to-bottom)
    const deltaTop = line.y - movingTop;
    if (Math.abs(deltaTop) <= tolerancePlan && Math.abs(deltaTop) < minDeltaYAbs) {
      minDeltaYAbs = Math.abs(deltaTop);
      bestDeltaY = deltaTop;
      didSnapY = true;
      bestYGuide = {
        id: `area-rect-y-${line.y}`,
        axis: "y",
        type: line.type,
        coordinate: line.y,
        x1: Math.min(movingLeft, line.xMin) - pad,
        y1: line.y,
        x2: Math.max(movingRight, line.xMax) + pad,
        y2: line.y,
      };
    }

    // 2. moving.bottom -> line.y (flush bottom-to-bottom or bottom-to-top)
    const deltaBottom = line.y - movingBottom;
    if (Math.abs(deltaBottom) <= tolerancePlan && Math.abs(deltaBottom) < minDeltaYAbs) {
      minDeltaYAbs = Math.abs(deltaBottom);
      bestDeltaY = deltaBottom;
      didSnapY = true;
      bestYGuide = {
        id: `area-rect-y-${line.y}`,
        axis: "y",
        type: line.type,
        coordinate: line.y,
        x1: Math.min(movingLeft, line.xMin) - pad,
        y1: line.y,
        x2: Math.max(movingRight, line.xMax) + pad,
        y2: line.y,
      };
    }
  }

  const guides: AlignmentGuide[] = [];
  if (bestXGuide) guides.push(bestXGuide);
  if (bestYGuide) guides.push(bestYGuide);

  const finalX = Math.round(rect.x + (didSnapX ? bestDeltaX : 0));
  const finalY = Math.round(rect.y + (didSnapY ? bestDeltaY : 0));

  return {
    rect: {
      x: finalX,
      y: finalY,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    },
    snapDelta: {
      dx: finalX - rect.x,
      dy: finalY - rect.y,
    },
    guides,
    snappedX: didSnapX,
    snappedY: didSnapY,
  };
}

/**
 * Snaps a rectangle resize handle to other area shapes.
 */
export function snapResizeHandleToAreaShapes(
  options: SnapResizeHandleOptions,
): ResizeAreaRectangleResult {
  const {
    initial,
    handle,
    dx,
    dy,
    staticAreas,
    toleranceScreenPx = 8,
    planPerPixel = 1,
    snapEnabled = true,
    minSize = 10,
    bounds,
  } = options;

  let nextX = initial.x;
  let nextY = initial.y;
  let nextW = initial.width;
  let nextH = initial.height;
  const right = initial.x + initial.width;
  const bottom = initial.y + initial.height;

  const guides: AlignmentGuide[] = [];

  if (snapEnabled && staticAreas.length > 0) {
    const filteredAreas = staticAreas.filter((a) => a.id !== initial.id);
    const { xLines, yLines } = extractAreaReferences(filteredAreas);
    const tolerancePlan = Math.max(0.01, toleranceScreenPx * (planPerPixel > 0 ? planPerPixel : 1));
    const pad = 30 * (planPerPixel > 0 ? planPerPixel : 1);

    const snapX = (targetCandidate: number) => {
      let bestX = targetCandidate;
      let minDiff = tolerancePlan;
      let guide: AlignmentGuide | null = null;
      for (const l of xLines) {
        const diff = Math.abs(l.x - targetCandidate);
        if (diff <= minDiff) {
          minDiff = diff;
          bestX = l.x;
          guide = {
            id: `area-resize-x-${l.x}`,
            axis: "x",
            type: l.type,
            coordinate: l.x,
            x1: l.x,
            y1: Math.min(initial.y, l.yMin) - pad,
            x2: l.x,
            y2: Math.max(bottom, l.yMax) + pad,
          };
        }
      }
      return { snapped: bestX, guide };
    };

    const snapY = (targetCandidate: number) => {
      let bestY = targetCandidate;
      let minDiff = tolerancePlan;
      let guide: AlignmentGuide | null = null;
      for (const l of yLines) {
        const diff = Math.abs(l.y - targetCandidate);
        if (diff <= minDiff) {
          minDiff = diff;
          bestY = l.y;
          guide = {
            id: `area-resize-y-${l.y}`,
            axis: "y",
            type: l.type,
            coordinate: l.y,
            x1: Math.min(initial.x, l.xMin) - pad,
            y1: l.y,
            x2: Math.max(right, l.xMax) + pad,
            y2: l.y,
          };
        }
      }
      return { snapped: bestY, guide };
    };

    switch (handle) {
      case "e": {
        const { snapped, guide } = snapX(right + dx);
        nextW = Math.max(minSize, snapped - nextX);
        if (guide) guides.push(guide);
        break;
      }
      case "w": {
        const { snapped, guide } = snapX(initial.x + dx);
        nextX = Math.min(snapped, right - minSize);
        nextW = right - nextX;
        if (guide) guides.push(guide);
        break;
      }
      case "s": {
        const { snapped, guide } = snapY(bottom + dy);
        nextH = Math.max(minSize, snapped - nextY);
        if (guide) guides.push(guide);
        break;
      }
      case "n": {
        const { snapped, guide } = snapY(initial.y + dy);
        nextY = Math.min(snapped, bottom - minSize);
        nextH = bottom - nextY;
        if (guide) guides.push(guide);
        break;
      }
      case "se": {
        const sx = snapX(right + dx);
        const sy = snapY(bottom + dy);
        nextW = Math.max(minSize, sx.snapped - nextX);
        nextH = Math.max(minSize, sy.snapped - nextY);
        if (sx.guide) guides.push(sx.guide);
        if (sy.guide) guides.push(sy.guide);
        break;
      }
      case "sw": {
        const sx = snapX(initial.x + dx);
        const sy = snapY(bottom + dy);
        nextX = Math.min(sx.snapped, right - minSize);
        nextW = right - nextX;
        nextH = Math.max(minSize, sy.snapped - nextY);
        if (sx.guide) guides.push(sx.guide);
        if (sy.guide) guides.push(sy.guide);
        break;
      }
      case "ne": {
        const sx = snapX(right + dx);
        const sy = snapY(initial.y + dy);
        nextW = Math.max(minSize, sx.snapped - nextX);
        nextY = Math.min(sy.snapped, bottom - minSize);
        nextH = bottom - nextY;
        if (sx.guide) guides.push(sx.guide);
        if (sy.guide) guides.push(sy.guide);
        break;
      }
      case "nw": {
        const sx = snapX(initial.x + dx);
        const sy = snapY(initial.y + dy);
        nextX = Math.min(sx.snapped, right - minSize);
        nextW = right - nextX;
        nextY = Math.min(sy.snapped, bottom - minSize);
        nextH = bottom - nextY;
        if (sx.guide) guides.push(sx.guide);
        if (sy.guide) guides.push(sy.guide);
        break;
      }
    }
  } else {
    // Unconstrained resizing (no static shapes or snapping disabled)
    switch (handle) {
      case "e": {
        nextW = Math.max(minSize, right + dx - nextX);
        break;
      }
      case "w": {
        nextX = Math.min(initial.x + dx, right - minSize);
        nextW = right - nextX;
        break;
      }
      case "s": {
        nextH = Math.max(minSize, bottom + dy - nextY);
        break;
      }
      case "n": {
        nextY = Math.min(initial.y + dy, bottom - minSize);
        nextH = bottom - nextY;
        break;
      }
      case "se": {
        nextW = Math.max(minSize, right + dx - nextX);
        nextH = Math.max(minSize, bottom + dy - nextY);
        break;
      }
      case "sw": {
        nextX = Math.min(initial.x + dx, right - minSize);
        nextW = right - nextX;
        nextH = Math.max(minSize, bottom + dy - nextY);
        break;
      }
      case "ne": {
        nextW = Math.max(minSize, right + dx - nextX);
        nextY = Math.min(initial.y + dy, bottom - minSize);
        nextH = bottom - nextY;
        break;
      }
      case "nw": {
        nextX = Math.min(initial.x + dx, right - minSize);
        nextW = right - nextX;
        nextY = Math.min(initial.y + dy, bottom - minSize);
        nextH = bottom - nextY;
        break;
      }
    }
  }

  // Bounds clamping if specified
  if (bounds && bounds.width > 0 && bounds.height > 0) {
    if (nextX < 0) {
      if (handle.includes("w")) nextW += nextX;
      nextX = 0;
    }
    if (nextY < 0) {
      if (handle.includes("n")) nextH += nextY;
      nextY = 0;
    }
    if (nextX + nextW > bounds.width) {
      nextW = Math.max(minSize, bounds.width - nextX);
    }
    if (nextY + nextH > bounds.height) {
      nextH = Math.max(minSize, bounds.height - nextY);
    }
  }

  return {
    x: Math.round(nextX),
    y: Math.round(nextY),
    width: Math.round(nextW),
    height: Math.round(nextH),
    guides,
  };
}

/**
 * Snaps a moving polygon to other area shapes.
 * Tests each vertex against target shape vertices, corners, and edges.
 */
export function snapPolygonMoveToAreaShapes(
  options: SnapPolygonMoveOptions,
): SnapPolygonMoveResult {
  const {
    polygon,
    dx,
    dy,
    staticAreas,
    toleranceScreenPx = 8,
    planPerPixel = 1,
    snapEnabled = true,
  } = options;

  const points = polygon.points ?? [];
  if (!snapEnabled || staticAreas.length === 0 || points.length === 0) {
    return {
      points: points.map((p) => ({ x: Math.round(p.x + dx), y: Math.round(p.y + dy) })),
      guides: [],
      effectiveDx: dx,
      effectiveDy: dy,
    };
  }

  const filteredAreas = staticAreas.filter((a) => a.id !== polygon.id);

  let best2DSnap: { delta: { dx: number; dy: number }; dist: number; guides: AlignmentGuide[] } | null = null;
  let bestXSnap: { deltaX: number; dist: number; guides: AlignmentGuide[] } | null = null;
  let bestYSnap: { deltaY: number; dist: number; guides: AlignmentGuide[] } | null = null;

  for (const pt of points) {
    const candidate = { x: pt.x + dx, y: pt.y + dy };
    const snapResult = snapPointToAreaShapes({
      point: candidate,
      staticAreas: filteredAreas,
      toleranceScreenPx,
      planPerPixel,
      snapEnabled: true,
    });

    if (snapResult.snappedX && snapResult.snappedY) {
      const dist = Math.hypot(
        snapResult.point.x - candidate.x,
        snapResult.point.y - candidate.y,
      );
      if (!best2DSnap || dist < best2DSnap.dist) {
        best2DSnap = {
          delta: {
            dx: snapResult.point.x - candidate.x,
            dy: snapResult.point.y - candidate.y,
          },
          dist,
          guides: snapResult.guides,
        };
      }
    }
    if (snapResult.snappedX) {
      const dist = Math.abs(snapResult.point.x - candidate.x);
      if (!bestXSnap || dist < bestXSnap.dist) {
        bestXSnap = {
          deltaX: snapResult.point.x - candidate.x,
          dist,
          guides: snapResult.guides.filter((g) => g.axis === "x"),
        };
      }
    }
    if (snapResult.snappedY) {
      const dist = Math.abs(snapResult.point.y - candidate.y);
      if (!bestYSnap || dist < bestYSnap.dist) {
        bestYSnap = {
          deltaY: snapResult.point.y - candidate.y,
          dist,
          guides: snapResult.guides.filter((g) => g.axis === "y"),
        };
      }
    }
  }

  let finalDeltaX = 0;
  let finalDeltaY = 0;
  let guides: AlignmentGuide[] = [];

  if (best2DSnap) {
    finalDeltaX = best2DSnap.delta.dx;
    finalDeltaY = best2DSnap.delta.dy;
    guides = best2DSnap.guides;
  } else {
    if (bestXSnap) {
      finalDeltaX = bestXSnap.deltaX;
      guides.push(...bestXSnap.guides);
    }
    if (bestYSnap) {
      finalDeltaY = bestYSnap.deltaY;
      guides.push(...bestYSnap.guides);
    }
  }

  const effectiveDx = dx + finalDeltaX;
  const effectiveDy = dy + finalDeltaY;

  const movedPoints = points.map((p) => ({
    x: Math.round(p.x + effectiveDx),
    y: Math.round(p.y + effectiveDy),
  }));

  return {
    points: movedPoints,
    guides,
    effectiveDx,
    effectiveDy,
  };
}
