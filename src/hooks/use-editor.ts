"use client";

import * as React from "react";
import { persistFloorDrawing, loadFloorDrawing, removeFloorDrawing } from "@/lib/editor/drawing-loader";
import { updateProject } from "@/hooks/use-projects";
import {
  DEFAULT_WORLD,
  fitViewport,
  resetViewport,
  zoomCenter,
  type Size,
  type Viewport,
} from "@/lib/editor/geometry";
import {
  addFixture,
  createFixtureFromCatalog,
  createFixtureId,
  deleteFixtures,
  duplicateFixtures,
  nudgeFixtures,
  pruneSelection,
  updateFixture,
  updateFixtures,
} from "@/lib/editor/fixture-ops";
import {
  canRedo,
  canUndo,
  commitHistory,
  createHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from "@/lib/editor/history";
import { computeQuantities, type Quantities } from "@/lib/editor/quantities";
import type {
  EditorDoc,
  EditorTool,
  FixtureId,
  FixtureInstance,
} from "@/lib/editor/types";
import type { FixtureCatalogEntry } from "@/lib/fixtures/catalog";
import type { Floor, FloorBackground, Project } from "@/lib/projects";

/** How long an edit must sit idle before it is written to local storage. */
const AUTOSAVE_DELAY_MS = 600;

export type SaveStatus = "saved" | "unsaved" | "saving";

export interface UseEditorOptions {
  project: Project;
  floorId: string;
  floorName: string;
  /** Fixture layout loaded from the project store. */
  initialFixtures: FixtureInstance[];
  /** Background metadata from the store (image/PDF bytes are NOT persisted). */
  initialBackground?: FloorBackground;
}

export interface UseEditorResult {
  /* Document */
  doc: EditorDoc;
  quantities: Quantities;
  undoAvailable: boolean;
  redoAvailable: boolean;

  /* Selection */
  selection: FixtureId[];
  selectedFixtures: FixtureInstance[];

  /* Tools */
  tool: EditorTool;
  activeTypeId: string | null;
  setTool: (tool: EditorTool) => void;
  setActiveTypeId: (typeId: string | null) => void;
  setSelection: (ids: readonly FixtureId[]) => void;
  toggleSelection: (id: FixtureId, additive: boolean) => void;
  clearSelection: () => void;

  /* Document actions */
  placeFixture: (entry: FixtureCatalogEntry, at: { x: number; y: number }) => FixtureId;
  beginInteraction: () => void;
  previewInteraction: (next: EditorDoc) => void;
  commitInteraction: () => void;
  cancelInteraction: () => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  nudgeSelection: (direction: "up" | "down" | "left" | "right", step?: number) => void;
  updateFixtureProps: (
    id: FixtureId,
    patch: Partial<Omit<FixtureInstance, "id">>,
    coalesceKey?: string,
  ) => void;
  updateSelectionProps: (patch: Partial<Omit<FixtureInstance, "id">>) => void;
  undo: () => void;
  redo: () => void;

  /* Viewport */
  viewport: Viewport;
  containerSize: Size;
  contentSize: Size;
  setViewport: (view: Viewport) => void;
  setContainerSize: (size: Size) => void;
  fitToScreen: () => void;
  resetView: () => void;
  zoomIn: () => void;
  zoomOut: () => void;

  /* Background (session bytes + persisted metadata) */
  backgroundUrl: string | null;
  backgroundMeta: FloorBackground | null;
  backgroundRestorable: boolean;
  importError: string | null;
  importImage: (file: File) => Promise<void>;
  importPdf: (file: File) => Promise<void>;
  clearBackground: () => void;

  /* Persistence */
  saveStatus: SaveStatus;
}

function persistFloor(
  floor: Floor,
  fixtures: FixtureInstance[],
  background: FloorBackground | null,
): Floor {
  const next: Floor = { ...floor, fixtures };
  if (background) {
    next.background = background;
  } else {
    delete next.background;
  }
  return next;
}

/**
 * Central editor state: document + undo history, selection, tools, viewport,
 * background and debounced persistence into the shared project store.
 *
 * Coordinates are always plan units (never screen pixels), so zooming or
 * resizing the window never alters stored positions. Quantities are derived
 * from the document alone — moving a fixture can never change them.
 */
export function useEditor(options: UseEditorOptions): UseEditorResult {
  const { project, floorId, floorName, initialFixtures, initialBackground } = options;

  const [history, setHistory] = React.useState<HistoryState<EditorDoc>>(() =>
    createHistory<EditorDoc>({ fixtures: initialFixtures }),
  );
  const [liveDoc, setLiveDoc] = React.useState<EditorDoc | null>(null);
  const [selection, setSelectionState] = React.useState<FixtureId[]>([]);
  const [tool, setTool] = React.useState<EditorTool>("select");
  const [activeTypeId, setActiveTypeId] = React.useState<string | null>(null);

  const [containerSize, setContainerSizeState] = React.useState<Size>({
    width: 1200,
    height: 800,
  });
  const [viewport, setViewportState] = React.useState<Viewport>(() =>
    fitViewport(DEFAULT_WORLD, { width: 1200, height: 800 }),
  );
  const initialFitRef = React.useRef(false);
  const containerSizeRef = React.useRef<Size>({ width: 1200, height: 800 });
  const prevSizeRef = React.useRef<Size>({ width: 0, height: 0 });

  const [backgroundUrl, setBackgroundUrl] = React.useState<string | null>(null);
  const [backgroundMeta, setBackgroundMeta] = React.useState<FloorBackground | null>(
    initialBackground ?? null,
  );
  const [importError, setImportError] = React.useState<string | null>(null);
  const backgroundUrlRef = React.useRef<string | null>(null);

  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("saved");

  /* ── Derived ─────────────────────────────────────────────────────────── */

  const doc = liveDoc ?? history.present;
  const quantities = React.useMemo(() => computeQuantities(doc), [doc]);
  const selectedFixtures = React.useMemo(() => {
    if (selection.length === 0) {
      return [];
    }
    const ids = new Set(selection);
    return doc.fixtures.filter((fixture) => ids.has(fixture.id));
  }, [doc, selection]);

  const contentSize: Size = React.useMemo(
    () =>
      backgroundMeta && backgroundMeta.width > 0 && backgroundMeta.height > 0
        ? { width: backgroundMeta.width, height: backgroundMeta.height }
        : DEFAULT_WORLD,
    [backgroundMeta],
  );

  /* ── Selection ───────────────────────────────────────────────────────── */

  const setSelection = React.useCallback((ids: readonly FixtureId[]) => {
    setSelectionState([...ids]);
  }, []);

  const toggleSelection = React.useCallback((id: FixtureId, additive: boolean) => {
    setSelectionState((current) => {
      if (!additive) {
        return current.length === 1 && current[0] === id ? current : [id];
      }
      return current.includes(id)
        ? current.filter((entry) => entry !== id)
        : [...current, id];
    });
  }, []);

  const clearSelection = React.useCallback(() => {
    setSelectionState((current) => (current.length === 0 ? current : []));
  }, []);

  /* ── Document actions ────────────────────────────────────────────────── */

  const liveDocRef = React.useRef<EditorDoc | null>(null);
  React.useEffect(() => {
    liveDocRef.current = liveDoc;
  });

  const currentDoc = React.useCallback(
    (): EditorDoc => liveDocRef.current ?? history.present,
    [history.present],
  );

  const commit = React.useCallback(
    (next: EditorDoc, opts?: { coalesceKey?: string }) => {
      setLiveDoc(null);
      liveDocRef.current = null;
      setHistory((current) => commitHistory(current, next, opts));
    },
    [],
  );

  const placeFixture = React.useCallback(
    (entry: FixtureCatalogEntry, at: { x: number; y: number }): FixtureId => {
      const fixture = createFixtureFromCatalog(entry, at, createFixtureId());
      const next = addFixture(currentDoc(), fixture);
      commit(next.doc);
      setSelectionState([next.id]);
      return next.id;
    },
    [commit, currentDoc],
  );

  const beginInteraction = React.useCallback(() => {
    const base = history.present;
    liveDocRef.current = base;
    setLiveDoc(base);
  }, [history.present]);

  const previewInteraction = React.useCallback((next: EditorDoc) => {
    liveDocRef.current = next;
    setLiveDoc(next);
  }, []);

  const commitInteraction = React.useCallback(() => {
    const current = liveDocRef.current;
    liveDocRef.current = null;
    setLiveDoc(null);
    if (current !== null) {
      setHistory((h) => commitHistory(h, current));
    }
  }, []);

  const cancelInteraction = React.useCallback(() => {
    liveDocRef.current = null;
    setLiveDoc(null);
  }, []);

  const deleteSelection = React.useCallback(() => {
    if (selection.length === 0) {
      return;
    }
    commit(deleteFixtures(currentDoc(), selection));
    setSelectionState([]);
  }, [commit, currentDoc, selection]);

  const duplicateSelection = React.useCallback(() => {
    if (selection.length === 0) {
      return;
    }
    const { doc: next, ids } = duplicateFixtures(currentDoc(), selection);
    commit(next);
    setSelectionState(ids);
  }, [commit, currentDoc, selection]);

  const nudgeSelection = React.useCallback(
    (direction: "up" | "down" | "left" | "right", step = 1) => {
      if (selection.length === 0) {
        return;
      }
      commit(nudgeFixtures(currentDoc(), selection, direction, step), {
        coalesceKey: `nudge:${selection.join(",")}:${direction}`,
      });
    },
    [commit, currentDoc, selection],
  );

  const updateFixtureProps = React.useCallback(
    (id: FixtureId, patch: Partial<Omit<FixtureInstance, "id">>, coalesceKey?: string) => {
      commit(updateFixture(currentDoc(), id, patch), {
        coalesceKey: coalesceKey ?? `props:${id}`,
      });
      setSelectionState((current) => (current.includes(id) ? current : [...current, id]));
    },
    [commit, currentDoc],
  );

  const updateSelectionProps = React.useCallback(
    (patch: Partial<Omit<FixtureInstance, "id">>) => {
      if (selection.length === 0) {
        return;
      }
      commit(updateFixtures(currentDoc(), selection, patch), {
        coalesceKey: `props:multi:${selection.join(",")}`,
      });
    },
    [commit, currentDoc, selection],
  );

  const undo = React.useCallback(() => {
    liveDocRef.current = null;
    setLiveDoc(null);
    setHistory((current) => {
      const next = undoHistory(current);
      setSelectionState((sel) => pruneSelection(next.present, sel));
      return next;
    });
  }, []);

  const redo = React.useCallback(() => {
    liveDocRef.current = null;
    setLiveDoc(null);
    setHistory((current) => {
      const next = redoHistory(current);
      setSelectionState((sel) => pruneSelection(next.present, sel));
      return next;
    });
  }, []);

  /* ── Viewport ────────────────────────────────────────────────────────── */

  const setViewport = React.useCallback((view: Viewport) => {
    setViewportState(view);
  }, []);

  const setContainerSize = React.useCallback(
    (size: Size) => {
      const prev = prevSizeRef.current;
      prevSizeRef.current = size;
      containerSizeRef.current = size;
      setContainerSizeState(size);
      if (!initialFitRef.current && size.width > 0 && size.height > 0) {
        initialFitRef.current = true;
        setViewportState(fitViewport(contentSize, size));
        return;
      }
      // Keep the view's aspect ratio matched to the container so the SVG
      // viewBox keeps mapping 1:1 onto the element rectangle after a resize.
      if (prev.width > 0 && (prev.width !== size.width || prev.height !== size.height)) {
        setViewportState((view) => {
          const scale = (prev.width / view.width) || 1;
          const width = size.width / scale;
          const height = size.height / scale;
          const centerX = view.x + view.width / 2;
          const centerY = view.y + view.height / 2;
          return { x: centerX - width / 2, y: centerY - height / 2, width, height };
        });
      }
    },
    [contentSize],
  );

  const fitToScreen = React.useCallback(() => {
    if (containerSize.width <= 0 || containerSize.height <= 0) {
      return;
    }
    setViewportState(fitViewport(contentSize, containerSize));
  }, [containerSize, contentSize]);

  const resetView = React.useCallback(() => {
    setViewportState(resetViewport(contentSize, containerSize));
  }, [containerSize, contentSize]);

  const zoomIn = React.useCallback(() => {
    setViewportState((view) => zoomCenter(view, 1 / 1.25));
  }, []);

  const zoomOut = React.useCallback(() => {
    setViewportState((view) => zoomCenter(view, 1.25));
  }, []);

  /* ── Background import (bytes live only in this tab) ─────────────────── */

  const applyBackground = React.useCallback(
    (url: string, meta: FloorBackground, world: Size) => {
      if (backgroundUrlRef.current) {
        URL.revokeObjectURL(backgroundUrlRef.current);
      }
      backgroundUrlRef.current = url;
      setBackgroundUrl(url);
      setBackgroundMeta(meta);
      setImportError(null);
      const container = containerSizeRef.current;
      setViewportState(
        fitViewport(world, container.width > 0 ? container : DEFAULT_WORLD),
      );
    },
    [],
  );

  const importImage = React.useCallback(
    async (file: File): Promise<void> => {
      const url = URL.createObjectURL(file);
      try {
        const size = await new Promise<Size>((resolve, reject) => {
          const image = new Image();
          image.onload = () =>
            resolve({ width: image.naturalWidth, height: image.naturalHeight });
          image.onerror = () => reject(new Error("Could not read the image file."));
          image.src = url;
        });

        // Persist locally in IndexedDB & to Supabase Cloud if authenticated
        const { cloudResult } = await persistFloorDrawing(floorId, file, file.name);

        applyBackground(
          url,
          {
            kind: "image",
            name: file.name,
            mime: file.type || "image/*",
            sizeBytes: file.size,
            width: size.width,
            height: size.height,
            importedAt: new Date().toISOString(),
            ...(cloudResult?.storagePath ? { storagePath: cloudResult.storagePath } : {}),
          },
          size,
        );
      } catch (error) {
        URL.revokeObjectURL(url);
        setImportError(
          error instanceof Error ? error.message : "Failed to import the image.",
        );
      }
    },
    [applyBackground, floorId],
  );

  const importPdf = React.useCallback(
    async (file: File): Promise<void> => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const data = await file.arrayBuffer();
        const task = pdfjs.getDocument({ data });
        const pdf = await task.promise;
        try {
          const pageCount = pdf.numPages;
          const page = await pdf.getPage(1);
          const baseViewport = page.getViewport({ scale: 1 });
          // ~2x render for legibility, capped so huge sheets stay manageable.
          const scale = Math.min(2, 1800 / Math.max(baseViewport.width, 1));
          const renderViewport = page.getViewport({ scale });

          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.floor(renderViewport.width));
          canvas.height = Math.max(1, Math.floor(renderViewport.height));
          const context = canvas.getContext("2d");
          if (!context) {
            throw new Error("Canvas is unavailable in this browser.");
          }
          await page.render({
            canvas,
            canvasContext: context,
            viewport: renderViewport,
          }).promise;

          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/png"),
          );
          if (!blob) {
            throw new Error("Could not encode the rendered PDF page.");
          }
          const url = URL.createObjectURL(blob);
          const world: Size = { width: canvas.width, height: canvas.height };

          // Persist the original PDF file locally and in cloud storage
          const { cloudResult } = await persistFloorDrawing(floorId, file, file.name);

          applyBackground(
            url,
            {
              kind: "pdf",
              name: file.name,
              mime: "application/pdf",
              sizeBytes: file.size,
              width: world.width,
              height: world.height,
              pageCount,
              page: 1,
              importedAt: new Date().toISOString(),
              ...(cloudResult?.storagePath ? { storagePath: cloudResult.storagePath } : {}),
            },
            world,
          );
        } finally {
          await task.destroy();
        }
      } catch (error) {
        setImportError(
          error instanceof Error ? error.message : "Failed to import the PDF.",
        );
      }
    },
    [applyBackground, floorId],
  );

  const clearBackground = React.useCallback(() => {
    if (backgroundUrlRef.current) {
      URL.revokeObjectURL(backgroundUrlRef.current);
      backgroundUrlRef.current = null;
    }
    removeFloorDrawing(floorId, backgroundMeta?.storagePath).catch(console.warn);
    setBackgroundUrl(null);
    setBackgroundMeta(null);
    setImportError(null);
  }, [floorId, backgroundMeta]);

  // Restore drawing automatically on reload/refresh
  React.useEffect(() => {
    let cancelled = false;
    if (initialBackground && !backgroundUrlRef.current) {
      loadFloorDrawing(floorId, initialBackground.storagePath)
        .then(async (result) => {
          if (cancelled || !result) {
            return;
          }
          const blob = result.blob;
          if (blob.type === "application/pdf" || initialBackground.kind === "pdf") {
            try {
              const pdfjs = await import("pdfjs-dist");
              pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";
              const arrayBuffer = await blob.arrayBuffer();
              const task = pdfjs.getDocument({ data: arrayBuffer });
              const pdf = await task.promise;
              const page = await pdf.getPage(1);
              const baseViewport = page.getViewport({ scale: 1 });
              const scale = Math.min(2, 1800 / Math.max(baseViewport.width, 1));
              const renderViewport = page.getViewport({ scale });
              const canvas = document.createElement("canvas");
              canvas.width = Math.max(1, Math.floor(renderViewport.width));
              canvas.height = Math.max(1, Math.floor(renderViewport.height));
              const context = canvas.getContext("2d");
              if (context) {
                await page.render({
                  canvas,
                  canvasContext: context,
                  viewport: renderViewport,
                }).promise;
                const renderedBlob = await new Promise<Blob | null>((res) =>
                  canvas.toBlob(res, "image/png"),
                );
                if (renderedBlob && !cancelled) {
                  const url = URL.createObjectURL(renderedBlob);
                  applyBackground(url, initialBackground, {
                    width: canvas.width,
                    height: canvas.height,
                  });
                }
              }
            } catch (err) {
              console.warn("Failed to render PDF drawing on restore:", err);
            }
          } else {
            const url = URL.createObjectURL(blob);
            if (!cancelled) {
              applyBackground(url, initialBackground, {
                width: initialBackground.width || DEFAULT_WORLD.width,
                height: initialBackground.height || DEFAULT_WORLD.height,
              });
            }
          }
        })
        .catch((err) => {
          console.warn("Failed to restore floor drawing:", err);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [floorId, initialBackground, applyBackground]);

  React.useEffect(() => {
    const urlRef = backgroundUrlRef;
    return () => {
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
      }
    };
  }, []);

  /* ── Persistence (debounced into the shared project store) ───────────── */

  const lastSavedRef = React.useRef<{ fixtures: FixtureInstance[]; meta: FloorBackground | null }>({
    fixtures: initialFixtures,
    meta: initialBackground ?? null,
  });

  React.useEffect(() => {
    // Never persist a mid-drag preview; the commit triggers this again.
    if (liveDoc !== null) {
      return;
    }
    const saved = lastSavedRef.current;
    if (doc.fixtures === saved.fixtures && backgroundMeta === saved.meta) {
      return;
    }
    const fixtures = doc.fixtures;
    const meta = backgroundMeta;
    // Async timers so status transitions never run inside the effect body.
    const markUnsaved = window.setTimeout(() => setSaveStatus("unsaved"), 0);
    const save = window.setTimeout(() => {
      setSaveStatus("saving");
      updateProject(project.id, (current) => {
        const floors = current.floors ?? [];
        const index = floors.findIndex((floor) => floor.id === floorId);
        const nextFloor =
          index >= 0
            ? persistFloor(floors[index], fixtures, meta)
            : persistFloor({ id: floorId, name: floorName, fixtures: [] }, fixtures, meta);
        const nextFloors = [...floors];
        nextFloors[index >= 0 ? index : nextFloors.length] = nextFloor;
        return { ...current, floors: nextFloors };
      });
      lastSavedRef.current = { fixtures, meta };
      setSaveStatus("saved");
    }, AUTOSAVE_DELAY_MS);
    return () => {
      window.clearTimeout(markUnsaved);
      window.clearTimeout(save);
    };
  }, [doc, liveDoc, backgroundMeta, project.id, floorId, floorName]);

  return {
    doc,
    quantities,
    undoAvailable: canUndo(history),
    redoAvailable: canRedo(history),

    selection,
    selectedFixtures,

    tool,
    activeTypeId,
    setTool,
    setActiveTypeId,
    setSelection,
    toggleSelection,
    clearSelection,

    placeFixture,
    beginInteraction,
    previewInteraction,
    commitInteraction,
    cancelInteraction,
    deleteSelection,
    duplicateSelection,
    nudgeSelection,
    updateFixtureProps,
    updateSelectionProps,
    undo,
    redo,

    viewport,
    containerSize,
    contentSize,
    setViewport,
    setContainerSize,
    fitToScreen,
    resetView,
    zoomIn,
    zoomOut,

    backgroundUrl,
    backgroundMeta,
    backgroundRestorable: backgroundMeta !== null && backgroundUrl === null,
    importError,
    importImage,
    importPdf,
    clearBackground,

    saveStatus,
  };
}
