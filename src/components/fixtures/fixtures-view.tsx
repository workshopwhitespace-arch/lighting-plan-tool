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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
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
import { FixtureImage } from "@/components/fixtures/fixture-image";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import {
  handleFixtureImageError,
  resolveFixtureImageUrl,
  useFixtureImages,
} from "@/hooks/use-fixture-images";
import {
  FIXTURE_SERIES,
  formatWattages,
  SYMBOL_OPTIONS,
  type FixtureLibraryEntry,
  type FixtureSeries,
} from "@/lib/fixtures/library";
import {
  formatWattagesWithLabels,
  parseWattageInput,
} from "@/lib/fixtures/wattage";
import {
  subscribeToSyncStatus,
  getSyncStatusSnapshot,
  enqueueFixtureSync,
} from "@/lib/fixtures/fixture-image-sync-queue";
import {
  deleteFixtureImage,
  getFixtureImage,
  saveFixtureImage,
  validateFixtureImageFile,
} from "@/lib/fixtures/fixture-images";
import { deleteFixtureImageFromCloud } from "@/lib/supabase/storage";
import type { FixtureInstance, SymbolType } from "@/lib/editor/types";
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckCircle2Icon,
  ChevronDownIcon,
  CloudOffIcon,
  CopyIcon,
  EditIcon,
  FilterIcon,
  ImageIcon,
  LaptopIcon,
  LightbulbIcon,
  Loader2Icon,
  PlusIcon,
  SearchIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
} from "lucide-react";

const WATTAGE_PRESETS = [3, 7, 9, 12, 18, 24] as const;

/** Neutral colour used for library symbol previews (drawing colour is editor-side). */
const LIBRARY_SYMBOL_COLOR = "#475569";

interface FixtureFormState {
  model: string;
  series: FixtureSeries | "";
  symbol: SymbolType | "";
  wattages: number[];
  wattageLabels: Record<number, string>;
}

const DEFAULT_FORM_STATE: FixtureFormState = {
  model: "",
  series: "",
  symbol: "",
  wattages: [],
  wattageLabels: {},
};

function MiniSymbol({ symbol }: { symbol: SymbolType }) {
  const fixture: FixtureInstance = {
    id: "preview",
    typeId: "preview",
    model: "",
    wattage: 0,
    finish: "",
    cct: "",
    color: LIBRARY_SYMBOL_COLOR,
    symbol,
    x: 0,
    y: 0,
  };
  return (
    <svg
      viewBox="-18 -18 36 36"
      className="size-8 shrink-0 rounded border bg-card p-0.5"
      aria-hidden="true"
    >
      <FixtureSymbol fixture={fixture} selected={false} />
    </svg>
  );
}

