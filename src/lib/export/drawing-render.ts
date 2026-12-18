import { getDrawing } from "@/lib/editor/idb";
import { loadFloorDrawing } from "@/lib/editor/drawing-loader";
import type { Floor, FloorBackground } from "@/lib/projects";
import type { PlanRotation } from "@/lib/editor/types";
import { getRotatedSize, normalizePlanRotation } from "@/lib/editor/plan-rotation";
import { DEFAULT_WORLD, type Size } from "@/lib/editor/geometry";
import { type ExportQuality, PDF_QUALITY_PRESETS } from "@/lib/export/types";

export interface RasterDrawingData {
  dataUrl: string;
  width: number;
  height: number;
}

export async function blobToDataUrl(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error("Failed to convert drawing blob to Data URL."));
        }
      };
      reader.onerror = () => reject(reader.error ?? new Error("FileReader error reading drawing."));
      reader.readAsDataURL(blob);
    });
  }

  // Node.js / SSR / Vitest environment fallback
  const arrayBuffer = await blob.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const mime = blob.type || "image/png";
  return `data:${mime};base64,${buffer.toString("base64")}`;
}

/**
 * Loads an HTMLImageElement from a Data URL or URL.
 */
function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(new Error("Failed to load image for drawing export: " + String(e)));
    img.src = src;
  });
}

export interface ExportRenderContext {
  /** Cache of parsed pdfjs PDFDocumentProxy objects by blob size/hash to avoid re-parsing multi-page PDFs */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pdfDocumentCache: Map<string, any>;
  /** Cache of processed raster backgrounds by floor background key */
  rasterCache: Map<string, RasterDrawingData>;
  /** Reusable GraphicsState objects by opacity in PDF exports */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  gStateCache: Map<number, any>;
  /** Cleanup function to release resources after export completes */
  dispose: () => Promise<void>;
}

export function createExportRenderContext(): ExportRenderContext {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfDocumentCache = new Map<string, any>();
  const rasterCache = new Map<string, RasterDrawingData>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const gStateCache = new Map<number, any>();

  return {
    pdfDocumentCache,
    rasterCache,
    gStateCache,
    dispose: async () => {
      for (const pdf of pdfDocumentCache.values()) {
        try {
          if (typeof pdf.destroy === "function") {
            await pdf.destroy();
          }
        } catch {
          // ignore
        }
      }
      pdfDocumentCache.clear();
      rasterCache.clear();
      gStateCache.clear();
    },
  };
}

/**
 * Applies crop and Black & White display mode to a raster drawing for export.
 * Optimized with GPU hardware filter (ctx.filter) where available.
 */
