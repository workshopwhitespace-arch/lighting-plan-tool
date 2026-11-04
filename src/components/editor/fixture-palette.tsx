"use client";

import * as React from "react";
import { FixtureSymbol } from "@/components/editor/fixture-symbol";
import { FixtureImage } from "@/components/fixtures/fixture-image";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import type { UseEditorResult } from "@/hooks/use-editor";
import type { FixtureInstance } from "@/lib/editor/types";
import {
  resolveCatalogWattage,
  type FixtureCatalogEntry,
} from "@/lib/fixtures/catalog";
import { formatWattages, FIXTURE_SERIES } from "@/lib/fixtures/library";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import {
  handleFixtureImageError,
  resolveFixtureImageUrl,
  useFixtureImages,
} from "@/hooks/use-fixture-images";
import { inspectPdf } from "@/lib/editor/pdf-import";
import { PdfPageSelectDialog } from "@/components/editor/pdf-page-dialog";
import Link from "next/link";
import {
  FileImageIcon,
  FileTextIcon,
  MousePointer2Icon,
  HandIcon,
  Grid2X2Icon,
  UploadIcon,
  XIcon,
  SearchIcon,
  ExternalLinkIcon,
  PanelLeftCloseIcon,
} from "lucide-react";

/** Small plan-unit preview of a catalog symbol for the palette list. */
function SymbolPreview({
  entry,
  wattage,
}: {
  entry: FixtureCatalogEntry;
  wattage: number;
}) {
  const fixture: FixtureInstance = {
    id: `preview-${entry.id}`,
    typeId: entry.id,
    model: entry.model,
    wattage,
    finish: "White",
    cct: "3000K",
    color: "#475569",
    symbol: entry.symbol,
    x: 0,
    y: 0,
  };
  return (
    <svg
      viewBox="-18 -18 36 36"
      className="size-6.5 shrink-0 rounded-md border bg-white p-0.5"
      aria-hidden="true"
    >
      <FixtureSymbol fixture={fixture} selected={false} />
    </svg>
  );
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) {
    return "—";
  }
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface FixturePaletteProps {
  editor: UseEditorResult;
  backgroundOpacity: number;
  onBackgroundOpacityChange: (value: number) => void;
  onCloseSidebar?: () => void;
}

