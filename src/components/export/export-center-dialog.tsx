"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import { useAuth } from "@/lib/supabase/auth-context";
import { uploadExportToCloud } from "@/lib/supabase/storage";
import type { Project } from "@/lib/projects";
import { exportToPowerPoint } from "@/lib/export/pptx-export";
import { exportToPdf } from "@/lib/export/pdf-export";
import type {
  ExportFormat,
  PaperSize,
  Orientation,
  ExportOptions,
  TitleBlockInfo,
} from "@/lib/export/types";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  FileTextIcon,
  Loader2Icon,
  PresentationIcon,
  PrinterIcon,
  Share2Icon,
} from "lucide-react";

export interface ExportCenterDialogProps {
  project: Project;
  trigger?: React.ReactNode;
  defaultFloorId?: string;
}

export function ExportCenterDialog({
  project,
  trigger,
  defaultFloorId,
}: ExportCenterDialogProps) {
  const [open, setOpen] = React.useState(false);
  const { fixtures: libraryFixtures } = useFixtureLibrary();
  const { user, isCloudConfigured } = useAuth();

  const libraryMap = React.useMemo(() => {
    const map = new Map<string, (typeof libraryFixtures)[0]>();
    for (const f of libraryFixtures) {
      map.set(f.id, f);
    }
    return map;
  }, [libraryFixtures]);

  const floors = project.floors ?? [];

  // Export settings state
  const [format, setFormat] = React.useState<ExportFormat>("pptx");
  const [selectedFloorIds, setSelectedFloorIds] = React.useState<string[]>(() => {
    if (defaultFloorId && floors.some((f) => f.id === defaultFloorId)) {
      return [defaultFloorId];
    }
    return floors.map((f) => f.id);
  });

  const [includeCover, setIncludeCover] = React.useState(true);
  const [includeDrawings, setIncludeDrawings] = React.useState(true);
  const [includeSchedules, setIncludeSchedules] = React.useState(true);
  const [includeCombinedSummary, setIncludeCombinedSummary] = React.useState(true);

  const [paperSize, setPaperSize] = React.useState<PaperSize>("A3");
  const [orientation, setOrientation] = React.useState<Orientation>("landscape");

  const [titleBlock, setTitleBlock] = React.useState<TitleBlockInfo>({
    projectName: project.name,
    client: project.client || "",
    preparedBy: "Lighting Design Studio",
    date: new Date().toISOString().slice(0, 10),
    revision: "Rev 1.0",
    notes: project.notes || "",
  });

  // Progress and status
  const [isExporting, setIsExporting] = React.useState(false);
  const [progressStage, setProgressStage] = React.useState("");
  const [progressPercent, setProgressPercent] = React.useState(0);
  const [exportError, setExportError] = React.useState<string | null>(null);
  const [lastExportedBlob, setLastExportedBlob] = React.useState<{ blob: Blob; filename: string } | null>(null);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) {
      if (defaultFloorId && floors.some((f) => f.id === defaultFloorId)) {
        setSelectedFloorIds([defaultFloorId]);
      } else {
        setSelectedFloorIds(floors.map((f) => f.id));
      }
      setExportError(null);
    }
  };

  const toggleFloor = (id: string) => {
    setSelectedFloorIds((prev) =>
      prev.includes(id) ? prev.filter((fid) => fid !== id) : [...prev, id],
    );
  };

  const toggleAllFloors = () => {
    if (selectedFloorIds.length === floors.length) {
      setSelectedFloorIds([]);
    } else {
      setSelectedFloorIds(floors.map((f) => f.id));
    }
  };

  const handleStartExport = async () => {
    setIsExporting(true);
    setExportError(null);
    setLastExportedBlob(null);
    setProgressPercent(5);
    setProgressStage("Preparing export data...");

    const options: ExportOptions = {
      format,
      selectedFloorIds,
      includeCover,
      includeDrawings,
      includeSchedules,
      includeCombinedSummary,
      paperSize,
      orientation,
      titleBlock,
      onProgress: (stage, pct) => {
        setProgressStage(stage);
        if (typeof pct === "number") {
          setProgressPercent(pct);
        }
      },
    };

    try {
      let result;
      if (format === "pptx") {
        result = await exportToPowerPoint(project, libraryMap, options);
      } else {
        result = await exportToPdf(project, libraryMap, options);
      }

      if (result.blob) {
        setLastExportedBlob({ blob: result.blob, filename: result.filename });
        if (isCloudConfigured && user) {
          uploadExportToCloud(project.id, result.blob, result.filename).catch((cloudErr) => {
            console.warn("Could not save export to cloud storage:", cloudErr);
          });
        }
      }
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "An unexpected error occurred during export.",
      );
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadAgain = () => {
    if (!lastExportedBlob) return;
    const url = URL.createObjectURL(lastExportedBlob.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = lastExportedBlob.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm" className="gap-1.5 text-xs">
            <Share2Icon className="size-3.5" /> Export Plan & Schedule
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-semibold">
            <PrinterIcon className="size-5 text-amber-600" />
            Export Lighting Plans & Schedules
          </DialogTitle>
          <DialogDescription className="text-xs">
            Generate editable PowerPoint (.pptx) presentations or publication-ready PDF documents with architectural underlays, vector fixture overlays, and luminaire schedules.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 py-2">
          {/* ── Format selection ────────────────────────────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold">Output Format</Label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setFormat("pptx")}
                className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-all ${
                  format === "pptx"
                    ? "border-amber-500 bg-amber-50/50 shadow-xs"
                    : "border-border bg-card hover:bg-muted/50"
                }`}
              >
                <div className={`mt-0.5 rounded-md p-1.5 ${format === "pptx" ? "bg-amber-500 text-white" : "bg-muted text-muted-foreground"}`}>
                  <PresentationIcon className="size-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    PowerPoint (.pptx)
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Editable vector shapes, native text, movable fixtures, and formatted data tables.
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFormat("pdf")}
                className={`flex items-start gap-3 rounded-lg border p-3 text-left transition-all ${
                  format === "pdf"
                    ? "border-amber-500 bg-amber-50/50 shadow-xs"
                    : "border-border bg-card hover:bg-muted/50"
                }`}
              >
                <div className={`mt-0.5 rounded-md p-1.5 ${format === "pdf" ? "bg-amber-500 text-white" : "bg-muted text-muted-foreground"}`}>
                  <FileTextIcon className="size-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-foreground">
                    PDF Document (.pdf)
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5">
                    Fixed-layout drawings and schedules formatted for A3/A4 printing and client sign-off.
                  </div>
                </div>
              </button>
            </div>
          </div>

          {/* ── Floor Selection ─────────────────────────────────────────── */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold">Select Floors to Include</Label>
              {floors.length > 1 && (
                <button
                  type="button"
                  onClick={toggleAllFloors}
                  className="text-[11px] text-amber-600 hover:text-amber-500 font-medium"
                >
                  {selectedFloorIds.length === floors.length ? "Deselect All" : "Select All Floors"}
                </button>
              )}
            </div>

            {floors.length === 0 ? (
              <div className="rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
                No floors found in this project.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {floors.map((fl) => {
                  const checked = selectedFloorIds.includes(fl.id);
                  return (
                    <label
                      key={fl.id}
                      className={`flex items-center gap-2.5 rounded-md border p-2.5 text-xs cursor-pointer transition-colors ${
                        checked ? "border-amber-400 bg-amber-50/30" : "border-border hover:bg-muted/40"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFloor(fl.id)}
                        className="size-3.5 accent-amber-500 rounded"
                      />
                      <div className="flex-1 min-w-0">
                        <span className="font-medium text-foreground block truncate">{fl.name}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {fl.fixtures?.length ?? 0} fixtures {fl.background ? "· Architectural plan attached" : ""}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* ── Sheet / Slide Inclusion Toggles ─────────────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold">Sheet & Slide Inclusion</Label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="flex items-center gap-2 rounded border p-2 cursor-pointer hover:bg-muted/30">
                <input
                  type="checkbox"
                  checked={includeCover}
                  onChange={(e) => setIncludeCover(e.target.checked)}
                  className="size-3.5 accent-amber-500 rounded"
                />
                <span>Project Cover Sheet</span>
              </label>

              <label className="flex items-center gap-2 rounded border p-2 cursor-pointer hover:bg-muted/30">
                <input
                  type="checkbox"
                  checked={includeDrawings}
                  onChange={(e) => setIncludeDrawings(e.target.checked)}
                  className="size-3.5 accent-amber-500 rounded"
                />
                <span>Lighting Plan Drawings</span>
              </label>

              <label className="flex items-center gap-2 rounded border p-2 cursor-pointer hover:bg-muted/30">
                <input
                  type="checkbox"
                  checked={includeSchedules}
                  onChange={(e) => setIncludeSchedules(e.target.checked)}
                  className="size-3.5 accent-amber-500 rounded"
                />
                <span>Luminaire Schedules of Record</span>
              </label>

              <label className="flex items-center gap-2 rounded border p-2 cursor-pointer hover:bg-muted/30">
                <input
                  type="checkbox"
                  checked={includeCombinedSummary}
                  onChange={(e) => setIncludeCombinedSummary(e.target.checked)}
                  className="size-3.5 accent-amber-500 rounded"
                />
                <span>Combined Project Summary</span>
              </label>
            </div>
          </div>

          {/* ── PDF Page Settings (when PDF selected) ───────────────────── */}
          {format === "pdf" && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/20 p-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pdf-size" className="text-xs">Paper Size</Label>
                <Select value={paperSize} onValueChange={(v) => setPaperSize(v as PaperSize)}>
                  <SelectTrigger id="pdf-size" className="h-8 text-xs">
                    <SelectValue placeholder="Size" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="A3" className="text-xs">A3 (Recommended for Plans)</SelectItem>
                    <SelectItem value="A4" className="text-xs">A4 (Standard Sheet)</SelectItem>
                    <SelectItem value="Letter" className="text-xs">Letter (US)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pdf-orient" className="text-xs">Orientation</Label>
                <Select value={orientation} onValueChange={(v) => setOrientation(v as Orientation)}>
                  <SelectTrigger id="pdf-orient" className="h-8 text-xs">
                    <SelectValue placeholder="Orientation" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="landscape" className="text-xs">Landscape (Wide)</SelectItem>
                    <SelectItem value="portrait" className="text-xs">Portrait (Tall)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* ── Title Block Metadata ────────────────────────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold">Title Block & Presentation Metadata</Label>
            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">Client Name</span>
                <Input
                  value={titleBlock.client}
                  onChange={(e) => setTitleBlock({ ...titleBlock, client: e.target.value })}
                  placeholder="e.g. Acme Corp"
                  className="h-7 text-xs"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">Prepared By</span>
                <Input
                  value={titleBlock.preparedBy}
                  onChange={(e) => setTitleBlock({ ...titleBlock, preparedBy: e.target.value })}
                  placeholder="Lighting Designer"
                  className="h-7 text-xs"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-[10px] text-muted-foreground">Revision</span>
                <Input
                  value={titleBlock.revision}
                  onChange={(e) => setTitleBlock({ ...titleBlock, revision: e.target.value })}
                  placeholder="Rev 1.0"
                  className="h-7 text-xs"
                />
              </div>
            </div>
          </div>

          {/* ── Progress and Feedback Banners ───────────────────────────── */}
          {isExporting && (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50/60 p-3">
              <div className="flex items-center justify-between text-xs font-medium text-amber-900">
                <span className="flex items-center gap-2">
                  <Loader2Icon className="size-4 animate-spin text-amber-600" />
                  {progressStage}
                </span>
                <span>{progressPercent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-200">
                <div
                  className="h-full bg-amber-600 transition-all duration-300 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {exportError && (
            <div className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
              <div className="flex-1 leading-relaxed">
                <strong>Export Error:</strong> {exportError}
              </div>
            </div>
          )}

          {lastExportedBlob && !isExporting && (
            <div className="flex items-center justify-between rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
              <div className="flex items-center gap-2 font-medium">
                <CheckCircle2Icon className="size-4 text-emerald-600 shrink-0" />
                <span>Generated: {lastExportedBlob.filename}</span>
              </div>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={handleDownloadAgain}
                className="border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100"
              >
                Download Again
              </Button>
            </div>
          )}
        </div>

        <DialogFooter className="mt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isExporting}
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={handleStartExport}
            disabled={isExporting || (selectedFloorIds.length === 0 && !includeCombinedSummary && !includeCover)}
            className="gap-1.5"
          >
            {isExporting ? (
              <>
                <Loader2Icon className="size-4 animate-spin" /> Generating...
              </>
            ) : (
              <>
                {format === "pptx" ? (
                  <PresentationIcon className="size-4" />
                ) : (
                  <FileTextIcon className="size-4" />
                )}
                Export {format.toUpperCase()}
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