export async function processDrawingRaster(
  raster: RasterDrawingData,
  background?: FloorBackground,
  quality: ExportQuality = "balanced",
  planRotation?: PlanRotation,
): Promise<RasterDrawingData> {
  if (!background) {
    return raster;
  }

  const config = PDF_QUALITY_PRESETS[quality] ?? PDF_QUALITY_PRESETS.balanced;
  const isBw = background.displayMode === "bw";
  const crop = background.crop;
  const rotation = normalizePlanRotation(planRotation ?? background.rotation);
  const isOriginalPng = raster.dataUrl.startsWith("data:image/png");

  // Fallback for non-DOM / test environments
  if (typeof document === "undefined" || typeof Image === "undefined") {
    const croppedW = crop ? crop.width : raster.width;
    const croppedH = crop ? crop.height : raster.height;
    const rotated = getRotatedSize({ width: croppedW, height: croppedH }, rotation);
    return {
      dataUrl: raster.dataUrl,
      width: rotated.width,
      height: rotated.height,
    };
  }

  const needsResize =
    raster.width > config.maxDrawingDimension || raster.height > config.maxDrawingDimension;
  // If no crop, no rotation, not B&W, not PNG, and already within target dimension, return as-is
  if (!crop && rotation === 0 && !isBw && !isOriginalPng && !needsResize) {
    return raster;
  }

  const img = await loadImageElement(raster.dataUrl);
  const naturalW = img.naturalWidth || raster.width;
  const naturalH = img.naturalHeight || raster.height;

  const planW = background.width > 0 ? background.width : raster.width;
  const planH = background.height > 0 ? background.height : raster.height;

  const scaleX = naturalW / Math.max(1, planW);
  const scaleY = naturalH / Math.max(1, planH);

  let sx = 0;
  let sy = 0;
  let sw = naturalW;
  let sh = naturalH;
  let outW = planW;
  let outH = planH;

  if (crop && crop.width > 0 && crop.height > 0) {
    sx = Math.max(0, Math.floor(crop.x * scaleX));
    sy = Math.max(0, Math.floor(crop.y * scaleY));
    sw = Math.min(naturalW - sx, Math.floor(crop.width * scaleX));
    sh = Math.min(naturalH - sy, Math.floor(crop.height * scaleY));
    outW = crop.width;
    outH = crop.height;
  }

  // Downscale canvas to maxDrawingDimension for efficient PDF embedding
  const maxDim = config.maxDrawingDimension;
  let canvasW = Math.max(1, sw);
  let canvasH = Math.max(1, sh);
  if (canvasW > maxDim || canvasH > maxDim) {
    if (canvasW > canvasH) {
      canvasH = Math.max(1, Math.round((canvasH * maxDim) / canvasW));
      canvasW = maxDim;
    } else {
      canvasW = Math.max(1, Math.round((canvasW * maxDim) / canvasH));
      canvasH = maxDim;
    }
  }

  const canvas = document.createElement("canvas");
  canvas.width = canvasW;
  canvas.height = canvasH;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return raster;
  }

  // Probe transparency: if source is PNG/WebP, check if any pixels are transparent
  let hasAlpha = false;
  if (isOriginalPng || raster.dataUrl.startsWith("data:image/webp")) {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    try {
      const probe = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const step = Math.max(1, Math.floor((canvas.width * canvas.height) / 4000));
      for (let i = 3; i < probe.length; i += 4 * step) {
        if (probe[i] < 245) {
          hasAlpha = true;
          break;
        }
      }
    } catch {
      // ignore
    }
  }

  // If no alpha, apply crisp white background underlay
  if (!hasAlpha) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  if (isBw) {
    // Check if hardware-accelerated CSS filter is supported on Canvas context (runs in GPU)
    if ("filter" in ctx && typeof ctx.filter === "string") {
      ctx.filter = "grayscale(100%) contrast(108%)";
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      ctx.filter = "none";
    } else {
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      try {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;
        const factor = 1.08;

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const gray = 0.299 * r + 0.587 * g + 0.114 * b;
          const mr = factor * (gray - 128) + 128;
          const val = Math.max(0, Math.min(255, Math.round(mr)));
          data[i] = val;
          data[i + 1] = val;
          data[i + 2] = val;
        }
        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Fallback gracefully
      }
    }
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }

  // Apply plan rotation (0 / 90 / 180 / 270 deg CW) once at rasterization time
  let finalCanvas: HTMLCanvasElement = canvas;
  let finalOutW = outW;
  let finalOutH = outH;
  if (rotation !== 0) {
    const rotCanvas = document.createElement("canvas");
    const swap = rotation === 90 || rotation === 270;
    rotCanvas.width = swap ? canvas.height : canvas.width;
    rotCanvas.height = swap ? canvas.width : canvas.height;
    const rotCtx = rotCanvas.getContext("2d");
    if (rotCtx) {
      if (!hasAlpha) {
        rotCtx.fillStyle = "#FFFFFF";
        rotCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
      }
      rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
      rotCtx.rotate((rotation * Math.PI) / 180);
      rotCtx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
      finalCanvas = rotCanvas;
      const rotatedOut = getRotatedSize({ width: outW, height: outH }, rotation);
      finalOutW = rotatedOut.width;
      finalOutH = rotatedOut.height;
    }
  }

  // Use JPEG for opaque underlays (5-10x smaller payload, fast native DCTDecode in PDF)
  // Preserve PNG only if genuine alpha transparency exists
  const exportMime = hasAlpha ? "image/png" : "image/jpeg";
  const dataUrl = finalCanvas.toDataURL(exportMime, config.drawingJpegQuality);

  return {
    dataUrl,
    width: finalOutW,
    height: finalOutH,
  };
}

/**
 * Renders a PDF Blob into an optimized raster Data URL via pdfjs-dist.
 * Reuses parsed PDF documents when context is provided to avoid duplicate PDF parsing on multi-floor projects.
 */