export function FixturesView() {
  const {
    fixtures,
    series,
    isSyncing,
    addFixture,
    updateFixture,
    duplicateFixture,
    archiveFixture,
    deleteFixture,
  } = useFixtureLibrary();
  const { images, refresh: refreshImages } = useFixtureImages();

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      (window as unknown as { __runFixtureImageSync?: () => Promise<unknown> }).__runFixtureImageSync = async () => {
        try {
          const { repairAndSyncAllFixtureImages } = await import(
            "@/lib/repositories/fixtures-repository"
          );
          return await repairAndSyncAllFixtureImages();
        } catch (err) {
          console.warn("Fixture image sync error:", err);
          return null;
        }
      };
    }
  }, []);

  // Filters
  const [search, setSearch] = React.useState("");
  const [seriesFilter, setSeriesFilter] = React.useState<string>("all");
  const [symbolFilter, setSymbolFilter] = React.useState<string>("all");
  const [statusFilter, setStatusFilter] = React.useState<
    "active" | "archived" | "all"
  >("active");

  // Table wattage selection (per fixture id)
  const [selectedTableWattages, setSelectedTableWattages] = React.useState<
    Record<string, number>
  >({});

  // Cloud sync status snapshot
  const syncSnapshot = React.useSyncExternalStore(
    subscribeToSyncStatus,
    getSyncStatusSnapshot,
    getSyncStatusSnapshot,
  );
  const syncStatus = syncSnapshot.status;

  // Dialog states
  const [addDialogOpen, setAddDialogOpen] = React.useState(false);
  const [editFixture, setEditFixture] = React.useState<FixtureLibraryEntry | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] =
    React.useState<FixtureLibraryEntry | null>(null);

  // Form state
  const [form, setForm] = React.useState<FixtureFormState>(DEFAULT_FORM_STATE);
  const [wattageOpen, setWattageOpen] = React.useState(false);
  const [customWattage, setCustomWattage] = React.useState("");
  const [imageFile, setImageFile] = React.useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = React.useState<string | null>(null);
  const [imageRemoved, setImageRemoved] = React.useState(false);
  const [imageError, setImageError] = React.useState<string | null>(null);
  const [formError, setFormError] = React.useState<string | null>(null);
  const [isFormSaving, setIsFormSaving] = React.useState(false);
  const imageInputRef = React.useRef<HTMLInputElement | null>(null);
  // Blob URL created for the locally selected file. Kept in state (not a ref)
  // so the cleanup effect can revoke exactly the URL it owns, without touching
  // blob URLs owned by the shared image cache.
  const [ownedPreviewUrl, setOwnedPreviewUrl] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!ownedPreviewUrl) {
      return;
    }
    return () => {
      URL.revokeObjectURL(ownedPreviewUrl);
    };
  }, [ownedPreviewUrl]);

  const resetForm = React.useCallback(() => {
    setForm(DEFAULT_FORM_STATE);
    setWattageOpen(false);
    setCustomWattage("");
    setImageFile(null);
    setImagePreviewUrl(null);
    setOwnedPreviewUrl(null);
    setImageRemoved(false);
    setImageError(null);
    setFormError(null);
    setIsFormSaving(false);
  }, []);

  const openAdd = () => {
    resetForm();
    setEditFixture(null);
    setAddDialogOpen(true);
  };

  const openEdit = (entry: FixtureLibraryEntry) => {
    resetForm();
    setForm({
      model: entry.model,
      series: entry.series,
      symbol: entry.symbol,
      wattages: [...entry.wattages],
      wattageLabels: entry.wattageLabels ? { ...entry.wattageLabels } : {},
    });
    setImagePreviewUrl(resolveFixtureImageUrl(entry, images));
    setEditFixture(entry);
  };

  const closeDialog = () => {
    setAddDialogOpen(false);
    setEditFixture(null);
    resetForm();
  };

  const toggleWattage = (wattage: number) => {
    setForm((current) => {
      const has = current.wattages.includes(wattage);
      if (has) {
        const nextLabels = { ...current.wattageLabels };
        delete nextLabels[wattage];
        return {
          ...current,
          wattages: current.wattages.filter((value) => value !== wattage),
          wattageLabels: nextLabels,
        };
      }
      return {
        ...current,
        wattages: [...current.wattages, wattage],
      };
    });
  };

  const addCustomWattage = () => {
    const parsed = parseWattageInput(customWattage);
    if (!parsed) {
      setFormError("Enter a valid wattage (e.g. 14W or 7x2W).");
      return;
    }
    setForm((current) => {
      const has = current.wattages.includes(parsed.total);
      const nextWattages = has ? current.wattages : [...current.wattages, parsed.total];
      const nextLabels = { ...current.wattageLabels };
      if (parsed.isMultiplication) {
        nextLabels[parsed.total] = parsed.label;
      }
      return {
        ...current,
        wattages: nextWattages,
        wattageLabels: nextLabels,
      };
    });
    setCustomWattage("");
    setFormError(null);
  };

  const handleImageFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) {
      return;
    }
    const validation = validateFixtureImageFile(file);
    if (!validation.ok) {
      setImageError(validation.error);
      return;
    }
    const url = URL.createObjectURL(file);
    setOwnedPreviewUrl(url);
    setImageFile(file);
    setImagePreviewUrl(url);
    setImageRemoved(false);
    setImageError(null);
  };

  const handleRemoveImage = () => {
    setImageFile(null);
    setImagePreviewUrl(null);
    setOwnedPreviewUrl(null);
    setImageRemoved(true);
    setImageError(null);
  };

  const validateForm = (): boolean => {
    if (!form.model.trim()) {
      setFormError("Model name is required.");
      return false;
    }
    if (!form.series) {
      setFormError("Please select a series.");
      return false;
    }
    if (!form.symbol) {
      setFormError("Please select a symbol.");
      return false;
    }
    setFormError(null);
    return true;
  };

  const handleAddSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!validateForm()) {
      return;
    }

    setIsFormSaving(true);
    setFormError(null);
    try {
      const created = await addFixture({
        series: form.series as FixtureSeries,
        model: form.model.trim(),
        wattages: form.wattages,
        wattageLabels:
          Object.keys(form.wattageLabels).length > 0
            ? form.wattageLabels
            : undefined,
        symbol: form.symbol as SymbolType,
      });

      if (imageFile) {
        try {
          await saveFixtureImage(created.id, imageFile, imageFile.type, form.model.trim());
          await refreshImages();
          // Background upload to Supabase cloud storage & database
          enqueueFixtureSync(created.id, "upsert");
        } catch (error) {
          setImageError(
            error instanceof Error
              ? error.message
              : "The image could not be saved locally.",
          );
          setIsFormSaving(false);
          return;
        }
      }

      closeDialog();
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Failed to add fixture.",
      );
    } finally {
      setIsFormSaving(false);
    }
  };

  const handleEditSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editFixture || !validateForm()) {
      return;
    }

    const patch: {
      series: FixtureSeries;
      model: string;
      wattages: number[];
      wattageLabels?: Record<number, string>;
      symbol: SymbolType;
      imageUrl?: string;
    } = {
      series: form.series as FixtureSeries,
      model: form.model.trim(),
      wattages: form.wattages,
      wattageLabels:
        Object.keys(form.wattageLabels).length > 0
          ? form.wattageLabels
          : undefined,
      symbol: form.symbol as SymbolType,
    };

    if (imageRemoved && !imageFile) {
      patch.imageUrl = undefined;
    } else if (imageFile) {
      // A locally uploaded image replaces any legacy remote URL.
      patch.imageUrl = undefined;
    }

    setIsFormSaving(true);
    setFormError(null);
    try {
      // Save or remove image first so cloud sync sees the updated local image
      try {
        if (imageFile) {
          await saveFixtureImage(editFixture.id, imageFile, imageFile.type, form.model.trim());
          await refreshImages();
        } else if (imageRemoved) {
          await deleteFixtureImage(editFixture.id);
          if (editFixture.imageUrl) {
            await deleteFixtureImageFromCloud(editFixture.imageUrl);
          }
          await refreshImages();
        }
      } catch (error) {
        setImageError(
          error instanceof Error
            ? error.message
            : "The image change could not be saved locally.",
        );
        setIsFormSaving(false);
        return;
      }

      const updated = await updateFixture(editFixture.id, patch);
      if (!updated) {
        setFormError("Could not update fixture. Please try again.");
        setIsFormSaving(false);
        return;
      }

      closeDialog();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : "The fixture updates could not be saved to the database.",
      );
    } finally {
      setIsFormSaving(false);
    }
  };

  const handleDuplicate = async (entry: FixtureLibraryEntry) => {
    const duplicated = duplicateFixture(entry.id);
    if (!duplicated) {
      return;
    }
    try {
      const blob =
        (await getFixtureImage(entry.id)) ||
        (entry.model ? await getFixtureImage(entry.model) : null);
      if (blob) {
        await saveFixtureImage(duplicated.id, blob, blob.type, duplicated.model);
        await refreshImages();
        enqueueFixtureSync(duplicated.id, "upsert");
      }
    } catch (error) {
      console.warn("Could not copy fixture image:", error);
    }
  };

  const [deleteError, setDeleteError] = React.useState<string | null>(null);
  const [isDeleting, setIsDeleting] = React.useState(false);

  const handleDelete = async () => {
    if (!deleteTarget) {
      return;
    }
    const id = deleteTarget.id;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      const ok = await deleteFixture(id);
      if (!ok) {
        setDeleteError("Could not delete fixture from cloud database. Please verify your connection.");
        setIsDeleting(false);
        return;
      }
      setDeleteTarget(null);
      await deleteFixtureImage(id);
      await refreshImages();
    } catch (error) {
      console.warn("Could not remove fixture image:", error);
      setDeleteError(error instanceof Error ? error.message : "Failed to delete fixture.");
    } finally {
      setIsDeleting(false);
    }
  };

  // Filtered fixtures
  const filteredFixtures = React.useMemo(() => {
    return fixtures.filter((fixture) => {
      if (statusFilter === "active" && fixture.isArchived) return false;
      if (statusFilter === "archived" && !fixture.isArchived) return false;

      if (seriesFilter !== "all" && fixture.series !== seriesFilter) return false;
      if (symbolFilter !== "all" && fixture.symbol !== symbolFilter) return false;

      if (search.trim()) {
        const query = search.toLowerCase();
        const match =
          fixture.model.toLowerCase().includes(query) ||
          fixture.series.toLowerCase().includes(query) ||
          fixture.family.toLowerCase().includes(query) ||
          fixture.description.toLowerCase().includes(query) ||
          fixture.symbol.toLowerCase().includes(query) ||
          formatWattages(fixture.wattages, fixture.wattageLabels).toLowerCase().includes(query);
        if (!match) return false;
      }

      return true;
    });
  }, [fixtures, search, seriesFilter, symbolFilter, statusFilter]);

  const activeCount = fixtures.filter((fixture) => !fixture.isArchived).length;
  const archivedCount = fixtures.filter((fixture) => fixture.isArchived).length;
  const dialogOpen = addDialogOpen || editFixture !== null;

  return (
    <div className="flex flex-col gap-5">
      {/* ── Top controls bar ────────────────────────────────────────── */}
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <SearchIcon className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Search model, series, wattage..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-9 pl-9 text-xs w-full"
            />
          </div>

          <Select value={seriesFilter} onValueChange={setSeriesFilter}>
            <SelectTrigger size="sm" className="h-9 w-full sm:w-44 text-xs" aria-label="Filter by series">
              <FilterIcon className="mr-1.5 size-3.5 text-muted-foreground" />
              <SelectValue placeholder="All Series" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Series ({fixtures.length})
              </SelectItem>
              {series.map((seriesName) => (
                <SelectItem key={seriesName} value={seriesName} className="text-xs">
                  {seriesName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={symbolFilter} onValueChange={setSymbolFilter}>
            <SelectTrigger size="sm" className="h-9 w-full sm:w-44 text-xs" aria-label="Filter by symbol">
              <SelectValue placeholder="All Symbols" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-xs">
                All Symbols
              </SelectItem>
              {SYMBOL_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value} className="text-xs">
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex flex-wrap sm:flex-nowrap rounded-lg border bg-muted/40 p-0.5">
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

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border bg-card text-xs font-medium"
            role="status"
            aria-label={`Sync status: ${syncStatus}`}
          >
            {syncStatus === "syncing" && (
              <>
                <Loader2Icon className="size-3.5 animate-spin text-amber-500" />
                <span className="text-muted-foreground">Syncing...</span>
              </>
            )}
            {syncStatus === "synced" && (
              <>
                <CheckCircle2Icon className="size-3.5 text-emerald-600" />
                <span className="text-emerald-700">Synced</span>
              </>
            )}
            {syncStatus === "failed" && (
              <>
                <CloudOffIcon className="size-3.5 text-rose-500" />
                <span className="text-rose-600">Sync Failed</span>
              </>
            )}
            {syncStatus === "local" && (
              <>
                <LaptopIcon className="size-3.5 text-muted-foreground" />
                <span className="text-muted-foreground">Local Mode</span>
              </>
            )}
          </div>
          <Button type="button" size="sm" onClick={openAdd} className="text-xs w-full sm:w-auto">
            <PlusIcon className="size-4" /> Add Fixture
          </Button>
        </div>
      </div>

      {/* ── Table / Catalog List ────────────────────────────────────── */}
      <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead className="w-16 text-center">Image</TableHead>
              <TableHead className="w-14 text-center">Symbol</TableHead>
              <TableHead>Model</TableHead>
              <TableHead className="w-44">Series</TableHead>
              <TableHead className="w-44">Wattage</TableHead>
              <TableHead className="w-24 text-center">Status</TableHead>
              <TableHead className="w-36 text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredFixtures.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="h-44 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center justify-center gap-2 text-muted-foreground">
                    {isSyncing && fixtures.length === 0 ? (
                      <>
                        <Loader2Icon className="size-8 animate-spin text-amber-500" />
                        <p className="text-sm font-medium text-foreground">
                          Syncing fixture library...
                        </p>
                        <p className="text-xs">
                          Loading your saved luminaires from Supabase Cloud.
                        </p>
                      </>
                    ) : (
                      <>
                        <LightbulbIcon className="size-8 text-muted-foreground/60" />
                        <p className="text-sm font-medium text-foreground">
                          No fixtures found
                        </p>
                        <p className="text-xs">
                          {search ||
                          seriesFilter !== "all" ||
                          symbolFilter !== "all" ||
                          fixtures.length > 0
                            ? "Try adjusting your search query or filters to locate luminaires."
                            : "Your fixture library is currently empty. Add your first luminaire to get started."}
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
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ) : (
              filteredFixtures.map((fixture) => {
                const imageSrc = resolveFixtureImageUrl(fixture, images);
                return (
                  <TableRow
                    key={fixture.id}
                    className={fixture.isArchived ? "opacity-60" : undefined}
                  >
                        <TableCell>
                          <div className="flex justify-center">
                            <FixtureImage
                              src={imageSrc}
                              alt={fixture.model}
                              className="size-10 rounded-md border bg-white p-0.5"
                              onError={() =>
                                handleFixtureImageError(
                                  fixture.id,
                                  fixture.imageUrl,
                                  fixture.model,
                                )
                              }
                            />
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex justify-center">
                            <MiniSymbol symbol={fixture.symbol} />
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex min-w-0 flex-col">
                            <span className="truncate text-xs font-semibold text-foreground">
                              {fixture.model}
                            </span>
                            <span className="truncate text-[11px] text-muted-foreground">
                              {fixture.description}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className="text-[10px]">
                            {fixture.series}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs font-medium">
                          {fixture.wattages.length > 0 ? (() => {
                            const selectedVal = selectedTableWattages[fixture.id];
                            const activeWattage =
                              selectedVal !== undefined && fixture.wattages.includes(selectedVal)
                                ? selectedVal
                                : fixture.wattages[0];
                            return (
                              <Select
                                value={activeWattage !== undefined ? String(activeWattage) : undefined}
                                onValueChange={(value) =>
                                  setSelectedTableWattages((current) => ({
                                    ...current,
                                    [fixture.id]: Number(value),
                                  }))
                                }
                              >
                                <SelectTrigger
                                  size="sm"
                                  className="h-7 w-24 text-xs font-medium tabular-nums"
                                  aria-label={`Wattage for ${fixture.model}`}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {fixture.wattages.map((wattage) => (
                                    <SelectItem
                                      key={wattage}
                                      value={String(wattage)}
                                      className="text-xs tabular-nums"
                                    >
                                      {fixture.wattageLabels?.[wattage] ?? `${wattage} W`}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            );
                          })() : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {fixture.isArchived ? (
                            <Badge variant="secondary" className="text-[10px]">
                              Archived
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                            >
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
                              title="Edit fixture"
                            >
                              <EditIcon className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              onClick={() => void handleDuplicate(fixture)}
                              title="Duplicate fixture"
                            >
                              <CopyIcon className="size-3.5" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              onClick={() =>
                                archiveFixture(fixture.id, !fixture.isArchived)
                              }
                              title={
                                fixture.isArchived
                                  ? "Unarchive fixture"
                                  : "Archive fixture"
                              }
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
                    );
                  })
                )}
          </TableBody>
        </Table>
      </div>

      {/* ── Add / Edit Dialog ────────────────────────────────────────── */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeDialog();
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editFixture ? "Edit Fixture" : "Add Fixture"}</DialogTitle>
            <DialogDescription>
              Manage the model, series, wattage variants and product image.
              Body finish and CCT are chosen when placing the fixture in the
              lighting plan editor.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={editFixture ? handleEditSubmit : handleAddSubmit}
            className="flex flex-col gap-4 py-1"
          >
            {/* Product image */}
            <div className="space-y-2">
              <Label className="text-xs">Product image</Label>
              <div className="flex gap-3">
                <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted/20">
                  {imagePreviewUrl ? (
                    <FixtureImage
                      src={imagePreviewUrl}
                      alt={form.model || "Fixture preview"}
                      className="h-full w-full p-1"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-1 text-muted-foreground">
                      <ImageIcon className="size-6 opacity-60" />
                      <span className="text-[10px]">No image</span>
                    </div>
                  )}
                </div>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    PNG or WebP, up to 2 MB. The image is stored locally and
                    stays available after refresh. Aspect ratio is preserved.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => imageInputRef.current?.click()}
                      className="h-7 text-xs"
                    >
                      <UploadIcon className="size-3.5" />
                      {imagePreviewUrl ? "Replace" : "Upload"}
                    </Button>
                    {imagePreviewUrl && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={handleRemoveImage}
                        className="h-7 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <XIcon className="size-3.5" /> Remove
                      </Button>
                    )}
                  </div>
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/png,image/webp"
                    className="hidden"
                    onChange={handleImageFile}
                    data-testid="fixture-image-input"
                  />
                  {imageError && (
                    <p className="text-[11px] text-destructive">{imageError}</p>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-model">Model name</Label>
                <Input
                  id="fix-model"
                  value={form.model}
                  onChange={(event) =>
                    setForm({ ...form, model: event.target.value })
                  }
                  placeholder="e.g. DL-12W Pro"
                  required
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-series">Series</Label>
                <Select
                  value={form.series || undefined}
                  onValueChange={(value) =>
                    setForm({ ...form, series: value as FixtureSeries })
                  }
                >
                  <SelectTrigger id="fix-series" className="text-xs">
                    <SelectValue placeholder="Select Series" />
                  </SelectTrigger>
                  <SelectContent>
                    {FIXTURE_SERIES.map((seriesName) => (
                      <SelectItem
                        key={seriesName}
                        value={seriesName}
                        className="text-xs"
                      >
                        {seriesName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="fix-symbol">Symbol</Label>
                <Select
                  value={form.symbol || undefined}
                  onValueChange={(value) =>
                    setForm({ ...form, symbol: value as SymbolType })
                  }
                >
                  <SelectTrigger id="fix-symbol" className="text-xs">
                    <SelectValue placeholder="Select Symbol" />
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
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Wattage variants <span className="text-muted-foreground font-normal">(optional)</span></Label>
                <Popover open={wattageOpen} onOpenChange={setWattageOpen}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="flex h-8 w-full items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-xs whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:hover:bg-input/50"
                      aria-label="Select wattage variants"
                    >
                      <span
                        className={
                          form.wattages.length > 0
                            ? "truncate text-foreground font-normal"
                            : "truncate text-muted-foreground font-normal"
                        }
                      >
                        {form.wattages.length > 0
                          ? formatWattagesWithLabels(form.wattages, form.wattageLabels)
                          : "Select Wattage (optional)"}
                      </span>
                      <ChevronDownIcon className="size-4 opacity-50 shrink-0 pointer-events-none" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-72 p-3">
                    <p className="text-[11px] font-medium text-muted-foreground">
                      Wattage Presets
                    </p>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      {WATTAGE_PRESETS.map((wattage) => {
                        const checked = form.wattages.includes(wattage);
                        return (
                          <label
                            key={wattage}
                            className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${
                              checked
                                ? "border-primary/40 bg-primary/5 font-medium"
                                : "bg-card"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleWattage(wattage)}
                              className="size-3.5 accent-amber-500"
                            />
                            {wattage} W
                          </label>
                        );
                      })}
                    </div>

                    <div className="mt-3 flex items-center gap-1.5">
                      <Input
                        type="text"
                        value={customWattage}
                        onChange={(event) => setCustomWattage(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            addCustomWattage();
                          }
                        }}
                        placeholder="Custom W"
                        className="h-8 text-xs"
                        aria-label="Custom wattage"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={addCustomWattage}
                        className="h-8 text-xs"
                      >
                        Add
                      </Button>
                    </div>

                    {form.wattages.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {form.wattages.map((wattage) => {
                          const label = form.wattageLabels[wattage] ?? `${wattage} W`;
                          return (
                            <Badge
                              key={wattage}
                              variant="secondary"
                              className="gap-1 text-[10px]"
                            >
                              {label}
                              <button
                                type="button"
                                onClick={() => toggleWattage(wattage)}
                                aria-label={`Remove ${label}`}
                                className="rounded-sm text-muted-foreground hover:text-foreground"
                              >
                                <XIcon className="size-2.5" />
                              </button>
                            </Badge>
                          );
                        })}
                      </div>
                    )}
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {formError && (
              <p role="alert" className="text-[11px] text-destructive">
                {formError}
              </p>
            )}

            <DialogFooter className="mt-2">
              <Button type="button" variant="outline" onClick={closeDialog}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!form.series || !form.symbol || !form.model.trim() || isFormSaving}
              >
                {isFormSaving
                  ? "Saving..."
                  : editFixture
                    ? "Save Changes"
                    : "Create Fixture"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete Confirmation Dialog ────────────────────────────────── */}
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete Fixture</DialogTitle>
            <DialogDescription>
              Are you sure you want to permanently remove{" "}
              <strong className="text-foreground">{deleteTarget?.model}</strong>{" "}
              from the fixture library? Existing placed fixtures on floor plans
              will keep their coordinates, wattage, finish and CCT.
            </DialogDescription>
          </DialogHeader>
          {deleteError && (
            <p className="text-xs font-medium text-destructive">{deleteError}</p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isDeleting}
              onClick={() => void handleDelete()}
            >
              {isDeleting ? "Deleting..." : "Delete Fixture"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
