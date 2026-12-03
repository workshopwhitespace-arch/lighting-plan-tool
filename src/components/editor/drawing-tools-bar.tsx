"use client";

import * as React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { fadeVariants, SPRING_SNAPPY } from "@/lib/animations";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { UseEditorResult } from "@/hooks/use-editor";
import { HistoryPanel } from "@/components/editor/history-panel";
import { PaletteSwatchGrid } from "@/components/editor/palette-swatch-grid";
import { DEFAULT_PALETTE_COLOR } from "@/lib/editor/palette";
import {
  getRectangleRadii,
  getPolygonRadii,
} from "@/lib/editor/corner-radius";
import {
  BlendIcon,
  CircleIcon,
  ClipboardPasteIcon,
  CopyIcon,
  CropIcon,
  HistoryIcon,
  LayersIcon,
  Link2Icon,
  Link2OffIcon,
  LockIcon,
  MinusIcon,
  MoonIcon,
  MoveRightIcon,
  PenToolIcon,
  PlusIcon,
  Radius,
  Redo2Icon,
  RotateCcwIcon,
  RotateCwIcon,
  SquareIcon,
  SunIcon,
  Trash2Icon,
  TypeIcon,
  Undo2Icon,
  UnlockIcon,
} from "lucide-react";

export interface DrawingToolsBarProps {
  editor: UseEditorResult;
  activeAreaColor?: string;
  onActiveAreaColorChange?: (color: string) => void;
  activeAreaOpacity?: number;
  onActiveAreaOpacityChange?: (opacity: number) => void;
  backgroundOpacity?: number;
  onBackgroundOpacityChange?: (opacity: number) => void;
}

