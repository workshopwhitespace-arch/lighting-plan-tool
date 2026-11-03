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
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import { updateProject } from "@/hooks/use-projects";
import { useAuth } from "@/lib/supabase/auth-context";
import { uploadExportToCloud } from "@/lib/supabase/storage";
import type { Project } from "@/lib/projects";
import type {
  ExportFormat,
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
  defaultOpen?: boolean;
}

export function ExportCenterDialog({
  project,
  trigger,
  defaultOpen = false,
}: ExportCenterDialogProps) {
  const [open, setOpen] = React.useState(defaultOpen);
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
  const [format, setFormat] = React.useState<ExportFormat>("pdf");
  const [includeFinish, setIncludeFinish] = React.useState<boolean>(
    project.exportSettings?.includeFinish ?? true,
  );
  const [includeCct, setIncludeCct] = React.useState<boolean>(
    project.exportSettings?.includeCct ?? true,
  );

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
      setFormat("pdf");
      setIncludeFinish(project.exportSettings?.includeFinish ?? true);
      setIncludeCct(project.exportSettings?.includeCct ?? true);
      setExportError(null);
      setTitleBlock((prev) => ({
        ...prev,
        projectName: project.name,
      }));
    }
  };

  const handleStartExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setExportError(null);
    setLastExportedBlob(null);
    setProgressPercent(0);
    setProgressStage("Preparing export data...");

    if (project.id) {
      updateProject(project.id, (p) => ({
        ...p,
        exportSettings: {
          ...p.exportSettings,
          includeFinish,
          includeCct,
        },
      }));
    }

    const options: ExportOptions = {
      format,
      selectedFloorIds: floors.map((f) => f.id),
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish,
      includeCct,
      includeCombinedSummary: false,
      paperSize: "A3",
      orientation: "landscape",
      titleBlock: {
        ...titleBlock,
        projectName: project.name,
      },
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
        const { exportToPowerPoint } = await import("@/lib/export/pptx-export");
        result = await exportToPowerPoint(project, libraryMap, options);
      } else {
        const { exportToPdf } = await import("@/lib/export/pdf-export");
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
            Generate publication-ready PDF documents or editable PowerPoint (.pptx) presentations with architectural underlays, vector fixture overlays, and luminaire schedules.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5 py-2">
          {/* ── Format selection ────────────────────────────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold">Output Format</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            </div>
          </div>

          {/* ── Schedule Column Options ─────────────────────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold">Schedule Column Options</Label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="flex items-center gap-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/30 transition-colors">
                <input
                  type="checkbox"
                  checked={includeFinish}
                  onChange={(e) => setIncludeFinish(e.target.checked)}
                  className="size-3.5 accent-amber-500 rounded"
                />
                <span className="font-medium text-foreground">Include Body Finish</span>
              </label>

              <label className="flex items-center gap-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/30 transition-colors">
                <input
                  type="checkbox"
                  checked={includeCct}
                  onChange={(e) => setIncludeCct(e.target.checked)}
                  className="size-3.5 accent-amber-500 rounded"
                />
                <span className="font-medium text-foreground">Include CCT</span>
              </label>
            </div>
          </div>

          {/* ── Title Block Metadata ────────────────────────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold">Title Block & Presentation Metadata</Label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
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
            disabled={isExporting}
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
