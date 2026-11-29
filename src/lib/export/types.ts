import type { Project } from "@/lib/projects";
import type { FinalPageContent } from "./final-page-types";

export * from "./final-page-types";
export type ExportFormat = "pptx" | "pdf";
export type ExportQuality = "small" | "balanced" | "high";
export type PaperSize = "A3" | "A4" | "Letter";
export type Orientation = "landscape" | "portrait";

export interface ProjectExportSettings {
  /** Whether Body Finish column is included in export (defaults to true) */
  includeFinish?: boolean;
  /** Whether CCT column is included in export (defaults to true) */
  includeCct?: boolean;
  /** Export quality preset: small file, balanced, or high quality */
  quality?: ExportQuality;
}

export interface TitleBlockInfo {
  projectName: string;
  client: string;
  preparedBy: string;
  date: string;
  revision: string;
  notes: string;
}

export interface ExportOptions {
  format: ExportFormat;
  selectedFloorIds: string[] | readonly string[];
  includeCover: boolean;
  includeDrawings: boolean;
  includeSchedules: boolean;
  includeCombinedSummary?: boolean;
  paperSize: PaperSize;
  orientation: Orientation;
  titleBlock: TitleBlockInfo;
  includeFinish?: boolean;
  includeCct?: boolean;
  /** PDF export quality and compression preset (defaults to "small") */
  quality?: ExportQuality;
  /** Whether to enable PDF stream compression (Flate/Deflate). Defaults to true when quality is set. */
  compress?: boolean;
  /** Optional customized Final Page (Luminaire Schedule & Specifications) */
  finalPageContent?: FinalPageContent;
  onProgress?: (stage: string, percent?: number) => void;
}

export interface ExportResult {
  success: boolean;
  filename: string;
  blob?: Blob;
  error?: string;
}

export interface PdfQualityConfig {
  maxDrawingDimension: number;
  drawingJpegQuality: number;
  maxThumbnailDimension: number;
  thumbnailJpegQuality: number;
  pdfStreamCompression: "FAST" | "MEDIUM" | "SLOW";
}

export const PDF_QUALITY_PRESETS: Record<ExportQuality, PdfQualityConfig> = {
  small: {
    maxDrawingDimension: 1400,
    drawingJpegQuality: 0.72,
    maxThumbnailDimension: 180,
    thumbnailJpegQuality: 0.70,
    pdfStreamCompression: "SLOW",
  },
  balanced: {
    maxDrawingDimension: 2000,
    drawingJpegQuality: 0.84,
    maxThumbnailDimension: 280,
    thumbnailJpegQuality: 0.82,
    pdfStreamCompression: "SLOW",
  },
  high: {
    maxDrawingDimension: 2800,
    drawingJpegQuality: 0.92,
    maxThumbnailDimension: 380,
    thumbnailJpegQuality: 0.90,
    pdfStreamCompression: "MEDIUM",
  },
};

/** Resolves effective export visibility for Body Finish and CCT columns. */
export function getProjectExportSettings(
  project?: Project | null,
  options?: Partial<ExportOptions>,
): { includeFinish: boolean; includeCct: boolean } {
  let includeFinish = options?.includeFinish;
  if (includeFinish === undefined && project) {
    includeFinish = project.exportSettings?.includeFinish;
  }
  if (includeFinish === undefined && project) {
    const fixtures = (project.floors ?? []).flatMap((f) => f.fixtures ?? []);
    const explicit = fixtures.find((f) => typeof f.includeFinish === "boolean");
    if (explicit) {
      includeFinish = explicit.includeFinish;
    }
  }

  let includeCct = options?.includeCct;
  if (includeCct === undefined && project) {
    includeCct = project.exportSettings?.includeCct;
  }
  if (includeCct === undefined && project) {
    const fixtures = (project.floors ?? []).flatMap((f) => f.fixtures ?? []);
    const explicit = fixtures.find((f) => typeof f.includeCct === "boolean");
    if (explicit) {
      includeCct = explicit.includeCct;
    }
  }

  return {
    includeFinish: includeFinish === true,
    includeCct: includeCct === true,
  };
}

/**
 * Builds standard export filename: CLIENT NAME-LIGHTING DETAIL-DD-MM-YYYY.<ext>
 * - Uses client name from options.titleBlock.client, falling back to project.client or project.name.
 * - Formats current local date as DD-MM-YYYY.
 * - Sanitizes invalid filename characters while preserving readable client names.
 */
export function buildExportFilename(
  project?: { name?: string; client?: string } | null,
  options?: { titleBlock?: Partial<TitleBlockInfo> } | Partial<ExportOptions> | null,
  ext: "pdf" | "pptx" = "pdf",
  date: Date = new Date(),
): string {
  const rawClient =
    options?.titleBlock?.client?.trim() || project?.client?.trim();
  const fallback = project?.name?.trim() || "LIGHTING PLAN";
  const baseName = rawClient && rawClient.length > 0 ? rawClient : fallback;

  // Sanitize invalid filename characters: /\:*?"<>| and control characters
  const sanitized = baseName
    .replace(/[/\\?%*:|"<>]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();

  const finalName = sanitized.length > 0 ? sanitized : "LIGHTING PLAN";

  const dd = String(date.getDate()).padStart(2, "0");
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const yyyy = date.getFullYear();
  const dateStr = `${dd}-${mm}-${yyyy}`;

  return `${finalName}-LIGHTING DETAIL-${dateStr}.${ext}`;
}
