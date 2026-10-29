export type ExportFormat = "pptx" | "pdf";
export type PaperSize = "A3" | "A4" | "Letter";
export type Orientation = "landscape" | "portrait";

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
  selectedFloorIds: string[];
  includeCover: boolean;
  includeDrawings: boolean;
  includeSchedules: boolean;
  includeCombinedSummary: boolean;
  paperSize: PaperSize;
  orientation: Orientation;
  titleBlock: TitleBlockInfo;
  onProgress?: (stage: string, percent?: number) => void;
}

export interface ExportResult {
  success: boolean;
  filename: string;
  blob?: Blob;
  error?: string;
}
