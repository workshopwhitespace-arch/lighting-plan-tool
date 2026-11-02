"use client";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { UseEditorResult } from "@/hooks/use-editor";
import { zoomPercent } from "@/lib/editor/geometry";
import { formatWattage } from "@/lib/editor/quantities";
import {
  CheckCircle2Icon,
  Loader2Icon,
  MagnetIcon,
  MaximizeIcon,
  MinusIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
} from "lucide-react";

/**
 * Bottom toolbar: live quantities, zoom controls and save state.
 * Quantities come straight from the current document, so they update with
 * every add/move/duplicate/edit/delete (moving never changes them).
 */
export function EditorStatusBar({ editor }: { editor: UseEditorResult }) {
  const {
    quantities,
    containerSize,
    viewport,
    zoomIn,
    zoomOut,
    fitToScreen,
    resetView,
    saveStatus,
    selection,
    snapEnabled,
    toggleSnap,
  } = editor;

  const percent = zoomPercent(viewport, containerSize.width);

  return (
    <footer className="flex h-10 shrink-0 items-center gap-3 border-t bg-card px-3 text-[11px] text-muted-foreground">
      {/* Live quantities */}
      <span className="font-medium tabular-nums text-foreground">
        {quantities.count} {quantities.count === 1 ? "fixture" : "fixtures"}
      </span>
      <Separator orientation="vertical" className="h-4" />
      <span className="tabular-nums">
        Connected load{" "}
        <span className="font-semibold text-foreground">
          {formatWattage(quantities.wattage)}
        </span>
      </span>
      {selection.length > 0 && (
        <>
          <Separator orientation="vertical" className="h-4" />
          <span className="tabular-nums">
            {selection.length} selected
          </span>
        </>
      )}

      {/* Snap toggle control */}
      <Separator orientation="vertical" className="h-4" />
      <Button
        type="button"
        size="xs"
        variant="ghost"
        onClick={toggleSnap}
        data-testid="snap-toggle-btn"
        title={
          snapEnabled
            ? "Magnetic snapping: ON (Click to disable snapping)"
            : "Magnetic snapping: OFF (Click to enable snapping)"
        }
        aria-label={snapEnabled ? "Disable magnetic snapping" : "Enable magnetic snapping"}
        aria-pressed={snapEnabled}
        className={
          snapEnabled
            ? "h-6 px-2 text-[10px] gap-1 font-medium bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 border border-amber-500/30"
            : "h-6 px-2 text-[10px] gap-1 text-muted-foreground hover:text-foreground"
        }
      >
        <MagnetIcon className="size-3" />
        <span>Snap {snapEnabled ? "ON" : "OFF"}</span>
      </Button>

      {/* Save state */}
      <div className="ml-auto flex items-center gap-1.5" aria-live="polite">
        {saveStatus === "saving" ? (
          <>
            <Loader2Icon className="size-3.5 animate-spin" />
            <span>Saving…</span>
          </>
        ) : saveStatus === "unsaved" ? (
          <>
            <SaveIcon className="size-3.5" />
            <span>Unsaved changes…</span>
          </>
        ) : saveStatus === "pending_sync" ? (
          <>
            <CheckCircle2Icon className="size-3.5 text-amber-500" />
            <span>Saved locally (pending cloud sync)</span>
          </>
        ) : (
          <>
            <CheckCircle2Icon className="size-3.5 text-emerald-500" />
            <span>Saved to this browser</span>
          </>
        )}
      </div>

      <Separator orientation="vertical" className="h-4" />

      {/* Zoom controls */}
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={zoomOut}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <MinusIcon />
        </Button>
        <span className="w-10 text-center font-medium tabular-nums text-foreground">
          {percent}%
        </span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={zoomIn}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <PlusIcon />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={fitToScreen}
          title="Fit to screen"
          aria-label="Fit to screen"
        >
          <MaximizeIcon />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={resetView}
          title="Reset view (100%)"
          aria-label="Reset view"
        >
          <RotateCcwIcon />
        </Button>
      </div>
    </footer>
  );
}
