"use client";

import * as React from "react";
import { FixtureSymbol } from "@/components/editor/fixture-symbol";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import type { UseEditorResult } from "@/hooks/use-editor";
import type { FixtureInstance } from "@/lib/editor/types";
import {
  FIXTURE_CATALOG,
  type FixtureCatalogEntry,
} from "@/lib/fixtures/catalog";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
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
  CpuIcon,
} from "lucide-react";

/** Small plan-unit preview of a catalog symbol for the palette list. */
function SymbolPreview({ entry }: { entry: FixtureCatalogEntry }) {
  const fixture: FixtureInstance = {
    id: `preview-${entry.id}`,
    typeId: entry.id,
    model: entry.model,
    wattage: entry.wattage,
    finish: entry.finish,
    cct: entry.cct,
    color: entry.color,
    symbol: entry.symbol,
    x: 0,
    y: 0,
  };
  return (
    <svg
      viewBox="-18 -18 36 36"
      className="size-8 shrink-0 rounded-md border bg-white"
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
}

export function FixturePalette({
  editor,
  backgroundOpacity,
  onBackgroundOpacityChange,
}: FixturePaletteProps) {
  const {
    tool,
    activeTypeId,
    setTool,
    setActiveTypeId,
    backgroundMeta,
    backgroundRestorable,
    importError,
    importImage,
    importPdf,
    clearBackground,
  } = editor;

  const imageInputRef = React.useRef<HTMLInputElement | null>(null);
  const pdfInputRef = React.useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const { activeFixtures } = useFixtureLibrary();

  const displayedFixtures = React.useMemo(() => {
    const list = activeFixtures.length > 0 ? activeFixtures : FIXTURE_CATALOG;
    if (!search.trim()) {
      return list;
    }
    const q = search.toLowerCase();
    return list.filter(
      (e) =>
        e.model.toLowerCase().includes(q) ||
        (e.family && e.family.toLowerCase().includes(q)) ||
        e.finish.toLowerCase().includes(q) ||
        e.cct.toLowerCase().includes(q) ||
        e.symbol.toLowerCase().includes(q),
    );
  }, [activeFixtures, search]);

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
      setImporting(true);
      try {
        await importPdf(file);
      } finally {
        setImporting(false);
      }
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-5 overflow-y-auto p-4">
      {/* ── Tools ─────────────────────────────────────────────────────── */}
      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Tools
        </h3>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            variant={tool === "select" ? "default" : "outline"}
            aria-pressed={tool === "select"}
            onClick={() => setTool("select")}
            title="Select / move (V)"
          >
            <MousePointer2Icon /> Select
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tool === "pan" ? "default" : "outline"}
            aria-pressed={tool === "pan"}
            onClick={() => setTool("pan")}
            title="Pan canvas (H, or hold Space)"
          >
            <HandIcon /> Pan
          </Button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          Hold <kbd className="rounded border bg-muted px-1 font-mono text-[10px]">Space</kbd>{" "}
          to pan anywhere · scroll to zoom at cursor.
        </p>
      </section>

      {/* ── Fixture palette ───────────────────────────────────────────── */}
      <section>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Fixtures
          </h3>
          <Link
            href="/fixtures"
            target="_blank"
            className="flex items-center gap-1 text-[11px] font-medium text-amber-600 hover:text-amber-500"
            title="Manage fixture library in a new tab"
          >
            Library <ExternalLinkIcon className="size-3" />
          </Link>
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">
          Click a luminaire, then click the plan canvas to place it.
        </p>

        <div className="relative mt-2">
          <SearchIcon className="absolute left-2.5 top-2 size-3.5 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search library..."
            className="h-7 w-full rounded-md border bg-background pl-8 pr-2 text-xs outline-none focus:border-primary"
          />
        </div>

        {displayedFixtures.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed p-3 text-center text-xs text-muted-foreground">
            No fixtures match &ldquo;{search}&rdquo;.
          </div>
        ) : (
          <ul className="mt-2 max-h-80 space-y-1.5 overflow-y-auto pr-0.5">
            {displayedFixtures.map((entry) => {
              const active = tool === "place" && activeTypeId === entry.id;
              return (
                <li key={entry.id}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setActiveTypeId(entry.id);
                      setTool("place");
                    }}
                    className={[
                      "flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors outline-none",
                      "focus-visible:ring-3 focus-visible:ring-ring/50",
                      active
                        ? "border-primary bg-primary/10 shadow-sm"
                        : "border-border bg-card hover:bg-muted",
                    ].join(" ")}
                  >
                    <SymbolPreview entry={entry} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {entry.model}
                        </span>
                        <span className="shrink-0 text-[10px] font-medium text-muted-foreground">
                          {entry.wattage}W
                        </span>
                      </span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {entry.family ? `${entry.family} · ` : ""}
                        {entry.finish} · {entry.cct}
                      </span>
                      {entry.automationEligible && (
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[9px] font-medium text-amber-600">
                          <CpuIcon className="size-2.5" /> Automation ready
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* ── Drawing import ────────────────────────────────────────────── */}
      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Drawing background
        </h3>

        <div className="mt-2 grid gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => imageInputRef.current?.click()}
            disabled={importing}
          >
            <UploadIcon /> Import image (JPG/PNG)
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => pdfInputRef.current?.click()}
            disabled={importing}
          >
            <FileTextIcon /> {importing ? "Rendering PDF…" : "Import PDF (page 1)"}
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
                The file itself is <strong>not stored</strong> — only its
                metadata and your fixture layout are saved. Re-import{" "}
                <span className="font-medium">{backgroundMeta.name}</span> to see
                the drawing again.
              </p>
            )}
          </div>
        )}

        {importError && (
          <p
            role="alert"
            className="mt-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-[11px] text-destructive"
          >
            {importError}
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
