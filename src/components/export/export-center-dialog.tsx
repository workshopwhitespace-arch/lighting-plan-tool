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
import { Badge } from "@/components/ui/badge";
import {
  FinalPageEditorDialog,
} from "./final-page-editor-dialog";
import {
  reconcileFinalPageContentWithProject,
  type FinalPageContent,
} from "@/lib/export/final-page-types";
import type {
  ExportFormat,
  ExportOptions,
  ExportQuality,
  TitleBlockInfo,
} from "@/lib/export/types";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  DownloadIcon,
  FileTextIcon,
  LayersIcon,
  Loader2Icon,
  PresentationIcon,
  PrinterIcon,
  Share2Icon,
  SlidersHorizontalIcon,
} from "lucide-react";

export function togglePlanSelection(
  currentIds: readonly string[],
  allIds: readonly string[],
  floorId: string,
  checked: boolean,
): string[] {
  const validSet = new Set(allIds);
  const nextSet = new Set(currentIds.filter((id) => validSet.has(id)));
  if (checked) {
    nextSet.add(floorId);
  } else {
    nextSet.delete(floorId);
  }
  return allIds.filter((id) => nextSet.has(id));
}

export function formatPlanSelectionCount(selectedCount: number, totalCount: number): string {
  return `${selectedCount} of ${totalCount} ${totalCount === 1 ? "plan" : "plans"} selected`;
}