export function DrawingToolsBar({
  editor,
  activeAreaColor = DEFAULT_PALETTE_COLOR.hex,
  onActiveAreaColorChange = () => { },
  activeAreaOpacity = 0.18,
  onActiveAreaOpacityChange = () => { },
  backgroundOpacity = 100,
  onBackgroundOpacityChange,
}: DrawingToolsBarProps) {
  const {
    planLocked,
    togglePlanLock,
    planRotation = 0,
    rotatePlan,
    resetPlanRotation,
    tool,
    setTool,
    drawingDisplayMode,
    setDrawingDisplayMode,
    crop,
    resetCrop,
    selectedAreaId,
    deleteArea,
    updateArea,
    doc,
    selectedFixtures,
    backgroundUrl,
    copySelected,
    pasteCopied,
    canCopy,
    canPaste,
    activeLineThickness = 3,
    setActiveLineThickness = () => { },
    activeRectangleRadius = 0,
    setActiveRectangleRadius = () => { },
    activeRectangleRadii = { tl: 0, tr: 0, br: 0, bl: 0 },
    setActiveRectangleRadii = () => { },
    activeRectangleRadiusLinked = true,
    setActiveRectangleRadiusLinked = () => { },
    activePolygonRadius = 0,
    setActivePolygonRadius = () => { },
    activePolygonRadiusLinked = true,
    setActivePolygonRadiusLinked = () => { },
    activeFontSize = 16,
    setActiveFontSize = () => { },
  } = editor;

  const toolbarInstanceId = React.useId();
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [opacityOpen, setOpacityOpen] = React.useState(false);
  const [radiusOpen, setRadiusOpen] = React.useState(false);
  const [thicknessOpen, setThicknessOpen] = React.useState(false);

  const selectedArea = React.useMemo(() => {
    if (!selectedAreaId) return null;
    return (doc.areas ?? []).find((a) => a.id === selectedAreaId) ?? null;
  }, [doc.areas, selectedAreaId]);

  // Contextual visibility flags
  const isRectActiveOrSelected =
    (tool === "area-rect" && (!selectedArea || selectedArea.type === "rectangle")) ||
    selectedArea?.type === "rectangle";

  const isPolyActiveOrSelected =
    (tool === "area-polygon" && (!selectedArea || selectedArea.type === "polygon")) ||
    selectedArea?.type === "polygon";

  const isLineActiveOrSelected =
    (tool === "line" && (!selectedArea || selectedArea.type === "line")) ||
    selectedArea?.type === "line";

  const isArrowActiveOrSelected =
    (tool === "arrow" && (!selectedArea || selectedArea.type === "arrow")) ||
    selectedArea?.type === "arrow";

  const isLineOrArrowActiveOrSelected = isLineActiveOrSelected || isArrowActiveOrSelected;

  const isTextActiveOrSelected =
    (tool === "text" && (!selectedArea || selectedArea.type === "text")) ||
    selectedArea?.type === "text";

  // Handle associate with selected fixtures
  const handleToggleFixtureLink = () => {
    if (!selectedArea) return;
    if (selectedArea.fixtureIds && selectedArea.fixtureIds.length > 0) {
      updateArea(selectedArea.id, { fixtureIds: [] });
    } else if (selectedFixtures.length > 0) {
      const fIds = selectedFixtures.map((f) => f.id);
      updateArea(selectedArea.id, {
        fixtureIds: fIds,
        color: selectedFixtures[0].color,
      });
    }
  };

  // Rectangle corner radius states
  const rectRadii = React.useMemo(() => {
    if (selectedArea && selectedArea.type === "rectangle") {
      return getRectangleRadii(selectedArea);
    }
    return activeRectangleRadii;
  }, [selectedArea, activeRectangleRadii]);

  const isRectRadiusLinked = selectedArea
    ? selectedArea.radiusLinked !== false
    : activeRectangleRadiusLinked;

  const currentRectLinkedRadius = selectedArea
    ? (selectedArea.borderRadius ?? rectRadii.tl ?? 0)
    : activeRectangleRadius;

  // Polygon corner radius states
  const polyRadii = React.useMemo(() => {
    if (selectedArea && selectedArea.type === "polygon") {
      return getPolygonRadii(selectedArea);
    }
    return [activePolygonRadius];
  }, [selectedArea, activePolygonRadius]);

  const isPolyRadiusLinked = selectedArea
    ? selectedArea.polygonRadiusLinked !== false
    : activePolygonRadiusLinked;

  const currentPolyLinkedRadius = selectedArea
    ? (selectedArea.polygonRadius ?? polyRadii[0] ?? 0)
    : activePolygonRadius;

  // Line & Arrow thickness
  const currentThickness =
    selectedArea && (selectedArea.type === "line" || selectedArea.type === "arrow")
      ? selectedArea.strokeWidth || activeLineThickness
      : activeLineThickness;

  return (
    <TooltipProvider delayDuration={200}>
      <div
        data-testid="drawing-tools-bar"
        className="flex items-center gap-0.5 sm:gap-1 text-xs select-none"
      >
        {/* ── 0. History: Undo, Redo & Photoshop History Panel ─────────────── */}
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={editor.undo}
                disabled={!editor.undoAvailable}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
                data-testid="undo-btn"
                className="size-7 p-0"
              >
                <Undo2Icon className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Undo (Ctrl+Z)
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={editor.redo}
                disabled={!editor.redoAvailable}
                title="Redo (Ctrl+Shift+Z or Ctrl+Y)"
                aria-label="Redo"
                data-testid="redo-btn"
                className="size-7 p-0"
              >
                <Redo2Icon className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Redo (Ctrl+Shift+Z or Ctrl+Y)
            </TooltipContent>
          </Tooltip>

          <Popover>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    title="History Panel"
                    aria-label="History Panel"
                    data-testid="history-panel-btn"
                    className="size-7 p-0 relative"
                  >
                    <HistoryIcon className="size-3.5" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                History Panel
              </TooltipContent>
            </Tooltip>
            <PopoverContent align="start" sideOffset={8} className="w-64 p-0 shadow-lg">
              <HistoryPanel editor={editor} />
            </PopoverContent>
          </Popover>
        </div>

        <Separator orientation="vertical" className="h-4 mx-0.5" />

        {/* ── 1. Drawing Display: Color / B&W ──────────────────────────────── */}
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={drawingDisplayMode === "color" ? "secondary" : "ghost"}
                onClick={() => setDrawingDisplayMode("color")}
                title="Display original drawing colors"
                aria-label="Original color mode"
                data-testid="drawing-mode-color"
                className="size-7 p-0"
              >
                <SunIcon className="size-3.5 text-amber-500" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Original color mode (Color)
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={drawingDisplayMode === "bw" ? "secondary" : "ghost"}
                onClick={() => setDrawingDisplayMode("bw", 100)}
                title="Black and white mode (B&W)"
                aria-label="Black and white mode (B&W)"
                data-testid="drawing-mode-bw"
                className="size-7 p-0"
              >
                <MoonIcon className="size-3.5 text-slate-700 dark:text-slate-300" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Black and white mode (B&W)
            </TooltipContent>
          </Tooltip>
        </div>

        <Separator orientation="vertical" className="h-4 mx-0.5" />

        {/* ── 2. Crop & Plan Lock Tools ────────────────────────────────────────── */}
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={planLocked ? "secondary" : "ghost"}
                onClick={togglePlanLock}
                disabled={!backgroundUrl}
                title={
                  planLocked
                    ? "Floor plan is locked (click to unlock for moving/resizing/cropping)"
                    : "Floor plan is unlocked (click to lock position and prevent accidental changes)"
                }
                aria-label={planLocked ? "Unlock floor plan" : "Lock floor plan"}
                data-testid="plan-lock-btn"
                className={`size-7 p-0 ${planLocked
                    ? "text-amber-600 dark:text-amber-400 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30"
                    : "text-muted-foreground hover:text-foreground"
                  }`}
              >
                {planLocked ? (
                  <LockIcon className="size-3.5" />
                ) : (
                  <UnlockIcon className="size-3.5" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {planLocked ? "Unlock Floor Plan" : "Lock Floor Plan"}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={tool === "crop" ? "secondary" : "ghost"}
                onClick={() => setTool(tool === "crop" ? "select" : "crop")}
                disabled={!backgroundUrl || planLocked}
                title={
                  planLocked
                    ? "Unlock floor plan to crop"
                    : crop
                      ? "Crop mode (crop currently active; click to adjust)"
                      : "Crop drawing (draw or resize rectangle to crop)"
                }
                aria-label="Drawing crop tool"
                data-testid="tool-crop"
                className={`size-7 p-0 relative ${crop
                    ? "border border-amber-500/40 text-amber-700 dark:text-amber-400"
                    : ""
                  }`}
              >
                <CropIcon className="size-3.5" />
                {crop && (
                  <span className="absolute top-1 right-1 size-1.5 rounded-full bg-amber-500" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              {planLocked
                ? "Unlock floor plan to crop"
                : crop
                  ? "Adjust crop"
                  : "Crop drawing"}
            </TooltipContent>
          </Tooltip>

          {crop && tool !== "crop" && !planLocked && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  onClick={resetCrop}
                  title="Reset crop to full original drawing"
                  aria-label="Reset crop"
                  data-testid="reset-crop-btn"
                  className="size-7 p-0 text-muted-foreground hover:text-foreground"
                >
                  <RotateCcwIcon className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                Reset crop to full original drawing
              </TooltipContent>
            </Tooltip>
          )}

          <div
            className="flex items-center gap-0.5 pl-1 ml-0.5 border-l border-border/50"
            role="group"
            aria-label="Plan rotation controls"
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={!rotatePlan}
                  onClick={() => rotatePlan?.(-90)}
                  title="Rotate Left 90°"
                  aria-label="Rotate Left 90°"
                  data-testid="plan-rotate-left-btn"
                  className="size-7 p-0 text-muted-foreground hover:text-foreground"
                >
                  <RotateCcwIcon className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                Rotate Left 90°
              </TooltipContent>
            </Tooltip>

            <span
              data-testid="plan-rotation-display"
              className="min-w-[30px] text-center font-mono text-[10px] font-medium tabular-nums text-muted-foreground select-none"
              title={`Current plan rotation: ${planRotation}°`}
            >
              {planRotation}°
            </span>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  disabled={!rotatePlan}
                  onClick={() => rotatePlan?.(90)}
                  title="Rotate Right 90°"
                  aria-label="Rotate Right 90°"
                  data-testid="plan-rotate-right-btn"
                  className="size-7 p-0 text-muted-foreground hover:text-foreground"
                >
                  <RotateCwIcon className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                Rotate Right 90°
              </TooltipContent>
            </Tooltip>

            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={!resetPlanRotation || planRotation === 0}
                  onClick={() => resetPlanRotation?.()}
                  title="Reset Rotation"
                  aria-label="Reset Rotation"
                  data-testid="plan-rotate-reset-btn"
                  className="h-7 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
                >
                  Reset Rotation
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                Reset Rotation (0°)
              </TooltipContent>
            </Tooltip>
          </div>
        </div>

        {/* ── 3. Drawing Tools: Rectangle / Polygon / Circle / Line ─────────── */}
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={tool === "area-rect" ? "secondary" : "ghost"}
                onClick={() => setTool(tool === "area-rect" ? "select" : "area-rect")}
                title="Rectangle Area Tool (drag on plan to mark area)"
                aria-label="Rectangle area tool"
                data-testid="tool-area-rect"
                className="relative size-7 p-0"
              >
                {tool === "area-rect" && (
                  <motion.span
                    layoutId={`drawing-tool-active-${toolbarInstanceId}`}
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-foreground/15"
                  />
                )}
                <SquareIcon className="size-3.5 text-blue-600" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Rectangle Area Tool
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={tool === "area-polygon" ? "secondary" : "ghost"}
                onClick={() => setTool(tool === "area-polygon" ? "select" : "area-polygon")}
                title="Polygon Area Tool (click to add points, double click to finish)"
                aria-label="Custom polygon area tool"
                data-testid="tool-area-polygon"
                className="relative size-7 p-0"
              >
                {tool === "area-polygon" && (
                  <motion.span
                    layoutId={`drawing-tool-active-${toolbarInstanceId}`}
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-foreground/15"
                  />
                )}
                <LayersIcon className="size-3.5 text-emerald-600" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Polygon Area Tool
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={tool === "area-circle" ? "secondary" : "ghost"}
                onClick={() => setTool(tool === "area-circle" ? "select" : "area-circle")}
                title="Circle Area Tool (drag on plan to draw circle)"
                aria-label="Circle area tool"
                data-testid="tool-area-circle"
                className="relative size-7 p-0"
              >
                {tool === "area-circle" && (
                  <motion.span
                    layoutId={`drawing-tool-active-${toolbarInstanceId}`}
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-foreground/15"
                  />
                )}
                <CircleIcon className="size-3.5 text-sky-600" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Circle Area Tool
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={tool === "line" ? "secondary" : "ghost"}
                onClick={() => setTool(tool === "line" ? "select" : "line")}
                title="Line Tool (click and drag to draw straight line)"
                aria-label="Line tool"
                data-testid="tool-line"
                className="relative size-7 p-0"
              >
                {tool === "line" && (
                  <motion.span
                    layoutId={`drawing-tool-active-${toolbarInstanceId}`}
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-foreground/15"
                  />
                )}
                <MinusIcon className="size-3.5 text-indigo-600" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Line Tool
            </TooltipContent>
          </Tooltip>

          {/* Arrow Tool */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={tool === "arrow" ? "secondary" : "ghost"}
                onClick={() => setTool(tool === "arrow" ? "select" : "arrow")}
                title="Arrow Tool (click and drag to draw an arrow)"
                aria-label="Arrow tool"
                data-testid="tool-arrow"
                className="relative size-7 p-0"
              >
                {tool === "arrow" && (
                  <motion.span
                    layoutId={`drawing-tool-active-${toolbarInstanceId}`}
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-foreground/15"
                  />
                )}
                <MoveRightIcon className="size-3.5 text-orange-600" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Arrow Tool
            </TooltipContent>
          </Tooltip>

          {/* Text Tool */}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant={tool === "text" ? "secondary" : "ghost"}
                onClick={() => setTool(tool === "text" ? "select" : "text")}
                title="Text Tool (click on plan to place text)"
                aria-label="Text tool"
                data-testid="tool-text"
                className="relative size-7 p-0"
              >
                {tool === "text" && (
                  <motion.span
                    layoutId={`drawing-tool-active-${toolbarInstanceId}`}
                    transition={SPRING_SNAPPY}
                    className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-foreground/15"
                  />
                )}
                <TypeIcon className="size-3.5 text-violet-600" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Text Tool
            </TooltipContent>
          </Tooltip>
        </div>

        {/* ── 4. Contextual Corner Radius (Rectangle or Polygon active/selected) ── */}
        {(isRectActiveOrSelected || isPolyActiveOrSelected) && (
          <>
            <Separator orientation="vertical" className="h-4 mx-0.5" />
            <Popover open={radiusOpen} onOpenChange={setRadiusOpen}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      title={
                        isRectActiveOrSelected
                          ? "Rectangle Corner Radius"
                          : "Polygon Corner Radius"
                      }
                      aria-label={
                        isRectActiveOrSelected
                          ? "Rectangle corner radius"
                          : "Polygon corner radius"
                      }
                      data-testid={
                        isRectActiveOrSelected
                          ? "area-radius-btn"
                          : "polygon-radius-btn"
                      }
                      className="size-7 p-0 text-amber-600 dark:text-amber-400 hover:bg-amber-500/10"
                    >
                      <Radius className="size-3.5" />
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  Corner Radius
                </TooltipContent>
              </Tooltip>

              <PopoverContent
                side="bottom"
                sideOffset={8}
                align="center"
                className="w-72 p-3 text-xs shadow-lg bg-card/95 backdrop-blur-md z-50 max-h-80 overflow-y-auto"
              >
                {/* ── Rectangle Radius Popover ── */}
                {isRectActiveOrSelected && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between font-medium">
                      <span>Corner Radius</span>
                      <div className="flex items-center gap-1 rounded border bg-muted/40 p-0.5">
                        <Button
                          type="button"
                          size="xs"
                          variant={isRectRadiusLinked ? "secondary" : "ghost"}
                          onClick={() => {
                            const r = rectRadii.tl;
                            if (selectedArea && selectedArea.type === "rectangle") {
                              updateArea(selectedArea.id, {
                                radiusLinked: true,
                                borderRadius: r,
                                cornerRadii: { tl: r, tr: r, br: r, bl: r },
                              });
                            }
                            setActiveRectangleRadius(r);
                            setActiveRectangleRadii({ tl: r, tr: r, br: r, bl: r });
                            setActiveRectangleRadiusLinked(true);
                          }}
                          className="h-5 px-1.5 text-[10px]"
                        >
                          Linked
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant={!isRectRadiusLinked ? "secondary" : "ghost"}
                          onClick={() => {
                            if (selectedArea && selectedArea.type === "rectangle") {
                              updateArea(selectedArea.id, {
                                radiusLinked: false,
                                cornerRadii: { ...rectRadii },
                              });
                            }
                            setActiveRectangleRadiusLinked(false);
                            setActiveRectangleRadii({ ...rectRadii });
                          }}
                          className="h-5 px-1.5 text-[10px]"
                        >
                          Independent
                        </Button>
                      </div>
                    </div>

                    {isRectRadiusLinked ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-muted-foreground text-[11px]">
                          <span>All 4 Corners</span>
                          <span className="font-mono">{currentRectLinkedRadius} px</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Slider
                            value={[currentRectLinkedRadius]}
                            min={0}
                            max={100}
                            step={1}
                            onValueChange={([val]) => {
                              if (selectedArea && selectedArea.type === "rectangle") {
                                updateArea(selectedArea.id, {
                                  borderRadius: val,
                                  radiusLinked: true,
                                  cornerRadii: { tl: val, tr: val, br: val, bl: val },
                                });
                              }
                              setActiveRectangleRadius(val);
                              setActiveRectangleRadii({ tl: val, tr: val, br: val, bl: val });
                              setActiveRectangleRadiusLinked(true);
                            }}
                            className="flex-1"
                          />
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            value={currentRectLinkedRadius}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
                              if (selectedArea && selectedArea.type === "rectangle") {
                                updateArea(selectedArea.id, {
                                  borderRadius: val,
                                  radiusLinked: true,
                                  cornerRadii: { tl: val, tr: val, br: val, bl: val },
                                });
                              }
                              setActiveRectangleRadius(val);
                              setActiveRectangleRadii({ tl: val, tr: val, br: val, bl: val });
                              setActiveRectangleRadiusLinked(true);
                            }}
                            className="h-7 w-14 text-center font-mono text-xs"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { key: "tl", label: "Top Left" },
                            { key: "tr", label: "Top Right" },
                            { key: "bl", label: "Bottom Left" },
                            { key: "br", label: "Bottom Right" },
                          ] as const
                        ).map(({ key, label }) => (
                          <div key={key} className="space-y-1">
                            <span className="text-[10px] text-muted-foreground">{label}</span>
                            <div className="flex items-center gap-1">
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                value={rectRadii[key]}
                                onChange={(e) => {
                                  const val = Math.max(0, Math.min(100, parseInt(e.target.value, 10) || 0));
                                  const nextRadii = { ...rectRadii, [key]: val };
                                  if (selectedArea && selectedArea.type === "rectangle") {
                                    updateArea(selectedArea.id, {
                                      cornerRadii: nextRadii,
                                      radiusLinked: false,
                                    });
                                  }
                                  setActiveRectangleRadii(nextRadii);
                                  setActiveRectangleRadiusLinked(false);
                                }}
                                className="h-6 w-full text-center font-mono text-xs"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ── Polygon Radius Popover ── */}
                {isPolyActiveOrSelected && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between font-medium">
                      <span>Polygon Corner Radius</span>
                      <div className="flex items-center gap-1 rounded border bg-muted/40 p-0.5">
                        <Button
                          type="button"
                          size="xs"
                          variant={isPolyRadiusLinked ? "secondary" : "ghost"}
                          onClick={() => {
                            const r = polyRadii[0] ?? currentPolyLinkedRadius ?? 0;
                            const count = selectedArea?.points?.length ?? 0;
                            if (selectedArea && selectedArea.type === "polygon") {
                              updateArea(selectedArea.id, {
                                polygonRadiusLinked: true,
                                polygonRadius: r,
                                pointRadii: Array(count).fill(r),
                              });
                            }
                            setActivePolygonRadius(r);
                            setActivePolygonRadiusLinked(true);
                          }}
                          className="h-5 px-1.5 text-[10px]"
                        >
                          Linked
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant={!isPolyRadiusLinked ? "secondary" : "ghost"}
                          onClick={() => {
                            if (selectedArea && selectedArea.type === "polygon") {
                              updateArea(selectedArea.id, {
                                polygonRadiusLinked: false,
                                pointRadii: [...polyRadii],
                              });
                            }
                            setActivePolygonRadiusLinked(false);
                          }}
                          className="h-5 px-1.5 text-[10px]"
                        >
                          Individual
                        </Button>
                      </div>
                    </div>

                    {isPolyRadiusLinked ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-muted-foreground text-[11px]">
                          <span>All Vertices</span>
                          <span className="font-mono">{currentPolyLinkedRadius} px</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Slider
                            value={[currentPolyLinkedRadius]}
                            min={0}
                            max={50}
                            step={1}
                            onValueChange={([val]) => {
                              const count = selectedArea?.points?.length ?? 0;
                              if (selectedArea && selectedArea.type === "polygon") {
                                updateArea(selectedArea.id, {
                                  polygonRadius: val,
                                  polygonRadiusLinked: true,
                                  pointRadii: Array(count).fill(val),
                                });
                              }
                              setActivePolygonRadius(val);
                              setActivePolygonRadiusLinked(true);
                            }}
                            className="flex-1"
                          />
                          <Input
                            type="number"
                            min={0}
                            max={50}
                            value={currentPolyLinkedRadius}
                            onChange={(e) => {
                              const val = Math.max(0, Math.min(50, parseInt(e.target.value, 10) || 0));
                              const count = selectedArea?.points?.length ?? 0;
                              if (selectedArea && selectedArea.type === "polygon") {
                                updateArea(selectedArea.id, {
                                  polygonRadius: val,
                                  polygonRadiusLinked: true,
                                  pointRadii: Array(count).fill(val),
                                });
                              }
                              setActivePolygonRadius(val);
                              setActivePolygonRadiusLinked(true);
                            }}
                            className="h-7 w-14 text-center font-mono text-xs"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <span className="text-[10px] text-muted-foreground">Adjust each vertex</span>
                        <div className="grid grid-cols-2 gap-2 max-h-44 overflow-y-auto pr-1">
                          {(selectedArea?.points ?? [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]).map((_, idx) => (
                            <div key={idx} className="space-y-1">
                              <span className="text-[10px] text-muted-foreground">Vertex {idx + 1}</span>
                              <Input
                                type="number"
                                min={0}
                                max={50}
                                value={polyRadii[idx] ?? 0}
                                onChange={(e) => {
                                  const val = Math.max(0, Math.min(50, parseInt(e.target.value, 10) || 0));
                                  const next = [...polyRadii];
                                  next[idx] = val;
                                  if (selectedArea && selectedArea.type === "polygon") {
                                    updateArea(selectedArea.id, {
                                      pointRadii: next,
                                      polygonRadiusLinked: false,
                                    });
                                  }
                                }}
                                className="h-6 w-full text-center font-mono text-xs"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </PopoverContent>
            </Popover>
          </>
        )}

        {/* ── 5. Contextual Line/Arrow Thickness ─────────── */}
        {isLineOrArrowActiveOrSelected && (
          <>
            <Separator orientation="vertical" className="h-4 mx-0.5" />
            <Popover open={thicknessOpen} onOpenChange={setThicknessOpen}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <PopoverTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      title="Adjust line thickness"
                      aria-label="Line thickness"
                      data-testid="line-thickness-btn"
                      className="size-7 p-0"
                    >
                      <PenToolIcon className="size-3.5 text-indigo-600" />
                    </Button>
                  </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  Line Thickness ({currentThickness}px)
                </TooltipContent>
              </Tooltip>
              <PopoverContent side="bottom" sideOffset={8} align="center" className="w-56 p-3 text-xs shadow-lg bg-card/95 backdrop-blur-md z-50">
                <div className="space-y-3">
                  <div className="flex items-center justify-between font-medium">
                    <span>Line Thickness</span>
                    <span className="font-mono text-muted-foreground">{currentThickness} px</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Slider
                      value={[currentThickness]}
                      min={1}
                      max={24}
                      step={1}
                      onValueChange={([val]) => {
                        setActiveLineThickness(val);
                        if (selectedArea && (selectedArea.type === "line" || selectedArea.type === "arrow")) {
                          updateArea(selectedArea.id, { strokeWidth: val });
                        }
                      }}
                      className="flex-1"
                    />
                    <Input
                      type="number"
                      min={1}
                      max={24}
                      value={currentThickness}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(24, parseInt(e.target.value, 10) || 1));
                        setActiveLineThickness(val);
                        if (selectedArea && (selectedArea.type === "line" || selectedArea.type === "arrow")) {
                          updateArea(selectedArea.id, { strokeWidth: val });
                        }
                      }}
                      className="h-7 w-14 text-center font-mono text-xs"
                    />
                  </div>
                  <div className="flex items-center justify-center h-6 rounded bg-muted/30">
                    <div
                      className="rounded-full bg-indigo-600"
                      style={{
                        width: "80%",
                        height: `${Math.min(16, currentThickness)}px`,
                      }}
                    />
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </>
        )}

        {/* ── 5b. Contextual Arrow Opacity (Arrow active/selected) ─────────── */}
        {isArrowActiveOrSelected && (() => {
          const currentArrowOpacity =
            selectedArea?.type === "arrow"
              ? typeof selectedArea.opacity === "number"
                ? selectedArea.opacity
                : 0.6
              : editor.activeArrowOpacity ?? 0.6;
          const pct = Math.round(currentArrowOpacity * 100);

          return (
            <>
              <Separator orientation="vertical" className="h-4 mx-0.5" />
              <div className="flex items-center gap-1" data-testid="arrow-opacity-control">
                <Popover>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          data-testid="arrow-opacity-btn"
                          className="h-7 px-2 flex items-center gap-1.5 text-xs font-medium"
                        >
                          <span
                            className="size-3 rounded-full bg-black border border-black/30"
                            style={{ opacity: currentArrowOpacity }}
                          />
                          <span data-testid="arrow-opacity-display">{`${pct}%`}</span>
                        </Button>
                      </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" sideOffset={6}>
                      Arrow Opacity ({pct}%)
                    </TooltipContent>
                  </Tooltip>
                  <PopoverContent side="bottom" sideOffset={8} align="center" className="w-56 p-3 text-xs shadow-lg bg-card/95 backdrop-blur-md z-50">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between font-medium">
                        <span>Arrow Opacity</span>
                        <span className="font-mono text-muted-foreground">{pct}%</span>
                      </div>
                      <Slider
                        data-testid="arrow-opacity-slider"
                        value={[pct]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={([val]) => {
                          const norm = val / 100;
                          editor.setActiveArrowOpacity?.(norm);
                          if (selectedArea && selectedArea.type === "arrow") {
                            updateArea(selectedArea.id, { opacity: norm });
                          }
                        }}
                      />
                      <p className="text-[10px] text-muted-foreground">
                        Base color is fixed at 100% black (#000000). Adjust opacity from 0% to 100%.
                      </p>
                    </div>
                  </PopoverContent>
                </Popover>
              </div>
            </>
          );
        })()}

        {/* ── Contextual Font Size (Text tool active or Text element selected) ── */}
        {isTextActiveOrSelected && (() => {
          const currentFontSize =
            selectedArea && selectedArea.type === "text" && selectedArea.fontSize
              ? selectedArea.fontSize
              : activeFontSize;
          const handleFontSizeChange = (val: number) => {
            const clamped = Math.max(8, Math.min(96, val));
            setActiveFontSize(clamped);
            if (selectedArea && selectedArea.type === "text") {
              updateArea(selectedArea.id, { fontSize: clamped });
            }
          };

          return (
            <>
              <Separator orientation="vertical" className="h-4 mx-0.5" />
              <div
                data-testid="text-font-size-control"
                className="flex items-center gap-1 bg-muted/40 px-1.5 py-0.5 rounded border border-border/60"
              >
                <span className="text-[10px] font-medium text-muted-foreground select-none">
                  Size
                </span>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => handleFontSizeChange(currentFontSize - 2)}
                  disabled={currentFontSize <= 8}
                  title="Decrease font size"
                  aria-label="Decrease font size"
                  data-testid="decrease-font-size-btn"
                  className="size-5 p-0"
                >
                  <MinusIcon className="size-3" />
                </Button>
                <Input
                  type="number"
                  min={8}
                  max={96}
                  value={currentFontSize}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    handleFontSizeChange(Number.isNaN(parsed) ? 16 : parsed);
                  }}
                  aria-label="Font size"
                  title="Font size (8–96 px)"
                  data-testid="text-font-size-input"
                  className="h-5.5 w-12 text-center font-mono text-xs p-0 border-border/80"
                />
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  onClick={() => handleFontSizeChange(currentFontSize + 2)}
                  disabled={currentFontSize >= 96}
                  title="Increase font size"
                  aria-label="Increase font size"
                  data-testid="increase-font-size-btn"
                  className="size-5 p-0"
                >
                  <PlusIcon className="size-3" />
                </Button>
              </div>
            </>
          );
        })()}

        <Separator orientation="vertical" className="h-4 mx-0.5" />

        {/* ── 6. Copy & Paste Tools ────────────────────────────────────────── */}
        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={copySelected}
                disabled={!canCopy}
                title="Copy selected object (Ctrl+C)"
                aria-label="Copy selected object"
                data-testid="tool-copy"
                className="size-7 p-0"
              >
                <CopyIcon className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Copy (Ctrl+C)
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                onClick={pasteCopied}
                disabled={!canPaste}
                title="Paste duplicate object (Ctrl+V)"
                aria-label="Paste duplicate object"
                data-testid="tool-paste"
                className="size-7 p-0"
              >
                <ClipboardPasteIcon className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={6}>
              Paste (Ctrl+V)
            </TooltipContent>
          </Tooltip>
        </div>

        <Separator orientation="vertical" className="h-4 mx-0.5" />

        {/* ── 7. Area Opacity & Color Palette Popovers ─────────────────────── */}
        <div className="flex items-center gap-0.5">
          {/* Opacity Control */}
          <Popover open={opacityOpen} onOpenChange={setOpacityOpen}>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    title="Area fill opacity (5% to 100%)"
                    aria-label="Area opacity"
                    data-testid="area-opacity-btn"
                    className="size-7 p-0"
                  >
                    <BlendIcon className="size-3.5" />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                Area Fill Opacity ({Math.round(((selectedArea && selectedArea.type !== "arrow") ? selectedArea.opacity : activeAreaOpacity) * 100)}%)
              </TooltipContent>
            </Tooltip>
            <PopoverContent side="bottom" sideOffset={8} align="center" className="w-56 p-3 text-xs shadow-lg bg-card/95 backdrop-blur-md z-50">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between font-medium">
                  <span>Area Fill Opacity</span>
                  <span className="font-mono text-muted-foreground">
                    {Math.round(((selectedArea && selectedArea.type !== "arrow") ? selectedArea.opacity : activeAreaOpacity) * 100)}%
                  </span>
                </div>
                <Slider
                  value={[Math.round(((selectedArea && selectedArea.type !== "arrow") ? selectedArea.opacity : activeAreaOpacity) * 100)]}
                  min={5}
                  max={100}
                  step={1}
                  onValueChange={([val]) => {
                    const norm = val / 100;
                    onActiveAreaOpacityChange(norm);
                    if (selectedArea && selectedArea.type !== "arrow") {
                      updateArea(selectedArea.id, { opacity: norm });
                    }
                  }}
                />
                <p className="text-[10px] text-muted-foreground">
                  Controls transparent background tint so architectural linework stays visible.
                </p>

                {backgroundUrl && onBackgroundOpacityChange && (
                  <>
                    <Separator className="my-2" />
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between font-medium">
                        <span>Floor Plan Opacity</span>
                        <span className="font-mono text-muted-foreground">{backgroundOpacity}%</span>
                      </div>
                      <Slider
                        value={[backgroundOpacity]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={([val]) => {
                          onBackgroundOpacityChange(val);
                        }}
                      />
                    </div>
                  </>
                )}
              </div>
            </PopoverContent>
          </Popover>

          {/* 20-Color Palette Swatch */}
          <Popover open={paletteOpen} onOpenChange={setPaletteOpen}>
            <Tooltip>
              <TooltipTrigger asChild>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    title="Choose area color from the 20-color architectural palette"
                    aria-label="Area color palette"
                    data-testid="area-palette-btn"
                    className="size-7 p-0 relative flex items-center justify-center"
                  >
                    <span
                      className="size-3.5 rounded-full border border-black/20 shadow-xs"
                      style={{ backgroundColor: (selectedArea && selectedArea.type !== "arrow") ? selectedArea.color : activeAreaColor }}
                    />
                  </Button>
                </PopoverTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>
                Area Color Palette
              </TooltipContent>
            </Tooltip>
            <PopoverContent side="bottom" sideOffset={8} align="center" className="w-64 p-3 shadow-lg bg-card/95 backdrop-blur-md z-50">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    20-Color Architectural Palette
                  </span>
                </div>
                <PaletteSwatchGrid
                  testId="drawing-tools-palette-grid"
                  variant="popover"
                  selectedColor={
                    selectedArea && selectedArea.type !== "arrow"
                      ? selectedArea.color
                      : activeAreaColor
                  }
                  onSelect={(color) => {
                    onActiveAreaColorChange(color.hex);
                    if (selectedArea && selectedArea.type !== "arrow") {
                      updateArea(selectedArea.id, { color: color.hex });
                    }
                    setPaletteOpen(false);
                  }}
                />
                <p className="text-[10px] text-muted-foreground">
                  Predefined high-contrast colors matching fixture legends and exports.
                </p>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* ── 8. Selected Area Badge & Delete Action ────────────────────────── */}
        <AnimatePresence initial={false}>
          {selectedArea && (
            <motion.div
              key="selected-area-bar-wrapper"
              variants={fadeVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className="flex items-center gap-0.5"
            >
              <Separator orientation="vertical" className="h-4 mx-0.5" />
              <div
                data-testid="selected-area-bar"
                className="flex items-center gap-1 bg-amber-500/10 dark:bg-amber-500/20 px-1.5 py-0.5 rounded-md border border-amber-500/20"
              >
              <span className="text-[10px] font-medium text-amber-800 dark:text-amber-300">
                {selectedArea.name ||
                  (selectedArea.type === "rectangle"
                    ? "Rectangle"
                    : selectedArea.type === "circle"
                      ? "Circle"
                      : selectedArea.type === "line"
                        ? "Line"
                        : selectedArea.type === "arrow"
                          ? "Arrow"
                          : selectedArea.type === "text"
                            ? "Text"
                            : "Polygon")}
              </span>

              {/* Associate with fixture(s) button (Polygon only) */}
              {selectedArea.type === "polygon" && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={handleToggleFixtureLink}
                      title={
                        selectedArea.fixtureIds && selectedArea.fixtureIds.length > 0
                          ? `Linked to ${selectedArea.fixtureIds.length} fixture(s) (click to unlink)`
                          : selectedFixtures.length > 0
                            ? `Link this area to ${selectedFixtures.length} selected fixture(s)`
                            : "Select fixtures first, then click here to link area"
                      }
                      aria-label="Link area to fixtures"
                      data-testid="link-area-fixtures-btn"
                      className="size-5 p-0 text-amber-700 dark:text-amber-300"
                    >
                      {selectedArea.fixtureIds && selectedArea.fixtureIds.length > 0 ? (
                        <Link2Icon className="size-3" />
                      ) : (
                        <Link2OffIcon className="size-3 opacity-60" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={6}>
                    {selectedArea.fixtureIds && selectedArea.fixtureIds.length > 0
                      ? `Linked to ${selectedArea.fixtureIds.length} fixture(s)`
                      : "Link area to fixtures"}
                  </TooltipContent>
                </Tooltip>
              )}

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => deleteArea(selectedArea.id)}
                    title="Delete this area"
                    aria-label="Delete area"
                    data-testid="delete-selected-area-btn"
                    className="size-5 p-0 text-destructive hover:bg-destructive/10"
                  >
                    <Trash2Icon className="size-3" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" sideOffset={6}>
                  Delete area
                </TooltipContent>
              </Tooltip>
            </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </TooltipProvider>
  );
}
