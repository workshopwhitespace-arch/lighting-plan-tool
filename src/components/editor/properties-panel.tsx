"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { AlignmentToolbar } from "@/components/editor/alignment-toolbar";
import { PaletteSwatchGrid } from "@/components/editor/palette-swatch-grid";
import type { UseEditorResult } from "@/hooks/use-editor";
import { roundPlanCoord } from "@/lib/editor/geometry";
import { formatWattage } from "@/lib/editor/quantities";
import type { FixtureInstance, SymbolType } from "@/lib/editor/types";
import { Slider } from "@/components/ui/slider";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import type { Project } from "@/lib/projects";
import {
  BODY_FINISH_OPTIONS,
  CCT_OPTIONS,
  withCurrentOption,
} from "@/lib/editor/fixture-options";
import {
  formatSymbolLabel,
  formatWattages,
  SYMBOL_OPTIONS,
} from "@/lib/fixtures/library";
import { Textarea } from "@/components/ui/textarea";
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  ArrowRightIcon,
  CircleIcon,
  CopyIcon,
  CrosshairIcon,
  FileTextIcon,
  LayersIcon,
  LockIcon,
  MinusIcon,
  MousePointerClickIcon,
  PanelRightCloseIcon,
  PlusIcon,
  RotateCcwIcon,
  RotateCwIcon,
  RulerIcon,
  SquareIcon,
  Trash2Icon,
  TypeIcon,
  UnlockIcon,
} from "lucide-react";
import { describeCalibration, A3_WIDTH_MM, A3_HEIGHT_MM } from "@/lib/editor/sheet";



function Field({
  label,
  htmlFor,
  children,
  hint,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={htmlFor} className="text-[11px] text-muted-foreground">
        {label}
      </Label>
      {children}
      {hint ? <p className="text-[10px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function NumberField({
  label,
  htmlFor,
  value,
  onCommit,
  step,
}: {
  label: string;
  htmlFor: string;
  value: number;
  onCommit: (value: number) => void;
  step?: number;
}) {
  return (
    <Field label={label} htmlFor={htmlFor}>
      <Input
        id={htmlFor}
        type="number"
        step={step}
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) {
            onCommit(next);
          }
        }}
        className="h-8 text-xs tabular-nums"
      />
    </Field>
  );
}

/** Applies a patch to every selected fixture (single- or multi-selection). */
function usePropertyPatch(
  editor: UseEditorResult,
): (patch: Partial<Omit<FixtureInstance, "id">>, coalesceKey?: string) => void {
  const { selectedFixtures, updateFixtureProps, updateSelectionProps } = editor;
  return React.useCallback(
    (patch, coalesceKey) => {
      if (selectedFixtures.length === 1) {
        updateFixtureProps(selectedFixtures[0].id, patch, coalesceKey);
      } else if (selectedFixtures.length > 1) {
        updateSelectionProps(patch, coalesceKey ? { coalesceKey } : undefined);
      }
    },
    [selectedFixtures, updateFixtureProps, updateSelectionProps],
  );
}

export interface PropertiesPanelProps {
  editor: UseEditorResult;
  floorName: string;
  projectName: string;
  project?: Project;
  onClose?: () => void;
}

