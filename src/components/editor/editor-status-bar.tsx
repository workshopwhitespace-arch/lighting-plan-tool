"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { UseEditorResult } from "@/hooks/use-editor";
import { fadeVariants } from "@/lib/animations";
import { zoomPercent } from "@/lib/editor/geometry";
import { describeCalibration, PLAN_UNITS_PER_MM } from "@/lib/editor/sheet";
import { formatWattage } from "@/lib/editor/quantities";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ClockIcon,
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
    saveMode = "local",
    saveError = null,
    selection,
    snapEnabled,
    toggleSnap,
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
        {Math.round(sheetSize.height / PLAN_UNITS_PER_MM)} landscape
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
      <div
        className="ml-auto flex items-center gap-1.5 shrink-0"
        aria-live="polite"
        data-testid="editor-save-indicator"
        title={
          saveStatus === "saving"
            ? "Saving changes…"
            : saveStatus === "unsaved"
              ? "Unsaved changes"
              : saveStatus === "error"
                ? (saveError ?? "Cloud sync error")
                : saveStatus === "pending_sync"
                  ? "Changes queued for cloud sync"
                  : saveMode === "cloud"
                    ? "Saved to cloud (confirmed by Supabase)"
                    : "In-memory session only — sign in to save to Supabase Cloud"
        }
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={`${saveStatus}-${saveMode}`}
            variants={fadeVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className="flex items-center gap-1.5"
          >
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
            ) : saveStatus === "error" ? (
              <>
                <AlertCircleIcon className="size-3.5 text-destructive" />
                <span className="hidden sm:inline text-destructive font-medium">Sync error</span>
              </>
            ) : saveStatus === "pending_sync" ? (
              <>
                <ClockIcon className="size-3.5 text-amber-500 animate-pulse" />
                <span className="hidden sm:inline text-amber-600 dark:text-amber-400">Sync pending</span>
              </>
            ) : saveMode === "cloud" ? (
              <>
                <CheckCircle2Icon className="size-3.5 text-emerald-500" />
                <span className="hidden sm:inline text-emerald-600 dark:text-emerald-400">Saved to cloud</span>
              </>
            ) : (
              <>
                <CheckCircle2Icon className="size-3.5 text-muted-foreground" />
                <span className="hidden sm:inline">In-memory only</span>
              </>
            )}
          </motion.div>
        </AnimatePresence>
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
