"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FixtureSymbol } from "@/components/editor/fixture-symbol";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { FixtureInstance, SymbolType } from "@/lib/editor/types";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CopyIcon,
  CpuIcon,
  EditIcon,
  FilterIcon,
  LightbulbIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  Trash2Icon,
} from "lucide-react";

const CCT_OPTIONS = ["2700K", "3000K", "3500K", "4000K", "5000K", "6500K"];
const SYMBOL_OPTIONS: { value: SymbolType; label: string }[] = [
  { value: "downlight", label: "Downlight" },
  { value: "spot", label: "Spotlight" },
  { value: "batten", label: "Linear Batten" },
  { value: "emergency", label: "Emergency Sign" },
  { value: "flood", label: "Floodlight" },
];

const COMMON_FAMILIES = [
  "Downlights",
  "Track & Spotlights",
  "Linear Luminaires",
  "Emergency & Safety",
  "Exterior & Facade",
  "Pendants & Decorative",
  "Cove & Indirect",
];

interface FixtureFormState {
  family: string;
  model: string;
  description: string;
  wattage: number;
  finish: string;
  cct: string;
  color: string;
  symbol: SymbolType;
  imageUrl: string;
  automationEligible: boolean;
}

const DEFAULT_FORM_STATE: FixtureFormState = {
  family: "Downlights",
  model: "",
  description: "",
  wattage: 10,
  finish: "White",
  cct: "3000K",
  color: "#F59E0B",
  symbol: "downlight",
  imageUrl: "",
  automationEligible: true,
};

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

