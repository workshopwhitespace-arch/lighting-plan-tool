"use client";

import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { UseEditorResult } from "@/hooks/use-editor";
import { zoomPercent } from "@/lib/editor/geometry";
import { describeCalibration, PLAN_UNITS_PER_MM } from "@/lib/editor/sheet";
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
    sheetOrientation,
    sheetSize,
    planScale,
    calibration,
    backgroundUrl,
  } = editor;

  const percent = zoomPercent(viewport, containerSize.width);

  return (
    <footer className="flex h-10 shrink-0 items-center gap-2 sm:gap-3 border-t bg-card px-2 sm:px-3 text-[11px] text-muted-foreground overflow-x-auto scrollbar-none">
      {/* Live quantities */}
      <span className="font-medium tabular-nums text-foreground shrink-0">
        {quantities.count} <span className="hidden xs:inline">{quantities.count === 1 ? "fixture" : "fixtures"}</span><span className="xs:hidden">fx</span>
      </span>
      <Separator orientation="vertical" className="h-4 shrink-0" />
      <span className="tabular-nums shrink-0">
        <span className="hidden md:inline">Connected load </span>
        <span className="font-semibold text-foreground">
          {formatWattage(quantities.wattage)}
        </span>
      </span>
      {selection.length > 0 && (
        <>
          <Separator orientation="vertical" className="h-4 shrink-0 hidden sm:block" />
          <span className="tabular-nums shrink-0 hidden sm:inline">
            {selection.length} selected
          </span>
        </>
      )}

      {/* Sheet + plan scale readout */}
      <Separator orientation="vertical" className="h-4 shrink-0" />
      <span
        className="tabular-nums shrink-0 hidden sm:inline"
        title="Fixed A3 sheet size and floor-plan scale"
        data-testid="sheet-scale-readout"
      >
        A3 {Math.round(sheetSize.width / PLAN_UNITS_PER_MM)}×
        {Math.round(sheetSize.height / PLAN_UNITS_PER_MM)}
        {sheetOrientation === "portrait" ? " portrait" : " landscape"}
        {backgroundUrl ? ` · Plan ${Math.round(planScale)}%` : ""}
      </span>
      <span
        className="tabular-nums shrink-0 hidden md:inline"
        title={
          calibration
            ? "Real-world drawing scale from your calibration"
            : "Calibrate the plan to enable real-world dimensions"
        }
        data-testid="calibration-readout"
      >
        {describeCalibration(calibration)}
      </span>

      {/* Snap toggle control */}
      <Separator orientation="vertical" className="h-4 shrink-0" />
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
            ? "h-6 px-1.5 sm:px-2 text-[10px] gap-1 font-medium bg-amber-500/10 text-amber-700 hover:bg-amber-500/20 border border-amber-500/30 shrink-0"
            : "h-6 px-1.5 sm:px-2 text-[10px] gap-1 text-muted-foreground hover:text-foreground shrink-0"
        }
      >
        <MagnetIcon className="size-3" />
        <span>Snap {snapEnabled ? "ON" : "OFF"}</span>
      </Button>

      {/* Save state */}
      <div className="ml-auto flex items-center gap-1.5 shrink-0" aria-live="polite">
        {saveStatus === "saving" ? (
          <>
            <Loader2Icon className="size-3.5 animate-spin" />
            <span className="hidden sm:inline">Saving…</span>
          </>
        ) : saveStatus === "unsaved" ? (
          <>
            <SaveIcon className="size-3.5 text-amber-500" />
            <span className="hidden sm:inline">Unsaved…</span>
          </>
        ) : saveStatus === "pending_sync" ? (
          <>
            <CheckCircle2Icon className="size-3.5 text-amber-500" />
            <span className="hidden sm:inline">Saved locally</span>
          </>
        ) : (
          <>
            <CheckCircle2Icon className="size-3.5 text-emerald-500" />
            <span className="hidden sm:inline">Saved</span>
          </>
        )}
      </div>

      <Separator orientation="vertical" className="h-4 shrink-0" />

      {/* Zoom controls */}
      <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={zoomOut}
          title="Zoom out"
          aria-label="Zoom out"
          className="size-7 p-0"
        >
          <MinusIcon className="size-3.5" />
        </Button>
        <span className="w-9 sm:w-10 text-center font-medium tabular-nums text-foreground text-[10px] sm:text-[11px]">
          {percent}%
        </span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={zoomIn}
          title="Zoom in"
          aria-label="Zoom in"
          className="size-7 p-0"
        >
          <PlusIcon className="size-3.5" />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={fitToScreen}
          title="Fit to screen"
          aria-label="Fit to screen"
          className="size-7 p-0"
        >
          <MaximizeIcon className="size-3.5" />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={resetView}
          title="Reset view (100%)"
          aria-label="Reset view"
          className="size-7 p-0 hidden xs:inline-flex"
        >
          <RotateCcwIcon className="size-3.5" />
        </Button>
      </div>
    </footer>
  );
}