export interface ExportCenterDialogProps {
  project: Project;
  trigger?: React.ReactNode;
  defaultFloorId?: string;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

// Final Page Draft session-only in-memory helper (authoritative copy lives in project.finalPageContent in Supabase Cloud)
const inMemoryFinalPageDrafts = new Map<string, FinalPageContent>();

export function loadFinalPageDraft(
  projectId: string,
  project?: Project | null,
): FinalPageContent | null {
  if (project?.finalPageContent) {
    return project.finalPageContent;
  }
  return inMemoryFinalPageDrafts.get(projectId) ?? null;
}

export function saveFinalPageDraft(
  projectId: string,
  content: FinalPageContent | null,
): void {
  if (content) {
    inMemoryFinalPageDrafts.set(projectId, content);
  } else {
    inMemoryFinalPageDrafts.delete(projectId);
  }
}

export function ExportCenterDialog({
  project,
  trigger,
  defaultFloorId,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange: onOpenChangeProp,
}: ExportCenterDialogProps) {
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const { fixtures: libraryFixtures } = useFixtureLibrary();
  const { user, isCloudConfigured } = useAuth();

  const libraryMap = React.useMemo(() => {
    const map = new Map<string, (typeof libraryFixtures)[0]>();
    for (const f of libraryFixtures) {
      map.set(f.id, f);
    }
    return map;
  }, [libraryFixtures]);

  const floors = React.useMemo(() => project.floors ?? [], [project.floors]);
  const allFloorIds = React.useMemo(() => floors.map((f) => f.id), [floors]);

  // Default selection: All Plans (users can also toggle individual plans/floors)
  void defaultFloorId;
  const [selectedFloorIds, setSelectedFloorIds] = React.useState<string[]>(() =>
    allFloorIds,
  );

  // Keep selectedFloorIds pruned cleanly if floors are deleted/renamed while open
  const validFloorIdSet = React.useMemo(() => new Set(allFloorIds), [allFloorIds]);
  const currentScopeFloorIds = React.useMemo(
    () => selectedFloorIds.filter((id) => validFloorIdSet.has(id)),
    [selectedFloorIds, validFloorIdSet],
  );
  const currentScopeKey = React.useMemo(
    () => currentScopeFloorIds.join("|"),
    [currentScopeFloorIds],
  );
  const isAllPlansSelected =
    floors.length > 0 && currentScopeFloorIds.length === floors.length;
  const isNoPlansSelected = floors.length > 0 && currentScopeFloorIds.length === 0;

  // Export settings state
  const [format, setFormat] = React.useState<ExportFormat>("pdf");
  const [quality, setQuality] = React.useState<ExportQuality>("small");

  const [titleBlock, setTitleBlock] = React.useState<TitleBlockInfo>({
    projectName: project.name,
    client: project.client || "",
    preparedBy: "Lighting Design Studio",
    date: new Date().toISOString().slice(0, 10),
    revision: "Rev 1.0",
    notes: project.notes || "",
  });

  // Final Page Custom Content State with draft persistence
  const [prevProjectId, setPrevProjectId] = React.useState(project.id);
  const [finalPageContent, setFinalPageContent] =
    React.useState<FinalPageContent | null>(() =>
      loadFinalPageDraft(project.id, project),
    );
  const [baseFinalPageContent, setBaseFinalPageContent] =
    React.useState<FinalPageContent | null>(() =>
      loadFinalPageDraft(project.id, project),
    );
  const [finalPageEditorOpen, setFinalPageEditorOpen] = React.useState(false);
  const [isOpeningEditor, setIsOpeningEditor] = React.useState(false);
  const finalPageContentRef = React.useRef(finalPageContent);
  React.useEffect(() => {
    finalPageContentRef.current = finalPageContent;
  }, [finalPageContent]);

  // Progress and status
  const [isExporting, setIsExporting] = React.useState(false);
  const [progressStage, setProgressStage] = React.useState("");
  const [progressPercent, setProgressPercent] = React.useState(0);
  const [exportError, setExportError] = React.useState<string | null>(null);
  const [lastExportedBlob, setLastExportedBlob] = React.useState<{ blob: Blob; filename: string } | null>(null);

  const resetForOpen = () => {
    setFormat("pdf");
    setQuality("small");
    setExportError(null);
    setSelectedFloorIds(floors.map((f) => f.id));
    setTitleBlock((prev) => ({
      ...prev,
      projectName: project.name,
      client: project.client || "",
      notes: project.notes || "",
    }));
  };

  // Sync draft when switching projects or when project updates from cloud
  if (project.id !== prevProjectId) {
    setPrevProjectId(project.id);
    const loadedDraft = loadFinalPageDraft(project.id, project);
    setFinalPageContent(loadedDraft);
    setBaseFinalPageContent(loadedDraft);
    setLastExportedBlob(null);
    resetForOpen();
  }

  const [prevOpen, setPrevOpen] = React.useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      const loadedDraft = loadFinalPageDraft(project.id, project);
      if (loadedDraft) {
        setBaseFinalPageContent(loadedDraft);
      }
      resetForOpen();
    }
  }

  // Automatically keep finalPageContent synchronized with the selected plans and placed fixtures
  React.useEffect(() => {
    if (!open || currentScopeFloorIds.length === 0) return;
    let isCancelled = false;
    reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      baseFinalPageContent ?? finalPageContentRef.current,
      {
        quality,
        includeFinish: false,
        includeCct: false,
        selectedFloorIds: currentScopeFloorIds,
      },
    ).then((reconciled) => {
      if (!isCancelled) {
        setFinalPageContent(reconciled);
      }
    });

    return () => {
      isCancelled = true;
    };
  }, [open, project, libraryMap, currentScopeKey, currentScopeFloorIds, quality, baseFinalPageContent]);

  const handleToggleFloorSelection = (floorId: string, checked: boolean) => {
    setExportError(null);
    setSelectedFloorIds((prev) => togglePlanSelection(prev, allFloorIds, floorId, checked));
  };

  const handleSelectAllFloors = () => {
    setExportError(null);
    setSelectedFloorIds(allFloorIds);
  };

  const handleDeselectAllFloors = () => {
    setSelectedFloorIds([]);
  };

  const openFinalPageEditor = async () => {
    if (isNoPlansSelected) return;
    setIsOpeningEditor(true);
    try {
      const scopeIds = currentScopeFloorIds;
      const reconciled = await reconcileFinalPageContentWithProject(
        project,
        libraryMap,
        baseFinalPageContent ?? finalPageContent,
        {
          quality,
          includeFinish: false,
          includeCct: false,
          selectedFloorIds: scopeIds,
        },
      );
      setFinalPageContent(reconciled);
      setFinalPageEditorOpen(true);
    } finally {
      setIsOpeningEditor(false);
    }
  };

  const handleApplyFinalPageChanges = (nextContent: FinalPageContent, andExportNow?: boolean) => {
    setFinalPageContent(nextContent);
    setBaseFinalPageContent(nextContent);
    saveFinalPageDraft(project.id, nextContent);
    updateProject(project.id, (p) => ({
      ...p,
      finalPageContent: nextContent,
    }));
    setFinalPageEditorOpen(false);
    if (andExportNow) {
      // Direct PDF export with edited content
      handleStartExport(nextContent);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!isControlled) {
      setInternalOpen(nextOpen);
    }
    onOpenChangeProp?.(nextOpen);
  };

  const handleStartExport = async (explicitFinalPageContent?: FinalPageContent) => {
    if (isExporting) return;
    if (floors.length > 0 && currentScopeFloorIds.length === 0) {
      setExportError("Select at least one plan to export.");
      return;
    }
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
          quality,
        },
      }));
    }

    const scopeIds = currentScopeFloorIds;

    // Always reconcile against latest project fixtures & selected plans right before export
    const reconciledFinalContent = await reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      explicitFinalPageContent ?? baseFinalPageContent ?? finalPageContent ?? undefined,
      {
        quality,
        includeFinish: false,
        includeCct: false,
        selectedFloorIds: scopeIds,
      },
    );
    setFinalPageContent(reconciledFinalContent);

    const options: ExportOptions = {
      format,
      selectedFloorIds: scopeIds,
      includeCover: true,
      includeDrawings: true,
      includeSchedules: true,
      includeFinish: false,
      includeCct: false,
      includeCombinedSummary: false,
      paperSize: "A3",
      orientation: "landscape",
      quality,
      finalPageContent: reconciledFinalContent,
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
      {trigger ? (
        <DialogTrigger asChild>{trigger}</DialogTrigger>
      ) : !isControlled ? (
        <DialogTrigger asChild>
          <Button size="sm" className="gap-1.5 text-xs font-medium">
            <Share2Icon className="size-3.5" /> Export Plan & Schedule
          </Button>
        </DialogTrigger>
      ) : null}
      <DialogContent className="w-[96vw] max-w-[96vw] sm:w-[94vw] sm:max-w-[94vw] lg:w-full lg:max-w-[1080px] max-h-[90vh] overflow-y-auto overflow-x-hidden p-5 sm:p-6 rounded-2xl gap-0">
        {/* ── Dialog Header ────────────────────────────────────────────── */}
        <DialogHeader className="flex flex-row items-start gap-3 pb-4 border-b border-border/60">
          <div className="size-9 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0 mt-0.5">
            <PrinterIcon className="size-5" />
          </div>
          <div className="flex flex-col min-w-0 pr-6">
            <DialogTitle className="text-base font-semibold text-foreground tracking-tight">
              Export Lighting Plans & Schedules
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground leading-normal mt-0.5">
              Generate publication-ready PDF documents or editable PowerPoint (.pptx) presentations with architectural underlays, vector fixture overlays, and luminaire schedules.
            </DialogDescription>
          </div>
        </DialogHeader>

        {/* ── Dialog Body ──────────────────────────────────────────────── */}
        <div className="flex flex-col gap-4.5 py-4">
          {/* ── 0. Schedule & Drawing Scope (All Plans or Individual Plans) ── */}
          {floors.length > 0 && (
            <div
              data-testid="schedule-drawing-scope"
              className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-card p-3.5 shadow-2xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <LayersIcon className="size-3.5 text-amber-500" />
                  Schedule & Drawing Scope
                </Label>
                <div className="flex items-center gap-2">
                  {isAllPlansSelected && (
                    <Badge
                      variant="outline"
                      className="text-[10px] px-1.5 py-0 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold"
                    >
                      All Plans
                    </Badge>
                  )}
                  <span
                    data-testid="selected-plan-count"
                    className="text-[11px] text-muted-foreground font-mono"
                  >
                    {formatPlanSelectionCount(currentScopeFloorIds.length, floors.length)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-border/50">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleSelectAllFloors}
                    aria-pressed={isAllPlansSelected}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${isAllPlansSelected
                      ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300 font-semibold"
                      : "border-border/80 bg-background text-muted-foreground hover:text-foreground"
                      }`}
                  >
                    All Plans
                  </button>
                  <span className="text-[11px] text-muted-foreground">
                    or select individual plans below
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleSelectAllFloors}
                    disabled={isAllPlansSelected}
                    className="h-6.5 px-2 text-[11px]"
                  >
                    Select All
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDeselectAllFloors}
                    disabled={isNoPlansSelected}
                    className="h-6.5 px-2 text-[11px]"
                  >
                    Deselect All
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-0.5">
                {floors.map((floor, idx) => {
                  const isChecked = currentScopeFloorIds.includes(floor.id);
                  const placedCount = floor.fixtures?.length ?? 0;
                  return (
                    <label
                      key={floor.id}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs cursor-pointer select-none transition-colors ${isChecked
                        ? "border-amber-500/40 bg-amber-500/[0.04] text-foreground"
                        : "border-border/70 bg-background/60 text-muted-foreground hover:border-border"
                        }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => handleToggleFloorSelection(floor.id, e.target.checked)}
                          aria-label={floor.name || `Plan ${idx + 1}`}
                          className="size-3.5 rounded border-slate-300 accent-amber-500 cursor-pointer shrink-0"
                        />
                        <span className="truncate font-medium">
                          {floor.name || `Floor ${idx + 1}`}
                        </span>
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground shrink-0">
                        {placedCount} placed
                      </span>
                    </label>
                  );
                })}
              </div>

              {isNoPlansSelected && (
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  Select at least one plan to export drawings and schedules.
                </p>
              )}
            </div>
          )}

          {/* ── 1. Output Format Selection ─────────────────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold text-foreground">Output Format</Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
              <button
                type="button"
                onClick={() => setFormat("pdf")}
                className={`group relative flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all cursor-pointer ${format === "pdf"
                  ? "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 text-foreground"
                  : "border-border/80 bg-card hover:bg-muted/30 hover:border-border text-foreground"
                  }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`size-7 rounded-lg flex items-center justify-center transition-colors ${format === "pdf"
                          ? "bg-amber-500 text-white shadow-xs"
                          : "bg-muted text-muted-foreground group-hover:text-foreground"
                          }`}
                      >
                        <FileTextIcon className="size-4" />
                      </div>
                      <span className="text-xs font-semibold text-foreground">
                        PDF Document (.pdf)
                      </span>
                    </div>
                    <div
                      className={`size-4 rounded-full border flex items-center justify-center transition-colors ${format === "pdf"
                        ? "border-amber-500 bg-amber-500"
                        : "border-muted-foreground/30 bg-background"
                        }`}
                    >
                      {format === "pdf" && <div className="size-1.5 rounded-full bg-white" />}
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed mt-2.5">
                    Fixed-layout drawings and schedules formatted for A3/A4 printing and client sign-off.
                  </p>
                </div>
                <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between text-[10px] text-muted-foreground/80 font-mono">
                  <span>A3 / A4 Vector Layout</span>
                  <span className="font-semibold text-amber-600 dark:text-amber-400">Print Ready</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setFormat("pptx")}
                className={`group relative flex flex-col justify-between rounded-xl border p-3.5 text-left transition-all cursor-pointer ${format === "pptx"
                  ? "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 text-foreground"
                  : "border-border/80 bg-card hover:bg-muted/30 hover:border-border text-foreground"
                  }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`size-7 rounded-lg flex items-center justify-center transition-colors ${format === "pptx"
                          ? "bg-amber-500 text-white shadow-xs"
                          : "bg-muted text-muted-foreground group-hover:text-foreground"
                          }`}
                      >
                        <PresentationIcon className="size-4" />
                      </div>
                      <span className="text-xs font-semibold text-foreground">
                        PowerPoint (.pptx)
                      </span>
                    </div>
                    <div
                      className={`size-4 rounded-full border flex items-center justify-center transition-colors ${format === "pptx"
                        ? "border-amber-500 bg-amber-500"
                        : "border-muted-foreground/30 bg-background"
                        }`}
                    >
                      {format === "pptx" && <div className="size-1.5 rounded-full bg-white" />}
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground leading-relaxed mt-2.5">
                    Editable vector shapes, native text, movable fixtures, and formatted data tables.
                  </p>
                </div>
                <div className="mt-3 pt-2.5 border-t border-border/50 flex items-center justify-between text-[10px] text-muted-foreground/80 font-mono">
                  <span>Editable Native Shapes</span>
                  <span>16:9 Slide Deck</span>
                </div>
              </button>
            </div>
          </div>

          {/* ── 2. PDF Quality & Compression Tier (PDF only) ───────────── */}
          {format === "pdf" && (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-foreground">PDF Quality & File Size</Label>
                <span className="text-[10px] text-muted-foreground">Flate stream & image compression</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-stretch">
                <button
                  type="button"
                  onClick={() => setQuality("small")}
                  className={`flex flex-col justify-between rounded-xl border p-3 text-left transition-all cursor-pointer ${quality === "small"
                    ? "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 text-foreground"
                    : "border-border/80 bg-card hover:bg-muted/30 hover:border-border text-foreground"
                    }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-foreground">Small File</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                        Fast
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug mt-1.5">
                      Max compression for email & chat. Native vectors preserved.
                    </p>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-border/50 text-[10px] text-muted-foreground/80 font-mono">
                    1400px • JPEG 72%
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setQuality("balanced")}
                  className={`flex flex-col justify-between rounded-xl border p-3 text-left transition-all cursor-pointer ${quality === "balanced"
                    ? "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 text-foreground"
                    : "border-border/80 bg-card hover:bg-muted/30 hover:border-border text-foreground"
                    }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-foreground">Balanced</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 font-medium">
                        Recommended
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug mt-1.5">
                      Optimal balance of razor-sharp A3 clarity and small size.
                    </p>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-border/50 text-[10px] text-muted-foreground/80 font-mono">
                    2000px • JPEG 84%
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setQuality("high")}
                  className={`flex flex-col justify-between rounded-xl border p-3 text-left transition-all cursor-pointer ${quality === "high"
                    ? "border-amber-500 bg-amber-500/[0.04] ring-1 ring-amber-500/30 text-foreground"
                    : "border-border/80 bg-card hover:bg-muted/30 hover:border-border text-foreground"
                    }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-foreground">High Quality</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-mono">
                        300 DPI+
                      </span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug mt-1.5">
                      Full resolution for plotters and fine print production.
                    </p>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-border/50 text-[10px] text-muted-foreground/80 font-mono">
                    2800px • JPEG 92%
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* ── 3. Final Page Customization (Luminaire Schedule & Specifications) ── */}
          {format === "pdf" && (
            <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="size-8 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0">
                    <SlidersHorizontalIcon className="size-4" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-semibold text-foreground flex items-center gap-2">
                      Final Page: Luminaire Schedule & Specs
                      {finalPageContent && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-amber-600 border-amber-500/30">
                          Customized
                        </Badge>
                      )}
                    </span>
                    <span className="text-[11px] text-muted-foreground leading-normal mt-0.5">
                      Edit text, add multiple fixture options under one entry (e.g. YOHAN / COLT), and customize product photos.
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {finalPageContent && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setFinalPageContent(null);
                        setBaseFinalPageContent(null);
                        saveFinalPageDraft(project.id, null);
                        updateProject(project.id, (p) => {
                          const next = { ...p };
                          delete next.finalPageContent;
                          return next;
                        });
                      }}
                      className="h-7.5 px-2 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      Reset
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={openFinalPageEditor}
                    disabled={isOpeningEditor || isExporting || isNoPlansSelected}
                    className="h-7.5 px-3 text-xs font-medium gap-1.5 border-amber-500/40 hover:border-amber-500 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
                  >
                    {isOpeningEditor ? (
                      <Loader2Icon className="size-3.5 animate-spin text-amber-600" />
                    ) : (
                      <SlidersHorizontalIcon className="size-3.5 text-amber-600" />
                    )}
                    {isOpeningEditor ? "Syncing..." : finalPageContent ? "Edit Final Page" : "Customize Final Page"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* ── 4. Title Block & Presentation Metadata ──────────────────── */}
          <div className="flex flex-col gap-2">
            <Label className="text-xs font-semibold text-foreground">Title Block & Presentation Metadata</Label>
            <div className="grid grid-cols-1 gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-muted-foreground">Prepared By</span>
                <Input
                  value={titleBlock.preparedBy}
                  onChange={(e) => setTitleBlock({ ...titleBlock, preparedBy: e.target.value })}
                  placeholder="Lighting Designer"
                  className="h-8 text-xs px-2.5 rounded-lg bg-background border-border/80 focus-visible:ring-1 focus-visible:ring-amber-500"
                />
              </div>
            </div>
          </div>

          {/* ── 5. Progress, Feedback & Success Banners ─────────────────── */}
          {isExporting && (
            <div className="flex flex-col gap-2 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-3 text-xs">
              <div className="flex items-center justify-between font-medium text-amber-900 dark:text-amber-200">
                <span className="flex items-center gap-2">
                  <Loader2Icon className="size-4 animate-spin text-amber-600" />
                  {progressStage}
                </span>
                <span className="font-mono">{progressPercent}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-500/20">
                <div
                  className="h-full bg-amber-600 transition-all duration-300 ease-out"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {exportError && (
            <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
              <AlertCircleIcon className="mt-0.5 size-4 shrink-0" />
              <div className="flex-1 leading-relaxed">
                <strong>Export Error:</strong> {exportError}
              </div>
            </div>
          )}

          {lastExportedBlob && !isExporting && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] p-3 text-xs text-foreground">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="size-6 rounded-md bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <CheckCircle2Icon className="size-4" />
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Export Complete</span>
                  <span className="text-xs text-foreground truncate font-mono" title={lastExportedBlob.filename}>
                    {lastExportedBlob.filename}
                  </span>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleDownloadAgain}
                className="border-emerald-500/30 bg-background text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 shrink-0 h-7.5 px-3 text-xs font-medium gap-1.5"
              >
                <DownloadIcon className="size-3.5" /> Download Again
              </Button>
            </div>
          )}
        </div>

        {/* ── Dialog Footer ────────────────────────────────────────────── */}
        <DialogFooter className="pt-4 border-t border-border/60 flex flex-row items-center justify-between sm:justify-between gap-2.5">
          <div>
            {format === "pdf" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openFinalPageEditor}
                disabled={isOpeningEditor || isExporting || isNoPlansSelected}
                className="h-8.5 px-3 text-xs font-medium gap-1.5 border-amber-500/40 hover:border-amber-500 text-amber-700 dark:text-amber-300 hover:bg-amber-500/10"
              >
                {isOpeningEditor ? (
                  <Loader2Icon className="size-3.5 animate-spin text-amber-600" />
                ) : (
                  <SlidersHorizontalIcon className="size-3.5 text-amber-600" />
                )}
                {isOpeningEditor ? "Syncing..." : finalPageContent ? "Edit Final Page" : "Customize Final Page"}
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              disabled={isExporting}
              className="h-8.5 px-3.5 text-xs font-medium"
            >
              Close
            </Button>
            <Button
              type="button"
              onClick={() => handleStartExport()}
              disabled={isExporting || isNoPlansSelected}
              className="h-8.5 px-4 text-xs font-medium gap-1.5 bg-amber-500 hover:bg-amber-600 text-white shadow-xs"
            >
              {isExporting ? (
                <>
                  <Loader2Icon className="size-3.5 animate-spin" /> Generating...
                </>
              ) : (
                <>
                  {format === "pptx" ? (
                    <PresentationIcon className="size-3.5" />
                  ) : (
                    <FileTextIcon className="size-3.5" />
                  )}
                  Export {format.toUpperCase()}
                </>
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>

      {/* ── Final Page Visual Editor Modal ───────────────────────────── */}
      {finalPageEditorOpen && finalPageContent && (
        <FinalPageEditorDialog
          open={finalPageEditorOpen}
          onOpenChange={setFinalPageEditorOpen}
          project={project}
          libraryMap={libraryMap}
          initialContent={finalPageContent}
          selectedFloorIds={currentScopeFloorIds}
          onApplyChanges={handleApplyFinalPageChanges}
        />
      )}
    </Dialog>
  );
}
