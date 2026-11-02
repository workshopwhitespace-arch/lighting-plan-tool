/**
 * Drawing background detection and white-background conversion engine.
 * Safely converts dark/black architectural drawings (e.g. AutoCAD exports, blueprints)
 * to a clean white background with high-contrast dark linework.
 */

export interface BackgroundAnalysis {
  isDark: boolean;
  avgPerimeterLuminance: number;
  darkRatio: number;
}

/**
 * Analyzes pixel data along the perimeter/margins to determine if the drawing
 * has an architectural dark/black background.
 *
 * Avoids blindly inverting normal white drawings or colorful renderings.
 */
export function analyzeDrawingBackground(imageData: {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}): BackgroundAnalysis {
  const { data, width: w, height: h } = imageData;
  if (w <= 0 || h <= 0 || data.length < 4) {
    return { isDark: false, avgPerimeterLuminance: 255, darkRatio: 0 };
  }

  let darkCount = 0;
  let sampleCount = 0;
  let totalLuminance = 0;

  // Step interval to sample ~120 perimeter points
  const stepX = Math.max(1, Math.floor(w / 30));
  const stepY = Math.max(1, Math.floor(h / 30));

  // Inset points by 2% to sample true margin/background rather than border artifacts
  const topY = Math.min(h - 1, Math.max(0, Math.floor(h * 0.02)));
  const bottomY = Math.min(h - 1, Math.max(0, Math.floor(h * 0.98)));
  const leftX = Math.min(w - 1, Math.max(0, Math.floor(w * 0.02)));
  const rightX = Math.min(w - 1, Math.max(0, Math.floor(w * 0.98)));

  function samplePoint(x: number, y: number) {
    const idx = (y * w + x) * 4;
    const a = data[idx + 3] ?? 255;
    // Skip fully transparent pixels (transparent canvas is treated as white)
    if (a < 30) {
      totalLuminance += 255;
      sampleCount++;
      return;
    }
    const r = data[idx] ?? 0;
    const g = data[idx + 1] ?? 0;
    const b = data[idx + 2] ?? 0;

    // Standard ITU-R BT.601 perceptual luminance
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    totalLuminance += lum;
    sampleCount++;
    // Dark pixel threshold for background
    if (lum < 100) {
      darkCount++;
    }
  }

  for (let x = 0; x < w; x += stepX) {
    samplePoint(x, topY);
    samplePoint(x, bottomY);
  }
  for (let y = 0; y < h; y += stepY) {
    samplePoint(leftX, y);
    samplePoint(rightX, y);
  }

  if (sampleCount === 0) {
    return { isDark: false, avgPerimeterLuminance: 255, darkRatio: 0 };
  }

  const avgPerimeterLuminance = totalLuminance / sampleCount;
  const darkRatio = darkCount / sampleCount;

  // Considered a dark background if > 60% of perimeter samples are dark
  // or average perimeter luminance is below 90.
  const isDark = darkRatio > 0.6 || avgPerimeterLuminance < 90;

  return { isDark, avgPerimeterLuminance, darkRatio };
}

/**
 * Returns CSS filter string for SVG/HTML image element preview in the editor.
 * Inverts luminance with 180° hue preservation so dark backgrounds become clean white
 * while colored architectural layers remain distinct and linework is crisp.
 */
export function getDrawingPreviewFilter(options: {
  isBw: boolean;
  grayscaleIntensity?: number;
  whiteBackground?: boolean;
}): string | undefined {
  const { isBw, grayscaleIntensity = 100, whiteBackground = false } = options;

  if (!whiteBackground && !isBw) {
    return undefined;
  }

  const parts: string[] = [];

  if (whiteBackground) {
    // Invert colors and rotate hue by 180° so black background becomes white,
    // white lines become black, and colored CAD lines keep their color identity.
    parts.push("invert(100%) hue-rotate(180deg) contrast(1.08)");
  }

  if (isBw) {
    const intensity = Math.min(Math.max(grayscaleIntensity, 10), 100);
    parts.push(`grayscale(${intensity}%) contrast(1.08)`);
  }

  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * Converts dark background pixels on an HTML canvas into clean white
 * with high-contrast dark linework.
 */
export function convertCanvasDarkToWhite(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  isBw = false,
  grayscaleIntensity = 100,
): void {
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    const len = data.length;

    const factor = 1.08;
    const intensity = Math.min(Math.max(grayscaleIntensity / 100, 0.1), 1);

    for (let i = 0; i < len; i += 4) {
      const a = data[i + 3];
      if (a < 10) {
        // Transparent pixel becomes solid white
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
        data[i + 3] = 255;
        continue;
      }

      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      if (isBw) {
        // Full grayscale inversion with linework contrast boost
        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        let invGray = 255 - gray;
        // Blend by grayscale intensity if applicable
        invGray = 255 - (gray * intensity + ((r + g + b) / 3) * (1 - intensity));
        invGray = factor * (invGray - 128) + 128;
        const clamped = Math.max(0, Math.min(255, Math.round(invGray)));
        data[i] = clamped;
        data[i + 1] = clamped;
        data[i + 2] = clamped;
      } else {
        // Invert RGB channels
        let invR = 255 - r;
        let invG = 255 - g;
        let invB = 255 - b;

        // Apply slight contrast enhancement to keep lines sharp
        invR = factor * (invR - 128) + 128;
        invG = factor * (invG - 128) + 128;
        invB = factor * (invB - 128) + 128;

        data[i] = Math.max(0, Math.min(255, Math.round(invR)));
        data[i + 1] = Math.max(0, Math.min(255, Math.round(invG)));
        data[i + 2] = Math.max(0, Math.min(255, Math.round(invB)));
      }
    }

    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Canvas context error fallback
  }
}
