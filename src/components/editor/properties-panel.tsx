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
import type { UseEditorResult } from "@/hooks/use-editor";
import { roundPlanCoord } from "@/lib/editor/geometry";
import { formatWattage } from "@/lib/editor/quantities";
import type { FixtureInstance, SymbolType } from "@/lib/editor/types";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import {
  CopyIcon,
  CrosshairIcon,
  LayersIcon,
  MousePointerClickIcon,
  Trash2Icon,
  CpuIcon,
} from "lucide-react";

const CCT_OPTIONS = ["2700K", "3000K", "4000K", "5000K", "6500K"];
const SYMBOL_OPTIONS: { value: SymbolType; label: string }[] = [
  { value: "downlight", label: "Downlight" },
  { value: "spot", label: "Spot" },
  { value: "batten", label: "Batten" },
  { value: "emergency", label: "Emergency" },
  { value: "flood", label: "Flood" },
];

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
): (patch: Partial<Omit<FixtureInstance, "id">>, coalesceKey: string) => void {
  const { selectedFixtures, updateFixtureProps, updateSelectionProps } = editor;
  return React.useCallback(
    (patch, coalesceKey) => {
      if (selectedFixtures.length === 1) {
        updateFixtureProps(selectedFixtures[0].id, patch, coalesceKey);
      } else if (selectedFixtures.length > 1) {
        updateSelectionProps(patch);
      }
    },
    [selectedFixtures, updateFixtureProps, updateSelectionProps],
  );
}

export interface PropertiesPanelProps {
  editor: UseEditorResult;
  floorName: string;
  projectName: string;
}

