"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { StatCard } from "@/components/shared/stat-card";
import { FixtureSymbol } from "@/components/editor/fixture-symbol";
import { ExportCenterDialog } from "@/components/export/export-center-dialog";
import { useProjects } from "@/hooks/use-projects";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import {
  calculateProjectMetrics,
  formatPower,
} from "@/lib/fixtures/calculations";
import type { FixtureInstance, SymbolType } from "@/lib/editor/types";
import {
  CalendarClockIcon,
  CpuIcon,
  DownloadIcon,
  FolderKanbanIcon,
  LayersIcon,
  LightbulbIcon,
  ZapIcon,
} from "lucide-react";
import Link from "next/link";

function MiniSymbol({
  symbol,
  color,
}: {
  symbol: SymbolType;
  color: string;
}) {
  const fixture: FixtureInstance = {
    id: "preview",
    typeId: "preview",
    model: "",
    wattage: 0,
    finish: "",
    cct: "",
    color,
    symbol,
    x: 0,
    y: 0,
  };
  return (
    <svg
      viewBox="-18 -18 36 36"
      className="size-7 shrink-0 rounded border bg-card p-0.5"
      aria-hidden="true"
    >
      <FixtureSymbol fixture={fixture} selected={false} />
    </svg>
  );
}

export function SchedulesView() {
  const { projects, isLoaded } = useProjects();
  const { fixtures: libraryFixtures } = useFixtureLibrary();

  const libraryMap = React.useMemo(() => {
    const map = new Map<string, (typeof libraryFixtures)[0]>();
    for (const f of libraryFixtures) {
      map.set(f.id, f);
    }
    return map;
  }, [libraryFixtures]);

  const [selectedProjectIdState, setSelectedProjectId] = React.useState<string>("");
  const selectedProjectId =
    selectedProjectIdState && projects.some((p) => p.id === selectedProjectIdState)
      ? selectedProjectIdState
      : (projects[0]?.id ?? "");

  const [selectedFloorId, setSelectedFloorId] = React.useState<string>("combined");
  const [activeTab, setActiveTab] = React.useState<"variant" | "modelWattage" | "finishCct" | "floors">("variant");

  const currentProject = React.useMemo(() => {
    return projects.find((p) => p.id === selectedProjectId) ?? null;
  }, [projects, selectedProjectId]);

  const floors = currentProject?.floors ?? [];

  const metrics = React.useMemo(() => {
    if (!currentProject) return null;
    return calculateProjectMetrics(currentProject, libraryMap);
  }, [currentProject, libraryMap]);

  // Determine which floor's metrics to show
  const currentFloorMetric = React.useMemo(() => {
    if (!metrics) return null;
    if (selectedFloorId === "combined") return null;
    return metrics.floorMetrics.find((f) => f.floorId === selectedFloorId) ?? null;
  }, [metrics, selectedFloorId]);

  const variantGroups = currentFloorMetric
    ? currentFloorMetric.byVariant
    : (metrics?.combinedByVariant ?? []);

  const modelWattageGroups = currentFloorMetric
    ? currentFloorMetric.byModelWattage
    : (metrics?.combinedByModelWattage ?? []);

  const finishCctGroups = currentFloorMetric
    ? currentFloorMetric.byFinishCct
    : (metrics?.combinedByFinishCct ?? []);

  const totalQuantity = currentFloorMetric
    ? currentFloorMetric.totalQuantity
    : (metrics?.totalQuantity ?? 0);

  const totalAutomationQuantity = currentFloorMetric
    ? currentFloorMetric.totalAutomationQuantity
    : (metrics?.totalAutomationQuantity ?? 0);

  const totalWattage = currentFloorMetric
    ? currentFloorMetric.totalWattage
    : (metrics?.totalWattage ?? 0);

  // CSV Export
  const handleExportCsv = () => {
    if (!currentProject || variantGroups.length === 0) return;

    const scopeName =
      selectedFloorId === "combined"
        ? "Combined Project"
        : (floors.find((f) => f.id === selectedFloorId)?.name ?? "Floor");

    const headers = [
      "Sr. No.",
      "Drawing Color",
      "Symbol",
      "Model",
      "Rated Wattage (W)",
      "Body Finish",
      "CCT",
      "Quantity",
      "Automation Qty",
      "Total Wattage (W)",
    ];

    const rows = variantGroups.map((g, idx) => [
      idx + 1,
      g.color,
      g.symbol,
      `"${g.model.replace(/"/g, '""')}"`,
      g.wattage,
      `"${g.finish.replace(/"/g, '""')}"`,
      g.cct,
      g.quantity,
      g.automationQuantity,
      g.totalWattage,
    ]);

    const totalsRow = [
      "Total",
      "",
      "",
      "",
      "",
      "",
      "",
      totalQuantity,
      totalAutomationQuantity,
      totalWattage,
    ];

    const csvContent = [
      `Project: ${currentProject.name}`,
      `Schedule Scope: ${scopeName}`,
      `Generated: ${new Date().toLocaleString()}`,
      "",
      headers.join(","),
      ...rows.map((r) => r.join(",")),
      totalsRow.join(","),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${currentProject.name}_${scopeName}_Schedule.csv`.replace(/\s+/g, "_");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (!isLoaded) {
    return <div className="p-8 text-center text-sm text-muted-foreground">Loading schedules…</div>;
  }

  if (projects.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
        <FolderKanbanIcon className="size-10 text-muted-foreground/60" />
        <h3 className="mt-3 text-sm font-semibold">No projects yet</h3>
        <p className="mt-1 max-w-sm text-xs text-muted-foreground">
          Create a project and place fixtures onto a floor plan in the editor to automatically compute schedules of record.
        </p>
        <Button asChild size="sm" className="mt-4 text-xs">
          <Link href="/projects">Go to Projects</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ── Selection controls ────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border bg-card p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-start sm:items-center gap-3 w-full sm:w-auto">
          <div className="flex flex-col gap-1 w-full sm:w-auto">
            <span className="text-[11px] font-medium text-muted-foreground">Project</span>
            <Select value={selectedProjectId} onValueChange={(id) => {
              setSelectedProjectId(id);
              setSelectedFloorId("combined");
            }}>
              <SelectTrigger size="sm" className="h-8 w-full sm:w-56 text-xs">
                <FolderKanbanIcon className="mr-1.5 size-3.5 text-muted-foreground" />
                <SelectValue placeholder="Select project" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1 w-full sm:w-auto">
            <span className="text-[11px] font-medium text-muted-foreground">Schedule Scope</span>
            <Select value={selectedFloorId} onValueChange={setSelectedFloorId}>
              <SelectTrigger size="sm" className="h-8 w-full sm:w-52 text-xs">
                <LayersIcon className="mr-1.5 size-3.5 text-muted-foreground" />
                <SelectValue placeholder="Combined project" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="combined" className="text-xs font-semibold">
                  Combined Project (All Floors)
                </SelectItem>
                {floors.map((floor) => (
                  <SelectItem key={floor.id} value={floor.id} className="text-xs">
                    {floor.name} ({floor.fixtures?.length ?? 0} fixtures)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto pt-1 sm:pt-0">
          {currentProject && floors.length > 0 && (
            <Button asChild size="sm" variant="outline" className="text-xs">
              <Link href={`/projects/${currentProject.id}/floors/${floors[0].id}`}>
                Open Plan Editor
              </Link>
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleExportCsv}
            disabled={variantGroups.length === 0}
            className="text-xs"
          >
            <DownloadIcon className="size-3.5" /> Export CSV
          </Button>
          {currentProject && (
            <ExportCenterDialog
              project={currentProject}
              defaultFloorId={selectedFloorId === "combined" ? undefined : selectedFloorId}
            />
          )}
        </div>
      </div>

      {/* ── Metric Cards ──────────────────────────────────────────────── */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={LightbulbIcon}
          label="Total Physical Fixtures"
          value={String(totalQuantity)}
          hint={
            selectedFloorId === "combined"
              ? `Across ${floors.length} ${floors.length === 1 ? "floor" : "floors"}`
              : "On selected floor"
          }
        />
        <StatCard
          icon={ZapIcon}
          label="Connected Load"
          value={formatPower(totalWattage)}
          hint={`${totalWattage.toLocaleString()} W total rated power`}
        />
        <StatCard
          icon={CpuIcon}
          label="Automation Fixtures"
          value={String(totalAutomationQuantity)}
          hint={
            totalQuantity > 0
              ? `${Math.round((totalAutomationQuantity / totalQuantity) * 100)}% on automated control`
              : "0% automated"
          }
        />
        <StatCard
          icon={CalendarClockIcon}
          label="Unique Variants"
          value={String(variantGroups.length)}
          hint="Specified fixture types"
        />
      </div>

      {/* ── Breakdown Tabs ────────────────────────────────────────────── */}
      <div className="flex items-center gap-2 border-b overflow-x-auto scrollbar-none whitespace-nowrap">
        <button
          type="button"
          onClick={() => setActiveTab("variant")}
          className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
            activeTab === "variant"
              ? "border-amber-500 text-amber-600"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          Primary Schedule (By Variant)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("modelWattage")}
          className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
            activeTab === "modelWattage"
              ? "border-amber-500 text-amber-600"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          By Model & Wattage
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("finishCct")}
          className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
            activeTab === "finishCct"
              ? "border-amber-500 text-amber-600"
              : "border-transparent text-muted-foreground hover:text-foreground"
          }`}
        >
          By Finish & CCT
        </button>
        {selectedFloorId === "combined" && floors.length > 1 && (
          <button
            type="button"
            onClick={() => setActiveTab("floors")}
            className={`border-b-2 px-3 py-2 text-xs font-semibold transition-colors ${
              activeTab === "floors"
                ? "border-amber-500 text-amber-600"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            Floor Comparison
          </button>
        )}
      </div>

      {/* ── Tab Content ───────────────────────────────────────────────── */}
      {totalQuantity === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed p-12 text-center text-muted-foreground">
          <LightbulbIcon className="size-8 text-muted-foreground/60" />
          <p className="mt-2 text-sm font-semibold text-foreground">No fixtures placed yet</p>
          <p className="mt-1 text-xs">
            Open the drawing editor for this project and place fixtures on the plan to view automated schedules.
          </p>
        </div>
      ) : activeTab === "variant" ? (
        /* ── 10-Column Primary Schedule ──────────────────────────────── */
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="w-16 text-center">Sr. No.</TableHead>
                <TableHead className="w-28">Drawing Color</TableHead>
                <TableHead className="w-16 text-center">Symbol</TableHead>
                <TableHead className="min-w-44">Model</TableHead>
                <TableHead className="w-24 text-right">Wattage</TableHead>
                <TableHead className="w-28">Body Finish</TableHead>
                <TableHead className="w-24">CCT</TableHead>
                <TableHead className="w-24 text-right">Quantity</TableHead>
                <TableHead className="w-28 text-right">Auto Qty</TableHead>
                <TableHead className="w-28 text-right">Total Wattage</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {variantGroups.map((group, idx) => (
                <TableRow key={group.variantId || idx}>
                  <TableCell className="text-center font-mono text-xs text-muted-foreground">
                    {idx + 1}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2 font-mono text-[11px] uppercase">
                      <span
                        className="size-3.5 rounded-full border shadow-xs"
                        style={{ backgroundColor: group.color }}
                      />
                      <span>{group.color}</span>
                    </div>
                  </TableCell>
                  <TableCell className="text-center">
                    <div className="flex justify-center">
                      <MiniSymbol symbol={group.symbol} color={group.color} />
                    </div>
                  </TableCell>
                  <TableCell className="font-semibold text-xs text-foreground">
                    {group.model}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {group.wattage} W
                  </TableCell>
                  <TableCell className="text-xs">{group.finish}</TableCell>
                  <TableCell className="text-xs font-mono">{group.cct}</TableCell>
                  <TableCell className="text-right font-semibold text-xs tabular-nums">
                    {group.quantity}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums">
                    {group.automationQuantity > 0 ? (
                      <span className="font-medium text-amber-600">
                        {group.automationQuantity}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right font-medium text-xs tabular-nums">
                    {group.totalWattage} W
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter className="bg-muted/60 font-semibold">
              <TableRow>
                <TableCell colSpan={7} className="text-right text-xs">
                  Schedule Totals:
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">
                  {totalQuantity}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold text-amber-600">
                  {totalAutomationQuantity}
                </TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">
                  {formatPower(totalWattage)}
                </TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      ) : activeTab === "modelWattage" ? (
        /* ── Model & Wattage Breakdown ────────────────────────────────── */
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="w-16 text-center">Sr. No.</TableHead>
                <TableHead>Model</TableHead>
                <TableHead className="text-right">Unit Wattage</TableHead>
                <TableHead className="text-right">Total Quantity</TableHead>
                <TableHead className="text-right">Automation Quantity</TableHead>
                <TableHead className="text-right">Total Load</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {modelWattageGroups.map((group, idx) => (
                <TableRow key={`${group.model}-${group.wattage}`}>
                  <TableCell className="text-center font-mono text-xs text-muted-foreground">
                    {idx + 1}
                  </TableCell>
                  <TableCell className="font-semibold text-xs">{group.model}</TableCell>
                  <TableCell className="text-right text-xs tabular-nums">{group.wattage} W</TableCell>
                  <TableCell className="text-right font-semibold text-xs tabular-nums">
                    {group.quantity}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums text-amber-600">
                    {group.automationQuantity}
                  </TableCell>
                  <TableCell className="text-right font-medium text-xs tabular-nums">
                    {group.totalWattage} W
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter className="bg-muted/60 font-semibold">
              <TableRow>
                <TableCell colSpan={3} className="text-right text-xs">Totals:</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">{totalQuantity}</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold text-amber-600">{totalAutomationQuantity}</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">{formatPower(totalWattage)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      ) : activeTab === "finishCct" ? (
        /* ── Finish & CCT Breakdown ───────────────────────────────────── */
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="w-16 text-center">Sr. No.</TableHead>
                <TableHead>Body Finish</TableHead>
                <TableHead>Color Temperature (CCT)</TableHead>
                <TableHead className="text-right">Total Quantity</TableHead>
                <TableHead className="text-right">Automation Quantity</TableHead>
                <TableHead className="text-right">Total Load</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {finishCctGroups.map((group, idx) => (
                <TableRow key={`${group.finish}-${group.cct}`}>
                  <TableCell className="text-center font-mono text-xs text-muted-foreground">
                    {idx + 1}
                  </TableCell>
                  <TableCell className="font-semibold text-xs">{group.finish}</TableCell>
                  <TableCell className="text-xs font-mono">{group.cct}</TableCell>
                  <TableCell className="text-right font-semibold text-xs tabular-nums">
                    {group.quantity}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums text-amber-600">
                    {group.automationQuantity}
                  </TableCell>
                  <TableCell className="text-right font-medium text-xs tabular-nums">
                    {group.totalWattage} W
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter className="bg-muted/60 font-semibold">
              <TableRow>
                <TableCell colSpan={3} className="text-right text-xs">Totals:</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">{totalQuantity}</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold text-amber-600">{totalAutomationQuantity}</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">{formatPower(totalWattage)}</TableCell>
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      ) : (
        /* ── Floor-by-Floor Comparison ───────────────────────────────── */
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 hover:bg-muted/50">
                <TableHead className="w-16 text-center">Sr. No.</TableHead>
                <TableHead>Floor Name</TableHead>
                <TableHead className="text-right">Fixtures</TableHead>
                <TableHead className="text-right">Automated Fixtures</TableHead>
                <TableHead className="text-right">Connected Load</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {metrics?.floorMetrics.map((fl, idx) => (
                <TableRow key={fl.floorId}>
                  <TableCell className="text-center font-mono text-xs text-muted-foreground">
                    {idx + 1}
                  </TableCell>
                  <TableCell className="font-semibold text-xs">{fl.floorName}</TableCell>
                  <TableCell className="text-right font-semibold text-xs tabular-nums">
                    {fl.totalQuantity}
                  </TableCell>
                  <TableCell className="text-right text-xs tabular-nums text-amber-600">
                    {fl.totalAutomationQuantity}
                  </TableCell>
                  <TableCell className="text-right font-medium text-xs tabular-nums">
                    {formatPower(fl.totalWattage)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setSelectedFloorId(fl.floorId)}
                      className="text-xs"
                    >
                      View Floor Schedule
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter className="bg-muted/60 font-semibold">
              <TableRow>
                <TableCell colSpan={2} className="text-right text-xs">All Floors Total:</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">{totalQuantity}</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold text-amber-600">{totalAutomationQuantity}</TableCell>
                <TableCell className="text-right text-xs tabular-nums font-bold">{formatPower(totalWattage)}</TableCell>
                <TableCell />
              </TableRow>
            </TableFooter>
          </Table>
        </div>
      )}
    </div>
  );
}
