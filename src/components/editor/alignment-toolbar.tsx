"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { fadeSlideDownVariants } from "@/lib/animations";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import type { UseEditorResult } from "@/hooks/use-editor";
import {
  AlignStartHorizontalIcon,
  AlignCenterHorizontalIcon,
  AlignEndHorizontalIcon,
  AlignStartVerticalIcon,
  AlignCenterVerticalIcon,
  AlignEndVerticalIcon,
  AlignHorizontalDistributeCenterIcon,
  AlignVerticalDistributeCenterIcon,
  RotateCcwIcon,
  RotateCwIcon,
  ZoomInIcon,
  ZoomOutIcon,
  XIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface AlignmentToolbarProps {
  editor: UseEditorResult;
  variant?: "floating" | "panel";
  className?: string;
}

export function AlignmentToolbar({
  editor,
  variant = "floating",
  className,
}: AlignmentToolbarProps) {
  const { selection, alignSelection, distributeSelection, clearSelection } = editor;
  const rotateSelection = editor.rotateSelection ?? (() => {});
  const scaleSelection = editor.scaleSelection ?? (() => {});
  const setSelectionScale = editor.setSelectionScale ?? (() => {});
  const count = selection.length;
  const canAlign = count >= 2;
  const canDistribute = count >= 3;

  if (variant === "floating") {
    return (
      <AnimatePresence initial={false}>
        {count >= 2 ? (
          <motion.div
            key="alignment-toolbar-floating"
            variants={fadeSlideDownVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            role="toolbar"
            aria-label="Fixture alignment and distribution"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className={cn(
              "pointer-events-auto flex items-center gap-1 rounded-lg border bg-card/95 px-2 py-1 shadow-md backdrop-blur-sm select-none",
              className,
            )}
            data-testid="alignment-toolbar-floating"
          >
        <Badge
          variant="secondary"
          className="mr-1 h-5 text-[10px] font-medium tabular-nums"
        >
          {count} selected
        </Badge>

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("left")}
            title="Align left (2+ fixtures)"
            aria-label="Align left"
            data-testid="align-left-btn"
          >
            <AlignStartVerticalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("center")}
            title="Align horizontal center (2+ fixtures)"
            aria-label="Align horizontal center"
            data-testid="align-center-btn"
          >
            <AlignCenterVerticalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("right")}
            title="Align right (2+ fixtures)"
            aria-label="Align right"
            data-testid="align-right-btn"
          >
            <AlignEndVerticalIcon className="size-3.5" />
          </Button>
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4" />

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("top")}
            title="Align top (2+ fixtures)"
            aria-label="Align top"
            data-testid="align-top-btn"
          >
            <AlignStartHorizontalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("middle")}
            title="Align vertical middle (2+ fixtures)"
            aria-label="Align vertical middle"
            data-testid="align-middle-btn"
          >
            <AlignCenterHorizontalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("bottom")}
            title="Align bottom (2+ fixtures)"
            aria-label="Align bottom"
            data-testid="align-bottom-btn"
          >
            <AlignEndHorizontalIcon className="size-3.5" />
          </Button>
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4" />

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canDistribute}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => distributeSelection("horizontal")}
            title={
              canDistribute
                ? "Distribute horizontally"
                : "Distribute horizontally (requires 3+ fixtures)"
            }
            aria-label="Distribute horizontally"
            data-testid="distribute-horizontal-btn"
          >
            <AlignHorizontalDistributeCenterIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            disabled={!canDistribute}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => distributeSelection("vertical")}
            title={
              canDistribute
                ? "Distribute vertically"
                : "Distribute vertically (requires 3+ fixtures)"
            }
            aria-label="Distribute vertically"
            data-testid="distribute-vertical-btn"
          >
            <AlignVerticalDistributeCenterIcon className="size-3.5" />
          </Button>
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4" />

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => rotateSelection(-90)}
            title="Rotate 90° counter-clockwise"
            aria-label="Rotate 90° counter-clockwise"
            data-testid="rotate-ccw-btn"
          >
            <RotateCcwIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => rotateSelection(90)}
            title="Rotate 90° clockwise"
            aria-label="Rotate 90° clockwise"
            data-testid="rotate-cw-btn"
          >
            <RotateCwIcon className="size-3.5" />
          </Button>
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4" />

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => scaleSelection(-0.1)}
            title="Scale down 10% (each around center)"
            aria-label="Scale -10%"
            data-testid="scale-dec-btn"
          >
            <ZoomOutIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => scaleSelection(0.1)}
            title="Scale up 10% (each around center)"
            aria-label="Scale +10%"
            data-testid="scale-inc-btn"
          >
            <ZoomInIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => setSelectionScale(1.0)}
            title="Reset scale to 100% (each around center)"
            aria-label="Reset scale 100%"
            data-testid="scale-reset-btn"
            className="h-5 px-1 text-[10px] text-muted-foreground hover:text-foreground font-mono"
          >
            100%
          </Button>
        </div>

        <Separator orientation="vertical" className="mx-0.5 h-4" />

        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={clearSelection}
          title="Deselect all (Esc)"
          aria-label="Deselect all"
          data-testid="deselect-all-btn"
          className="text-muted-foreground hover:text-foreground"
        >
          <XIcon className="size-3" />
        </Button>
          </motion.div>
        ) : null}
      </AnimatePresence>
    );
  }

  // Panel variant: structured card in the properties panel
  return (
    <div
      className={cn("rounded-lg border bg-card p-3 space-y-3", className)}
      data-testid="alignment-toolbar-panel"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-semibold text-foreground">
          Align & Distribute
        </h4>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={clearSelection}
          className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
          title="Deselect all (Esc)"
        >
          Deselect all
        </Button>
      </div>

      {/* Alignment controls */}
      <div>
        <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5">
          Align {canAlign ? "" : "(requires 2+ fixtures)"}
        </p>
        <div className="grid grid-cols-6 gap-1">
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("left")}
            title="Align left"
            aria-label="Align left"
            data-testid="panel-align-left-btn"
            className="w-full"
          >
            <AlignStartVerticalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("center")}
            title="Align horizontal center"
            aria-label="Align horizontal center"
            data-testid="panel-align-center-btn"
            className="w-full"
          >
            <AlignCenterVerticalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("right")}
            title="Align right"
            aria-label="Align right"
            data-testid="panel-align-right-btn"
            className="w-full"
          >
            <AlignEndVerticalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("top")}
            title="Align top"
            aria-label="Align top"
            data-testid="panel-align-top-btn"
            className="w-full"
          >
            <AlignStartHorizontalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("middle")}
            title="Align vertical middle"
            aria-label="Align vertical middle"
            data-testid="panel-align-middle-btn"
            className="w-full"
          >
            <AlignCenterHorizontalIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="outline"
            disabled={!canAlign}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => alignSelection("bottom")}
            title="Align bottom"
            aria-label="Align bottom"
            data-testid="panel-align-bottom-btn"
            className="w-full"
          >
            <AlignEndHorizontalIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      {/* Distribution controls */}
      <div>
        <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5">
          Distribute {canDistribute ? "evenly" : "(requires 3+ fixtures)"}
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canDistribute}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => distributeSelection("horizontal")}
            title={
              canDistribute
                ? "Distribute horizontally between outermost fixtures"
                : "Requires at least 3 fixtures"
            }
            aria-label="Distribute horizontally"
            data-testid="panel-distribute-horizontal-btn"
            className="h-7 text-xs justify-start gap-1.5"
          >
            <AlignHorizontalDistributeCenterIcon className="size-3.5 shrink-0" />
            <span className="truncate">Horizontally</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!canDistribute}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => distributeSelection("vertical")}
            title={
              canDistribute
                ? "Distribute vertically between outermost fixtures"
                : "Requires at least 3 fixtures"
            }
            aria-label="Distribute vertically"
            data-testid="panel-distribute-vertical-btn"
            className="h-7 text-xs justify-start gap-1.5"
          >
            <AlignVerticalDistributeCenterIcon className="size-3.5 shrink-0" />
            <span className="truncate">Vertically</span>
          </Button>
        </div>
      </div>

      {/* Rotation controls */}
      <div>
        <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5">
          Rotate
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => rotateSelection(-90)}
            title="Rotate 90° counter-clockwise"
            aria-label="Rotate 90° counter-clockwise"
            data-testid="panel-rotate-ccw-btn"
            className="h-7 text-xs justify-start gap-1.5"
          >
            <RotateCcwIcon className="size-3.5 shrink-0" />
            <span className="truncate">-90° (CCW)</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => rotateSelection(90)}
            title="Rotate 90° clockwise"
            aria-label="Rotate 90° clockwise"
            data-testid="panel-rotate-cw-btn"
            className="h-7 text-xs justify-start gap-1.5"
          >
            <RotateCwIcon className="size-3.5 shrink-0" />
            <span className="truncate">+90° (CW)</span>
          </Button>
        </div>
      </div>

      {/* Scale controls */}
      <div>
        <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider mb-1.5">
          Scale (each around center)
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => scaleSelection(-0.1)}
            title="Scale down 10%"
            aria-label="Scale down 10%"
            data-testid="panel-scale-dec-btn"
            className="h-7 text-xs justify-center gap-1"
          >
            <ZoomOutIcon className="size-3.5 shrink-0" />
            <span>-10%</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => scaleSelection(0.1)}
            title="Scale up 10%"
            aria-label="Scale up 10%"
            data-testid="panel-scale-inc-btn"
            className="h-7 text-xs justify-center gap-1"
          >
            <ZoomInIcon className="size-3.5 shrink-0" />
            <span>+10%</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => setSelectionScale(1.0)}
            title="Reset to 100%"
            aria-label="Reset to 100%"
            data-testid="panel-scale-reset-btn"
            className="h-7 text-xs justify-center"
          >
            100%
          </Button>
        </div>
      </div>
    </div>
  );
}