export async function renderPdfBlobToRaster(
  blob: Blob,
  pageNumber = 1,
  context?: ExportRenderContext,
  quality: ExportQuality = "balanced",
): Promise<{ dataUrl: string; width: number; height: number }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const docKey = `${blob.size}_${blob.type}`;
  let pdf = context?.pdfDocumentCache.get(docKey);

  if (!pdf) {
    const arrayBuffer = await blob.arrayBuffer();
    const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
    pdf = await loadingTask.promise;
    if (context) {
      context.pdfDocumentCache.set(docKey, pdf);
    }
  }

  try {
    const config = PDF_QUALITY_PRESETS[quality] ?? PDF_QUALITY_PRESETS.balanced;
    const page = await pdf.getPage(pageNumber);
    const unscaledViewport = page.getViewport({ scale: 1 });
    // Scale viewport according to quality tier (small: 1400px, balanced: 2000px, high: 2800px)
    const scale = Math.min(2.5, config.maxDrawingDimension / Math.max(unscaledViewport.width, 1));
    const viewport = page.getViewport({ scale });

    // Fallback for non-DOM / test environments
    if (typeof document === "undefined") {
      return {
        dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        width: Math.floor(viewport.width),
        height: Math.floor(viewport.height),
      };
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not obtain 2D canvas context for PDF rendering.");
    }

    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    // Use JPEG with configured quality (fast native DCTDecode in PDF, compact payload)
    const dataUrl = canvas.toDataURL("image/jpeg", config.drawingJpegQuality);
    return {
      dataUrl,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    if (!context) {
      // If no shared context, destroy immediately
      try {
        if (typeof pdf?.destroy === "function") {
          await pdf.destroy();
        }
      } catch {
        // ignore
      }
    }
  }
}

/** Backward-compatible wrapper for existing call sites */
export async function renderPdfBlobToPng(
  blob: Blob,
  pageNumber = 1,
): Promise<{ dataUrl: string; width: number; height: number }> {
  return renderPdfBlobToRaster(blob, pageNumber);
}

/**
 * Loads the raster drawing for a floor from IndexedDB, applying crop and display mode if configured.
 * Reuses cached rasters across floors when a context is provided.
 */
export async function loadFloorDrawingRaster(
  floor: Floor,
  context?: ExportRenderContext,
  quality: ExportQuality = "balanced",
): Promise<RasterDrawingData | null> {
  if (!floor.background) {
    return null;
  }

  const bg = floor.background;
  // Product image protection: never load fixture catalogue images as floor background underlays
  if (bg.storagePath?.startsWith("fixtures/")) {
    console.warn(
      `[DrawingRender] Floor "${floor.name}" has fixture product image as background path — ignoring to prevent background pollution.`,
    );
    return null;
  }
  const floorRotation = normalizePlanRotation(floor.rotation ?? bg.rotation);
  const cacheKey = `${bg.storagePath || floor.id}__p${bg.page || 1}__c${bg.crop ? `${bg.crop.x},${bg.crop.y},${bg.crop.width},${bg.crop.height}` : "none"}__r${floorRotation}__m${bg.displayMode || "default"}__g${bg.grayscaleIntensity ?? 100}__q${quality}`;

  if (context?.rasterCache.has(cacheKey)) {
    return context.rasterCache.get(cacheKey)!;
  }

  const drawingData = await loadFloorDrawing(floor.id, floor.background.storagePath);
  const blob = drawingData?.blob ?? (await getDrawing(floor.id));
  if (!blob) {
    throw new Error(
      `Source drawing file is missing for floor "${floor.name}". Please re-import the floor plan in the editor before exporting.`,
    );
  }

  let rawRaster: RasterDrawingData;
  if (blob.type === "application/pdf" || floor.background.kind === "pdf") {
    rawRaster = await renderPdfBlobToRaster(blob, floor.background.page || 1, context, quality);
  } else {
    const dataUrl = await blobToDataUrl(blob);
    rawRaster = {
      dataUrl,
      width: floor.background.width > 0 ? floor.background.width : DEFAULT_WORLD.width,
      height: floor.background.height > 0 ? floor.background.height : DEFAULT_WORLD.height,
    };
  }

  // Apply non-destructive crop, plan rotation, B&W filtering, and quality-tuned compression
  const finalRaster = await processDrawingRaster(
    rawRaster,
    floor.background,
    quality,
    floorRotation,
  );

  if (context) {
    context.rasterCache.set(cacheKey, finalRaster);
  }

  return finalRaster;
}

export interface AspectFitResult {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
}

