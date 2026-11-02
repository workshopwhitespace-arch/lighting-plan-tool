/**
 * Multi-page PDF Rendering & Import Engine for Lumen Plan
 * Powered by pdfjs-dist
 */

export interface PdfDocumentInfo {
  numPages: number;
  fileName: string;
}

export interface RenderedPageResult {
  blob: Blob;
  width: number;
  height: number;
  page: number;
  pageCount: number;
}

export interface PageThumbnail {
  pageNumber: number;
  dataUrl: string;
  aspectRatio: number;
}

/** Configures and returns the dynamic pdfjs-dist module. */
export async function getPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
  }
  return pdfjs;
}

/**
 * Loads a PDF file and returns its metadata and loading task.
 */
export async function inspectPdf(file: File | Blob): Promise<{
  numPages: number;
  arrayBuffer: ArrayBuffer;
}> {
  const pdfjs = await getPdfJs();
  const arrayBuffer = await file.arrayBuffer();

  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  try {
    const pdf = await loadingTask.promise;
    const numPages = pdf.numPages;
    if (numPages <= 0) {
      throw new Error("PDF contains no readable pages.");
    }
    return { numPages, arrayBuffer };
  } catch (err) {
    throw new Error(
      err instanceof Error ? err.message : "Failed to parse PDF document. The file may be corrupt or encrypted.",
    );
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Renders a small, fast thumbnail data URL for a given page.
 */
export async function renderThumbnail(
  arrayBuffer: ArrayBuffer,
  pageNumber: number,
  maxDimension = 220,
): Promise<PageThumbnail> {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer.slice(0) });
  const pdf = await loadingTask.promise;

  try {
    if (pageNumber < 1 || pageNumber > pdf.numPages) {
      throw new Error(`Page ${pageNumber} is out of bounds (1..${pdf.numPages}).`);
    }

    const page = await pdf.getPage(pageNumber);
    const unscaled = page.getViewport({ scale: 1 });
    const scale = Math.min(1, maxDimension / Math.max(unscaled.width, unscaled.height, 1));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas context is unavailable.");
    }

    // Clean white base so transparent PDF pages do not render dark
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    const dataUrl = canvas.toDataURL("image/jpeg", 0.75);
    return {
      pageNumber,
      dataUrl,
      aspectRatio: unscaled.width / Math.max(unscaled.height, 1),
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Renders a specific page of a PDF document at high resolution into an image Blob.
 */
export async function renderPdfPage(
  fileOrBuffer: File | Blob | ArrayBuffer,
  pageNumber: number,
  maxDimension = 1800,
): Promise<RenderedPageResult> {
  const pdfjs = await getPdfJs();
  const arrayBuffer =
    fileOrBuffer instanceof ArrayBuffer
      ? fileOrBuffer.slice(0)
      : await fileOrBuffer.arrayBuffer();

  const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  try {
    const pageCount = pdf.numPages;
    if (pageNumber < 1 || pageNumber > pageCount) {
      throw new Error(
        `Selected page ${pageNumber} is out of range. The PDF document has ${pageCount} pages.`,
      );
    }

    const page = await pdf.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });
    // Up to 2x scale for legible architectural linework, capped at maxDimension
    const scale = Math.min(2, maxDimension / Math.max(baseViewport.width, 1));
    const renderViewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.floor(renderViewport.width));
    canvas.height = Math.max(1, Math.floor(renderViewport.height));

    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("Canvas is unavailable in this browser.");
    }

    // Clean white base so transparent PDF pages do not render dark
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: context,
      viewport: renderViewport,
    }).promise;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );

    if (!blob) {
      throw new Error("Could not encode the rendered PDF page into image format.");
    }

    return {
      blob,
      width: canvas.width,
      height: canvas.height,
      page: pageNumber,
      pageCount,
    };
  } finally {
    await loadingTask.destroy();
  }
}

/**
 * Iteratively renders page thumbnails using a single loading task for optimal performance.
 * Emits each rendered page thumbnail data URL via callback and supports cancellation via AbortSignal.
 */
export async function renderPdfThumbnails(
  arrayBuffer: ArrayBuffer,
  onThumbnail: (pageNumber: number, dataUrl: string) => void,
  options?: {
    maxPages?: number;
    maxDimension?: number;
    signal?: AbortSignal;
  },
): Promise<void> {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument({ data: arrayBuffer.slice(0) });
  const pdf = await loadingTask.promise;

  try {
    const maxDimension = options?.maxDimension ?? 200;
    const limit = Math.min(pdf.numPages, options?.maxPages ?? 100);

    for (let pageNum = 1; pageNum <= limit; pageNum++) {
      if (options?.signal?.aborted) {
        break;
      }
      try {
        const page = await pdf.getPage(pageNum);
        const unscaled = page.getViewport({ scale: 1 });
        const scale = Math.min(1, maxDimension / Math.max(unscaled.width, unscaled.height, 1));
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({
            canvas,
            canvasContext: ctx,
            viewport,
          }).promise;
          const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
          if (!options?.signal?.aborted) {
            onThumbnail(pageNum, dataUrl);
          }
        }
      } catch (err) {
        console.warn(`Could not render thumbnail for page ${pageNum}:`, err);
      }
    }
  } finally {
    await loadingTask.destroy();
  }
}