export function FixturePalette({
  editor,
  backgroundOpacity,
  onBackgroundOpacityChange,
  onCloseSidebar,
}: FixturePaletteProps) {
  const {
    tool,
    activeTypeId,
    setTool,
    setActiveTypeId,
    setActiveWattage,
    backgroundMeta,
    backgroundRestorable,
    importError,
    importImage,
    clearBackground,
  } = editor;

  const imageInputRef = React.useRef<HTMLInputElement | null>(null);
  const pdfInputRef = React.useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [pendingPdf, setPendingPdf] = React.useState<{
    file: File;
    numPages: number;
    arrayBuffer: ArrayBuffer;
  } | null>(null);
  const [pdfInspectError, setPdfInspectError] = React.useState<string | null>(null);
  const [search, setSearch] = React.useState("");
  const [seriesFilter, setSeriesFilter] = React.useState<string>("all");
  const { activeFixtures } = useFixtureLibrary();
  const { images } = useFixtureImages();

  // Per-model wattage selection. The first variant is the default until the
  // user explicitly chooses another one.
  const [selectedWattages, setSelectedWattages] = React.useState<
    Record<string, number>
  >({});

  const wattageFor = React.useCallback(
    (entry: FixtureCatalogEntry) =>
      selectedWattages[entry.id] ?? resolveCatalogWattage(entry, null),
    [selectedWattages],
  );

  const displayedFixtures = React.useMemo(() => {
    let list = activeFixtures;
    if (seriesFilter !== "all") {
      list = list.filter((e) => e.series === seriesFilter);
    }
    if (!search.trim()) {
      return list;
    }
    const q = search.toLowerCase();
    return list.filter(
      (e) =>
        e.model.toLowerCase().includes(q) ||
        e.series.toLowerCase().includes(q) ||
        (e.family && e.family.toLowerCase().includes(q)) ||
        e.symbol.toLowerCase().includes(q) ||
        formatWattages(e.wattages).toLowerCase().includes(q),
    );
  }, [activeFixtures, seriesFilter, search]);

  const chooseEntry = (entry: FixtureCatalogEntry) => {
    const wattage = wattageFor(entry);
    setActiveTypeId(entry.id);
    setActiveWattage(wattage);
    setTool("place");
  };

  const changeWattage = (entry: FixtureCatalogEntry, value: string) => {
    const wattage = Number(value);
    if (!Number.isFinite(wattage)) {
      return;
    }
    setSelectedWattages((current) => ({ ...current, [entry.id]: wattage }));
    if (activeTypeId === entry.id) {
      setActiveWattage(wattage);
    }
  };

  const handleImageFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      await importImage(file);
    }
  };

  const handlePdfFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) {
      setPdfInspectError(null);
      setImporting(true);
      try {
        const { numPages, arrayBuffer } = await inspectPdf(file);
        setPendingPdf({ file, numPages, arrayBuffer });
      } catch (err) {
        setPdfInspectError(
          err instanceof Error ? err.message : "Failed to read the PDF file.",
        );
      } finally {
        setImporting(false);
      }
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5 overflow-y-auto p-3">
      {/* ── Tools ─────────────────────────────────────────────────────── */}
      <section>
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Tools
          </h3>
          {onCloseSidebar && (
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={onCloseSidebar}
              title="Hide sidebar"
              aria-label="Hide sidebar"
              className="size-6 text-muted-foreground hover:text-foreground"
            >
              <PanelLeftCloseIcon className="size-3.5" />
            </Button>
          )}
        </div>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={tool === "select" ? "default" : "outline"}
            aria-pressed={tool === "select"}
            onClick={() => setTool("select")}
            title="Select / move (V)"
            className="h-8 text-xs"
          >
            <MousePointer2Icon className="size-3.5" /> Select
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tool === "pan" ? "default" : "outline"}
            aria-pressed={tool === "pan"}
            onClick={() => setTool("pan")}
            title="Pan canvas (H, or hold Space)"
            className="h-8 text-xs"
          >
            <HandIcon className="size-3.5" /> Pan
          </Button>
        </div>
        <p className="mt-1 text-[10.5px] leading-snug text-muted-foreground">
          Hold <kbd className="rounded border bg-muted px-1 font-mono text-[9.5px]">Space</kbd>{" "}
          to pan · scroll to zoom.
        </p>
      </section>

      {/* ── Fixture palette ───────────────────────────────────────────── */}
      <section className="flex flex-col min-h-0">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            Fixtures
          </h3>
          <Link
            href="/fixtures"
            target="_blank"
            className="flex items-center gap-1 text-[10.5px] font-medium text-amber-600 hover:text-amber-500"
            title="Manage fixture library in a new tab"
          >
            Library <ExternalLinkIcon className="size-3" />
          </Link>
        </div>
        <p className="mt-0.5 text-[9.5px] leading-tight text-muted-foreground">
          Select fixture, choose wattage, click canvas to place.
        </p>

        <div className="mt-1 space-y-1">
          <Select value={seriesFilter} onValueChange={setSeriesFilter}>
            <SelectTrigger
              className="h-6 text-[10.5px] font-medium"
              aria-label="Filter by series"
            >
              <SelectValue placeholder="All Series" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs font-medium">
                All Series
              </SelectItem>
              {FIXTURE_SERIES.map((series) => (
                <SelectItem key={series} value={series} className="text-xs">
                  {series}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative">
            <SearchIcon className="absolute left-2 top-1.5 size-3 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search model, series, wattage..."
              className="h-6 w-full rounded-md border bg-background pl-6.5 pr-2 text-[10.5px] outline-none focus:border-primary"
            />
          </div>
        </div>

        {displayedFixtures.length === 0 ? (
          <div className="mt-1.5 rounded-lg border border-dashed p-2 text-center text-[10.5px] text-muted-foreground">
            No fixtures match &ldquo;{search}&rdquo;.
          </div>
        ) : (
          <ul className="mt-1 max-h-40 md:max-h-44 min-h-16 space-y-0.5 overflow-y-auto pr-0.5">
            {displayedFixtures.map((entry) => {
              const active = tool === "place" && activeTypeId === entry.id;
              const wattage = wattageFor(entry);
              const imageSrc = resolveFixtureImageUrl(entry, images);
              return (
                <li
                  key={entry.id}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData(
                      "application/json",
                      JSON.stringify({ type: "fixture-drag", entryId: entry.id, wattage }),
                    );
                    event.dataTransfer.setData("text/plain", entry.id);
                    event.dataTransfer.effectAllowed = "copy";
                    setActiveTypeId(entry.id);
                    setActiveWattage(wattage);
                  }}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <div
                    className={[
                      "flex flex-col rounded-md border transition-colors",
                      active
                        ? "border-primary bg-primary/10 shadow-xs"
                        : "border-border bg-card hover:bg-muted/70",
                    ].join(" ")}
                  >
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => chooseEntry(entry)}
                      className="flex min-w-0 w-full items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {imageSrc ? (
                        <FixtureImage
                          src={imageSrc}
                          alt={entry.model}
                          className="size-6.5 shrink-0 rounded border bg-white p-0.5 object-contain"
                          onError={() =>
                            handleFixtureImageError(
                              entry.id,
                              entry.imageUrl,
                              entry.model,
                            )
                          }
                        />
                      ) : (
                        <SymbolPreview entry={entry} wattage={wattage} />
                      )}
                      <span className="min-w-0 flex-1 truncate text-[10.5px] font-semibold text-foreground">
                        {entry.model}
                      </span>
                    </button>

                    {/* Active wattage selector for multi-wattage fixtures */}
                    {active && entry.wattages.length > 1 && (
                      <div
                        className="flex flex-wrap items-center gap-0.5 border-t border-primary/20 px-1 py-0.5"
                        onClick={(e) => e.stopPropagation()}
                        onMouseDown={(e) => e.stopPropagation()}
                      >
                        <span className="text-[9.5px] font-medium text-muted-foreground mr-0.5">
                          W:
                        </span>
                        {entry.wattages.map((val) => {
                          const isSelected = wattage === val;
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                changeWattage(entry, String(val));
                              }}
                              className={[
                                "h-4.5 px-1 rounded text-[9.5px] font-medium transition-colors cursor-pointer",
                                isSelected
                                  ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                                  : "bg-background border border-border text-foreground hover:bg-muted",
                              ].join(" ")}
                            >
                              {val}W
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ── Drawing import ────────────────────────────────────────────── */}
      <section>
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          Drawing background
        </h3>

        <div className="mt-1.5 grid gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => imageInputRef.current?.click()}
            disabled={importing}
            className="h-8 text-xs"
          >
            <UploadIcon className="size-3.5" /> Import image (JPG/PNG)
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => pdfInputRef.current?.click()}
            disabled={importing}
            className="h-8 text-xs"
          >
            <FileTextIcon className="size-3.5" /> {importing ? "Processing PDF…" : "Import PDF"}
          </Button>
        </div>
        <input
          ref={imageInputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/*"
          className="hidden"
          onChange={handleImageFile}
          data-testid="import-image-input"
        />
        <input
          ref={pdfInputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={handlePdfFile}
          data-testid="import-pdf-input"
        />

        <PdfPageSelectDialog
          open={pendingPdf !== null}
          onOpenChange={(open) => {
            if (!open) {
              setPendingPdf(null);
            }
          }}
          file={pendingPdf?.file ?? null}
          numPages={pendingPdf?.numPages ?? 0}
          arrayBuffer={pendingPdf?.arrayBuffer ?? null}
          onConfirm={async (selectedPages, onProgress) => {
            if (pendingPdf) {
              await editor.importMultiplePdfPages(
                pendingPdf.file,
                selectedPages,
                onProgress,
              );
            }
          }}
        />

        {backgroundMeta && (
          <div className="mt-3 rounded-lg border bg-card p-3">
            <div className="flex items-start gap-2">
              {backgroundMeta.kind === "pdf" ? (
                <FileTextIcon className="mt-0.5 size-3.5 text-muted-foreground" />
              ) : (
                <FileImageIcon className="mt-0.5 size-3.5 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">
                  {backgroundMeta.name}
                </p>
                <p className="text-[10px] text-muted-foreground">
                  {backgroundMeta.width}×{backgroundMeta.height} px ·{" "}
                  {formatBytes(backgroundMeta.sizeBytes)}
                  {backgroundMeta.pageCount
                    ? ` · page ${backgroundMeta.page ?? 1}/${backgroundMeta.pageCount}`
                    : ""}
                </p>
              </div>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={clearBackground}
                title="Remove drawing"
              >
                <XIcon />
              </Button>
            </div>

            <div className="mt-3 flex items-center justify-between">
              <Label
                htmlFor="background-opacity"
                className="text-[11px] text-muted-foreground"
              >
                Opacity
              </Label>
              <span className="text-[11px] font-medium tabular-nums">
                {backgroundOpacity}%
              </span>
            </div>
            <Slider
              id="background-opacity"
              min={10}
              max={100}
              step={5}
              value={[backgroundOpacity]}
              onValueChange={(values) =>
                onBackgroundOpacityChange(values[0] ?? 100)
              }
              aria-label="Background opacity"
              className="mt-1.5"
            />

            {backgroundRestorable && (
              <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 p-2 text-[10.5px] leading-snug text-amber-800">
                <Grid2X2Icon className="mr-1 inline size-3 align-[-2px]" />
                The drawing file could not be restored from local storage.
                Re-import <span className="font-medium">{backgroundMeta.name}</span>{" "}
                to see it again. Your fixture layout is safe.
              </p>
            )}
          </div>
        )}

        {(importError || pdfInspectError) && (
          <p
            role="alert"
            className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive"
          >
            {importError || pdfInspectError}
          </p>
        )}
      </section>

      {/* ── Shortcuts ─────────────────────────────────────────────────── */}
      <section className="mt-auto">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Shortcuts
        </h3>
        <dl className="mt-2 space-y-1 text-[11px] text-muted-foreground">
          <div className="flex justify-between gap-2">
            <dt>Select tool / Pan tool</dt>
            <dd className="font-mono">V / H</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Duplicate / Delete</dt>
            <dd className="font-mono">Ctrl+D / Del</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Undo / Redo</dt>
            <dd className="font-mono">Ctrl+Z / Ctrl+Shift+Z</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Select all</dt>
            <dd className="font-mono">Ctrl+A</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Nudge / bigger step</dt>
            <dd className="font-mono">Arrows / Shift+Arrows</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
