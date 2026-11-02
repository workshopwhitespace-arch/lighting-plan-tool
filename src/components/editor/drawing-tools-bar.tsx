"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { UseEditorResult } from "@/hooks/use-editor";
import { FIXED_20_PALETTE } from "@/lib/editor/palette";
import {
  CropIcon,
  LayersIcon,
  Link2Icon,
  Link2OffIcon,
  PaletteIcon,
  RotateCcwIcon,
  SquareIcon,
  SunIcon,
  MoonIcon,
  Trash2Icon,
} from "lucide-react";

export interface DrawingToolsBarProps {
  editor: UseEditorResult;
  activeAreaColor?: string;
  onActiveAreaColorChange?: (color: string) => void;
  activeAreaOpacity?: number;
  onActiveAreaOpacityChange?: (opacity: number) => void;
}

export function DrawingToolsBar({
  editor,
  activeAreaColor = "#2563EB",
  onActiveAreaColorChange = () => {},
  activeAreaOpacity = 0.18,
  onActiveAreaOpacityChange = () => {},
}: DrawingToolsBarProps) {
  const {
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
  } = editor;

  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [opacityOpen, setOpacityOpen] = React.useState(false);

  const selectedArea = React.useMemo(() => {
    if (!selectedAreaId) return null;
    return (doc.areas ?? []).find((a) => a.id === selectedAreaId) ?? null;
  }, [doc.areas, selectedAreaId]);

  // Handle associate with selected fixtures
  const handleToggleFixtureLink = () => {
    if (!selectedArea) return;
    if (selectedArea.fixtureIds && selectedArea.fixtureIds.length > 0) {
      // Unlink
      updateArea(selectedArea.id, { fixtureIds: [] });
    } else if (selectedFixtures.length > 0) {
      // Link to selected fixture IDs and match primary fixture color
      const fIds = selectedFixtures.map((f) => f.id);
      updateArea(selectedArea.id, {
        fixtureIds: fIds,
        color: selectedFixtures[0].color,
      });
    }
  };

  return (
    <div
      data-testid="drawing-tools-bar"
      className="flex items-center gap-1 rounded-xl border bg-card/95 p-1 text-xs shadow-md backdrop-blur-md select-none"
    >
      {/* ── 1. Drawing Display: Color / B&W ──────────────────────────────── */}
      <div className="flex items-center rounded-lg border bg-muted/40 p-0.5">
        <Button
          type="button"
          size="xs"
          variant={drawingDisplayMode === "color" ? "secondary" : "ghost"}
          onClick={() => setDrawingDisplayMode("color")}
          title="Display original drawing colors"
          aria-label="Original color mode"
          data-testid="drawing-mode-color"
          className="h-6 px-2 text-[11px] gap-1 font-medium"
        >
          <SunIcon className="size-3 text-amber-500" />
          <span className="hidden sm:inline">Color</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant={drawingDisplayMode === "bw" ? "secondary" : "ghost"}
          onClick={() => setDrawingDisplayMode("bw", 100)}
          title="Display drawing in high-contrast Black & White"
          aria-label="Black and white mode"
          data-testid="drawing-mode-bw"
          className="h-6 px-2 text-[11px] gap-1 font-medium"
        >
          <MoonIcon className="size-3 text-slate-700 dark:text-slate-300" />
          <span>B&W</span>
        </Button>
      </div>

      <Separator orientation="vertical" className="h-4 mx-0.5" />

      {/* ── 2. Crop Tool ──────────────────────────────────────────────────── */}
      <Button
        type="button"
        size="xs"
        variant={tool === "crop" ? "secondary" : "ghost"}
        onClick={() => setTool(tool === "crop" ? "select" : "crop")}
        disabled={!backgroundUrl}
        title={
          crop
            ? "Crop mode (crop currently active; click to adjust)"
            : "Crop drawing (draw or resize rectangle to crop)"
        }
        aria-label="Drawing crop tool"
        data-testid="tool-crop"
        className={`h-6 px-2 text-[11px] gap-1 ${
          crop
            ? "border border-amber-500/40 font-medium text-amber-700 dark:text-amber-400"
            : ""
        }`}
      >
        <CropIcon className="size-3" />
        <span className="hidden sm:inline">Crop</span>
        {crop && <span className="size-1.5 rounded-full bg-amber-500" />}
      </Button>

      {crop && tool !== "crop" && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={resetCrop}
          title="Reset crop to full original drawing"
          aria-label="Reset crop"
          data-testid="reset-crop-btn"
          className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground"
        >
          <RotateCcwIcon className="size-2.5 mr-0.5" /> Reset
        </Button>
      )}

      <Separator orientation="vertical" className="h-4 mx-0.5" />

      {/* ── 3. Area Marking Tools ─────────────────────────────────────────── */}
      <div className="flex items-center gap-0.5">
        <Button
          type="button"
          size="xs"
          variant={tool === "area-rect" ? "secondary" : "ghost"}
          onClick={() => setTool(tool === "area-rect" ? "select" : "area-rect")}
          title="Rectangle Area Tool (drag on plan to mark area)"
          aria-label="Rectangle area tool"
          data-testid="tool-area-rect"
          className="h-6 px-2 text-[11px] gap-1 font-medium"
        >
          <SquareIcon className="size-3 text-blue-600" />
          <span className="hidden md:inline">Rectangle Area</span>
          <span className="md:hidden">Rect</span>
        </Button>

        <Button
          type="button"
          size="xs"
          variant={tool === "area-polygon" ? "secondary" : "ghost"}
          onClick={() => setTool(tool === "area-polygon" ? "select" : "area-polygon")}
          title="Custom Polygon Area Tool (click to add points, double click to finish)"
          aria-label="Custom polygon area tool"
          data-testid="tool-area-polygon"
          className="h-6 px-2 text-[11px] gap-1 font-medium"
        >
          <LayersIcon className="size-3 text-emerald-600" />
          <span className="hidden md:inline">Polygon Area</span>
          <span className="md:hidden">Poly</span>
        </Button>
      </div>

      {/* ── 4. Area Opacity & Color Palette Popovers ─────────────────────── */}
      <Separator orientation="vertical" className="h-4 mx-0.5" />

      {/* Opacity Control (5% to 100%) */}
      <Popover open={opacityOpen} onOpenChange={setOpacityOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            title="Area fill opacity (5% to 100%)"
            aria-label="Area opacity"
            data-testid="area-opacity-btn"
            className="h-6 px-1.5 text-[10px] gap-1 font-mono"
          >
            <span>{Math.round((selectedArea?.opacity ?? activeAreaOpacity) * 100)}%</span>
            <span className="text-[9px] text-muted-foreground uppercase">tint</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-52 p-3 text-xs" align="start">
          <div className="space-y-2">
            <div className="flex items-center justify-between font-medium">
              <span>Area Fill Opacity</span>
              <span className="font-mono text-muted-foreground">
                {Math.round((selectedArea?.opacity ?? activeAreaOpacity) * 100)}%
              </span>
            </div>
            <Slider
              value={[Math.round((selectedArea?.opacity ?? activeAreaOpacity) * 100)]}
              min={5}
              max={100}
              step={1}
              onValueChange={([val]) => {
                const norm = val / 100;
                onActiveAreaOpacityChange(norm);
                if (selectedArea) {
                  updateArea(selectedArea.id, { opacity: norm });
                }
              }}
            />
            <p className="text-[10px] text-muted-foreground">
              Controls transparent background tint so architectural linework stays visible.
            </p>
          </div>
        </PopoverContent>
      </Popover>

      {/* 20-Color Palette Swatch */}
      <Popover open={paletteOpen} onOpenChange={setPaletteOpen}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            title="Choose area color from the 20-color architectural palette"
            aria-label="Area color palette"
            data-testid="area-palette-btn"
            className="h-6 px-1.5 gap-1.5"
          >
            <span
              className="size-3.5 rounded-full border border-black/20 shadow-xs shrink-0"
              style={{ backgroundColor: selectedArea?.color ?? activeAreaColor }}
            />
            <PaletteIcon className="size-3 text-muted-foreground" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-3" align="start">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">20-Color Architectural Palette</span>
            </div>
            <div className="grid grid-cols-5 gap-1.5" data-testid="drawing-tools-palette-grid">
              {FIXED_20_PALETTE.map((color) => {
                const isSelected =
                  (selectedArea?.color ?? activeAreaColor).toUpperCase() ===
                  color.hex.toUpperCase();
                return (
                  <button
                    key={color.index}
                    type="button"
                    onClick={() => {
                      onActiveAreaColorChange(color.hex);
                      if (selectedArea) {
                        updateArea(selectedArea.id, { color: color.hex });
                      }
                      setPaletteOpen(false);
                    }}
                    title={`${color.index}. ${color.name} (${color.hex})`}
                    aria-label={`Select ${color.name}`}
                    className={`group relative flex h-7 w-full items-center justify-center rounded-md border text-[10px] font-bold transition-transform hover:scale-105 ${
                      isSelected ? "ring-2 ring-foreground ring-offset-1" : "border-black/15"
                    }`}
                    style={{
                      backgroundColor: color.hex,
                      color: color.darkText ? "#000000" : "#FFFFFF",
                    }}
                  >
                    <span>{color.index}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Predefined high-contrast colors matching fixture legends and exports.
            </p>
          </div>
        </PopoverContent>
      </Popover>

      {/* ── 5. Selected Area Actions ──────────────────────────────────────── */}
      {selectedArea && (
        <>
          <Separator orientation="vertical" className="h-4 mx-0.5" />
          <div data-testid="selected-area-bar" className="flex items-center gap-1 bg-amber-500/10 dark:bg-amber-500/20 px-1.5 py-0.5 rounded-md border border-amber-500/20">
            <span className="text-[10px] font-medium text-amber-800 dark:text-amber-300">
              {selectedArea.name || (selectedArea.type === "rectangle" ? "Rectangle" : "Polygon")}
            </span>

            {/* Associate with fixture(s) button (Polygon only) */}
            {selectedArea.type === "polygon" && (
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
                className="size-5 text-amber-700 dark:text-amber-300"
              >
                {selectedArea.fixtureIds && selectedArea.fixtureIds.length > 0 ? (
                  <Link2Icon className="size-3" />
                ) : (
                  <Link2OffIcon className="size-3 opacity-60" />
                )}
              </Button>
            )}

            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => deleteArea(selectedArea.id)}
              title="Delete this area"
              aria-label="Delete area"
              data-testid="delete-selected-area-btn"
              className="size-5 text-destructive hover:bg-destructive/10"
            >
              <Trash2Icon className="size-3" />
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
