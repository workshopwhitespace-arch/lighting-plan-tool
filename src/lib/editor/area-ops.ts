/**
 * Area shape manipulation and geometry operations.
 */

import type { AreaShape, EditorDoc, ResizeHandle } from "@/lib/editor/types";
import type { AlignmentGuide } from "@/lib/editor/snapping";
import { roundPlanCoord } from "@/lib/editor/geometry";
import {
  snapRectangleToAreaShapes,
  snapResizeHandleToAreaShapes,
} from "@/lib/editor/area-snapping";

export const DEFAULT_PLAN_GRID_SIZE = 50;

/**
 * Snaps a plan coordinate to the nearest grid line.
 * If snapping is disabled, rounds to the nearest integer.
 */
export function snapToGrid(
  val: number,
  gridSize = DEFAULT_PLAN_GRID_SIZE,
  enabled = true,
): number {
  if (!enabled || gridSize <= 0) {
    return Math.round(val);
  }
  return Math.round(val / gridSize) * gridSize;
}

export interface ResizeAreaRectangleOptions {
  bounds?: { width: number; height: number };
  minSize?: number;
  snapEnabled?: boolean;
  gridSize?: number;
  staticAreas?: readonly AreaShape[];
  toleranceScreenPx?: number;
  planPerPixel?: number;
  shiftKey?: boolean;
  proportional?: boolean;
}

export interface ResizeAreaRectangleResult {
  x: number;
  y: number;
  width: number;
  height: number;
  guides?: AlignmentGuide[];
}

/**
 * Pure resizing helper implementing 8-directional handle math with shape-to-shape snapping.
 */
