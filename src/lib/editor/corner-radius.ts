/**
 * Corner radius and geometry utilities for Rectangle and Polygon shapes.
 */

import type { AreaPoint, AreaShape } from "./area-types";

export interface CornerRadii {
  tl: number;
  tr: number;
  br: number;
  bl: number;
}

/**
 * Extracts normalized corner radii for a rectangle area shape.
 */
export function getRectangleRadii(area: Partial<AreaShape>): CornerRadii {
  const linked = area.radiusLinked !== false;
  const defaultRadius =
    typeof area.borderRadius === "number" && !Number.isNaN(area.borderRadius)
      ? Math.max(0, area.borderRadius)
      : 0;

  if (linked) {
    return {
      tl: defaultRadius,
      tr: defaultRadius,
      br: defaultRadius,
      bl: defaultRadius,
    };
  }

  const cr = area.cornerRadii;
  return {
    tl: typeof cr?.tl === "number" && !Number.isNaN(cr.tl) ? Math.max(0, cr.tl) : defaultRadius,
    tr: typeof cr?.tr === "number" && !Number.isNaN(cr.tr) ? Math.max(0, cr.tr) : defaultRadius,
    br: typeof cr?.br === "number" && !Number.isNaN(cr.br) ? Math.max(0, cr.br) : defaultRadius,
    bl: typeof cr?.bl === "number" && !Number.isNaN(cr.bl) ? Math.max(0, cr.bl) : defaultRadius,
  };
}

/**
 * Builds an SVG path string for a rectangle with individual corner radii.
 * Implements standard CSS border-radius proportioning when radii exceed rectangle dimensions.
 */
export function getRoundedRectPath(
  x: number,
  y: number,
  w: number,
  h: number,
  radii: CornerRadii,
): string {
  if (w <= 0 || h <= 0) return "";
  let { tl, tr, br, bl } = radii;

  // Proportional clamping according to CSS3 border-radius specification
  const topSum = tl + tr;
  const bottomSum = bl + br;
  const leftSum = tl + bl;
  const rightSum = tr + br;

  const topFactor = topSum > 0 ? w / topSum : 1;
  const bottomFactor = bottomSum > 0 ? w / bottomSum : 1;
  const leftFactor = leftSum > 0 ? h / leftSum : 1;
  const rightFactor = rightSum > 0 ? h / rightSum : 1;

  const scaleFactor = Math.min(1, topFactor, bottomFactor, leftFactor, rightFactor);
  if (scaleFactor < 1) {
    tl *= scaleFactor;
    tr *= scaleFactor;
    br *= scaleFactor;
    bl *= scaleFactor;
  }

  if (tl <= 0 && tr <= 0 && br <= 0 && bl <= 0) {
    return `M ${x} ${y} h ${w} v ${h} h ${-w} Z`;
  }

  return (
    `M ${x + tl} ${y} ` +
    `H ${x + w - tr} ` +
    (tr > 0 ? `A ${tr} ${tr} 0 0 1 ${x + w} ${y + tr} ` : "") +
    `V ${y + h - br} ` +
    (br > 0 ? `A ${br} ${br} 0 0 1 ${x + w - br} ${y + h} ` : "") +
    `H ${x + bl} ` +
    (bl > 0 ? `A ${bl} ${bl} 0 0 1 ${x} ${y + h - bl} ` : "") +
    `V ${y + tl} ` +
    (tl > 0 ? `A ${tl} ${tl} 0 0 1 ${x + tl} ${y} ` : "") +
    "Z"
  );
}

/**
 * Extracts normalized vertex radii for a polygon area shape.
 */
export function getPolygonRadii(area: Partial<AreaShape>): number[] {
  const count = area.points?.length ?? 0;
  if (count === 0) return [];

  const linked = area.polygonRadiusLinked !== false;
  const defaultRadius =
    typeof area.polygonRadius === "number" && !Number.isNaN(area.polygonRadius)
      ? Math.max(0, area.polygonRadius)
      : 0;

  if (linked) {
    return new Array(count).fill(defaultRadius);
  }

  const result: number[] = [];
  for (let i = 0; i < count; i++) {
    const r = area.pointRadii?.[i];
    result.push(typeof r === "number" && !Number.isNaN(r) ? Math.max(0, r) : defaultRadius);
  }
  return result;
}

/**
 * Builds an SVG path string for a polygon with rounded corners.
 * Uses quadratic bezier curves between tangent points along adjacent edges.
 */
export function getRoundedPolygonPath(points: AreaPoint[], radii: number[]): string {
  const n = points.length;
  if (n < 3) return "";

  const allZero = radii.every((r) => r <= 0);
  if (allZero) {
    return `M ${points[0].x} ${points[0].y} ` + points.slice(1).map((p) => `L ${p.x} ${p.y}`).join(" ") + " Z";
  }

  // Pre-calculate tangent start and end points for each vertex
  const tangents: Array<{ t1: AreaPoint; t2: AreaPoint; isCorner: boolean }> = [];

  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];
    const radius = radii[i] ?? 0;

    const dx1 = prev.x - curr.x;
    const dy1 = prev.y - curr.y;
    const len1 = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    if (len1 < 1e-4 || len2 < 1e-4 || radius <= 0) {
      tangents.push({ t1: curr, t2: curr, isCorner: false });
      continue;
    }

    const u1 = { x: dx1 / len1, y: dy1 / len1 };
    const u2 = { x: dx2 / len2, y: dy2 / len2 };

    const dot = Math.max(-1, Math.min(1, u1.x * u2.x + u1.y * u2.y));
    const angle = Math.acos(dot);

    if (angle < 0.05 || angle > Math.PI - 0.05) {
      tangents.push({ t1: curr, t2: curr, isCorner: false });
      continue;
    }

    // Tangent distance from vertex
    const halfAngle = angle / 2;
    const tanHalf = Math.tan(halfAngle);
    const d = Math.min(radius / tanHalf, Math.min(len1 / 2, len2 / 2));

    const t1 = { x: curr.x + u1.x * d, y: curr.y + u1.y * d };
    const t2 = { x: curr.x + u2.x * d, y: curr.y + u2.y * d };

    tangents.push({ t1, t2, isCorner: true });
  }

  let path = "";
  // Start at tangent end of vertex 0 or point 0
  const start = tangents[0].isCorner ? tangents[0].t2 : points[0];
  path += `M ${start.x} ${start.y} `;

  for (let i = 1; i <= n; i++) {
    const idx = i % n;
    const curr = points[idx];
    const tan = tangents[idx];

    if (tan.isCorner) {
      path += `L ${tan.t1.x} ${tan.t1.y} `;
      path += `Q ${curr.x} ${curr.y} ${tan.t2.x} ${tan.t2.y} `;
    } else {
      path += `L ${curr.x} ${curr.y} `;
    }
  }

  // If vertex 0 is a corner, complete the round of vertex 0
  if (tangents[0].isCorner) {
    path += `L ${tangents[0].t1.x} ${tangents[0].t1.y} `;
    path += `Q ${points[0].x} ${points[0].y} ${tangents[0].t2.x} ${tangents[0].t2.y} `;
  }

  path += "Z";
  return path;
}

