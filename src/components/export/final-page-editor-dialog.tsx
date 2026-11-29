"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { SPRING_SNAPPY } from "@/lib/animations";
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
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { Project } from "@/lib/projects";
import {
  STARTER_FIXTURE_IDS,
  type FixtureLibraryEntry,
} from "@/lib/fixtures/library";
import {
  type FinalPageContent,
  type FinalPageEntry,
  type FinalPageOption,
  type FinalPageCustomText,
  createDefaultOption,
  createDefaultEntry,
  deriveEntryTitle,
  deriveEntryWattage,
  formatWattage,
  getFinalPageTemplates,
  saveFinalPageTemplate,
  deleteFinalPageTemplate,
  buildFinalPageContentFromProject,
  buildLegendItemsFromFinalContent,
  CUSTOM_LEGEND_DEFINITIONS,
  isCustomLegendItemEnabled,
} from "@/lib/export/final-page-types";
import { resolveLibraryEntryImageDataUrl } from "@/lib/export/fixture-image-resolver";
import { FIXED_20_PALETTE } from "@/lib/editor/palette";
import {
  useFixtureImages,
  resolveFixtureImageUrl,
  handleFixtureImageError,
} from "@/hooks/use-fixture-images";
import { FixtureImage } from "@/components/fixtures/fixture-image";
import {
  ArrowDownIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  BookOpenIcon,
  CheckIcon,
  ChevronDownIcon,
  EyeIcon,
  FolderOpenIcon,
  ImageIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  SaveIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UploadIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";

export type LibraryPickerTarget =
  | { mode: "add"; entryId: string }
  | { mode: "replace"; entryId: string; optionId: string };

export function generateOptionId(): string {
  return `opt_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
}

/**
 * Returns only real, accessible, non-archived fixtures from the current library map,
 * excluding built-in starter placeholders (e.g. DL-7W..TL-10W).
 */
export function getAccessibleLibraryFixtures(
  libraryMap?: ReadonlyMap<string, FixtureLibraryEntry>,
): FixtureLibraryEntry[] {
  if (!libraryMap) return [];
  const result: FixtureLibraryEntry[] = [];
  for (const item of libraryMap.values()) {
    if (item.isArchived) continue;
    if (STARTER_FIXTURE_IDS.has(item.id)) continue;
    result.push(item);
  }
  return result;
}

/**
 * Computes sorted unique non-empty series present in the accessible library list.
 */
export function getAvailableFixtureSeries(
  fixtures: readonly FixtureLibraryEntry[],
): string[] {
  const seriesSet = new Set<string>();
  for (const item of fixtures) {
    const trimmed = item.series?.trim();
    if (trimmed) {
      seriesSet.add(trimmed);
    }
  }
  return Array.from(seriesSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }),
  );
}

/**
 * Filters fixtures by both selected series and case-insensitive model/series search query.
 */
export function filterLibraryFixtures(
  fixtures: readonly FixtureLibraryEntry[],
  searchQuery: string,
  selectedSeries: string,
): FixtureLibraryEntry[] {
  const q = searchQuery.trim().toLowerCase();
  const hasSeriesFilter = selectedSeries && selectedSeries !== "all";
  return fixtures.filter((item) => {
    if (hasSeriesFilter && (item.series?.trim() ?? "") !== selectedSeries) {
      return false;
    }
    if (q) {
      const modelMatch = (item.model || "").toLowerCase().includes(q);
      const seriesMatch = (item.series || "").toLowerCase().includes(q);
      if (!modelMatch && !seriesMatch) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Returns true if the given Final Page entry already includes an option matching this library fixture.
 */
export function isFixtureOptionInEntry(
  entry: FinalPageEntry | undefined,
  item: FixtureLibraryEntry,
): boolean {
  if (!entry) return false;
  const modelLower = item.model.trim().toLowerCase();
  return (entry.options ?? []).some((opt) =>
    opt.libraryFixtureId
      ? opt.libraryFixtureId === item.id
      : (opt.name || "").trim().toLowerCase() === modelLower,
  );
}

interface FinalPageEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  libraryMap: ReadonlyMap<string, FixtureLibraryEntry>;
  initialContent: FinalPageContent;
  onApplyChanges: (content: FinalPageContent, andExportNow?: boolean) => void;
  selectedFloorIds?: readonly string[];
}

export function FinalPageEditorDialog(props: FinalPageEditorDialogProps) {
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open && <FinalPageEditorDialogInner {...props} />}
    </Dialog>
  );
}

function FinalPageEditorDialogInner({
  onOpenChange,
  project,
  libraryMap,
  initialContent,
  onApplyChanges,
  selectedFloorIds,
}: FinalPageEditorDialogProps) {
  const { images: localImages } = useFixtureImages();

  // Active document state
  const [content, setContent] = React.useState<FinalPageContent>(() =>
    JSON.parse(JSON.stringify(initialContent)),
  );

  // Real-time Fixture Legend synchronization (matching exact PDF layout and rendering rules)
  const legendItems = React.useMemo(
    () => buildLegendItemsFromFinalContent(content, project, undefined, libraryMap, selectedFloorIds),
    [content, project, libraryMap, selectedFloorIds],
  );

  const getEffectiveOptionImageUrl = React.useCallback(
    (opt: FinalPageOption): string | null => {
      if (opt.imageDataUrl) return opt.imageDataUrl;
      if (opt.libraryFixtureId) {
        const cached = localImages.get(opt.libraryFixtureId);
        if (cached) return cached;
        const libEntry = libraryMap.get(opt.libraryFixtureId);
        if (libEntry) {
          const resolved = resolveFixtureImageUrl(libEntry, localImages);
          if (resolved) return resolved;
        }
      }
      if (opt.name) {
        const cachedByName = localImages.get(opt.name);
        if (cachedByName) return cachedByName;
        for (const entry of libraryMap.values()) {
          if (
            entry.model &&
            entry.model.toLowerCase() === opt.name.toLowerCase()
          ) {
            const resolved = resolveFixtureImageUrl(entry, localImages);
            if (resolved) return resolved;
          }
        }
      }
      return null;
    },
    [localImages, libraryMap],
  );

  const handleApply = React.useCallback(
    (andExportNow: boolean) => {
      const enrichedContent: FinalPageContent = {
        ...content,
        entries: content.entries.map((entry) => ({
          ...entry,
          options: (entry.options ?? []).map((opt, optIdx) => {
            const isParentDuplicate =
              optIdx > 0 &&
              opt.imageDataUrl &&
              opt.imageDataUrl === (entry.options ?? [])[0]?.imageDataUrl &&
              opt.name?.trim().toLowerCase() !== (entry.options ?? [])[0]?.name?.trim().toLowerCase();

            const existingImg = isParentDuplicate ? null : opt.imageDataUrl;
            const effectiveImg = existingImg || getEffectiveOptionImageUrl(opt);
            return {
              ...opt,
              imageDataUrl: effectiveImg || null,
            };
          }),
        })),
      };
      onApplyChanges(enrichedContent, andExportNow);
    },
    [content, getEffectiveOptionImageUrl, onApplyChanges],
  );

  const commit = React.useCallback(
    (
      nextOrUpdater:
        | FinalPageContent
        | ((prev: FinalPageContent) => FinalPageContent),
    ) => {
      setContent((prev) => {
        const next =
          typeof nextOrUpdater === "function"
            ? nextOrUpdater(prev)
            : nextOrUpdater;
        return JSON.parse(JSON.stringify(next));
      });
    },
    [],
  );

  // Responsive mobile/tablet view tab ("form" or "preview")
  const [mobileTab, setMobileTab] = React.useState<"form" | "preview">("form");

  // Zoom preview state
  const [zoom, setZoom] = React.useState<number>(1.0);
  const zoomIn = () =>
    setZoom((z) => Math.min(1.5, Math.round((z + 0.15) * 100) / 100));
  const zoomOut = () =>
    setZoom((z) => Math.max(0.5, Math.round((z - 0.15) * 100) / 100));
  const resetZoom = () => setZoom(1.0);

  // Accessible Fixture Library entries only (no starter/demo placeholder entries)
  const effectiveLibraryList = React.useMemo(
    () => getAccessibleLibraryFixtures(libraryMap),
    [libraryMap],
  );

  // Library picker modal state supporting both add and replace
  const [libraryTarget, setLibraryTarget] =
    React.useState<LibraryPickerTarget | null>(null);
  const [librarySearchQuery, setLibrarySearchQuery] = React.useState("");
  const [librarySeriesFilter, setLibrarySeriesFilter] = React.useState("all");

  const openLibraryPicker = (target: LibraryPickerTarget) => {
    setLibrarySearchQuery("");
    setLibrarySeriesFilter("all");
    setLibraryTarget(target);
  };

  const availableLibrarySeries = React.useMemo(
    () => getAvailableFixtureSeries(effectiveLibraryList),
    [effectiveLibraryList],
  );

  const filteredLibraryList = React.useMemo(
    () =>
      filterLibraryFixtures(
        effectiveLibraryList,
        librarySearchQuery,
        librarySeriesFilter,
      ),
    [effectiveLibraryList, librarySearchQuery, librarySeriesFilter],
  );

  const activePickerEntry = React.useMemo(
    () =>
      libraryTarget
        ? content.entries.find((e) => e.id === libraryTarget.entryId)
        : undefined,
    [libraryTarget, content.entries],
  );

  // Upload file input ref
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadTarget, setUploadTarget] = React.useState<{
    entryId: string;
    optionId: string;
  } | null>(null);

  // Template name prompt
  const [templatePromptOpen, setTemplatePromptOpen] = React.useState(false);
  const [templateName, setTemplateName] = React.useState("");
  const [templateError, setTemplateError] = React.useState<string | null>(null);

  // Load templates list popover
  const [templatesList, setTemplatesList] = React.useState(
    getFinalPageTemplates,
  );
  const refreshTemplates = () => setTemplatesList(getFinalPageTemplates());

  /* ── Entry Mutations ─────────────────────────────────────────────────── */

  const updateEntry = (
    entryId: string,
    updater: (entry: FinalPageEntry) => FinalPageEntry,
  ) => {
    commit((prev) => {
      const nextEntries = prev.entries.map((entry) => {
        if (entry.id !== entryId) return entry;
        const updated = updater(entry);
        if (!updated.customTitle) {
          updated.title = deriveEntryTitle(updated.options);
        }
        return updated;
      });
      return { ...prev, entries: nextEntries };
    });
  };

  const addNewEntry = () => {
    commit((prev) => {
      const nextIdx = prev.entries.length;
      const paletteColor = FIXED_20_PALETTE[nextIdx % FIXED_20_PALETTE.length].hex;
      const newEntry: FinalPageEntry = {
        ...createDefaultEntry(nextIdx + 1, "New Fixture", paletteColor),
        isManualEntry: true,
      };
      return {
        ...prev,
        entries: [...prev.entries, newEntry],
      };
    });
  };

  const addOptionToEntry = (entryId: string) => {
    commit((prev) => {
      const nextEntries = prev.entries.map((entry) => {
        if (entry.id !== entryId) return entry;
        const optionIndex = (entry.options ?? []).length;
        const defaultName = `OPTION ${String.fromCharCode(65 + optionIndex)}`;
        const newOption = createDefaultOption(
          defaultName,
          "",
          null,
          entry.color,
          entry.symbol,
        );
        newOption.quantity = entry.quantity;
        const nextOptions = [...(entry.options ?? []), newOption];
        return {
          ...entry,
          options: nextOptions,
          title: entry.customTitle ? entry.title : deriveEntryTitle(nextOptions),
          wattage: entry.customWattage ? entry.wattage : deriveEntryWattage(nextOptions, entry.wattage),
        };
      });
      return { ...prev, entries: nextEntries };
    });
  };

  const updateOptionInEntry = (
    entryId: string,
    optionId: string,
    patch: Partial<FinalPageOption>,
  ) => {
    commit((prev) => {
      const nextEntries = prev.entries.map((entry) => {
        if (entry.id !== entryId) return entry;
        const nextOptions = (entry.options ?? []).map((opt) =>
          opt.id === optionId ? { ...opt, ...patch } : opt,
        );
        return {
          ...entry,
          options: nextOptions,
          title: entry.customTitle ? entry.title : deriveEntryTitle(nextOptions),
          wattage: entry.customWattage ? entry.wattage : deriveEntryWattage(nextOptions, entry.wattage),
        };
      });
      return { ...prev, entries: nextEntries };
    });
  };

  const moveOptionInEntry = (
    entryId: string,
    optionIndex: number,
    direction: "left" | "right",
  ) => {
    commit((prev) => {
      const nextEntries = prev.entries.map((entry) => {
        if (entry.id !== entryId) return entry;
        const targetIndex =
          direction === "left" ? optionIndex - 1 : optionIndex + 1;
        if (targetIndex < 0 || targetIndex >= entry.options.length) return entry;
        const nextOptions = [...entry.options];
        const temp = nextOptions[optionIndex];
        nextOptions[optionIndex] = nextOptions[targetIndex];
        nextOptions[targetIndex] = temp;
        return {
          ...entry,
          options: nextOptions,
          title: entry.customTitle ? entry.title : deriveEntryTitle(nextOptions),
          wattage: entry.customWattage ? entry.wattage : deriveEntryWattage(nextOptions, entry.wattage),
        };
      });
      return { ...prev, entries: nextEntries };
    });
  };

  const removeOptionFromEntry = (entryId: string, optionId: string) => {
    commit((prev) => {
      const nextEntries = prev.entries.map((entry) => {
        if (entry.id !== entryId) return entry;
        if (entry.options.length <= 1) return entry;
        const nextOptions = entry.options.filter((opt) => opt.id !== optionId);
        return {
          ...entry,
          options: nextOptions,
          title: entry.customTitle ? entry.title : deriveEntryTitle(nextOptions),
          wattage: entry.customWattage ? entry.wattage : deriveEntryWattage(nextOptions, entry.wattage),
        };
      });
      return { ...prev, entries: nextEntries };
    });
  };

  const moveEntry = (index: number, direction: "up" | "down") => {
    commit((prev) => {
      const newIndex = direction === "up" ? index - 1 : index + 1;
      if (newIndex < 0 || newIndex >= prev.entries.length) return prev;
      const nextEntries = [...prev.entries];
      const temp = nextEntries[index];
      nextEntries[index] = nextEntries[newIndex];
      nextEntries[newIndex] = temp;
      nextEntries.forEach((e, idx) => {
        e.srNumber = idx + 1;
      });
      return { ...prev, entries: nextEntries };
    });
  };

  const deleteEntry = (entryId: string) => {
    commit((prev) => {
      const nextEntries = prev.entries.filter((e) => e.id !== entryId);
      nextEntries.forEach((e, idx) => {
        e.srNumber = idx + 1;
      });
      return { ...prev, entries: nextEntries };
    });
  };

  /* ── Custom Text Mutations ───────────────────────────────────────────── */

  const addCustomTextBlock = () => {
    commit((prev) => {
      const newBlock: FinalPageCustomText = {
        id: `custom_txt_${Date.now()}`,
        text: "Note: All fixtures to be installed as per manufacturer specifications.",
        section: "notes",
        fontSize: 9.5,
        fontWeight: "normal",
        align: "left",
      };
      return {
        ...prev,
        customTexts: [...(prev.customTexts ?? []), newBlock],
      };
    });
  };

  const updateCustomText = (
    id: string,
    patch: Partial<FinalPageCustomText>,
  ) => {
    commit((prev) => {
      const nextCustomTexts = (prev.customTexts ?? []).map((t) =>
        t.id === id ? { ...t, ...patch } : t,
      );
      return { ...prev, customTexts: nextCustomTexts };
    });
  };

  const removeCustomText = (id: string) => {
    commit((prev) => ({
      ...prev,
      customTexts: (prev.customTexts ?? []).filter((t) => t.id !== id),
    }));
  };

  /* ── Image Selection & Upload Handlers ───────────────────────────────── */

  const triggerUploadForOption = (entryId: string, optionId: string) => {
    setUploadTarget({ entryId, optionId });
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
      fileInputRef.current.click();
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !uploadTarget) return;

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      updateOptionInEntry(uploadTarget.entryId, uploadTarget.optionId, {
        imageDataUrl: dataUrl,
      });
      setUploadTarget(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSelectFromLibrary = (entry: FixtureLibraryEntry) => {
    if (!libraryTarget) return;
    const currentTarget = libraryTarget;
    if (
      currentTarget.mode === "add" &&
      isFixtureOptionInEntry(activePickerEntry, entry)
    ) {
      setLibraryTarget(null);
      return;
    }
    setLibraryTarget(null);

    // Look for existing drawing color and actual instance wattage assigned to this model in project
    let assignedColor: string | undefined = undefined;
    let placedWattage: string | undefined = undefined;
    let hasPlacedInstance = false;
    for (const fl of project.floors ?? []) {
      if (!assignedColor && fl.modelColors?.[entry.model]?.hex) {
        assignedColor = fl.modelColors[entry.model].hex;
      }
      const match = fl.fixtures?.find(
        (f) =>
          f.model?.toLowerCase() === entry.model.toLowerCase() ||
          f.typeId === entry.id,
      );
      if (match) {
        hasPlacedInstance = true;
        if (!assignedColor && match.color) {
          assignedColor = match.color;
        }
        placedWattage = formatWattage(match.wattageLabel) || formatWattage(match.wattage);
        break;
      }
    }

    const createdOptId = generateOptionId();
    // Use actual placed fixture instance wattage when placed; never override unassigned wattage with unrelated library default
    const optWattage = hasPlacedInstance
      ? (placedWattage || undefined)
      : (formatWattage(entry.wattages?.[0]) || undefined);

    const immediateImageUrl =
      localImages.get(entry.id) ||
      localImages.get(entry.model) ||
      resolveFixtureImageUrl(entry, localImages) ||
      null;

    commit((prev) => {
      const nextEntries = prev.entries.map((parent) => {
        if (parent.id !== currentTarget.entryId) return parent;

        let nextOptions: FinalPageOption[];

        if (currentTarget.mode === "add") {
          const optionIndex = (parent.options ?? []).length;
          const letter = String.fromCharCode(65 + optionIndex);
          const newOption: FinalPageOption = {
            id: createdOptId,
            name: entry.model || `OPTION ${letter}`,
            libraryFixtureId: entry.id,
            imageDataUrl: immediateImageUrl,
            series: entry.series,
            description: entry.description,
            wattage: optWattage || "",
            quantity: parent.quantity,
            color: assignedColor || parent.color,
            symbol: entry.symbol || parent.symbol,
          };
          nextOptions = [...(parent.options ?? []), newOption];
        } else {
          nextOptions = (parent.options ?? []).map((opt) => {
            if (opt.id !== currentTarget.optionId) return opt;
            return {
              ...opt,
              name: entry.model,
              libraryFixtureId: entry.id,
              imageDataUrl: immediateImageUrl || null,
              series: entry.series,
              description: entry.description,
              wattage: optWattage || opt.wattage || "",
              color: assignedColor || opt.color || parent.color,
              symbol: entry.symbol || opt.symbol || parent.symbol,
            };
          });
        }

        const isFirst =
          currentTarget.mode === "replace"
            ? (parent.options ?? [])[0]?.id === currentTarget.optionId
            : (parent.options ?? []).length === 0;

        return {
          ...parent,
          options: nextOptions,
          title: parent.customTitle ? parent.title : deriveEntryTitle(nextOptions),
          color: isFirst && assignedColor ? assignedColor : parent.color,
          symbol: isFirst && entry.symbol ? entry.symbol : parent.symbol,
          description: parent.description || entry.description,
          wattage: parent.customWattage
            ? parent.wattage
            : deriveEntryWattage(nextOptions, optWattage || parent.wattage),
        };
      });

      return { ...prev, entries: nextEntries };
    });

    // In the background, resolve persistent high-res data URL if available, without blocking UI
    void (async () => {
      try {
        const dataUrl = await resolveLibraryEntryImageDataUrl(entry, libraryMap);
        if (dataUrl) {
          const targetOptId =
            currentTarget.mode === "add" ? createdOptId : currentTarget.optionId;
          updateOptionInEntry(currentTarget.entryId, targetOptId, {
            imageDataUrl: dataUrl,
          });
        }
      } catch {
        // Fallback to local image rendering
      }
    })();
  };

  /* ── Template Handlers ────────────────────────────────────────────────── */

  const handleSaveTemplate = (overwrite = false) => {
    const name = templateName.trim();
    if (!name) {
      setTemplateError("Please enter a template name");
      return;
    }
    const res = saveFinalPageTemplate(name, content, overwrite);
    if (!res.success) {
      if (res.conflict) {
        setTemplateError(
          "A template with this name already exists. Click Overwrite to replace it.",
        );
      } else {
        setTemplateError(res.error || "Failed to save template");
      }
      return;
    }
    refreshTemplates();
    setTemplatePromptOpen(false);
    setTemplateName("");
    setTemplateError(null);
  };

  const handleLoadTemplate = (templateContent: FinalPageContent) => {
    commit(JSON.parse(JSON.stringify(templateContent)));
  };

  const handleResetToDefaults = async () => {
    const def = await buildFinalPageContentFromProject(project, libraryMap, {
      selectedFloorIds,
    });
    commit(def);
  };

  return (
    <DialogContent
      showCloseButton={false}
      className="w-full h-[100dvh] max-w-full max-h-[100dvh] sm:h-[94vh] sm:max-h-[94vh] sm:w-[1520px] sm:max-w-[96vw] rounded-none sm:rounded-2xl p-0 gap-0 overflow-hidden flex flex-col bg-background border-0 sm:border border-border shadow-2xl"
    >
      {/* Hidden File Input for Image Uploads */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileUpload}
      />

      {/* ── Dialog Header Redesign ─────────────────────────────────────── */}
      <DialogHeader className="px-4 py-3 sm:px-6 sm:py-3.5 border-b border-border/80 bg-muted/20 shrink-0 flex flex-col gap-2.5">
        {/* Top Tier: Title, Badge, Description, Undo/Redo & Close */}
        <div className="flex items-start sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="size-8 sm:size-9 rounded-xl bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
              <SlidersHorizontalIcon className="size-4 sm:size-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                <DialogTitle className="text-sm sm:text-base font-semibold text-foreground tracking-tight">
                  Final Page Editor
                </DialogTitle>
                <Badge
                  variant="outline"
                  className="text-[10px] px-1.5 py-0 text-amber-600 border-amber-500/30 bg-amber-500/5 font-medium shrink-0"
                >
                  Luminaire Schedule & Specifications
                </Badge>
              </div>
              <DialogDescription className="sr-only">
                Final Page Editor
              </DialogDescription>
            </div>
          </div>

          {/* Top Right Quick Controls: Close */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onOpenChange(false)}
              title="Close"
              className="size-7 sm:size-7.5 rounded-lg text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-4" />
            </Button>
          </div>
        </div>

        {/* Second Tier Toolbar: View Switcher (Tablet/Mobile) + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/40">
          {/* View Tab Switcher for Tablet & Mobile (<lg) */}
          <div className="flex lg:hidden items-center p-0.5 bg-muted rounded-lg border border-border/60">
            <button
              type="button"
              onClick={() => setMobileTab("form")}
              className={`relative px-3 py-1 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${mobileTab === "form"
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
                }`}
            >
              {mobileTab === "form" && (
                <motion.span
                  layoutId="final-page-mobile-tab-bg"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-md bg-background shadow-2xs"
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <PencilIcon className="size-3" /> Edit Entries ({content.entries.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("preview")}
              className={`relative px-3 py-1 text-xs font-medium rounded-md transition-colors flex items-center gap-1.5 ${mobileTab === "preview"
                  ? "text-foreground"
                  : "text-muted-foreground hover:text-foreground"
                }`}
            >
              {mobileTab === "preview" && (
                <motion.span
                  layoutId="final-page-mobile-tab-bg"
                  transition={SPRING_SNAPPY}
                  className="absolute inset-0 rounded-md bg-background shadow-2xs"
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <EyeIcon className="size-3" /> Sheet Preview
              </span>
            </button>
          </div>

          {/* Zoom Controls */}
          <div
            className={`items-center gap-1 bg-background border border-border/70 rounded-lg p-0.5 shadow-2xs ${mobileTab === "preview" ? "flex" : "hidden lg:flex"
              }`}
          >
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={zoomOut}
              disabled={zoom <= 0.5}
              title="Zoom Out"
              className="size-6.5 sm:size-7 rounded-md"
            >
              <ZoomOutIcon className="size-3 sm:size-3.5" />
            </Button>
            <button
              type="button"
              onClick={resetZoom}
              className="text-[11px] font-mono px-1.5 py-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
              title="Reset Zoom to 100%"
            >
              {Math.round(zoom * 100)}%
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={zoomIn}
              disabled={zoom >= 1.5}
              title="Zoom In"
              className="size-6.5 sm:size-7 rounded-md"
            >
              <ZoomInIcon className="size-3 sm:size-3.5" />
            </Button>
          </div>

          {/* Action Buttons & Templates Dropdown */}
          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto">
            {/* Templates Popover */}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7.5 px-2.5 text-xs font-medium gap-1.5 bg-background shadow-2xs"
                >
                  <FolderOpenIcon className="size-3.5 text-muted-foreground" />
                  Templates
                  <ChevronDownIcon className="size-3 text-muted-foreground" />
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-2 shadow-lg">
                <div className="flex flex-col gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="justify-start text-xs font-normal gap-2 h-7.5"
                    onClick={() => {
                      setTemplateName("");
                      setTemplateError(null);
                      setTemplatePromptOpen(true);
                    }}
                  >
                    <SaveIcon className="size-3.5" /> Save Current as Template...
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="justify-start text-xs font-normal gap-2 h-7.5 text-amber-600 hover:text-amber-700"
                    onClick={handleResetToDefaults}
                  >
                    <RotateCcwIcon className="size-3.5" /> Reset to Project Defaults
                  </Button>

                  {templatesList.length > 0 && (
                    <>
                      <div className="h-px bg-border my-1" />
                      <span className="text-[10px] font-medium text-muted-foreground px-2 py-0.5">
                        Saved Templates ({templatesList.length})
                      </span>
                      {templatesList.map((tmpl) => (
                        <div
                          key={tmpl.id}
                          className="flex items-center justify-between rounded px-2 py-1 hover:bg-muted text-xs group"
                        >
                          <button
                            type="button"
                            onClick={() => handleLoadTemplate(tmpl.content)}
                            className="text-left font-medium text-foreground truncate flex-1 hover:text-amber-600"
                          >
                            {tmpl.name}
                          </button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-5 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive"
                            onClick={() => {
                              deleteFinalPageTemplate(tmpl.id);
                              refreshTemplates();
                            }}
                            title="Delete Template"
                          >
                            <Trash2Icon className="size-3" />
                          </Button>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </PopoverContent>
            </Popover>

            {/* Desktop / Tablet Apply & Generate PDF buttons */}
            <div className="hidden sm:flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => handleApply(false)}
                className="h-7.5 px-3 text-xs font-medium"
              >
                Apply Changes
              </Button>

              <Button
                type="button"
                size="sm"
                onClick={() => handleApply(true)}
                className="h-7.5 px-3 text-xs font-medium bg-amber-500 hover:bg-amber-600 text-white shadow-2xs gap-1.5"
              >
                <CheckIcon className="size-3.5" /> Generate Final PDF
              </Button>
            </div>
          </div>
        </div>
      </DialogHeader>

      {/* ── Main Workspace Body (Responsive Split / Tabbed) ──────────── */}
      <div className="flex-1 flex flex-row min-h-0 overflow-hidden relative">
        {/* Left Panel: Structured Controls for Entries & Options */}
        <div
          className={`border-r border-border/80 flex flex-col min-h-0 bg-muted/10 shrink-0 ${mobileTab === "form" ? "flex-1 w-full" : "hidden"
            } lg:flex lg:flex-initial lg:w-[450px] xl:w-[490px]`}
        >
          {/* Panel Toolbar */}
          <div className="p-3 sm:p-3.5 border-b border-border/60 flex flex-wrap items-center justify-between gap-2 bg-card shrink-0">
            <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <PencilIcon className="size-3.5 text-amber-500" />
              Page & Fixture Entries ({content.entries.length})
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={addCustomTextBlock}
                className="h-7.5 px-2.5 text-xs font-medium gap-1 bg-background hover:bg-muted rounded-md"
              >
                <PlusIcon className="size-3" /> Add Note
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={addNewEntry}
                className="h-7.5 px-2.5 text-xs font-medium gap-1 bg-amber-500 hover:bg-amber-600 text-white rounded-md shadow-2xs"
              >
                <PlusIcon className="size-3" /> Add Entry
              </Button>
            </div>
          </div>

          {/* Scrollable controls list */}
          <div className="flex-1 overflow-y-auto p-3 sm:p-4 flex flex-col gap-3.5">
            {/* Fixture Legend Settings Card */}
            <div
              data-testid="fixture-legend-settings"
              className="p-3 sm:p-3.5 rounded-xl border border-border/80 bg-card flex flex-col gap-2.5 shadow-2xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <SlidersHorizontalIcon className="size-3.5 text-amber-500" />
                  Fixture Legend Settings
                </span>
                <span className="text-[10px] text-muted-foreground font-mono">
                  Custom Legend Items
                </span>
              </div>
              <div className="flex flex-col gap-1 pt-1 border-t border-border/50">
                {CUSTOM_LEGEND_DEFINITIONS.map((def) => {
                  const isChecked = isCustomLegendItemEnabled(
                    content.customLegend,
                    def.id,
                  );
                  return (
                    <label
                      key={def.id}
                      data-testid={`custom-legend-toggle-${def.id}`}
                      className="flex items-center gap-2.5 cursor-pointer select-none py-1.5 px-2 rounded-md hover:bg-muted/50 transition-colors"
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          commit((prev) => ({
                            ...prev,
                            customLegend: {
                              ...prev.customLegend,
                              [def.id]: checked,
                            },
                          }));
                        }}
                        className="size-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                      />
                      <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        {/* Short horizontal line using exact specified color */}
                        <span
                          className="inline-block w-5 h-[3px] rounded-none shrink-0"
                          style={{ backgroundColor: def.color }}
                        />
                        <span className="font-bold text-[11px] text-slate-800 tracking-wide truncate">
                          {def.label}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Entries List */}
            {content.entries.map((entry, index) => (
              <div
                key={entry.id}
                className="p-3 sm:p-3.5 rounded-xl border border-border/80 bg-card shadow-xs flex flex-col gap-3 transition-all"
              >
                {/* Entry Header: Sr Badge, Title Input & Actions */}
                <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-2.5">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <div
                      className="size-6 rounded-md flex items-center justify-center text-xs font-bold text-white shrink-0 shadow-2xs"
                      style={{ backgroundColor: entry.color }}
                      title={`Fixture #${entry.srNumber ?? index + 1}`}
                    >
                      {entry.srNumber ?? index + 1}
                    </div>
                    <Input
                      value={entry.title}
                      onChange={(e) =>
                        updateEntry(entry.id, (prev) => ({
                          ...prev,
                          title: e.target.value,
                          customTitle: true,
                        }))
                      }
                      className="h-8 text-xs font-semibold px-2.5 bg-background border border-border/80 hover:border-border focus:border-amber-500 rounded-md"
                      placeholder="Entry Title (e.g. YOHAN / COLT)"
                    />
                  </div>

                  {/* Move Up, Down, Delete */}
                  <div className="flex items-center gap-0.5 shrink-0">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === 0}
                      onClick={() => moveEntry(index, "up")}
                      className="size-7 sm:size-7.5 rounded-md text-muted-foreground hover:text-foreground"
                      title="Move Up"
                    >
                      <ArrowUpIcon className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={index === content.entries.length - 1}
                      onClick={() => moveEntry(index, "down")}
                      className="size-7 sm:size-7.5 rounded-md text-muted-foreground hover:text-foreground"
                      title="Move Down"
                    >
                      <ArrowDownIcon className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => deleteEntry(entry.id)}
                      className="size-7 sm:size-7.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      title="Delete Entry"
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Options Under Entry Section */}
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Options Under Entry {entry.srNumber ?? index + 1} (
                      {entry.options.length})
                    </span>
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          openLibraryPicker({ mode: "add", entryId: entry.id })
                        }
                        className="h-6 px-2 text-[11px] text-amber-600 hover:text-amber-700 font-semibold gap-1 hover:bg-amber-500/10 rounded"
                      >
                        <PlusIcon className="size-3" /> Add Option
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => addOptionToEntry(entry.id)}
                        className="h-6 px-1.5 text-[10px] text-muted-foreground hover:text-foreground font-medium rounded"
                        title="Add blank option"
                      >
                        + Blank
                      </Button>
                    </div>
                  </div>

                  {/* Options List */}
                  <div className="flex flex-col gap-2">
                    {entry.options.map((opt, optIdx) => (
                      <div
                        key={opt.id}
                        className="p-2.5 rounded-lg border border-border/70 bg-muted/20 flex flex-col gap-2 shadow-2xs"
                      >
                        {/* Option Top: Letter badge, Model Name, Reorder/Remove */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <Badge
                              variant="secondary"
                              className="text-[9px] px-1.5 py-0 font-bold shrink-0 bg-background border border-border"
                            >
                              {String.fromCharCode(65 + optIdx)}
                            </Badge>
                            <Input
                              value={opt.name}
                              onChange={(e) =>
                                updateOptionInEntry(entry.id, opt.id, {
                                  name: e.target.value,
                                })
                              }
                              className="h-7 text-xs px-2 bg-background font-medium rounded border border-border focus:border-amber-500"
                              placeholder="Model Name (e.g. YOHAN)"
                            />
                          </div>

                          {/* Move Left, Right, Remove */}
                          {entry.options.length > 1 && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={optIdx === 0}
                                onClick={() =>
                                  moveOptionInEntry(entry.id, optIdx, "left")
                                }
                                className="size-6 text-muted-foreground hover:text-foreground"
                                title="Move Left"
                              >
                                <ArrowLeftIcon className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={optIdx === entry.options.length - 1}
                                onClick={() =>
                                  moveOptionInEntry(entry.id, optIdx, "right")
                                }
                                className="size-6 text-muted-foreground hover:text-foreground"
                                title="Move Right"
                              >
                                <ArrowRightIcon className="size-3" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  removeOptionFromEntry(entry.id, opt.id)
                                }
                                className="size-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                                title="Remove Option"
                              >
                                <XIcon className="size-3" />
                              </Button>
                            </div>
                          )}
                        </div>

                        {/* Option Image & Actions */}
                        <div className="flex items-center gap-2.5">
                          {/* Image preview */}
                          <div className="size-13 sm:size-14 rounded-md border border-border/80 bg-white flex items-center justify-center overflow-hidden shrink-0 shadow-2xs">
                            {getEffectiveOptionImageUrl(opt) ? (
                              <FixtureImage
                                src={getEffectiveOptionImageUrl(opt)!}
                                alt={opt.name}
                                className="h-full w-full object-contain p-0.5 border-0 bg-transparent"
                              />
                            ) : (
                              <ImageIcon className="size-5 text-muted-foreground/30" />
                            )}
                          </div>

                          {/* Image action buttons */}
                          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                openLibraryPicker({
                                  mode: "replace",
                                  entryId: entry.id,
                                  optionId: opt.id,
                                })
                              }
                              className="h-6.5 px-2 text-[11px] gap-1 bg-background hover:bg-muted font-medium rounded"
                              title="Pick an image from the Fixture Library"
                            >
                              <BookOpenIcon className="size-3 text-amber-600" />
                              Library
                            </Button>

                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                triggerUploadForOption(entry.id, opt.id)
                              }
                              className="h-6.5 px-2 text-[11px] gap-1 bg-background hover:bg-muted font-medium rounded"
                              title="Upload a custom photo/image"
                            >
                              <UploadIcon className="size-3 text-sky-600" />
                              Upload
                            </Button>

                            {opt.imageDataUrl && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() =>
                                  updateOptionInEntry(entry.id, opt.id, {
                                    imageDataUrl: null,
                                  })
                                }
                                className="h-6.5 px-2 text-[11px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded"
                                title="Remove Image"
                              >
                                <Trash2Icon className="size-3" />
                                Remove
                              </Button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Specifications Grid: Wattage, Quantity */}
                <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-border/50">
                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Wattage
                    </span>
                    <Input
                      value={entry.wattage}
                      onChange={(e) =>
                        updateEntry(entry.id, (prev) => ({
                          ...prev,
                          wattage: e.target.value,
                          customWattage: true,
                        }))
                      }
                      className="h-7 sm:h-7.5 text-xs px-2 bg-background font-medium rounded border border-border"
                      placeholder="12W"
                    />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Quantity
                    </span>
                    <Input
                      value={String(entry.quantity ?? "")}
                      onChange={(e) =>
                        updateEntry(entry.id, (prev) => ({
                          ...prev,
                          quantity: e.target.value,
                          customQuantity: true,
                        }))
                      }
                      className="h-7 sm:h-7.5 text-xs px-2 bg-background font-bold rounded border border-border"
                      placeholder="1"
                    />
                  </div>
                </div>
              </div>
            ))}

            {/* Custom Text Blocks */}
            {content.customTexts && content.customTexts.length > 0 && (
              <div className="flex flex-col gap-2.5 p-3 sm:p-3.5 rounded-xl border border-border/80 bg-card shadow-2xs">
                <span className="text-xs font-semibold text-foreground">
                  Custom Text & Notes
                </span>
                {content.customTexts.map((txt) => (
                  <div
                    key={txt.id}
                    className="flex flex-col gap-2 p-2.5 rounded-lg bg-muted/20 border border-border/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <select
                          value={txt.fontSize || 9.5}
                          onChange={(e) =>
                            updateCustomText(txt.id, {
                              fontSize: parseFloat(e.target.value),
                            })
                          }
                          className="h-6.5 text-[11px] bg-background border border-border rounded px-1.5 font-medium"
                        >
                          <option value={8}>8 pt</option>
                          <option value={9.5}>9.5 pt</option>
                          <option value={11}>11 pt</option>
                          <option value={12}>12 pt</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            updateCustomText(txt.id, {
                              fontWeight:
                                txt.fontWeight === "bold" ? "normal" : "bold",
                            })
                          }
                          className={`size-6.5 rounded border text-[11px] font-bold ${txt.fontWeight === "bold"
                              ? "bg-amber-500 text-white border-amber-500"
                              : "bg-background border-border text-foreground"
                            }`}
                        >
                          B
                        </button>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => removeCustomText(txt.id)}
                        className="size-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded"
                        title="Delete Note"
                      >
                        <Trash2Icon className="size-3" />
                      </Button>
                    </div>
                    <Textarea
                      value={txt.text}
                      onChange={(e) =>
                        updateCustomText(txt.id, { text: e.target.value })
                      }
                      className="text-xs min-h-[56px] resize-y bg-background"
                      placeholder="Enter custom specifications or notes..."
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Panel: Live WYSIWYG Page Preview */}
        <div
          className={`flex-1 bg-muted/40 p-3 sm:p-6 overflow-auto flex-col items-center justify-start ${mobileTab === "preview" ? "flex w-full" : "hidden"
            } lg:flex`}
        >
          {/* Scaled Sheet Container (Proportional A3 Landscape Sheet: 420mm x 297mm) */}
          <div
            style={{
              transform: `scale(${zoom})`,
              transformOrigin: "top center",
              transition: "transform 0.15s ease-out",
            }}
            className="w-[1000px] min-h-[707px] bg-white rounded-lg shadow-xl border border-border/80 p-6 sm:p-8 flex flex-col justify-between shrink-0 text-slate-900 select-text"
          >
            {/* Sheet Header */}
            <div>
              <div className="flex items-baseline justify-between mb-1">
                <div className="flex flex-col">
                  <h2 className="text-base font-bold text-slate-900 tracking-tight">
                    {content.title || "LIGHTING FIXTURE DETAIL"}
                  </h2>
                  {content.subtitle && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      {content.subtitle}
                    </p>
                  )}
                </div>
                <span className="text-[10px] text-slate-400 font-mono uppercase tracking-wider">
                  A3 Landscape • Final Page Preview
                </span>
              </div>
              {/* Thin Divider Line */}
              <div className="w-full h-[1px] bg-slate-200 mb-4" />

              {/* Main Content Area: Table + Side Fixture Legend */}
              <div className="flex gap-4 items-start w-full">
                {/* Table */}
                <div className="flex-1 min-w-0 border border-slate-200 rounded-sm overflow-hidden">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-amber-600 text-white text-[11px] font-bold">
                        <th className="py-2 px-2.5 text-center w-12 border-r border-amber-500/50">
                          Sr.
                        </th>
                        <th className="py-2 px-2.5 text-center w-24 border-r border-amber-500/50">
                          Fixture Legend
                        </th>
                        <th className="py-2 px-2.5 text-center border-r border-amber-500/50">
                          Image
                        </th>
                        <th className="py-2 px-3 border-r border-amber-500/50">
                          Model
                        </th>
                        <th className="py-2 px-2.5 text-center w-24 border-r border-amber-500/50">
                          Wattage
                        </th>
                        <th className="py-2 px-2.5 text-center w-20">
                          Quantity
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 text-xs">
                      {content.entries.map((entry, rowIdx) => {
                        const isEven = rowIdx % 2 === 0;
                        return (
                          <tr
                            key={entry.id}
                            className={isEven ? "bg-white" : "bg-slate-50/70"}
                          >
                            {/* Column 1: Sr. */}
                            <td className="py-2 px-2.5 text-center font-medium text-slate-700 border-r border-slate-200">
                              {entry.srNumber ?? rowIdx + 1}
                            </td>

                            {/* Column 2: Fixture Legend Swatch (Single indicator per parent entry) */}
                            <td className="py-2 px-2.5 text-center border-r border-slate-200">
                              <div className="flex items-center justify-center">
                                <div
                                  className="w-10 h-5 rounded-none flex items-center justify-center border border-slate-200/60"
                                  style={{
                                    backgroundColor: `${entry.color}26`,
                                  }}
                                  title={`${entry.color}`}
                                >
                                  <span
                                    className="size-2.5 rounded-full shrink-0"
                                    style={{ backgroundColor: entry.color }}
                                  />
                                </div>
                              </div>
                            </td>

                            {/* Column 3: Image(s) (Supports Side-by-Side Images!) */}
                            <td className="py-2 px-2 text-center border-r border-slate-200">
                              <div className="flex items-center justify-center gap-2">
                                {entry.options.map((opt) => (
                                  <div
                                    key={opt.id}
                                    className="flex flex-col items-center gap-1"
                                    style={{
                                      minWidth:
                                        entry.options.length > 1
                                          ? "64px"
                                          : "80px",
                                      maxWidth:
                                        entry.options.length > 1
                                          ? "110px"
                                          : "140px",
                                    }}
                                  >
                                    <div className="h-12 w-full rounded border border-slate-200 bg-white flex items-center justify-center overflow-hidden p-0.5 shadow-2xs">
                                      {getEffectiveOptionImageUrl(opt) ? (
                                        <FixtureImage
                                          src={getEffectiveOptionImageUrl(opt)!}
                                          alt={opt.name}
                                          className="h-full w-full object-contain border-0 bg-transparent"
                                        />
                                      ) : (
                                        <span className="text-[10px] text-slate-400 font-mono">
                                          —
                                        </span>
                                      )}
                                    </div>
                                    {entry.options.length > 1 && (
                                      <span className="text-[9px] font-semibold text-slate-600 truncate max-w-full">
                                        {opt.name}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </td>

                            {/* Column 4: Model Title */}
                            <td className="py-2 px-3 border-r border-slate-200">
                              <div className="flex flex-col">
                                <span className="font-bold text-slate-900 text-xs">
                                  {entry.title || deriveEntryTitle(entry.options)}
                                </span>
                                {entry.description && (
                                  <span className="text-[10px] text-slate-500 line-clamp-2 mt-0.5">
                                    {entry.description}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Column 5: Wattage */}
                            <td className="py-2 px-2.5 text-center text-slate-700 border-r border-slate-200">
                              {(entry.customWattage && entry.wattage
                                ? entry.wattage
                                : deriveEntryWattage(entry.options, entry.wattage)) || "—"}
                            </td>

                            {/* Column 6: Quantity */}
                            <td className="py-2 px-2.5 text-center font-bold text-slate-900">
                              {entry.quantity != null &&
                              String(entry.quantity).trim() !== "" &&
                              String(entry.quantity).trim() !== "0"
                                ? String(entry.quantity).trim()
                                : entry.customQuantity &&
                                    entry.quantity != null &&
                                    String(entry.quantity).trim() !== ""
                                  ? String(entry.quantity).trim()
                                  : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Side Fixture Legend Card (matching final exported PDF position and layout) */}
                <div
                  data-testid="editor-fixture-legend"
                  className="w-[190px] shrink-0 border border-slate-200 bg-white rounded-sm p-3 shadow-2xs"
                >
                  <div className="text-[11px] font-bold text-amber-600 uppercase tracking-wider mb-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span>FIXTURE LEGEND</span>
                      <Popover>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            title="Fixture Legend Settings"
                            aria-label="Fixture Legend Settings"
                            className="size-4 rounded flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-colors"
                          >
                            <SlidersHorizontalIcon className="size-2.5" />
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-56 p-2.5 shadow-lg">
                          <div className="text-[11px] font-bold text-foreground mb-2">
                            Fixture Legend Settings
                          </div>
                          <div className="flex flex-col gap-1.5">
                            {CUSTOM_LEGEND_DEFINITIONS.map((def) => {
                              const isChecked = isCustomLegendItemEnabled(
                                content.customLegend,
                                def.id,
                              );
                              return (
                                <label
                                  key={def.id}
                                  className="flex items-center gap-2 cursor-pointer select-none text-xs p-1 rounded hover:bg-muted/50"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      commit((prev) => ({
                                        ...prev,
                                        customLegend: {
                                          ...prev.customLegend,
                                          [def.id]: checked,
                                        },
                                      }));
                                    }}
                                    className="size-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                                  />
                                  <span
                                    className="inline-block w-5 h-[3px] rounded-none shrink-0"
                                    style={{ backgroundColor: def.color }}
                                  />
                                  <span className="text-[10px] font-bold text-slate-700">
                                    {def.label}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>
                    <span className="text-[9px] font-mono text-slate-400 font-normal">
                      {legendItems.length} {legendItems.length === 1 ? "type" : "types"}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {legendItems.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        {item.isLineOnly ? (
                          /* Custom item indicator: ONLY a short horizontal line using exact color */
                          <div className="w-7 h-4 flex items-center justify-center shrink-0">
                            <span
                              className="w-5 h-[3px] rounded-none shrink-0"
                              style={{ backgroundColor: item.color }}
                            />
                          </div>
                        ) : (
                          /* Swatch matching PDF indicator: translucent rectangle with solid circular dot */
                          <div
                            className="w-7 h-4 rounded-none flex items-center justify-center shrink-0 border border-slate-200/60"
                            style={{
                              backgroundColor: `${item.color}26`,
                            }}
                          >
                            <div
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: item.color }}
                            />
                          </div>
                        )}
                        {/* Label (e.g. 7W EVAN / 7W YOHAN or M10 MAGNETIC TRACK) */}
                        <span className="text-[10px] font-bold text-slate-800 leading-tight break-words">
                          {item.label}
                        </span>
                      </div>
                    ))}
                    {legendItems.length === 0 && (
                      <div className="text-[10px] text-slate-400 italic">
                        No fixtures in schedule
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Custom Notes Section below table */}
              {(content.notes ||
                (content.customTexts && content.customTexts.length > 0)) && (
                  <div className="mt-5 p-3 rounded border border-slate-200 bg-slate-50/50 flex flex-col gap-1.5">
                    {content.notes && (
                      <p className="text-[10px] text-slate-600 italic leading-relaxed">
                        {content.notes}
                      </p>
                    )}
                    {content.customTexts?.map((txt) => (
                      <p
                        key={txt.id}
                        style={{
                          fontSize: `${txt.fontSize || 9.5}pt`,
                          fontWeight:
                            txt.fontWeight === "bold" ? "bold" : "normal",
                          textAlign: txt.align || "left",
                        }}
                        className="text-slate-700 leading-normal"
                      >
                        {txt.text}
                      </p>
                    ))}
                  </div>
                )}
            </div>

            {/* Sheet Bottom Footer */}
            <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-[9px] text-slate-400">
              <span>
                {project.name} • Lighting Specification & Schedule
              </span>
              <span>Final Page • Designed with Lighting Layout Tool</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Sticky Mobile/Tablet Action Footer (<sm) ─────────────────── */}
      <div className="sm:hidden px-3.5 py-2.5 border-t border-border/80 bg-background/95 backdrop-blur-xs flex items-center justify-between gap-2 shrink-0 z-10">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onOpenChange(false)}
          className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground"
        >
          Cancel
        </Button>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => handleApply(false)}
            className="h-8 px-3 text-xs font-medium"
          >
            Apply
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => handleApply(true)}
            className="h-8 px-3 text-xs font-medium bg-amber-500 hover:bg-amber-600 text-white shadow-2xs gap-1"
          >
            <CheckIcon className="size-3.5" /> Final PDF
          </Button>
        </div>
      </div>

      {/* ── Library Selection Popover / Modal ──────────────────────────── */}
      {libraryTarget && (
        <Dialog open={true} onOpenChange={() => setLibraryTarget(null)}>
          <DialogContent
            data-testid="library-picker-dialog"
            className="w-[calc(100vw-1.5rem)] max-w-[820px] sm:max-w-[780px] md:max-w-[820px] max-h-[85vh] flex flex-col p-4 sm:p-5 rounded-xl overflow-hidden"
          >
            <DialogHeader className="shrink-0">
              <DialogTitle className="text-sm font-semibold">
                {libraryTarget.mode === "add"
                  ? "Add Option from Fixture Library"
                  : "Choose Fixture from Library"}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {libraryTarget.mode === "add"
                  ? "Select a product from the Fixture Library to add as a new option under this entry."
                  : "Select a product from the Fixture Library to populate its model name and product image."}
              </DialogDescription>
            </DialogHeader>

            {/* Search & Series Filter Bar */}
            <div className="shrink-0 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <div className="relative flex-1 min-w-0">
                <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                <Input
                  value={librarySearchQuery}
                  onChange={(e) => setLibrarySearchQuery(e.target.value)}
                  placeholder="Search by model name or series..."
                  aria-label="Search fixtures by model or series"
                  data-testid="library-picker-search"
                  className="h-8 pl-8 pr-7 text-xs"
                />
                {librarySearchQuery && (
                  <button
                    type="button"
                    onClick={() => setLibrarySearchQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <XIcon className="size-3.5" />
                  </button>
                )}
              </div>

              <select
                value={librarySeriesFilter}
                onChange={(e) => setLibrarySeriesFilter(e.target.value)}
                aria-label="Filter by series"
                data-testid="library-picker-series-filter"
                className="h-8 w-full sm:w-52 shrink-0 rounded-lg border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <option value="all">All Series</option>
                {availableLibrarySeries.map((series) => (
                  <option key={series} value={series}>
                    {series}
                  </option>
                ))}
              </select>
            </div>

            <div
              data-testid="library-picker-list"
              className="flex-1 min-h-0 overflow-y-auto py-1 pr-1"
            >
              {effectiveLibraryList.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-center text-xs text-muted-foreground">
                  No accessible fixtures found in the Fixture Library.
                </div>
              ) : filteredLibraryList.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-10 text-center text-xs text-muted-foreground">
                  <span>No fixtures match your search or series filter.</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      setLibrarySearchQuery("");
                      setLibrarySeriesFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                </div>
              ) : (
                <div
                  data-testid="library-picker-grid"
                  className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5"
                >
                  {filteredLibraryList.map((item) => {
                    const thumbUrl = resolveFixtureImageUrl(item, localImages);
                    const isAlreadyAdded =
                      libraryTarget.mode === "add" &&
                      isFixtureOptionInEntry(activePickerEntry, item);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={isAlreadyAdded}
                        data-testid={`library-picker-item-${item.id}`}
                        onClick={() => handleSelectFromLibrary(item)}
                        className={`flex items-center gap-2.5 p-2 rounded-lg border transition-all text-left group ${
                          isAlreadyAdded
                            ? "border-border/60 bg-muted/40 opacity-60 cursor-not-allowed"
                            : "border-border hover:border-amber-500 hover:bg-amber-500/5"
                        }`}
                      >
                        <div className="size-10 rounded bg-muted flex items-center justify-center overflow-hidden shrink-0">
                          <FixtureImage
                            src={thumbUrl}
                            alt={item.model}
                            className="size-10 rounded object-contain p-0.5 border-0 bg-transparent"
                            onError={() =>
                              handleFixtureImageError(
                                item.id,
                                item.imageUrl,
                                item.model,
                              )
                            }
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <div
                              className={`text-xs font-semibold truncate ${
                                isAlreadyAdded
                                  ? "text-muted-foreground"
                                  : "text-foreground group-hover:text-amber-600"
                              }`}
                            >
                              {item.model}
                            </div>
                            {isAlreadyAdded && (
                              <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[9px] font-medium text-muted-foreground">
                                Added
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-muted-foreground truncate">
                            {item.series}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <DialogFooter className="shrink-0 flex items-center justify-between sm:justify-between">
              {libraryTarget.mode === "add" ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    const entryId = libraryTarget.entryId;
                    setLibraryTarget(null);
                    addOptionToEntry(entryId);
                  }}
                >
                  + Blank Option
                </Button>
              ) : (
                <div />
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => setLibraryTarget(null)}
              >
                Cancel
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* ── Save Template Dialog ──────────────────────────────────────── */}
      {templatePromptOpen && (
        <Dialog open={templatePromptOpen} onOpenChange={setTemplatePromptOpen}>
          <DialogContent className="max-w-md p-5 rounded-xl">
            <DialogHeader>
              <DialogTitle className="text-sm font-semibold">
                Save Final Page as Template
              </DialogTitle>
              <DialogDescription className="text-xs">
                Save the current layout, notes, and titles as a reusable template for future projects.
              </DialogDescription>
            </DialogHeader>

            <div className="flex flex-col gap-3 py-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="template-name" className="text-xs">
                  Template Name
                </Label>
                <Input
                  id="template-name"
                  value={templateName}
                  onChange={(e) => {
                    setTemplateName(e.target.value);
                    setTemplateError(null);
                  }}
                  placeholder="e.g. Luxury Residential Schedule"
                  className="h-8 text-xs"
                />
              </div>

              {templateError && (
                <div className="p-2.5 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center justify-between gap-2">
                  <span className="flex-1">{templateError}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="h-6 text-[10px] px-2"
                    onClick={() => handleSaveTemplate(true)}
                  >
                    Overwrite
                  </Button>
                </div>
              )}
            </div>

            <DialogFooter className="gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setTemplatePromptOpen(false)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={() => handleSaveTemplate(false)}
                className="bg-amber-500 hover:bg-amber-600 text-white"
              >
                Save Template
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </DialogContent>
  );
}