export function computeResizedAreaRectangle(
  initial: AreaShape,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  options?: ResizeAreaRectangleOptions,
): ResizeAreaRectangleResult {
  const minSize = options?.minSize ?? 10;
  const staticAreas = options?.staticAreas;
  const snapEnabled = options?.snapEnabled ?? true;
  const planPerPixel = options?.planPerPixel ?? 1;

  const isCircle = initial.type === "circle";
  const enforceProportional = isCircle || Boolean(options?.shiftKey || options?.proportional);

  if (!enforceProportional && staticAreas && staticAreas.length > 0 && snapEnabled) {
    return snapResizeHandleToAreaShapes({
      initial,
      handle,
      dx,
      dy,
      staticAreas,
      toleranceScreenPx: options?.toleranceScreenPx,
      planPerPixel,
      snapEnabled: true,
      minSize,
      bounds: options?.bounds,
    });
  }

  let nextX = initial.x;
  let nextY = initial.y;
  let nextW = initial.width;
  let nextH = initial.height;

  const guides: AlignmentGuide[] = [];

  const snap = options?.snapEnabled ?? false;
  const grid = options?.gridSize ?? DEFAULT_PLAN_GRID_SIZE;
  const effMin = snap ? Math.max(grid, minSize) : minSize;

  const initLeft = snap ? snapToGrid(initial.x, grid, true) : initial.x;
  const initTop = snap ? snapToGrid(initial.y, grid, true) : initial.y;
  const initRight = snap
    ? snapToGrid(initial.x + initial.width, grid, true)
    : initial.x + initial.width;
  const initBottom = snap
    ? snapToGrid(initial.y + initial.height, grid, true)
    : initial.y + initial.height;

  nextX = initLeft;
  nextY = initTop;
  nextW = initRight - initLeft;
  nextH = initBottom - initTop;

  switch (handle) {
    case "e": {
      const candRight = initRight + dx;
      const targetRight = snap ? snapToGrid(candRight, grid, true) : candRight;
      nextW = Math.max(effMin, targetRight - nextX);
      break;
    }
    case "w": {
      const candX = initLeft + dx;
      let targetX = snap ? snapToGrid(candX, grid, true) : candX;
      if (snap) {
        targetX = Math.max(0, targetX);
      }
      nextX = Math.min(targetX, initRight - effMin);
      nextW = initRight - nextX;
      break;
    }
    case "s": {
      const candBottom = initBottom + dy;
      const targetBottom = snap ? snapToGrid(candBottom, grid, true) : candBottom;
      nextH = Math.max(effMin, targetBottom - nextY);
      break;
    }
    case "n": {
      const candY = initTop + dy;
      let targetY = snap ? snapToGrid(candY, grid, true) : candY;
      if (snap) {
        targetY = Math.max(0, targetY);
      }
      nextY = Math.min(targetY, initBottom - effMin);
      nextH = initBottom - nextY;
      break;
    }
    case "se": {
      const candRight = initRight + dx;
      const targetRight = snap ? snapToGrid(candRight, grid, true) : candRight;
      nextW = Math.max(effMin, targetRight - nextX);

      const candBottom = initBottom + dy;
      const targetBottom = snap ? snapToGrid(candBottom, grid, true) : candBottom;
      nextH = Math.max(effMin, targetBottom - nextY);
      break;
    }
    case "sw": {
      const candX = initLeft + dx;
      let targetX = snap ? snapToGrid(candX, grid, true) : candX;
      if (snap) {
        targetX = Math.max(0, targetX);
      }
      nextX = Math.min(targetX, initRight - effMin);
      nextW = initRight - nextX;

      const candBottom = initBottom + dy;
      const targetBottom = snap ? snapToGrid(candBottom, grid, true) : candBottom;
      nextH = Math.max(effMin, targetBottom - nextY);
      break;
    }
    case "ne": {
      const candRight = initRight + dx;
      const targetRight = snap ? snapToGrid(candRight, grid, true) : candRight;
      nextW = Math.max(effMin, targetRight - nextX);

      const candY = initTop + dy;
      let targetY = snap ? snapToGrid(candY, grid, true) : candY;
      if (snap) {
        targetY = Math.max(0, targetY);
      }
      nextY = Math.min(targetY, initBottom - effMin);
      nextH = initBottom - nextY;
      break;
    }
    case "nw": {
      const candX = initLeft + dx;
      let targetX = snap ? snapToGrid(candX, grid, true) : candX;
      if (snap) {
        targetX = Math.max(0, targetX);
      }
      nextX = Math.min(targetX, initRight - effMin);
      nextW = initRight - nextX;

      const candY = initTop + dy;
      let targetY = snap ? snapToGrid(candY, grid, true) : candY;
      if (snap) {
        targetY = Math.max(0, targetY);
      }
      nextY = Math.min(targetY, initBottom - effMin);
      nextH = initBottom - nextY;
      break;
    }
  }

  if (enforceProportional) {
    let s = effMin;
    const initW = initRight - initLeft;
    const initH = initBottom - initTop;
    if (handle === "e") {
      s = Math.max(effMin, initW + dx);
      nextX = initLeft;
      nextY = initTop + (initH - s) / 2;
      nextW = s;
      nextH = s;
    } else if (handle === "w") {
      s = Math.max(effMin, initW - dx);
      nextX = initRight - s;
      nextY = initTop + (initH - s) / 2;
      nextW = s;
      nextH = s;
    } else if (handle === "s") {
      s = Math.max(effMin, initH + dy);
      nextX = initLeft + (initW - s) / 2;
      nextY = initTop;
      nextW = s;
      nextH = s;
    } else if (handle === "n") {
      s = Math.max(effMin, initH - dy);
      nextX = initLeft + (initW - s) / 2;
      nextY = initBottom - s;
      nextW = s;
      nextH = s;
    } else if (handle === "se") {
      const candW = initW + dx;
      const candH = initH + dy;
      s = Math.max(effMin, Math.abs(dx) >= Math.abs(dy) ? candW : candH);
      nextX = initLeft;
      nextY = initTop;
      nextW = s;
      nextH = s;
    } else if (handle === "sw") {
      const candW = initW - dx;
      const candH = initH + dy;
      s = Math.max(effMin, Math.abs(dx) >= Math.abs(dy) ? candW : candH);
      nextX = initRight - s;
      nextY = initTop;
      nextW = s;
      nextH = s;
    } else if (handle === "ne") {
      const candW = initW + dx;
      const candH = initH - dy;
      s = Math.max(effMin, Math.abs(dx) >= Math.abs(dy) ? candW : candH);
      nextX = initLeft;
      nextY = initBottom - s;
      nextW = s;
      nextH = s;
    } else if (handle === "nw") {
      const candW = initW - dx;
      const candH = initH - dy;
      s = Math.max(effMin, Math.abs(dx) >= Math.abs(dy) ? candW : candH);
      nextX = initRight - s;
      nextY = initBottom - s;
      nextW = s;
      nextH = s;
    }
  }

  const bounds = options?.bounds;
  if (bounds && bounds.width > 0 && bounds.height > 0) {
    if (nextX < 0) {
      if (handle.includes("w")) {
        nextW += nextX;
      }
      nextX = 0;
    }
    if (nextY < 0) {
      if (handle.includes("n")) {
        nextH += nextY;
      }
      nextY = 0;
    }
    const snap = options?.snapEnabled ?? false;
    const grid = options?.gridSize ?? DEFAULT_PLAN_GRID_SIZE;
    const maxBoundX = snap ? Math.floor(bounds.width / grid) * grid : bounds.width;
    const maxBoundY = snap ? Math.floor(bounds.height / grid) * grid : bounds.height;
    if (maxBoundX > 0 && nextX + nextW > maxBoundX) {
      nextW = Math.max(minSize, maxBoundX - nextX);
    }
    if (maxBoundY > 0 && nextY + nextH > maxBoundY) {
      nextH = Math.max(minSize, maxBoundY - nextY);
    }
    if (enforceProportional) {
      const s = Math.max(minSize, Math.min(nextW, nextH));
      nextW = s;
      nextH = s;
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

export interface MoveAreaRectangleOptions {
  bounds?: { width: number; height: number };
  snapEnabled?: boolean;
  gridSize?: number;
  staticAreas?: readonly AreaShape[];
  toleranceScreenPx?: number;
  planPerPixel?: number;
}

export interface MoveAreaRectangleResult {
  x: number;
  y: number;
  width: number;
  height: number;
  guides?: AlignmentGuide[];
}

/**
 * Pure moving helper with shape-to-shape snapping.
 */
export function computeMovedAreaRectangle(
  initial: AreaShape,
  dx: number,
  dy: number,
  options?: MoveAreaRectangleOptions,
): MoveAreaRectangleResult {
  const staticAreas = options?.staticAreas;
  const snapEnabled = options?.snapEnabled ?? true;
  const planPerPixel = options?.planPerPixel ?? 1;

  let nextX = initial.x + dx;
  let nextY = initial.y + dy;
  let guides: AlignmentGuide[] = [];

  if (staticAreas && staticAreas.length > 0 && snapEnabled) {
    const snap = snapRectangleToAreaShapes({
      rect: {
        x: initial.x + dx,
        y: initial.y + dy,
        width: initial.width,
        height: initial.height,
      },
      staticAreas,
      ignoreAreaId: initial.id,
      planPerPixel,
      toleranceScreenPx: options?.toleranceScreenPx,
      snapEnabled: true,
    });
    nextX = snap.rect.x;
    nextY = snap.rect.y;
    guides = snap.guides;
  } else {
    const snap = options?.snapEnabled ?? false;
    const grid = options?.gridSize ?? DEFAULT_PLAN_GRID_SIZE;
    const targetX = snap ? snapToGrid(initial.x + dx, grid, true) : initial.x + dx;
    const targetY = snap ? snapToGrid(initial.y + dy, grid, true) : initial.y + dy;
    nextX = Math.round(targetX);
    nextY = Math.round(targetY);
  }

  const bounds = options?.bounds;
  if (bounds && bounds.width > 0 && bounds.height > 0) {
    const snap = options?.snapEnabled ?? false;
    const grid = options?.gridSize ?? DEFAULT_PLAN_GRID_SIZE;
    const maxX = snap && !staticAreas
      ? Math.floor((bounds.width - initial.width) / grid) * grid
      : bounds.width - initial.width;
    const maxY = snap && !staticAreas
      ? Math.floor((bounds.height - initial.height) / grid) * grid
      : bounds.height - initial.height;

    nextX = Math.max(0, Math.min(Math.max(0, maxX), nextX));
    nextY = Math.max(0, Math.min(Math.max(0, maxY), nextY));
  } else if (options?.snapEnabled && !staticAreas) {
    nextX = Math.max(0, nextX);
    nextY = Math.max(0, nextY);
  }

  return {
    x: nextX,
    y: nextY,
    width: initial.width,
    height: initial.height,
    guides,
  };
}

export function createAreaId(): string {
  return `area_${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
}

/**
 * Computes bounding rectangle for an area shape (rectangle or polygon).
 */
export function getAreaBounds(area: AreaShape): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (
    area.type === "rectangle" ||
    area.type === "circle" ||
    !area.points ||
    area.points.length === 0
  ) {
    return {
      x: area.x,
      y: area.y,
      width: Math.max(0, area.width),
      height: Math.max(0, area.height),
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const pt of area.points) {
    minX = Math.min(minX, pt.x);
    minY = Math.min(minY, pt.y);
    maxX = Math.max(maxX, pt.x);
    maxY = Math.max(maxY, pt.y);
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/**
 * Ray casting algorithm for point-in-polygon and point-in-rectangle test.
 */
export function pointInArea(
  point: { x: number; y: number },
  area: AreaShape,
): boolean {
  if (area.type === "rectangle") {
    return (
      point.x >= area.x &&
      point.x <= area.x + area.width &&
      point.y >= area.y &&
      point.y <= area.y + area.height
    );
  }

  if (area.type === "circle") {
    const rx = area.width / 2;
    const ry = area.height / 2;
    if (rx <= 0 || ry <= 0) return false;
    const cx = area.x + rx;
    const cy = area.y + ry;
    const dx = (point.x - cx) / rx;
    const dy = (point.y - cy) / ry;
    return dx * dx + dy * dy <= 1.05;
  }

  // Polygon test
  const pts = area.points;
  if (!pts || pts.length < 3) {
    return false;
  }

  let inside = false;
  const { x, y } = point;

  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const yi = pts[i].y;
    const xj = pts[j].x;
    const yj = pts[j].y;

    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) {
      inside = !inside;
    }
  }

  return inside;
}

/**
 * Adds an area shape to the editor document.
 */
export function addArea(doc: EditorDoc, area: AreaShape): EditorDoc {
  const normalizedArea =
    area.type === "arrow"
      ? {
          ...area,
          color: "#000000",
          opacity: typeof area.opacity === "number" ? Math.min(1.0, Math.max(0.0, area.opacity)) : 0.6,
          strokeOpacity: typeof area.opacity === "number" ? Math.min(1.0, Math.max(0.0, area.opacity)) : 0.6,
        }
      : area;
  return {
    ...doc,
    areas: [...(doc.areas ?? []), normalizedArea],
  };
}

/**
 * Updates an area shape by ID.
 */
export function updateArea(
  doc: EditorDoc,
  id: string,
  patch: Partial<AreaShape>,
): EditorDoc {
  const areas = (doc.areas ?? []).map((area) => {
    if (area.id !== id) {
      return area;
    }
    const updated = { ...area, ...patch };
    // Arrow base color is always 100% black (#000000). Opacity is adjustable (0% to 100%, default 60%)
    if (updated.type === "arrow") {
      updated.color = "#000000";
      if (typeof patch.opacity === "number") {
        updated.opacity = Math.min(1.0, Math.max(0.0, patch.opacity));
      } else if (typeof updated.opacity !== "number") {
        updated.opacity = 0.6;
      }
      updated.strokeOpacity = updated.opacity;
    }
    // If polygon points changed, recalculate bounding box
    if (updated.type === "polygon" && updated.points && updated.points.length > 0) {
      const bounds = getAreaBounds(updated);
      updated.x = bounds.x;
      updated.y = bounds.y;
      updated.width = bounds.width;
      updated.height = bounds.height;
    }
    // If line or arrow points changed, recalculate bounding box
    if ((updated.type === "line" || updated.type === "arrow") && updated.points && updated.points.length >= 2) {
      const p1 = updated.points[0];
      const p2 = updated.points[1];
      updated.x = Math.min(p1.x, p2.x);
      updated.y = Math.min(p1.y, p2.y);
      updated.width = Math.abs(p1.x - p2.x);
      updated.height = Math.abs(p1.y - p2.y);
    }
    return updated;
  });

  return {
    ...doc,
    areas,
  };
}

/**
 * Deletes an area shape by ID.
 */
export function deleteArea(doc: EditorDoc, id: string): EditorDoc {
  return {
    ...doc,
    areas: (doc.areas ?? []).filter((area) => area.id !== id),
  };
}

/**
 * Synchronizes area colors with associated fixtures.
 * If an area has fixtureIds, its color matches the first found fixture's color.
 */
export function syncAreaColorsWithFixtures(doc: EditorDoc): EditorDoc {
  const fixturesMap = new Map(doc.fixtures.map((f) => [f.id, f]));
  const areas = doc.areas ?? [];
  let changed = false;

  const nextAreas = areas.map((area) => {
    if (!area.fixtureIds || area.fixtureIds.length === 0) {
      return area;
    }
    // Find first associated fixture
    for (const fId of area.fixtureIds) {
      const fix = fixturesMap.get(fId);
      if (fix && fix.color && fix.color !== area.color) {
        changed = true;
        return { ...area, color: fix.color };
      }
    }
    return area;
  });

  return changed ? { ...doc, areas: nextAreas } : doc;
}

/**
 * Rotates an area shape around its geometric center by delta degrees.
 * Supports lines and rectangles.
 */
export function rotateAreaShape(
  doc: EditorDoc,
  id: string,
  deltaDegrees: number,
): EditorDoc {
  const target = (doc.areas ?? []).find((a) => a.id === id);
  if (!target) {
    return doc;
  }

  if (target.type === "line" || target.type === "arrow") {
    const p1 = target.points?.[0] ?? { x: target.x, y: target.y };
    const p2 = target.points?.[1] ?? { x: target.x + target.width, y: target.y + target.height };
    const cx = (p1.x + p2.x) / 2;
    const cy = (p1.y + p2.y) / 2;

    const rad = (deltaDegrees * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    const dx1 = p1.x - cx;
    const dy1 = p1.y - cy;
    const np1 = {
      x: roundPlanCoord(cx + dx1 * cos - dy1 * sin),
      y: roundPlanCoord(cy + dx1 * sin + dy1 * cos),
    };

    const dx2 = p2.x - cx;
    const dy2 = p2.y - cy;
    const np2 = {
      x: roundPlanCoord(cx + dx2 * cos - dy2 * sin),
      y: roundPlanCoord(cy + dx2 * sin + dy2 * cos),
    };

    const currentAngle = Math.round((Math.atan2(np2.y - np1.y, np2.x - np1.x) * 180) / Math.PI);
    const normalizedAngle = ((currentAngle % 360) + 360) % 360;

    return updateArea(doc, id, {
      points: [np1, np2],
      rotation: normalizedAngle,
    });
  }

  if (target.type === "rectangle") {
    const cx = target.x + target.width / 2;
    const cy = target.y + target.height / 2;
    const normalizedDelta = ((Math.round(deltaDegrees) % 360) + 360) % 360;
    const swap = normalizedDelta === 90 || normalizedDelta === 270;
    const nextWidth = swap ? target.height : target.width;
    const nextHeight = swap ? target.width : target.height;
    const nextX = roundPlanCoord(cx - nextWidth / 2);
    const nextY = roundPlanCoord(cy - nextHeight / 2);
    const nextRotation = (((target.rotation ?? 0) + deltaDegrees) % 360 + 360) % 360;

    return updateArea(doc, id, {
      x: nextX,
      y: nextY,
      width: nextWidth,
      height: nextHeight,
      rotation: nextRotation,
    });
  }

  return doc;
}

/**
 * Sets the exact rotation angle for an area shape.
 */
export function setAreaShapeRotation(
  doc: EditorDoc,
  id: string,
  targetDegrees: number,
): EditorDoc {
  const target = (doc.areas ?? []).find((a) => a.id === id);
  if (!target) {
    return doc;
  }

  if (target.type === "line" || target.type === "arrow") {
    const p1 = target.points?.[0] ?? { x: target.x, y: target.y };
    const p2 = target.points?.[1] ?? { x: target.x + target.width, y: target.y + target.height };
    const currentAngle = ((Math.round((Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI) % 360) + 360) % 360;
    const delta = targetDegrees - currentAngle;
    return rotateAreaShape(doc, id, delta);
  }

  if (target.type === "rectangle") {
    const current = target.rotation ?? 0;
    const delta = targetDegrees - current;
    return rotateAreaShape(doc, id, delta);
  }

  return doc;
}