/**
 * Computes the aspect-ratio-preserving fit of content inside a destination bounding box.
 */
export function aspectFit(
  content: Size,
  container: { x: number; y: number; width: number; height: number },
): AspectFitResult {
  const contentWidth = Math.max(content.width, 1);
  const contentHeight = Math.max(content.height, 1);

  const scale = Math.min(
    container.width / contentWidth,
    container.height / contentHeight,
  );

  const width = contentWidth * scale;
  const height = contentHeight * scale;

  const x = container.x + (container.width - width) / 2;
  const y = container.y + (container.height - height) / 2;

  return { x, y, width, height, scale };
}

/**
 * Parses hex (#RGB, #RRGGBB, #RRGGBBAA) or rgb()/rgba() strings into an RGB tuple.
 */
export function parseColorToRgb(
  color?: string,
  fallback: [number, number, number] = [245, 158, 11],
): [number, number, number] {
  if (!color || typeof color !== "string") return fallback;
  const trimmed = color.trim();
  if (!trimmed) return fallback;

  const hex = trimmed.replace(/^#/, "");
  if (/^[0-9A-Fa-f]{6}$/.test(hex) || /^[0-9A-Fa-f]{8}$/.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  if (/^[0-9A-Fa-f]{3}$/.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ];
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})/i.exec(trimmed);
  if (rgbMatch) {
    const clamp = (n: number) => Math.max(0, Math.min(255, n));
    return [clamp(Number(rgbMatch[1])), clamp(Number(rgbMatch[2])), clamp(Number(rgbMatch[3]))];
  }

  return fallback;
}

/**
 * Normalizes any supported CSS hex/rgb color string into an uppercase 6-char hex string (without #).
 */
export function colorToHex6(color?: string, fallback = "F59E0B"): string {
  const fbRgb = parseColorToRgb(`#${fallback.replace(/^#/, "")}`, [245, 158, 11]);
  const [r, g, b] = parseColorToRgb(color, fbRgb);
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

/**
 * Resolves the translucent rectangle opacity for a fixture legend entry based on editor configuration.
 * Only considers filled area shapes (ignores text, lines, arrows, and outline-only shapes) and caps
 * opacity below solid 1.0 so the centered fixture dot inside each legend box remains clearly visible.
 * Prioritizes:
 * 1. Filled area matching the fixture color.
 * 2. Filled area linked to this fixture model.
 * 3. Floor-level configured filled area opacity.
 * 4. Default editor legend box opacity (0.25).
 */
export function getLegendRectOpacity(
  floor: Floor,
  fixtureColor: string,
  modelName: string,
): number {
  const filledAreas = (floor.areas ?? []).filter(
    (a) =>
      (a.type === "rectangle" || a.type === "circle" || a.type === "polygon") &&
      a.fillStyle !== "outline",
  );
  const clampLegendOpacity = (val: number) => Math.max(0.01, Math.min(0.85, val));
  const normHex = colorToHex6(fixtureColor);

  // 1. Matching filled area color
  const matchingColorArea = filledAreas.find(
    (a) => Boolean(a.color) && colorToHex6(a.color) === normHex,
  );
  if (matchingColorArea && typeof matchingColorArea.opacity === "number" && !Number.isNaN(matchingColorArea.opacity)) {
    return clampLegendOpacity(matchingColorArea.opacity);
  }

  // 2. Filled area linked to any fixture instance of this model (supports combined " / " model names)
  const modelParts = new Set(
    modelName
      .split(" / ")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  const fixturesOfModel = (floor.fixtures ?? []).filter((f) =>
    modelParts.has((f.model || "Unknown Fixture").trim().toLowerCase()),
  );
  const fixtureIds = new Set(fixturesOfModel.map((f) => f.id));
  const linkedArea = filledAreas.find((a) =>
    a.fixtureIds?.some((fid) => fixtureIds.has(fid)),
  );
  if (linkedArea && typeof linkedArea.opacity === "number" && !Number.isNaN(linkedArea.opacity)) {
    return clampLegendOpacity(linkedArea.opacity);
  }

  // 3. First filled area on floor
  const firstArea = filledAreas[0];
  if (firstArea && typeof firstArea.opacity === "number" && !Number.isNaN(firstArea.opacity)) {
    return clampLegendOpacity(firstArea.opacity);
  }

  // 4. Default editor legend swatch opacity (matches plan canvas fillOpacity={0.25})
  return 0.25;
}
