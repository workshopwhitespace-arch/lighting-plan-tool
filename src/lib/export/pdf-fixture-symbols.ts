import type { jsPDF } from "jspdf";
import type { SymbolType } from "@/lib/editor/types";

export interface PdfFixtureSymbolOptions {
  symbol: SymbolType;
  color: string;
  rotation?: number;
  scale?: number;
}

const BEZIER_ARC_K = 0.5522847498307935;

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || "#F59E0B").trim().replace(/^#/, "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
    return [245, 158, 11];
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Draws a rotated rounded (or sharp) rectangle in jsPDF.
 */
function drawRotatedRect(
  doc: jsPDF,
  transformPoint: (px: number, py: number) => { x: number; y: number },
  localX: number,
  localY: number,
  width: number,
  height: number,
  rx: number,
  style: "F" | "S" | "FD",
  strokeW?: number,
): void {
  if (strokeW !== undefined) {
    doc.setLineWidth(strokeW);
  }

  const clampedRx = Math.min(Math.max(0, rx), width / 2, height / 2);
  const p = transformPoint;

  if (clampedRx <= 0.05) {
    const p0 = p(localX, localY);
    const p1 = p(localX + width, localY);
    const p2 = p(localX + width, localY + height);
    const p3 = p(localX, localY + height);

    doc.moveTo(p0.x, p0.y);
    doc.lineTo(p1.x, p1.y);
    doc.lineTo(p2.x, p2.y);
    doc.lineTo(p3.x, p3.y);
    doc.close();

    if (style === "FD") {
      doc.fillStroke();
    } else if (style === "F") {
      doc.fill();
    } else {
      doc.stroke();
    }
    return;
  }

  const k = BEZIER_ARC_K;
  const x0 = localX;
  const x1 = localX + clampedRx;
  const x2 = localX + width - clampedRx;
  const x3 = localX + width;

  const y0 = localY;
  const y1 = localY + clampedRx;
  const y2 = localY + height - clampedRx;
  const y3 = localY + height;

  const start = p(x1, y0);
  doc.moveTo(start.x, start.y);

  // Top edge
  const pX2Y0 = p(x2, y0);
  doc.lineTo(pX2Y0.x, pX2Y0.y);

  // Top-right corner
  const c1 = p(x2 + clampedRx * k, y0);
  const c2 = p(x3, y1 - clampedRx * k);
  const end1 = p(x3, y1);
  doc.curveTo(c1.x, c1.y, c2.x, c2.y, end1.x, end1.y);

  // Right edge
  const pX3Y2 = p(x3, y2);
  doc.lineTo(pX3Y2.x, pX3Y2.y);

  // Bottom-right corner
  const c3 = p(x3, y2 + clampedRx * k);
  const c4 = p(x2 + clampedRx * k, y3);
  const end2 = p(x2, y3);
  doc.curveTo(c3.x, c3.y, c4.x, c4.y, end2.x, end2.y);

  // Bottom edge
  const pX1Y3 = p(x1, y3);
  doc.lineTo(pX1Y3.x, pX1Y3.y);

  // Bottom-left corner
  const c5 = p(x1 - clampedRx * k, y3);
  const c6 = p(x0, y2 + clampedRx * k);
  const end3 = p(x0, y2);
  doc.curveTo(c5.x, c5.y, c6.x, c6.y, end3.x, end3.y);

  // Left edge
  const pX0Y1 = p(x0, y1);
  doc.lineTo(pX0Y1.x, pX0Y1.y);

  // Top-left corner
  const c7 = p(x0, y1 - clampedRx * k);
  const c8 = p(x1 - clampedRx * k, y0);
  const end4 = p(x1, y0);
  doc.curveTo(c7.x, c7.y, c8.x, c8.y, end4.x, end4.y);

  doc.close();

  if (style === "FD") {
    doc.fillStroke();
  } else if (style === "F") {
    doc.fill();
  } else {
    doc.stroke();
  }
}

/**
 * Draws a rotated line with given width and optional linecap.
 */
function drawRotatedLine(
  doc: jsPDF,
  transformPoint: (px: number, py: number) => { x: number; y: number },
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  strokeW: number,
  lineCap: "round" | "butt" = "butt",
): void {
  doc.setLineWidth(strokeW);
  doc.setLineCap(lineCap);
  const p1 = transformPoint(x1, y1);
  const p2 = transformPoint(x2, y2);
  doc.line(p1.x, p1.y, p2.x, p2.y);
}

/**
 * Draws a rotated circle/ellipse.
 * Since uniform scaling is preserved, a circle remains a circle.
 */
function drawTransformedCircle(
  doc: jsPDF,
  transformPoint: (px: number, py: number) => { x: number; y: number },
  localCx: number,
  localCy: number,
  radius: number,
  scale: number,
  style: "F" | "S" | "FD",
  strokeW?: number,
): void {
  if (strokeW !== undefined) {
    doc.setLineWidth(strokeW);
  }
  const center = transformPoint(localCx, localCy);
  doc.circle(center.x, center.y, radius * scale, style);
}

/**
 * Renders the actual fixture symbol shape used in the Plan Editor into a jsPDF document.
 * Matches `src/components/editor/fixture-symbol.tsx` geometries, colors, line widths, and rotations.
 *
 * @param doc jsPDF document instance
 * @param fixture Fixture properties (symbol, color, rotation)
 * @param cx Center X in PDF mm
 * @param cy Center Y in PDF mm
 * @param scaleMultiplier Unit scale factor in mm per plan unit (e.g. fit.scale * (f.scale ?? 1.0))
 */
export function renderPdfFixtureSymbol(
  doc: jsPDF,
  fixture: PdfFixtureSymbolOptions,
  cx: number,
  cy: number,
  scaleMultiplier: number,
): void {
  const s = Math.max(0.01, scaleMultiplier);
  const rotationDeg = fixture.rotation ?? 0;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const transformPoint = (px: number, py: number): { x: number; y: number } => ({
    x: cx + (px * cos - py * sin) * s,
    y: cy + (px * sin + py * cos) * s,
  });

  const [cr, cg, cb] = hexToRgb(fixture.color);

  doc.saveGraphicsState();
  doc.setLineCap("round");

  const minW = 0.12;
  const sw = (w: number) => Math.max(minW, w * s);

  switch (fixture.symbol) {
    case "trimless": {
      // Flush outer plaster-in ring: circle r=9.5, white fill, dashed stroke width 1.5
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      doc.setLineDashPattern([2.5 * s, 2 * s], 0);
      drawTransformedCircle(doc, transformPoint, 0, 0, 9.5, s, "FD", sw(1.5));
      doc.setLineDashPattern([], 0);

      // Inner aperture: circle r=5.5, stroke width 2
      drawTransformedCircle(doc, transformPoint, 0, 0, 5.5, s, "S", sw(2.0));

      // Center emitter: circle r=2, color fill
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 0, 2, s, "F");
      break;
    }

    case "cob":
    case "spot": {
      // Outer spotlight housing: circle r=9.5, white fill, stroke width 2
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 0, 9.5, s, "FD", sw(2.0));

      // Concentric reflector ring: circle r=6.5, dashed stroke width 1
      doc.setLineDashPattern([2 * s, 1.5 * s], 0);
      drawTransformedCircle(doc, transformPoint, 0, 0, 6.5, s, "S", sw(1.0));
      doc.setLineDashPattern([], 0);

      // Central COB emitter: circle r=3.8, color fill
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 0, 3.8, s, "F");
      break;
    }

    case "square_cob": {
      // Square outer housing: rect 18x18, rx 2, white fill, stroke width 2
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -9, -9, 18, 18, 2, "FD", sw(2.0));

      // Concentric reflector ring: circle r=5.5, dashed stroke width 1
      doc.setLineDashPattern([2 * s, 1.5 * s], 0);
      drawTransformedCircle(doc, transformPoint, 0, 0, 5.5, s, "S", sw(1.0));
      doc.setLineDashPattern([], 0);

      // Central COB emitter: circle r=3.2, color fill
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 0, 3.2, s, "F");
      break;
    }

    case "rectangle_cob": {
      // Rectangular outer housing: rect 28x16, rx 2, white fill, stroke width 2
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -14, -8, 28, 16, 2, "FD", sw(2.0));

      // Dual optical chambers and emitters at cx = -6 and cx = 6
      drawTransformedCircle(doc, transformPoint, -6, 0, 4.5, s, "S", sw(1.0));
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, -6, 0, 2.5, s, "F");

      doc.setDrawColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 6, 0, 4.5, s, "S", sw(1.0));
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 6, 0, 2.5, s, "F");
      break;
    }

    case "surface":
    case "emergency": {
      // Square surface housing: rect 18x18, rx 2, white fill, stroke width 2
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -9, -9, 18, 18, 2, "FD", sw(2.0));

      // Inscribed optical chamber: circle r=5.5, stroke width 1.5
      drawTransformedCircle(doc, transformPoint, 0, 0, 5.5, s, "S", sw(1.5));

      // Central emitter: circle r=2.5, color fill
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 0, 2.5, s, "F");
      break;
    }

    case "magnetic_track": {
      // Parallel continuous track rails
      doc.setDrawColor(cr, cg, cb);
      drawRotatedLine(doc, transformPoint, -15, -6, 15, -6, sw(2.0), "round");
      drawRotatedLine(doc, transformPoint, -15, 6, 15, 6, sw(2.0), "round");

      // End-stop tick marks
      drawRotatedLine(doc, transformPoint, -15, -7.5, -15, 7.5, sw(1.5), "round");
      drawRotatedLine(doc, transformPoint, 15, -7.5, 15, 7.5, sw(1.5), "round");

      // Magnetic snap-in module
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -8, -3.5, 16, 7, 1.5, "FD", sw(1.5));

      // Core accent
      doc.setFillColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -5, -1.5, 10, 3, 0.5, "F");
      break;
    }

    case "wall_washer":
    case "flood": {
      // Asymmetric scoop housing dome: arc from (-9, 2) to (9, 2), straight line at y=2
      const R = 9;
      const k = BEZIER_ARC_K;
      const p = transformPoint;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      doc.setLineWidth(sw(2.0));

      const start = p(-R, 2);
      doc.moveTo(start.x, start.y);

      const c1 = p(-R, 2 - R * k);
      const c2 = p(-R * k, 2 - R);
      const mid = p(0, 2 - R);
      doc.curveTo(c1.x, c1.y, c2.x, c2.y, mid.x, mid.y);

      const c3 = p(R * k, 2 - R);
      const c4 = p(R, 2 - R * k);
      const end = p(R, 2);
      doc.curveTo(c3.x, c3.y, c4.x, c4.y, end.x, end.y);

      doc.lineTo(start.x, start.y);
      doc.close();
      doc.fillStroke();

      // Rear mounting baffle line
      drawRotatedLine(doc, transformPoint, -11, 2, 11, 2, sw(2.5), "round");

      // Asymmetric wall-throw projection rays
      drawRotatedLine(doc, transformPoint, -6, -1, -8, -6, sw(1.5), "round");
      drawRotatedLine(doc, transformPoint, 0, -2, 0, -7.5, sw(1.8), "round");
      drawRotatedLine(doc, transformPoint, 6, -1, 8, -6, sw(1.5), "round");

      // Center optic dot
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 2, 2, s, "F");
      break;
    }

    case "laser_blade":
    case "batten": {
      // Linear housing: rect 32x11, rx 2, white fill, stroke width 2
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -16, -5.5, 32, 11, 2, "FD", sw(2.0));

      // 5 micro-aperture optic cells
      doc.setFillColor(cr, cg, cb);
      const cellCenters = [-11, -5.5, 0, 5.5, 11];
      for (const cellX of cellCenters) {
        drawRotatedRect(doc, transformPoint, cellX - 1.6, -1.6, 3.2, 3.2, 0.6, "F");
      }
      break;
    }

    case "belt_light": {
      // Outer belt strap / track loop: rect 30x10, rx 5, white fill, stroke width 1.8
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -15, -5, 30, 10, 5, "FD", sw(1.8));

      // Inner luminous strip / core: rect 22x4, rx 2, color fill
      doc.setFillColor(cr, cg, cb);
      drawRotatedRect(doc, transformPoint, -11, -2, 22, 4, 2, "F");

      // Dual buckle / clamp accents
      doc.setDrawColor(cr, cg, cb);
      drawRotatedLine(doc, transformPoint, -7, -5, -7, 5, sw(1.2), "butt");
      drawRotatedLine(doc, transformPoint, 7, -5, 7, 5, sw(1.2), "butt");
      break;
    }

    case "downlight":
    default: {
      // Recessed outer downlight bezel: circle r=9, white fill, stroke width 2
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 0, 9, s, "FD", sw(2.0));

      // Center emitter: circle r=3.2, color fill
      doc.setFillColor(cr, cg, cb);
      drawTransformedCircle(doc, transformPoint, 0, 0, 3.2, s, "F");

      // 4 cardinal alignment ticks
      doc.setDrawColor(cr, cg, cb);
      drawRotatedLine(doc, transformPoint, 0, -9, 0, -13, sw(1.8), "round");
      drawRotatedLine(doc, transformPoint, 0, 9, 0, 13, sw(1.8), "round");
      drawRotatedLine(doc, transformPoint, -9, 0, -13, 0, sw(1.8), "round");
      drawRotatedLine(doc, transformPoint, 9, 0, 13, 0, sw(1.8), "round");
      break;
    }
  }

  doc.restoreGraphicsState();
}