export function FixturesView() {
  const {
    fixtures,
    families,
    addFixture,
    updateFixture,
    duplicateFixture,
    archiveFixture,
    deleteFixture,
    resetToDefaults,
  } = useFixtureLibrary();

  // Filters
  const [search, setSearch] = React.useState("");
  const [familyFilter, setFamilyFilter] = React.useState<string>("all");
  const [symbolFilter, setSymbolFilter] = React.useState<string>("all");
  const [statusFilter, setStatusFilter] = React.useState<"active" | "archived" | "all">("active");
  const [automationFilter, setAutomationFilter] = React.useState<"all" | "yes" | "no">("all");

  // Dialog states
  const [addDialogOpen, setAddDialogOpen] = React.useState(false);
  const [editFixture, setEditFixture] = React.useState<FixtureLibraryEntry | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<FixtureLibraryEntry | null>(null);

  // Form state
  const [form, setForm] = React.useState<FixtureFormState>(DEFAULT_FORM_STATE);

  const resetForm = () => setForm(DEFAULT_FORM_STATE);

  const openAdd = () => {
    resetForm();
    setAddDialogOpen(true);
  };

  const openEdit = (entry: FixtureLibraryEntry) => {
    setForm({
      family: entry.family,
      model: entry.model,
      description: entry.description,
      wattage: entry.wattage,
      finish: entry.finish,
      cct: entry.cct,
      color: entry.color,
      symbol: entry.symbol,
      imageUrl: entry.imageUrl || "",
      automationEligible: entry.automationEligible,
    });
    setEditFixture(entry);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.model.trim()) return;

    addFixture({
      family: form.family.trim() || "General",
      model: form.model.trim(),
      description: form.description.trim() || `${form.model} · ${form.finish}`,
      wattage: Math.max(0.1, Number(form.wattage) || 0),
      finish: form.finish.trim() || "White",
      cct: form.cct,
      color: form.color,
      symbol: form.symbol,
      imageUrl: form.imageUrl.trim() || undefined,
      automationEligible: form.automationEligible,
    });

    setAddDialogOpen(false);
    resetForm();
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editFixture || !form.model.trim()) return;

    updateFixture(editFixture.id, {
      family: form.family.trim() || "General",
      model: form.model.trim(),
      description: form.description.trim() || `${form.model} · ${form.finish}`,
      wattage: Math.max(0.1, Number(form.wattage) || 0),
      finish: form.finish.trim() || "White",
      cct: form.cct,
      color: form.color,
      symbol: form.symbol,
      imageUrl: form.imageUrl.trim() || undefined,
      automationEligible: form.automationEligible,
    });

    setEditFixture(null);
  };

  // Filtered fixtures
  const filteredFixtures = React.useMemo(() => {
    return fixtures.filter((f) => {
      // Status
      if (statusFilter === "active" && f.isArchived) return false;
      if (statusFilter === "archived" && !f.isArchived) return false;

      // Family
      if (familyFilter !== "all" && f.family !== familyFilter) return false;

      // Symbol
      if (symbolFilter !== "all" && f.symbol !== symbolFilter) return false;

      // Automation
      if (automationFilter === "yes" && !f.automationEligible) return false;
      if (automationFilter === "no" && f.automationEligible) return false;

      // Search
      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          f.model.toLowerCase().includes(q) ||
          f.family.toLowerCase().includes(q) ||
          f.description.toLowerCase().includes(q) ||
          f.finish.toLowerCase().includes(q) ||
          f.cct.toLowerCase().includes(q) ||
          f.symbol.toLowerCase().includes(q);
        if (!match) return false;
      }

      return true;
    });
  }, [fixtures, search, familyFilter, symbolFilter, statusFilter, automationFilter]);

  const activeCount = fixtures.filter((f) => !f.isArchived).length;
  const archivedCount = fixtures.filter((f) => f.isArchived).length;

  return (
    <div className="flex flex-col gap-5">
      {/* ── Top controls bar ────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <SearchIcon className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search model, family, CCT..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 pl-9 text-xs"
            />
          </div>

          <Select value={familyFilter} onValueChange={setFamilyFilter}>
            <SelectTrigger size="sm" className="h-9 w-40 text-xs">
              <FilterIcon className="mr-1.5 size-3.5 text-muted-foreground" />
              <SelectValue placeholder="All Families" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Families ({fixtures.length})
              </SelectItem>
              {families.map((fam) => (
                <SelectItem key={fam} value={fam} className="text-xs">
                  {fam}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={symbolFilter} onValueChange={setSymbolFilter}>
            <SelectTrigger size="sm" className="h-9 w-36 text-xs">
              <SelectValue placeholder="All Symbols" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Symbols
              </SelectItem>
              {SYMBOL_OPTIONS.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="text-xs">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={automationFilter} onValueChange={(v) => setAutomationFilter(v as "all" | "yes" | "no")}>
            <SelectTrigger size="sm" className="h-9 w-36 text-xs">
              <SelectValue placeholder="Automation" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Controls
              </SelectItem>
              <SelectItem value="yes" className="text-xs">
                Automation Eligible
              </SelectItem>
              <SelectItem value="no" className="text-xs">
                Standard Only
              </SelectItem>
            </SelectContent>
          </Select>

          <div className="flex rounded-lg border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => setStatusFilter("active")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                statusFilter === "active"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Active ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("archived")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                statusFilter === "archived"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Archived ({archivedCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("all")}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                statusFilter === "all"
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({fixtures.length})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={resetToDefaults}
            title="Reset library to default starter catalog"
            className="text-xs"
          >
            <RotateCcwIcon className="size-3.5" /> Reset Starter Set
          </Button>
          <Button type="button" size="sm" onClick={openAdd} className="text-xs">
            <PlusIcon className="size-4" /> Add Fixture
          </Button>
        </div>
      </div>

      {/* ── Table / Catalog List ────────────────────────────────────── */}
      <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="w-12 text-center">Symbol</TableHead>
              <TableHead className="w-48">Model & Family</TableHead>
              <TableHead className="w-24">Wattage</TableHead>
              <TableHead className="w-28">Body Finish</TableHead>
              <TableHead className="w-24">CCT</TableHead>
              <TableHead className="w-28">Drawing Color</TableHead>
              <TableHead className="w-32">Automation</TableHead>
              <TableHead className="w-24 text-center">Status</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredFixtures.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="h-44 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center justify-center gap-2 text-muted-foreground">
                    <LightbulbIcon className="size-8 text-muted-foreground/60" />
                    <p className="text-sm font-medium text-foreground">
                      No fixtures found
                    </p>
                    <p className="text-xs">
                      {search || familyFilter !== "all" || symbolFilter !== "all"
                        ? "Try adjusting your search query or filters to locate luminaires."
                        : "Your fixture library is currently empty. Add your first luminaire variant to get started."}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={openAdd}
                      className="mt-2 text-xs"
                    >
                      <PlusIcon className="size-3.5" /> Add New Fixture
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              filteredFixtures.map((fixture) => (
                <TableRow
                  key={fixture.id}
                  className={fixture.isArchived ? "opacity-60" : undefined}
                >
                  <TableCell className="text-center">
                    <div className="flex justify-center">
                      <MiniSymbol
                        symbol={fixture.symbol}
                        color={fixture.color}
                      />
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col">
                      <span className="font-semibold text-foreground text-xs">
                        {fixture.model}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {fixture.family}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="tabular-nums font-medium text-xs">
                    {fixture.wattage} W
                  </TableCell>
                  <TableCell className="text-xs">{fixture.finish}</TableCell>
                  <TableCell className="text-xs font-mono">{fixture.cct}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5 font-mono text-[11px] uppercase">
                      <span
                        className="size-3.5 rounded-full border shadow-xs"
                        style={{ backgroundColor: fixture.color }}
                      />
                      <span>{fixture.color}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    {fixture.automationEligible ? (
                      <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 text-[10px] text-amber-700">
                        <CpuIcon className="size-2.5" /> Eligible
                      </Badge>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">Standard</span>
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    {fixture.isArchived ? (
                      <Badge variant="secondary" className="text-[10px]">
                        Archived
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700">
                        Active
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => openEdit(fixture)}
                        title="Edit variant"
                      >
                        <EditIcon className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => duplicateFixture(fixture.id)}
                        title="Duplicate variant"
                      >
                        <CopyIcon className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        onClick={() => archiveFixture(fixture.id, !fixture.isArchived)}
                        title={fixture.isArchived ? "Unarchive fixture" : "Archive fixture"}
                      >
                        {fixture.isArchived ? (
                          <ArchiveRestoreIcon className="size-3.5" />
                        ) : (
                          <ArchiveIcon className="size-3.5" />
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setDeleteTarget(fixture)}
                        title="Delete permanently"
                      >
                        <Trash2Icon className="size-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* ── Add / Edit Dialog ────────────────────────────────────────── */}
      <Dialog
        open={addDialogOpen || editFixture !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAddDialogOpen(false);
            setEditFixture(null);
            resetForm();
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editFixture ? "Edit Luminaire Variant" : "Add Luminaire Variant"}
            </DialogTitle>
            <DialogDescription>
              Configure the electrical, photometric and drawing properties for this luminaire.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={editFixture ? handleEditSubmit : handleAddSubmit}
            className="flex flex-col gap-4 py-1"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-family">Family / Category</Label>
                <Input
                  id="fix-family"
                  value={form.family}
                  onChange={(e) => setForm({ ...form, family: e.target.value })}
                  placeholder="e.g. Downlights"
                  list="family-suggestions"
                  required
                />
                <datalist id="family-suggestions">
                  {COMMON_FAMILIES.map((fam) => (
                    <option key={fam} value={fam} />
                  ))}
                </datalist>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-model">Model Name</Label>
                <Input
                  id="fix-model"
                  value={form.model}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  placeholder="e.g. DL-12W Pro"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-wattage">Rated Wattage (W)</Label>
                <Input
                  id="fix-wattage"
                  type="number"
                  step="0.5"
                  min="0.1"
                  value={form.wattage}
                  onChange={(e) => setForm({ ...form, wattage: Number(e.target.value) })}
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-finish">Body Finish</Label>
                <Input
                  id="fix-finish"
                  value={form.finish}
                  onChange={(e) => setForm({ ...form, finish: e.target.value })}
                  placeholder="e.g. Matte White"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-cct">CCT (Kelvin)</Label>
                <Select
                  value={form.cct}
                  onValueChange={(val) => setForm({ ...form, cct: val })}
                >
                  <SelectTrigger id="fix-cct" className="text-xs">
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
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-symbol">Symbol Type</Label>
                <Select
                  value={form.symbol}
                  onValueChange={(val) => setForm({ ...form, symbol: val as SymbolType })}
                >
                  <SelectTrigger id="fix-symbol" className="text-xs">
                    <SelectValue placeholder="Symbol" />
                  </SelectTrigger>
                  <SelectContent>
                    {SYMBOL_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value} className="text-xs">
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="fix-color">Drawing Symbol Color</Label>
              <div className="flex items-center gap-2">
                <input
                  id="fix-color"
                  type="color"
                  value={form.color}
                  onChange={(e) => setForm({ ...form, color: e.target.value })}
                  className="size-8 cursor-pointer rounded-md border bg-card p-1"
                />
                <Input
                  value={form.color}
                  onChange={(e) => setForm({ ...form, color: e.target.value })}
                  className="font-mono text-xs uppercase"
                  placeholder="#F59E0B"
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border bg-muted/20 p-3">
              <div>
                <Label htmlFor="fix-automation" className="cursor-pointer text-xs font-semibold">
                  Automation Eligible
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Luminaires of this variant can be assigned to automated control circuits.
                </p>
              </div>
              <input
                id="fix-automation"
                type="checkbox"
                checked={form.automationEligible}
                onChange={(e) => setForm({ ...form, automationEligible: e.target.checked })}
                className="size-4 cursor-pointer accent-amber-500"
              />
            </div>

            <DialogFooter className="mt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAddDialogOpen(false);
                  setEditFixture(null);
                  resetForm();
                }}
              >
                Cancel
              </Button>
              <Button type="submit">
                {editFixture ? "Save Changes" : "Create Fixture"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation Dialog ────────────────────────────────── */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Luminaire</DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently remove{" "}
              <strong className="text-foreground">{deleteTarget?.model}</strong> from the
              fixture library? Existing placed fixtures on floor plans will keep their
              coordinates.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (deleteTarget) {
                  deleteFixture(deleteTarget.id);
                  setDeleteTarget(null);
                }
              }}
            >
              Delete Luminaire
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
