import { getDrawing } from "@/lib/editor/idb";
import { loadFloorDrawing } from "@/lib/editor/drawing-loader";
import type { Floor } from "@/lib/projects";
import { DEFAULT_WORLD, type Size } from "@/lib/editor/geometry";

export interface RasterDrawingData {
  dataUrl: string;
  width: number;
  height: number;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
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

/**
 * Renders a PDF Blob into a high-resolution PNG Data URL via pdfjs-dist.
 */
export async function renderPdfBlobToPng(blob: Blob): Promise<{ dataUrl: string; width: number; height: number }> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

  const arrayBuffer = await blob.arrayBuffer();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  try {
    const page = await pdf.getPage(1);
    const unscaledViewport = page.getViewport({ scale: 1 });
    // Render at up to 2000px wide for clean lines in export
    const scale = Math.min(2.5, 2000 / Math.max(unscaledViewport.width, 1));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not obtain 2D canvas context for PDF rendering.");
    }

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const dataUrl = canvas.toDataURL("image/png");
    return {
      dataUrl,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Loads the original raster drawing for a floor from IndexedDB.
 * Throws a clear error if metadata indicates a drawing was uploaded but the file is missing in storage.
 */
export async function loadFloorDrawingRaster(
  floor: Floor,
): Promise<RasterDrawingData | null> {
  if (!floor.background) {
    return null;
  }

  const drawingData = await loadFloorDrawing(floor.id, floor.background.storagePath);
  const blob = drawingData?.blob ?? (await getDrawing(floor.id));
  if (!blob) {
    throw new Error(
      `Source drawing file is missing for floor "${floor.name}". Please re-import the floor plan in the editor before exporting.`,
    );
  }

  if (blob.type === "application/pdf" || floor.background.kind === "pdf") {
    return await renderPdfBlobToPng(blob);
  }

  const dataUrl = await blobToDataUrl(blob);
  return {
    dataUrl,
    width: floor.background.width > 0 ? floor.background.width : DEFAULT_WORLD.width,
    height: floor.background.height > 0 ? floor.background.height : DEFAULT_WORLD.height,
  };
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
