"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Check, FileText, Loader2, AlertCircle } from "lucide-react";
import { renderPdfThumbnails } from "@/lib/editor/pdf-import";
import { cn } from "@/lib/utils";

export interface PdfImportProgress {
  current: number;
  total: number;
  pageNumber: number;
}

export interface PdfPageSelectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  file: File | null;
  numPages: number;
  arrayBuffer: ArrayBuffer | null;
  onConfirm: (
    selectedPages: number[],
    onProgress?: (current: number, total: number, pageNumber: number) => void,
  ) => Promise<void> | void;
}

export interface DialogBodyProps {
  file: File;
  numPages: number;
  arrayBuffer: ArrayBuffer;
  onConfirm: (
    selectedPages: number[],
    onProgress?: (current: number, total: number, pageNumber: number) => void,
  ) => Promise<void> | void;
  onClose: () => void;
}

export function PdfPageSelectBody({
  file,
  numPages,
  arrayBuffer,
  onConfirm,
  onClose,
}: DialogBodyProps) {
  // Support multiple page selection; defaults to page 1 selected initially
  const [selectedPages, setSelectedPages] = React.useState<Set<number>>(
    () => new Set([1]),
  );
  const [thumbnails, setThumbnails] = React.useState<Record<number, string>>({});
  const [isImporting, setIsImporting] = React.useState(false);
  const [importProgress, setImportProgress] = React.useState<PdfImportProgress | null>(
    null,
  );
  const [error, setError] = React.useState<string | null>(null);

  const pagesArray = React.useMemo(() => {
    return Array.from({ length: numPages }, (_, i) => i + 1);
  }, [numPages]);

  // Stream thumbnails progressive loading
  React.useEffect(() => {
    const abortController = new AbortController();

    renderPdfThumbnails(
      arrayBuffer,
      (pageNumber, dataUrl) => {
        setThumbnails((prev) => ({ ...prev, [pageNumber]: dataUrl }));
      },
      {
        signal: abortController.signal,
        maxPages: Math.min(numPages, 200),
      },
    ).catch((err) => {
      if (!abortController.signal.aborted) {
        console.warn("Could not generate all page thumbnails:", err);
      }
    });

    return () => {
      abortController.abort();
    };
  }, [arrayBuffer, numPages]);

  const togglePage = (pageNum: number) => {
    if (isImporting) return;
    setSelectedPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageNum)) {
        next.delete(pageNum);
      } else {
        next.add(pageNum);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    if (isImporting) return;
    setSelectedPages(new Set(pagesArray));
  };

  const handleClearAll = () => {
    if (isImporting) return;
    setSelectedPages(new Set());
  };

  const handleConfirm = async () => {
    if (selectedPages.size === 0 || isImporting) return;
    setError(null);
    setIsImporting(true);
    setImportProgress(null);

    const sortedPages = Array.from(selectedPages).sort((a, b) => a - b);

    try {
      await onConfirm(sortedPages, (current, total, pageNumber) => {
        setImportProgress({ current, total, pageNumber });
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to import selected pages.",
      );
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <FileText className="size-5 text-primary" />
          Select PDF Pages to Import
        </DialogTitle>
        <DialogDescription>
          <span className="font-medium text-foreground">{file.name}</span> has{" "}
          <span className="font-semibold">{numPages}</span> pages. Select one or
          more architectural sheets or floor plans to import into this project.
        </DialogDescription>
      </DialogHeader>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive"
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Selection controls bar: Select All, Clear Selection, and count */}
      <div className="flex items-center justify-between py-1 text-xs">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={handleSelectAll}
            disabled={isImporting || selectedPages.size === numPages}
            data-testid="pdf-select-all-btn"
          >
            Select All
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={handleClearAll}
            disabled={isImporting || selectedPages.size === 0}
            data-testid="pdf-clear-selection-btn"
          >
            Clear Selection
          </Button>
        </div>
        <span
          className="text-xs text-muted-foreground"
          data-testid="pdf-selected-count-summary"
        >
          {`${selectedPages.size} of ${numPages} page${numPages === 1 ? "" : "s"} selected`}
        </span>
      </div>

      {/* Page thumbnails grid */}
      <div
        className="max-h-[55vh] min-h-[220px] overflow-y-auto rounded-lg border bg-muted/20 p-3"
        tabIndex={0}
        aria-label="PDF pages list"
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {pagesArray.map((pageNum) => {
            const isSelected = selectedPages.has(pageNum);
            const thumbUrl = thumbnails[pageNum];

            return (
              <div
                key={pageNum}
                role="checkbox"
                aria-checked={isSelected}
                tabIndex={0}
                onClick={() => togglePage(pageNum)}
                onKeyDown={(e) => {
                  if (e.key === " " || e.key === "Enter") {
                    e.preventDefault();
                    togglePage(pageNum);
                  }
                }}
                className={cn(
                  "group relative flex flex-col items-center justify-between rounded-lg border p-2 text-left transition-all hover:border-primary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer select-none",
                  isSelected
                    ? "border-primary bg-primary/5 shadow-xs ring-1 ring-primary"
                    : "border-border bg-card hover:bg-accent/40",
                  isImporting && "opacity-60 pointer-events-none cursor-not-allowed",
                )}
                data-testid={`pdf-page-card-${pageNum}`}
              >
                {/* Thumbnail / Preview Area */}
                <div className="relative flex aspect-3/4 w-full items-center justify-center overflow-hidden rounded border bg-background/80 shadow-xs">
                  {/* Independent Checkbox */}
                  <div
                    className="absolute top-1.5 left-1.5 z-10 flex items-center justify-center"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePage(pageNum);
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => togglePage(pageNum)}
                      disabled={isImporting}
                      data-testid={`pdf-page-checkbox-${pageNum}`}
                      className="size-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer accent-amber-600"
                      aria-label={`Select page ${pageNum}`}
                    />
                  </div>

                  {thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={thumbUrl}
                      alt={`Page ${pageNum}`}
                      className="max-h-full max-w-full object-contain"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2 text-muted-foreground">
                      <Skeleton className="h-16 w-12 rounded" />
                      <span className="text-[10px]">Loading…</span>
                    </div>
                  )}

                  {/* Selected check badge (top-right) */}
                  {isSelected && (
                    <div className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-full bg-primary text-primary-foreground shadow">
                      <Check className="size-3 stroke-[3]" />
                    </div>
                  )}
                </div>

                {/* Page number badge / label */}
                <div className="mt-2 flex w-full items-center justify-between px-1 text-xs">
                  <span
                    className={cn(
                      "font-medium",
                      isSelected ? "text-primary font-semibold" : "text-muted-foreground",
                    )}
                  >
                    Page {pageNum}
                  </span>
                  {isSelected && (
                    <span className="text-[10px] font-medium text-primary uppercase">
                      Selected
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <DialogFooter className="flex items-center justify-between sm:justify-between">
        <div className="text-xs text-muted-foreground">
          {`Selected: ${selectedPages.size} of ${numPages} page${numPages === 1 ? "" : "s"}`}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isImporting}
            data-testid="cancel-pdf-import-btn"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={isImporting || selectedPages.size === 0}
            data-testid="confirm-pdf-page-btn"
          >
            {isImporting ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                Importing {importProgress ? `Page ${importProgress.pageNumber} (${importProgress.current}/${importProgress.total})` : "…"}
              </>
            ) : (
              `Import ${selectedPages.size} Page${selectedPages.size === 1 ? "" : "s"}`
            )}
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}

export function PdfPageSelectDialog({
  open,
  onOpenChange,
  file,
  numPages,
  arrayBuffer,
  onConfirm,
}: PdfPageSelectDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
        {open && file && arrayBuffer && numPages > 0 ? (
          <PdfPageSelectBody
            file={file}
            numPages={numPages}
            arrayBuffer={arrayBuffer}
            onConfirm={onConfirm}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