export function PropertiesPanel({
  editor,
  floorName,
  projectName,
  onClose,
}: PropertiesPanelProps) {
  const {
    selectedFixtures,
    selection,
    quantities,
    deleteSelection,
    duplicateSelection,
  } = editor;

  const patch = usePropertyPatch(editor);
  const { activeFixtures } = useFixtureLibrary();

  const single = selectedFixtures.length === 1 ? selectedFixtures[0] : null;
  const multi = selectedFixtures.length > 1;
  const nothingSelected = selection.length === 0;

  const singleEntry = single
    ? activeFixtures.find((fixture) => fixture.id === single.typeId)
    : undefined;

  const singleWattageOptions = React.useMemo(() => {
    if (!single) {
      return [] as number[];
    }
    const values = new Set<number>(singleEntry?.wattages ?? []);
    if (Number.isFinite(single.wattage) && single.wattage > 0) {
      values.add(single.wattage);
    }
    return Array.from(values).sort((a, b) => a - b);
  }, [single, singleEntry]);

  const allSameWattage = React.useMemo(() => {
    if (selectedFixtures.length === 0) return true;
    const first = selectedFixtures[0].wattage;
    return selectedFixtures.every((f) => f.wattage === first);
  }, [selectedFixtures]);

  const multiWattageOptions = React.useMemo(() => {
    if (selectedFixtures.length === 0) return [] as number[];
    const sets = selectedFixtures.map((fixture) => {
      const entry = activeFixtures.find((f) => f.id === fixture.typeId);
      const wattages =
        entry && entry.wattages.length > 0
          ? [...entry.wattages]
          : [fixture.wattage];
      if (
        Number.isFinite(fixture.wattage) &&
        fixture.wattage > 0 &&
        !wattages.includes(fixture.wattage)
      ) {
        wattages.push(fixture.wattage);
      }
      return new Set<number>(wattages);
    });

    let common = Array.from(sets[0]);
    for (let i = 1; i < sets.length; i++) {
      common = common.filter((w) => sets[i].has(w));
    }
    return common.sort((a, b) => a - b);
  }, [selectedFixtures, activeFixtures]);

  const allSameFinish = React.useMemo(() => {
    if (selectedFixtures.length === 0) return true;
    const first = selectedFixtures[0].finish;
    return selectedFixtures.every((f) => f.finish === first);
  }, [selectedFixtures]);

  const multiFinishOptions = React.useMemo(() => {
    const options = [...BODY_FINISH_OPTIONS];
    if (allSameFinish && selectedFixtures[0]?.finish) {
      return withCurrentOption(options, selectedFixtures[0].finish);
    }
    return options;
  }, [allSameFinish, selectedFixtures]);

  const allSameCct = React.useMemo(() => {
    if (selectedFixtures.length === 0) return true;
    const first = selectedFixtures[0].cct;
    return selectedFixtures.every((f) => f.cct === first);
  }, [selectedFixtures]);

  const allSameSymbol = React.useMemo(() => {
    if (selectedFixtures.length === 0) return true;
    const first = selectedFixtures[0].symbol;
    return selectedFixtures.every((f) => f.symbol === first);
  }, [selectedFixtures]);

  const selectedArea = React.useMemo(() => {
    if (!editor.selectedAreaId) return null;
    return (editor.doc.areas ?? []).find((a) => a.id === editor.selectedAreaId) ?? null;
  }, [editor.doc.areas, editor.selectedAreaId]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      {/* ── Selection header ───────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onClose}
              title="Close properties panel"
              aria-label="Close properties panel"
              className="h-6 w-6"
            >
              <PanelRightCloseIcon className="size-3.5" />
            </Button>
          )}
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Properties
          </h3>
        </div>
        {selection.length > 0 ? (
          <Badge variant="secondary" className="text-[10px]">
            {selection.length} selected
          </Badge>
        ) : selectedArea ? (
          <Badge variant="secondary" className="text-[10px] bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/20">
            {selectedArea.type === "rectangle"
              ? "Rectangle Area"
              : selectedArea.type === "circle"
                ? "Circle Area"
                : selectedArea.type === "line"
                  ? "Line Drawing"
                  : selectedArea.type === "arrow"
                    ? "Arrow Drawing"
                    : selectedArea.type === "text"
                      ? "Text Element"
                      : "Polygon Area"}
          </Badge>
        ) : null}
      </div>

      {nothingSelected && !selectedArea && (
        <>
          <div className="rounded-lg border border-dashed bg-card/60 p-4 text-center">
            <MousePointerClickIcon className="mx-auto size-4 text-muted-foreground" />
            <p className="mt-2 text-xs font-medium">Nothing selected</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              Click a fixture to inspect it, drag on empty space to marquee-select,
              or click an area overlay to inspect its properties.
            </p>
          </div>

          {/* ── Fixed A3 Sheet & Plan Scale Status ───────────────────────── */}
          <div className="rounded-lg border bg-card p-3 space-y-2.5">
            <div className="flex items-center gap-2">
              <FileTextIcon className="size-3.5 text-muted-foreground" />
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                A3 Drawing Sheet
              </p>
            </div>
            <dl className="space-y-1.5 text-[11px]">
              <div className="flex justify-between items-center gap-2">
                <dt className="text-muted-foreground">Size</dt>
                <dd className="font-mono text-foreground font-medium">
                  {`${A3_WIDTH_MM} × ${A3_HEIGHT_MM} mm`}
                </dd>
              </div>
              <div className="flex justify-between items-center gap-2">
                <dt className="text-muted-foreground">Orientation</dt>
                <dd className="flex items-center gap-1">
                  <Badge variant="outline" className="text-[10px] h-5 px-1.5 font-normal">
                    Landscape
                  </Badge>
                </dd>
              </div>
              {editor.backgroundMeta && (
                <>
                  <div className="flex justify-between items-center gap-2">
                    <dt className="text-muted-foreground">Plan lock</dt>
                    <dd className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant={editor.planLocked ? "secondary" : "outline"}
                        onClick={editor.togglePlanLock}
                        data-testid="panel-plan-lock-btn"
                        className="h-5 px-1.5 text-[10px] gap-1"
                      >
                        {editor.planLocked ? (
                          <>
                            <LockIcon className="size-2.5 text-amber-500" />
                            <span>Locked</span>
                          </>
                        ) : (
                          <>
                            <UnlockIcon className="size-2.5 text-muted-foreground" />
                            <span>Unlocked</span>
                          </>
                        )}
                      </Button>
                    </dd>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <dt className="text-muted-foreground">Plan fit</dt>
                    <dd className="font-medium capitalize text-foreground">
                      {editor.planFit === "fill" ? "Fill A3" : "Fit to A3"} ({editor.planScale}%)
                    </dd>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <dt className="text-muted-foreground">Drawing scale</dt>
                    <dd className="flex items-center gap-1 font-medium">
                      <RulerIcon className="size-3 text-muted-foreground" />
                      <span>{describeCalibration(editor.calibration)}</span>
                    </dd>
                  </div>
                  <div className="flex justify-between items-center gap-2">
                    <dt className="text-muted-foreground">Plan rotation</dt>
                    <dd className="flex items-center gap-1">
                      <Badge
                        variant="outline"
                        data-testid="panel-plan-rotation-value"
                        className="text-[10px] h-5 px-1.5 font-mono font-normal"
                      >
                        {editor.planRotation ?? 0}°
                      </Badge>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="outline"
                        disabled={!editor.rotatePlan}
                        onClick={() => editor.rotatePlan?.(-90)}
                        title="Rotate Left 90°"
                        aria-label="Rotate Left 90°"
                        data-testid="panel-plan-rotate-left"
                        className="size-5 p-0"
                      >
                        <RotateCcwIcon className="size-2.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="outline"
                        disabled={!editor.rotatePlan}
                        onClick={() => editor.rotatePlan?.(90)}
                        title="Rotate Right 90°"
                        aria-label="Rotate Right 90°"
                        data-testid="panel-plan-rotate-right"
                        className="size-5 p-0"
                      >
                        <RotateCwIcon className="size-2.5" />
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={!editor.resetPlanRotation || (editor.planRotation ?? 0) === 0}
                        onClick={() => editor.resetPlanRotation?.()}
                        title="Reset Rotation"
                        aria-label="Reset Rotation"
                        data-testid="panel-plan-rotate-reset"
                        className="h-5 px-1.5 text-[10px]"
                      >
                        Reset
                      </Button>
                    </dd>
                  </div>
                </>
              )}
            </dl>
          </div>
        </>
      )}

      {/* ── Area Shape Properties (Phase 8E) ───────────────────────────── */}
      {nothingSelected && selectedArea && (
        <div className="space-y-4" data-testid="area-properties-panel">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {selectedArea.type === "rectangle" ? (
                <SquareIcon className="size-4 text-blue-600" />
              ) : selectedArea.type === "circle" ? (
                <CircleIcon className="size-4 text-sky-600" />
              ) : selectedArea.type === "line" ? (
                <RulerIcon className="size-4 text-sky-600" />
              ) : selectedArea.type === "arrow" ? (
                <ArrowRightIcon className="size-4 text-sky-600" />
              ) : selectedArea.type === "text" ? (
                <TypeIcon className="size-4 text-sky-600" />
              ) : (
                <LayersIcon className="size-4 text-emerald-600" />
              )}
              <span className="text-xs font-semibold">
                {selectedArea.type === "rectangle"
                  ? "Rectangle Area"
                  : selectedArea.type === "circle"
                    ? "Circle Area"
                    : selectedArea.type === "line"
                      ? "Line Drawing"
                      : selectedArea.type === "arrow"
                        ? "Arrow Drawing"
                        : selectedArea.type === "text"
                          ? "Text Element"
                          : "Custom Polygon Area"}
              </span>
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => editor.deleteArea(selectedArea.id)}
              title="Delete this area"
              aria-label="Delete area"
              className="size-6 text-destructive hover:bg-destructive/10"
            >
              <Trash2Icon className="size-3.5" />
            </Button>
          </div>

          {/* Outline / Fill / Both Toggle for shapes */}
          {selectedArea.type !== "line" && selectedArea.type !== "arrow" && selectedArea.type !== "text" && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] text-muted-foreground">Style mode</Label>
                <span className="text-[10px] font-medium capitalize text-foreground">
                  {selectedArea.fillStyle === "outline"
                    ? "Outline"
                    : selectedArea.fillStyle === "both"
                    ? "Both"
                    : "Fill"}
                </span>
              </div>
              <div className="flex items-center gap-1 rounded border bg-muted/40 p-0.5">
                <Button
                  type="button"
                  size="xs"
                  variant={selectedArea.fillStyle === "outline" ? "secondary" : "ghost"}
                  onClick={() => {
                    editor.updateArea(selectedArea.id, {
                      fillStyle: "outline",
                      strokeWidth: selectedArea.strokeWidth || 2,
                      strokeOpacity:
                        selectedArea.strokeOpacity && selectedArea.strokeOpacity > 0
                          ? selectedArea.strokeOpacity
                          : 1,
                    });
                    editor.setActiveAreaFillStyle?.("outline");
                  }}
                  data-testid="property-shape-mode-outline"
                  className="h-6 flex-1 text-xs"
                >
                  Outline
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={(selectedArea.fillStyle ?? "fill") === "fill" ? "secondary" : "ghost"}
                  onClick={() => {
                    editor.updateArea(selectedArea.id, { fillStyle: "fill" });
                    editor.setActiveAreaFillStyle?.("fill");
                  }}
                  data-testid="property-shape-mode-fill"
                  className="h-6 flex-1 text-xs"
                >
                  Fill
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={selectedArea.fillStyle === "both" ? "secondary" : "ghost"}
                  onClick={() => {
                    editor.updateArea(selectedArea.id, {
                      fillStyle: "both",
                      strokeWidth: selectedArea.strokeWidth || 2,
                      strokeOpacity:
                        selectedArea.strokeOpacity && selectedArea.strokeOpacity > 0
                          ? selectedArea.strokeOpacity
                          : 1,
                    });
                    editor.setActiveAreaFillStyle?.("both");
                  }}
                  data-testid="property-shape-mode-both"
                  className="h-6 flex-1 text-xs"
                >
                  Both
                </Button>
              </div>
            </div>
          )}

          {/* Area Fill Opacity (Fill or Both mode) */}
          {selectedArea.type !== "line" &&
            selectedArea.type !== "arrow" &&
            selectedArea.type !== "text" &&
            (selectedArea.fillStyle === "both" || (selectedArea.fillStyle ?? "fill") === "fill") && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Area fill opacity</Label>
                  <span className="font-mono text-xs font-medium">
                    {Math.round(selectedArea.opacity * 100)}%
                  </span>
                </div>
                <Slider
                  value={[Math.round(selectedArea.opacity * 100)]}
                  min={5}
                  max={100}
                  step={1}
                  onValueChange={([val]) =>
                    editor.updateArea(
                      selectedArea.id,
                      { opacity: val / 100 },
                      { coalesceKey: `area:${selectedArea.id}:opacity` },
                    )
                  }
                />
                <p className="text-[10px] text-muted-foreground">
                  Maintains clear visibility of architectural details underneath.
                </p>
              </div>
            )}

          {/* Border Thickness (Outline, Both, Line, or Arrow) */}
          {(selectedArea.type === "line" ||
            selectedArea.type === "arrow" ||
            selectedArea.fillStyle === "outline" ||
            selectedArea.fillStyle === "both") && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] text-muted-foreground">
                  {selectedArea.type === "line" || selectedArea.type === "arrow"
                    ? "Line thickness"
                    : "Border outline thickness"}
                </Label>
                <span className="font-mono text-xs font-medium">
                  {selectedArea.strokeWidth || 3} px
                </span>
              </div>
              <Slider
                value={[selectedArea.strokeWidth || 3]}
                min={1}
                max={20}
                step={1}
                onValueChange={([val]) =>
                  editor.updateArea(
                    selectedArea.id,
                    { strokeWidth: val },
                    { coalesceKey: `area:${selectedArea.id}:strokeWidth` },
                  )
                }
              />
            </div>
          )}

          {/* Arrow Opacity Slider (0% to 100%, default 60%) */}
          {selectedArea.type === "arrow" && (
            <div className="space-y-2" data-testid="property-arrow-opacity">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] text-muted-foreground">Arrow opacity</Label>
                <span className="font-mono text-xs font-medium" data-testid="property-arrow-opacity-display">
                  {Math.round((typeof selectedArea.opacity === "number" ? selectedArea.opacity : 0.6) * 100)}%
                </span>
              </div>
              <Slider
                value={[Math.round((typeof selectedArea.opacity === "number" ? selectedArea.opacity : 0.6) * 100)]}
                min={0}
                max={100}
                step={1}
                onValueChange={([val]) => {
                  const norm = val / 100;
                  editor.updateArea(
                    selectedArea.id,
                    { opacity: norm },
                    { coalesceKey: `area:${selectedArea.id}:opacity` },
                  );
                  editor.setActiveArrowOpacity?.(norm);
                }}
              />
              <p className="text-[10px] text-muted-foreground">
                Base color is fixed at 100% black (#000000). Adjust opacity from 0% to 100%.
              </p>
            </div>
          )}

          {/* Text Element Properties */}
          {selectedArea.type === "text" && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted-foreground">Text content</Label>
                <Textarea
                  value={selectedArea.text ?? ""}
                  onChange={(e) => {
                    const text = e.target.value;
                    const lines = text.split("\n");
                    const fs = selectedArea.fontSize || 16;
                    const estWidth = Math.max(...lines.map((l) => l.length), 1) * fs * 0.6;
                    const estHeight = lines.length * fs * 1.25;
                    editor.updateArea(selectedArea.id, {
                      text,
                      width: Math.round(estWidth),
                      height: Math.round(estHeight),
                    });
                  }}
                  rows={3}
                  className="text-xs"
                  data-testid="property-text-content"
                />
              </div>

              {/* Font size control */}
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted-foreground">Font size (px)</Label>
                <div className="flex items-center gap-1.5" data-testid="property-text-font-size">
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-7"
                    onClick={() => {
                      const next = Math.max(8, (selectedArea.fontSize || 16) - 2);
                      const lines = (selectedArea.text ?? "").split("\n");
                      const estWidth = Math.max(...lines.map((l) => l.length), 1) * next * 0.6;
                      const estHeight = lines.length * next * 1.25;
                      editor.updateArea(selectedArea.id, {
                        fontSize: next,
                        width: Math.round(estWidth),
                        height: Math.round(estHeight),
                      });
                      editor.setActiveFontSize?.(next);
                    }}
                    data-testid="property-font-size-decrease"
                    aria-label="Decrease font size"
                  >
                    <MinusIcon className="size-3" />
                  </Button>
                  <Input
                    type="number"
                    min={8}
                    max={96}
                    value={selectedArea.fontSize || 16}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) {
                        const clamped = Math.max(8, Math.min(96, val));
                        const lines = (selectedArea.text ?? "").split("\n");
                        const estWidth = Math.max(...lines.map((l) => l.length), 1) * clamped * 0.6;
                        const estHeight = lines.length * clamped * 1.25;
                        editor.updateArea(selectedArea.id, {
                          fontSize: clamped,
                          width: Math.round(estWidth),
                          height: Math.round(estHeight),
                        });
                        editor.setActiveFontSize?.(clamped);
                      }
                    }}
                    className="h-7 w-16 text-center text-xs"
                    data-testid="property-font-size-input"
                  />
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    className="size-7"
                    onClick={() => {
                      const next = Math.min(96, (selectedArea.fontSize || 16) + 2);
                      const lines = (selectedArea.text ?? "").split("\n");
                      const estWidth = Math.max(...lines.map((l) => l.length), 1) * next * 0.6;
                      const estHeight = lines.length * next * 1.25;
                      editor.updateArea(selectedArea.id, {
                        fontSize: next,
                        width: Math.round(estWidth),
                        height: Math.round(estHeight),
                      });
                      editor.setActiveFontSize?.(next);
                    }}
                    data-testid="property-font-size-increase"
                    aria-label="Increase font size"
                  >
                    <PlusIcon className="size-3" />
                  </Button>
                </div>
              </div>

              {/* Text alignment control */}
              <div className="space-y-1.5">
                <Label className="text-[11px] text-muted-foreground">Alignment</Label>
                <div className="flex items-center gap-1 rounded border bg-muted/40 p-0.5">
                  <Button
                    type="button"
                    size="xs"
                    variant={(selectedArea.textAlign ?? "left") === "left" ? "secondary" : "ghost"}
                    onClick={() => editor.updateArea(selectedArea.id, { textAlign: "left" })}
                    data-testid="property-text-align-left"
                    className="h-6 flex-1 text-xs"
                  >
                    <AlignLeftIcon className="size-3.5 mr-1" />
                    Left
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={selectedArea.textAlign === "center" ? "secondary" : "ghost"}
                    onClick={() => editor.updateArea(selectedArea.id, { textAlign: "center" })}
                    data-testid="property-text-align-center"
                    className="h-6 flex-1 text-xs"
                  >
                    <AlignCenterIcon className="size-3.5 mr-1" />
                    Center
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant={selectedArea.textAlign === "right" ? "secondary" : "ghost"}
                    onClick={() => editor.updateArea(selectedArea.id, { textAlign: "right" })}
                    data-testid="property-text-align-right"
                    className="h-6 flex-1 text-xs"
                  >
                    <AlignRightIcon className="size-3.5 mr-1" />
                    Right
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* 20-Color Architectural Swatches */}
          {selectedArea.type !== "arrow" && (
            <div className="space-y-2">
              <Label className="text-[11px] text-muted-foreground">
                {selectedArea.type === "text" ? "Text color" : "Area color"}
              </Label>
              <PaletteSwatchGrid
                testId="area-palette-grid"
                selectedColor={selectedArea.color}
                onSelect={(color) =>
                  editor.updateArea(selectedArea.id, { color: color.hex })
                }
              />
            </div>
          )}

          {/* Area Coordinates & Size */}
          <div className="grid grid-cols-2 gap-2 text-[11px] text-muted-foreground">
            <div>
              <span>X: </span>
              <span className="font-mono text-foreground font-medium">{roundPlanCoord(selectedArea.x)}</span>
            </div>
            <div>
              <span>Y: </span>
              <span className="font-mono text-foreground font-medium">{roundPlanCoord(selectedArea.y)}</span>
            </div>
            <div>
              <span>Width: </span>
              <span className="font-mono text-foreground font-medium">{roundPlanCoord(selectedArea.width)}</span>
            </div>
            <div>
              <span>Height: </span>
              <span className="font-mono text-foreground font-medium">{roundPlanCoord(selectedArea.height)}</span>
            </div>
          </div>

          {/* Rotation Controls for Lines, Arrows and Rectangles */}
          {(selectedArea.type === "line" || selectedArea.type === "arrow" || selectedArea.type === "rectangle") && (() => {
            let currentAngle = selectedArea.rotation ?? 0;
            if (selectedArea.type === "line" || selectedArea.type === "arrow") {
              const p1 = selectedArea.points?.[0] ?? { x: selectedArea.x, y: selectedArea.y };
              const p2 = selectedArea.points?.[1] ?? { x: selectedArea.x + selectedArea.width, y: selectedArea.y + selectedArea.height };
              currentAngle = ((Math.round((Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI) % 360) + 360) % 360;
            }
            return (
              <div className="space-y-2 pt-2 border-t">
                <div className="flex items-center justify-between">
                  <Label className="text-[11px] text-muted-foreground">Rotation</Label>
                  <Badge variant="secondary" className="h-5 text-[10px] font-mono">
                    {`${currentAngle}°`}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => editor.rotateArea?.(selectedArea.id, -90)}
                    title="Rotate 90° counter-clockwise"
                    aria-label="Rotate -90°"
                    data-testid="area-rotate-ccw-btn"
                    className="h-7 text-xs gap-1.5"
                  >
                    <RotateCcwIcon className="size-3" />
                    <span>-90° (CCW)</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => editor.rotateArea?.(selectedArea.id, 90)}
                    title="Rotate 90° clockwise"
                    aria-label="Rotate +90°"
                    data-testid="area-rotate-cw-btn"
                    className="h-7 text-xs gap-1.5"
                  >
                    <RotateCwIcon className="size-3" />
                    <span>+90° (CW)</span>
                  </Button>
                </div>
                {(selectedArea.type === "line" || selectedArea.type === "arrow") && (
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => editor.setAreaRotation?.(selectedArea.id, 0)}
                      title="Set horizontal (0°)"
                      aria-label="Horizontal"
                      className="h-6 text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      Horizontal (0°)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => editor.setAreaRotation?.(selectedArea.id, 90)}
                      title="Set vertical (90°)"
                      aria-label="Vertical"
                      className="h-6 text-[10px] text-muted-foreground hover:text-foreground"
                    >
                      Vertical (90°)
                    </Button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {single && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px]">
                {formatSymbolLabel(single.symbol)}
              </Badge>
              <span className="truncate text-xs text-muted-foreground">
                {singleEntry ? `${singleEntry.series} · ${single.model}` : single.model}
              </span>
            </div>
          </div>

          <Field label="Change library variant" htmlFor="prop-variant">
            <Select
              value={single.typeId}
              onValueChange={(newTypeId) => {
                const variant = activeFixtures.find((f) => f.id === newTypeId);
                if (variant) {
                  const nextWattage = variant.wattages.includes(single.wattage)
                    ? single.wattage
                    : variant.wattages[0] ?? single.wattage;
                  patch({
                    typeId: variant.id,
                    model: variant.model,
                    wattage: nextWattage,
                    symbol: variant.symbol,
                  });
                }
              }}
            >
              <SelectTrigger id="prop-variant" className="h-8 text-xs">
                <SelectValue placeholder="Select variant" />
              </SelectTrigger>
              <SelectContent>
                {activeFixtures.map((f) => (
                  <SelectItem key={f.id} value={f.id} className="text-xs">
                    {f.model} ({formatWattages(f.wattages)}, {f.series})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Field label="Model name" htmlFor="prop-model">
            <Input
              id="prop-model"
              value={single.model}
              onChange={(event) =>
                patch({ model: event.target.value }, `props:${single.id}:model`)
              }
              className="h-8 text-xs"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Wattage variant" htmlFor="prop-wattage">
              {singleWattageOptions.length === 0 ? (
                <Input
                  id="prop-wattage"
                  value="—"
                  disabled
                  className="h-8 text-xs text-muted-foreground bg-muted/40"
                />
              ) : (
                <Select
                  value={single.wattage > 0 ? String(single.wattage) : undefined}
                  onValueChange={(value) =>
                    patch({ wattage: Number(value) })
                  }
                >
                  <SelectTrigger id="prop-wattage" className="h-8 text-xs">
                    <SelectValue placeholder="Wattage" />
                  </SelectTrigger>
                  <SelectContent>
                    {singleWattageOptions.map((wattage) => (
                      <SelectItem key={wattage} value={String(wattage)} className="text-xs">
                        {wattage} W
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </Field>
            <Field label="Body finish" htmlFor="prop-finish">
              <Input
                id="prop-finish"
                list="body-finish-options"
                value={single.finish}
                onChange={(event) =>
                  patch({ finish: event.target.value }, `props:${single.id}:finish`)
                }
                className="h-8 text-xs"
              />
              <datalist id="body-finish-options">
                {BODY_FINISH_OPTIONS.map((finish) => (
                  <option key={finish} value={finish} />
                ))}
              </datalist>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="CCT" htmlFor="prop-cct">
              <Select
                value={single.cct}
                onValueChange={(value) =>
                  patch({ cct: value })
                }
              >
                <SelectTrigger id="prop-cct" className="h-8 text-xs">
                  <SelectValue placeholder="CCT" />
                </SelectTrigger>
                <SelectContent>
                  {withCurrentOption(CCT_OPTIONS, single.cct).map((cct) => (
                    <SelectItem key={cct} value={cct} className="text-xs">
                      {cct}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Symbol type" htmlFor="prop-symbol">
              <Select
                value={single.symbol}
                onValueChange={(value) =>
                  patch({ symbol: value as SymbolType })
                }
              >
                <SelectTrigger id="prop-symbol" className="h-8 text-xs">
                  <SelectValue placeholder="Symbol" />
                </SelectTrigger>
                <SelectContent>
                  {SYMBOL_OPTIONS.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="text-xs"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[11px] text-muted-foreground">Drawing colour</Label>
              <div className="flex items-center gap-1.5">
                <Badge
                  variant={single.colorMode === "manual" ? "secondary" : "outline"}
                  className="h-4 px-1 text-[9px] font-normal"
                >
                  {single.colorMode === "manual" ? "Manual" : "Auto"}
                </Badge>
                {single.colorMode === "manual" && (
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => editor.resetFixtureColorToAuto(single.id)}
                    title="Reset to automatic contrast color assignment"
                    aria-label="Reset color to automatic"
                    className="size-4 text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcwIcon className="size-2.5" />
                  </Button>
                )}
              </div>
            </div>

            {/* 20-Color Architectural Swatches Grid */}
            <PaletteSwatchGrid
              testId="fixture-palette-grid"
              selectedColor={single.color}
              onSelect={(color) => patch({ color: color.hex })}
            />

            <div className="flex items-center gap-2 pt-0.5">
              <input
                id="prop-color"
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(single.color) ? single.color : "#2563eb"}
                onChange={(event) =>
                  patch({ color: event.target.value }, `props:${single.id}:color`)
                }
                className="h-7 w-10 cursor-pointer rounded-md border bg-card p-0.5"
                aria-label="Drawing colour custom"
              />
              <Input
                value={single.color}
                onChange={(event) => {
                  const value = event.target.value;
                  if (/^#[0-9a-fA-F]{0,6}$/.test(value)) {
                    patch({ color: value }, `props:${single.id}:color`);
                  }
                }}
                className="h-7 flex-1 font-mono text-[11px] uppercase"
                aria-label="Drawing colour hex"
              />
            </div>
          </div>

          <Separator />

          {/* Rotation Controls */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="prop-rotation" className="text-[11px] text-muted-foreground">
                Rotation
              </Label>
              <Badge variant="secondary" className="h-5 text-[10px] font-mono">
                {`${single.rotation ?? 0}°`}
              </Badge>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const current = single.rotation ?? 0;
                  const next = ((current - 90) % 360 + 360) % 360;
                  patch({ rotation: next });
                }}
                title="Rotate 90° counter-clockwise"
                aria-label="Rotate -90°"
                data-testid="fixture-prop-rotate-ccw"
                className="h-7 text-xs gap-1"
              >
                <RotateCcwIcon className="size-3" />
                <span>-90°</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const current = single.rotation ?? 0;
                  const next = (current + 90) % 360;
                  patch({ rotation: next });
                }}
                title="Rotate 90° clockwise"
                aria-label="Rotate +90°"
                data-testid="fixture-prop-rotate-cw"
                className="h-7 text-xs gap-1"
              >
                <RotateCwIcon className="size-3" />
                <span>+90°</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => patch({ rotation: 0 })}
                title="Reset rotation to 0°"
                aria-label="Reset rotation to 0°"
                data-testid="fixture-prop-rotate-reset"
                className="h-7 text-xs text-muted-foreground hover:text-foreground"
              >
                Reset 0°
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Slider
                value={[single.rotation ?? 0]}
                min={0}
                max={359}
                step={1}
                onValueChange={([val]) =>
                  patch({ rotation: val }, `props:${single.id}:rotation`)
                }
                className="flex-1"
              />
              <div className="flex items-center gap-1 w-16">
                <Input
                  id="prop-rotation"
                  type="number"
                  min={0}
                  max={359}
                  value={single.rotation ?? 0}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) {
                      const normalized = ((Math.round(val) % 360) + 360) % 360;
                      patch({ rotation: normalized }, `props:${single.id}:rotation`);
                    }
                  }}
                  className="h-7 text-center font-mono text-xs px-1"
                />
                <span className="text-xs text-muted-foreground select-none">°</span>
              </div>
            </div>
          </div>

          <Separator />

          {/* Scale Controls */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="prop-scale" className="text-[11px] text-muted-foreground">
                Scale
              </Label>
              <Badge variant="secondary" className="h-5 text-[10px] font-mono">
                {`${Math.round((single.scale ?? 1.0) * 100)}%`}
              </Badge>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const current = single.scale ?? 1.0;
                  const next = Math.round(Math.max(0.2, current - 0.1) * 100) / 100;
                  patch({ scale: next });
                }}
                title="Decrease size by 10%"
                aria-label="Scale -10%"
                data-testid="fixture-prop-scale-dec"
                className="h-7 text-xs px-1"
              >
                -10%
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  const current = single.scale ?? 1.0;
                  const next = Math.round(Math.min(5.0, current + 0.1) * 100) / 100;
                  patch({ scale: next });
                }}
                title="Increase size by 10%"
                aria-label="Scale +10%"
                data-testid="fixture-prop-scale-inc"
                className="h-7 text-xs px-1"
              >
                +10%
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => patch({ scale: 0.8 })}
                title="Set size to 80%"
                aria-label="Set 80%"
                data-testid="fixture-prop-scale-80"
                className="h-7 text-xs px-1"
              >
                80%
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => patch({ scale: 1.0 })}
                title="Reset scale to 100%"
                aria-label="Reset scale to 100%"
                data-testid="fixture-prop-scale-reset"
                className="h-7 text-xs px-1 text-muted-foreground hover:text-foreground"
              >
                100%
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Slider
                value={[Math.round((single.scale ?? 1.0) * 100)]}
                min={20}
                max={300}
                step={5}
                onValueChange={([val]) =>
                  patch({ scale: Math.round(val) / 100 }, `props:${single.id}:scale`)
                }
                className="flex-1"
                data-testid="fixture-prop-scale-slider"
              />
              <div className="flex items-center gap-1 w-16">
                <Input
                  id="prop-scale"
                  type="number"
                  min={20}
                  max={500}
                  step={5}
                  value={Math.round((single.scale ?? 1.0) * 100)}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      const normalized = Math.round(Math.max(20, Math.min(500, val))) / 100;
                      patch({ scale: normalized }, `props:${single.id}:scale`);
                    }
                  }}
                  className="h-7 text-center font-mono text-xs px-1"
                  data-testid="fixture-prop-scale-input"
                />
                <span className="text-xs text-muted-foreground select-none">%</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <NumberField
              label="X (plan units)"
              htmlFor="prop-x"
              value={single.x}
              onCommit={(value) =>
                patch({ x: roundPlanCoord(value) }, `props:${single.id}:x`)
              }
            />
            <NumberField
              label="Y (plan units)"
              htmlFor="prop-y"
              value={single.y}
              onCommit={(value) =>
                patch({ y: roundPlanCoord(value) }, `props:${single.id}:y`)
              }
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="sm" variant="outline" onClick={duplicateSelection}>
              <CopyIcon /> Duplicate
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={deleteSelection}
            >
              <Trash2Icon /> Delete
            </Button>
          </div>
        </div>
      )}

      {multi && (
        <div className="space-y-4">
          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center gap-2">
              <LayersIcon className="size-4 text-amber-500" />
              <p className="text-xs font-semibold">
                {selectedFixtures.length} fixtures selected
              </p>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Edits below apply to every selected fixture.
            </p>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Selection load:{" "}
              <span className="font-semibold text-foreground">
                {formatWattage(
                  selectedFixtures.reduce((sum, f) => sum + f.wattage, 0),
                )}
              </span>
            </p>
          </div>

          <AlignmentToolbar editor={editor} variant="panel" />

          <Field label="Apply library variant to selection" htmlFor="multi-variant">
            <Select
              onValueChange={(newTypeId) => {
                const variant = activeFixtures.find((f) => f.id === newTypeId);
                if (variant) {
                  patch({
                    typeId: variant.id,
                    model: variant.model,
                    wattage: variant.wattages[0] ?? 0,
                    symbol: variant.symbol,
                  });
                }
              }}
            >
              <SelectTrigger id="multi-variant" className="h-8 text-xs">
                <SelectValue placeholder="Choose variant to apply to all" />
              </SelectTrigger>
              <SelectContent>
                {activeFixtures.map((f) => (
                  <SelectItem key={f.id} value={f.id} className="text-xs">
                    {f.model} ({formatWattages(f.wattages)}, {f.series})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Wattage variant"
              htmlFor="multi-wattage"
              hint={
                multiWattageOptions.length === 0
                  ? "Selected fixtures have no common wattage variants."
                  : undefined
              }
            >
              <Select
                value={allSameWattage ? String(selectedFixtures[0].wattage) : undefined}
                onValueChange={(value) => {
                  patch({ wattage: Number(value) });
                }}
                disabled={multiWattageOptions.length === 0}
              >
                <SelectTrigger id="multi-wattage" className="h-8 text-xs">
                  <SelectValue
                    placeholder={
                      multiWattageOptions.length === 0
                        ? "Incompatible"
                        : allSameWattage
                          ? `${selectedFixtures[0].wattage} W`
                          : "Mixed"
                    }
                  >
                    {allSameWattage ? `${selectedFixtures[0].wattage} W` : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {multiWattageOptions.map((wattage) => (
                    <SelectItem
                      key={wattage}
                      value={String(wattage)}
                      className="text-xs"
                    >
                      {wattage} W
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Body finish" htmlFor="multi-finish">
              <Select
                value={allSameFinish ? selectedFixtures[0].finish : undefined}
                onValueChange={(value) => {
                  patch({ finish: value });
                }}
              >
                <SelectTrigger id="multi-finish" className="h-8 text-xs">
                  <SelectValue
                    placeholder={allSameFinish ? selectedFixtures[0].finish : "Mixed"}
                  >
                    {allSameFinish ? selectedFixtures[0].finish : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {multiFinishOptions.map((finish) => (
                    <SelectItem key={finish} value={finish} className="text-xs">
                      {finish}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="CCT" htmlFor="multi-cct">
              <Select
                value={allSameCct ? selectedFixtures[0].cct : undefined}
                onValueChange={(value) => {
                  patch({ cct: value });
                }}
              >
                <SelectTrigger id="multi-cct" className="h-8 text-xs">
                  <SelectValue placeholder={allSameCct ? selectedFixtures[0].cct : "Mixed"}>
                    {allSameCct ? selectedFixtures[0].cct : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {CCT_OPTIONS.map((cct) => (
                    <SelectItem key={cct} value={cct} className="text-xs">
                      {cct}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Symbol type" htmlFor="multi-symbol">
              <Select
                value={allSameSymbol ? selectedFixtures[0].symbol : undefined}
                onValueChange={(value) => {
                  patch({ symbol: value as SymbolType });
                }}
              >
                <SelectTrigger id="multi-symbol" className="h-8 text-xs">
                  <SelectValue
                    placeholder={
                      allSameSymbol
                        ? formatSymbolLabel(selectedFixtures[0].symbol)
                        : "Mixed"
                    }
                  >
                    {allSameSymbol
                      ? formatSymbolLabel(selectedFixtures[0].symbol)
                      : undefined}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {SYMBOL_OPTIONS.map((option) => (
                    <SelectItem
                      key={option.value}
                      value={option.value}
                      className="text-xs"
                    >
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <div className="space-y-2">
            <Label className="text-[11px] text-muted-foreground">Drawing colour (all selected)</Label>
            <PaletteSwatchGrid
              testId="multi-fixture-palette-grid"
              selectedColor={selectedFixtures[0].color}
              onSelect={(color) => patch({ color: color.hex })}
              ariaLabelForColor={(color) => `Apply ${color.name} to all`}
            />
            <div className="flex items-center gap-2 pt-0.5">
              <input
                id="multi-color"
                type="color"
                value={
                  /^#[0-9a-fA-F]{6}$/.test(selectedFixtures[0].color)
                    ? selectedFixtures[0].color
                    : "#2563eb"
                }
                onChange={(event) =>
                  patch({ color: event.target.value }, "props:multi:color")
                }
                className="h-7 w-10 cursor-pointer rounded-md border bg-card p-0.5"
                aria-label="Drawing colour for selection"
              />
              <Input
                value={selectedFixtures[0].color}
                onChange={(event) => {
                  const value = event.target.value;
                  if (/^#[0-9a-fA-F]{0,6}$/.test(value)) {
                    patch({ color: value }, "props:multi:color");
                  }
                }}
                className="h-7 flex-1 font-mono text-[11px] uppercase"
                aria-label="Drawing colour hex for selection"
              />
            </div>
          </div>

          <Separator />

          {/* Multi-Fixture Scale Controls (Scales each fixture around its own center) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="multi-scale" className="text-[11px] text-muted-foreground">
                Scale (each fixture around center)
              </Label>
              <Badge variant="secondary" className="h-5 text-[10px] font-mono">
                {selectedFixtures.every((f) => (f.scale ?? 1.0) === (selectedFixtures[0].scale ?? 1.0))
                  ? `${Math.round((selectedFixtures[0].scale ?? 1.0) * 100)}%`
                  : "Mixed"}
              </Badge>
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  editor.scaleSelection?.(-0.1);
                }}
                title="Decrease size by 10% (each around center)"
                aria-label="Scale selection -10%"
                data-testid="multi-fixture-scale-dec"
                className="h-7 text-xs px-1"
              >
                -10%
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  editor.scaleSelection?.(0.1);
                }}
                title="Increase size by 10% (each around center)"
                aria-label="Scale selection +10%"
                data-testid="multi-fixture-scale-inc"
                className="h-7 text-xs px-1"
              >
                +10%
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  editor.setSelectionScale?.(0.8);
                }}
                title="Set size to 80% (each around center)"
                aria-label="Set selection 80%"
                data-testid="multi-fixture-scale-80"
                className="h-7 text-xs px-1"
              >
                80%
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  editor.setSelectionScale?.(1.0);
                }}
                title="Reset scale to 100% (each around center)"
                aria-label="Reset selection scale to 100%"
                data-testid="multi-fixture-scale-reset"
                className="h-7 text-xs px-1 text-muted-foreground hover:text-foreground"
              >
                100%
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Slider
                value={[
                  selectedFixtures.every((f) => (f.scale ?? 1.0) === (selectedFixtures[0].scale ?? 1.0))
                    ? Math.round((selectedFixtures[0].scale ?? 1.0) * 100)
                    : 100,
                ]}
                min={20}
                max={300}
                step={5}
                onValueChange={([val]) => {
                  editor.setSelectionScale?.(Math.round(val) / 100);
                }}
                className="flex-1"
                data-testid="multi-fixture-scale-slider"
              />
              <div className="flex items-center gap-1 w-16">
                <Input
                  id="multi-scale"
                  type="number"
                  min={20}
                  max={500}
                  step={5}
                  value={
                    selectedFixtures.every((f) => (f.scale ?? 1.0) === (selectedFixtures[0].scale ?? 1.0))
                      ? Math.round((selectedFixtures[0].scale ?? 1.0) * 100)
                      : 100
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val > 0) {
                      const normalized = Math.round(Math.max(20, Math.min(500, val))) / 100;
                      editor.setSelectionScale?.(normalized);
                    }
                  }}
                  className="h-7 text-center font-mono text-xs px-1"
                  data-testid="multi-fixture-scale-input"
                />
                <span className="text-xs text-muted-foreground select-none">%</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="sm" variant="outline" onClick={duplicateSelection}>
              <CopyIcon /> Duplicate
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={deleteSelection}
            >
              <Trash2Icon /> Delete all
            </Button>
          </div>
        </div>
      )}

      {/* ── Plan summary ──────────────────────────────────────────────── */}
      <div className="mt-auto space-y-3">
        <Separator />
        <div className="rounded-lg border bg-card p-3">
          <div className="flex items-center gap-2">
            <CrosshairIcon className="size-3.5 text-muted-foreground" />
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Plan summary
            </p>
          </div>
          <dl className="mt-2 space-y-1 text-[11px]">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Project</dt>
              <dd className="truncate font-medium">{projectName}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Floor</dt>
              <dd className="truncate font-medium">{floorName}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Fixtures</dt>
              <dd className="font-medium tabular-nums">{quantities.count}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}
