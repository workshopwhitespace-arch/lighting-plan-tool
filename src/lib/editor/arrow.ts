/**
 * Pure geometric functions for the open Arrow Tool.
 *
 * Implements an open arrowhead design matching the reference specification:
 * - One straight shaft line from start (p1) to end (p2).
 * - Two diagonal lines extending backwards from the tip forming an open "V" arrowhead.
 * - Arrowhead interior remains completely transparent (no fill, no solid polygon, no triangle).
 * - Three connected strokes: one shaft and two arrowhead arms.
 * - Rounded line caps and rounded joins.
 */

export interface OpenArrowGeometry {
  shaftStart: { x: number; y: number };
  shaftEnd: { x: number; y: number };
  arm1: { x: number; y: number };
  arm2: { x: number; y: number };
  /** SVG path data string: M p1 L p2 M a1 L p2 L a2 */
  pathData: string;
}

export function computeOpenArrowGeometry(
  start: { x: number; y: number },
  end: { x: number; y: number },
  strokeWidth: number = 3,
): OpenArrowGeometry {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);

  if (len < 1) {
    return {
      shaftStart: start,
      shaftEnd: end,
      arm1: end,
      arm2: end,
      pathData: "",
    };
  }

  const angle = Math.atan2(dy, dx);
  // Arrowhead arm length: proportional with smooth clamp
  const arrowHeadLen = Math.max(10, Math.min(len * 0.35, Math.max(14, strokeWidth * 4)));
  const arrowHeadAngle = Math.PI / 6; // 30 degrees

  const a1x = end.x - arrowHeadLen * Math.cos(angle - arrowHeadAngle);
  const a1y = end.y - arrowHeadLen * Math.sin(angle - arrowHeadAngle);
  const a2x = end.x - arrowHeadLen * Math.cos(angle + arrowHeadAngle);
  const a2y = end.y - arrowHeadLen * Math.sin(angle + arrowHeadAngle);

  const arm1 = { x: a1x, y: a1y };
  const arm2 = { x: a2x, y: a2y };

  // Three connected strokes:
  // Shaft from start to end; two diagonal arms meeting at the tip (end)
  const pathData = `M ${start.x} ${start.y} L ${end.x} ${end.y} M ${a1x} ${a1y} L ${end.x} ${end.y} L ${a2x} ${a2y}`;

  return {
    shaftStart: start,
    shaftEnd: end,
    arm1,
    arm2,
    pathData,
  };
}