export function PropertiesPanel({
  editor,
  floorName,
  projectName,
}: PropertiesPanelProps) {
  const {
    selectedFixtures,
    selection,
    quantities,
    deleteSelection,
    duplicateSelection,
    undoAvailable,
    redoAvailable,
    undo,
    redo,
  } = editor;

  const patch = usePropertyPatch(editor);
  const { activeFixtures } = useFixtureLibrary();
  const single = selectedFixtures.length === 1 ? selectedFixtures[0] : null;
  const multi = selectedFixtures.length > 1;
  const nothingSelected = selection.length === 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      {/* ── Selection header ───────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Properties
        </h3>
        {selection.length > 0 && (
          <Badge variant="secondary" className="text-[10px]">
            {selection.length} selected
          </Badge>
        )}
      </div>

      {nothingSelected && (
        <div className="rounded-lg border border-dashed bg-card/60 p-4 text-center">
          <MousePointerClickIcon className="mx-auto size-4 text-muted-foreground" />
          <p className="mt-2 text-xs font-medium">Nothing selected</p>
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
            Click a fixture to inspect it, drag on empty space to marquee-select
            several.
          </p>
        </div>
      )}

      {single && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[10px]">
                {single.symbol}
              </Badge>
              <span className="truncate text-xs text-muted-foreground">
                {single.typeId}
              </span>
            </div>
            {single.isAutomated && (
              <Badge variant="secondary" className="gap-1 text-[10px] text-amber-600">
                <CpuIcon className="size-2.5" /> Automated
              </Badge>
            )}
          </div>

          <Field label="Change library variant" htmlFor="prop-variant">
            <Select
              value={single.typeId}
              onValueChange={(newTypeId) => {
                const variant = activeFixtures.find((f) => f.id === newTypeId);
                if (variant) {
                  patch(
                    {
                      typeId: variant.id,
                      model: variant.model,
                      wattage: variant.wattage,
                      finish: variant.finish,
                      cct: variant.cct,
                      color: variant.color,
                      symbol: variant.symbol,
                      isAutomated: variant.automationEligible,
                    },
                    `props:${single.id}:variant:${variant.id}`,
                  );
                }
              }}
            >
              <SelectTrigger id="prop-variant" className="h-8 text-xs">
                <SelectValue placeholder="Select variant" />
              </SelectTrigger>
              <SelectContent>
                {activeFixtures.map((f) => (
                  <SelectItem key={f.id} value={f.id} className="text-xs">
                    {f.model} ({f.wattage}W, {f.finish}, {f.cct})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="flex items-center justify-between rounded-md border bg-card p-2">
            <div>
              <Label htmlFor="prop-is-automated" className="cursor-pointer text-xs font-medium">
                Automation fixture
              </Label>
              <p className="text-[10px] text-muted-foreground">
                Count towards automated lighting
              </p>
            </div>
            <input
              id="prop-is-automated"
              type="checkbox"
              checked={Boolean(single.isAutomated)}
              onChange={(e) =>
                patch(
                  { isAutomated: e.target.checked },
                  `props:${single.id}:isAutomated`,
                )
              }
              className="size-4 cursor-pointer accent-amber-500"
            />
          </div>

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
            <NumberField
              label="Wattage (W)"
              htmlFor="prop-wattage"
              value={single.wattage}
              step={0.5}
              onCommit={(value) =>
                patch(
                  { wattage: Math.max(0, value) },
                  `props:${single.id}:wattage`,
                )
              }
            />
            <Field label="Body finish" htmlFor="prop-finish">
              <Input
                id="prop-finish"
                value={single.finish}
                onChange={(event) =>
                  patch({ finish: event.target.value }, `props:${single.id}:finish`)
                }
                className="h-8 text-xs"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="CCT" htmlFor="prop-cct">
              <Select
                value={single.cct}
                onValueChange={(value) =>
                  patch({ cct: value }, `props:${single.id}:cct`)
                }
              >
                <SelectTrigger id="prop-cct" className="h-8 text-xs">
                  <SelectValue placeholder="CCT" />
                </SelectTrigger>
                <SelectContent>
                  {[
                    ...CCT_OPTIONS,
                    ...(CCT_OPTIONS.includes(single.cct) ? [] : [single.cct]),
                  ].map((cct) => (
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
                  patch({ symbol: value as SymbolType }, `props:${single.id}:symbol`)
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

          <Field label="Drawing colour" htmlFor="prop-color">
            <div className="flex items-center gap-2">
              <input
                id="prop-color"
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(single.color) ? single.color : "#f59e0b"}
                onChange={(event) =>
                  patch({ color: event.target.value }, `props:${single.id}:color`)
                }
                className="h-8 w-12 cursor-pointer rounded-md border bg-card p-1"
                aria-label="Drawing colour"
              />
              <Input
                value={single.color}
                onChange={(event) => {
                  const value = event.target.value;
                  if (/^#[0-9a-fA-F]{0,6}$/.test(value)) {
                    patch({ color: value }, `props:${single.id}:color`);
                  }
                }}
                className="h-8 flex-1 font-mono text-xs uppercase"
                aria-label="Drawing colour hex"
              />
            </div>
          </Field>

          <Separator />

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

          <Field label="Apply library variant to selection" htmlFor="multi-variant">
            <Select
              onValueChange={(newTypeId) => {
                const variant = activeFixtures.find((f) => f.id === newTypeId);
                if (variant) {
                  patch(
                    {
                      typeId: variant.id,
                      model: variant.model,
                      wattage: variant.wattage,
                      finish: variant.finish,
                      cct: variant.cct,
                      color: variant.color,
                      symbol: variant.symbol,
                      isAutomated: variant.automationEligible,
                    },
                    `props:multi:variant:${variant.id}`,
                  );
                }
              }}
            >
              <SelectTrigger id="multi-variant" className="h-8 text-xs">
                <SelectValue placeholder="Choose variant to apply to all" />
              </SelectTrigger>
              <SelectContent>
                {activeFixtures.map((f) => (
                  <SelectItem key={f.id} value={f.id} className="text-xs">
                    {f.model} ({f.wattage}W, {f.finish}, {f.cct})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <div className="flex items-center justify-between rounded-md border bg-card p-2">
            <div>
              <p className="text-xs font-medium">Batch automation</p>
              <p className="text-[10px] text-muted-foreground">
                Set automation for all {selectedFixtures.length} items
              </p>
            </div>
            <div className="flex gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 text-[11px]"
                onClick={() => patch({ isAutomated: true }, "props:multi:auto:on")}
              >
                Enable
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="h-6 text-[11px]"
                onClick={() => patch({ isAutomated: false }, "props:multi:auto:off")}
              >
                Disable
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="CCT" htmlFor="multi-cct">
              <Select
                value={selectedFixtures[0].cct}
                onValueChange={(value) => patch({ cct: value }, "props:multi:cct")}
              >
                <SelectTrigger id="multi-cct" className="h-8 text-xs">
                  <SelectValue placeholder="CCT" />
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
                value={selectedFixtures[0].symbol}
                onValueChange={(value) =>
                  patch({ symbol: value as SymbolType }, "props:multi:symbol")
                }
              >
                <SelectTrigger id="multi-symbol" className="h-8 text-xs">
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

          <Field label="Drawing colour" htmlFor="multi-color">
            <input
              id="multi-color"
              type="color"
              value={
                /^#[0-9a-fA-F]{6}$/.test(selectedFixtures[0].color)
                  ? selectedFixtures[0].color
                  : "#f59e0b"
              }
              onChange={(event) =>
                patch({ color: event.target.value }, "props:multi:color")
              }
              className="h-8 w-full cursor-pointer rounded-md border bg-card p-1"
              aria-label="Drawing colour for selection"
            />
          </Field>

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
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Automated</dt>
              <dd className="font-medium tabular-nums text-amber-600">
                {editor.doc.fixtures.filter((f) => f.isAutomated).length}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Connected load</dt>
              <dd className="font-medium tabular-nums">
                {formatWattage(quantities.wattage)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!undoAvailable}
            onClick={undo}
            title="Undo (Ctrl+Z)"
          >
            Undo
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!redoAvailable}
            onClick={redo}
            title="Redo (Ctrl+Shift+Z)"
          >
            Redo
          </Button>
        </div>
      </div>
    </div>
  );
}
