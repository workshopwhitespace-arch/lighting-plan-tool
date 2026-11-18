"use client";

import * as React from "react";
import { persistFloorDrawing, loadFloorDrawing, removeFloorDrawing } from "@/lib/editor/drawing-loader";
import { renderPdfPage } from "@/lib/editor/pdf-import";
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
  computeAutomaticFixtureColor,
  findPaletteColorByHex,
  getModelKey,
  resolveFloorModelColors,
} from "@/lib/editor/palette";
import {
  addArea,
  createAreaId,
  deleteArea,
  rotateAreaShape,
  setAreaShapeRotation,
  syncAreaColorsWithFixtures,
  updateArea,
} from "@/lib/editor/area-ops";
import {
  addFixture,
  alignFixtures,
  createFixtureFromCatalog,
  createFixtureId,
  deleteFixtures,
  distributeFixtures,
  duplicateFixtures,
  nudgeFixtures,
  pruneSelection,
  rotateFixtures,
  setFixturesRotation,
  scaleFixtures,
  setFixturesScale,
  updateFixture,
  updateFixtures,
  type AlignmentType,
  type CreateFixtureOptions,
  type DistributionType,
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
  AreaShape,
  CropBox,
  DrawingDisplayMode,
  EditorDoc,
  EditorTool,
  FixtureId,
  FixtureInstance,
  ModelColorMap,
} from "@/lib/editor/types";
import type { FixtureCatalogEntry } from "@/lib/fixtures/catalog";
import {
  DEFAULT_PLAN_LAYOUT,
  a3SheetSize,
  autoPlanRect,
  centerPlan,
  createCalibration,
  nudgePlan,
  normalizeSheetOrientation,
  planScalePercent,
  resetPlanScale as resetPlanScaleLayout,
  resolvePlanRect,
  transformAreasForPlanRectChange,
  transformFixturesForPlanRectChange,
  withPlanFit,
  withPlanScale,
  type PlanCalibration,
  type PlanFitMode,
  type PlanLayout,
  type SheetOrientation,
  type Rect,
} from "@/lib/editor/sheet";
import { generateId, type Floor, type FloorBackground, type Project } from "@/lib/projects";

/** How long an edit must sit idle before it is written to local storage. */
const AUTOSAVE_DELAY_MS = 600;

export type SaveStatus = "saved" | "unsaved" | "saving" | "pending_sync";

export interface UseEditorOptions {
  project: Project;
  floorId: string;
  floorName: string;
  /** Fixture layout loaded from the project store. */
  initialFixtures: FixtureInstance[];
  /** Background metadata from the store (image/PDF bytes are NOT persisted). */
  initialBackground?: FloorBackground;
  /** Fixed A3 sheet orientation for this floor. */
  initialSheetOrientation?: SheetOrientation;
  /** Initial floor plan opacity (0-100 or 0-1) */
  initialBackgroundOpacity?: number;
  /** Custom area marking shapes (Phase 8E) */
  initialAreas?: AreaShape[];
  /** Floor-level model color assignments */
  initialModelColors?: ModelColorMap;
  /** Deleted fixture IDs preserved as tombstones */
  initialDeletedFixtureIds?: string[];
}

export type { AlignmentType, DistributionType };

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
  /** Wattage variant selected for the next placement. */
  activeWattage: number | null;
  setTool: (tool: EditorTool) => void;
  setActiveTypeId: (typeId: string | null) => void;
  setActiveWattage: (wattage: number | null) => void;
  /** Body finish / CCT applied to newly placed fixtures. */
  placementFinish: string;
  placementCct: string;
  setPlacementFinish: (finish: string) => void;
  setPlacementCct: (cct: string) => void;
  setSelection: (ids: readonly FixtureId[]) => void;
  toggleSelection: (id: FixtureId, additive: boolean) => void;
  clearSelection: () => void;

  /* Document actions */
  placeFixture: (
    entry: FixtureCatalogEntry,
    at: { x: number; y: number },
    options?: CreateFixtureOptions,
  ) => FixtureId;
  beginInteraction: () => void;
  previewInteraction: (next: EditorDoc) => void;
  commitInteraction: () => void;
  cancelInteraction: () => void;
  deleteSelection: () => void;
  duplicateSelection: () => void;
  nudgeSelection: (direction: "up" | "down" | "left" | "right", step?: number) => void;
  alignSelection: (alignment: AlignmentType) => void;
  distributeSelection: (distribution: DistributionType) => void;
  rotateSelection?: (deltaDegrees: number) => void;
  setSelectionRotation?: (degrees: number) => void;
  scaleSelection?: (deltaFactor: number) => void;
  setSelectionScale?: (scale: number) => void;
  updateFixtureProps: (
    id: FixtureId,
    patch: Partial<Omit<FixtureInstance, "id">>,
    coalesceKey?: string,
  ) => void;
  updateSelectionProps: (patch: Partial<Omit<FixtureInstance, "id">>) => void;
  resetFixtureColorToAuto: (id: FixtureId) => void;
  undo: () => void;
  redo: () => void;

  /* Area Marking (Phase 8E) */
  selectedAreaId: string | null;
  setSelectedAreaId: (id: string | null) => void;
  addArea: (area: AreaShape) => void;
  updateArea: (id: string, patch: Partial<AreaShape>) => void;
  deleteArea: (id: string) => void;
  rotateArea?: (id: string, deltaDegrees: number) => void;
  setAreaRotation?: (id: string, degrees: number) => void;

  /* Clipboard: Copy & Paste */
  copySelected?: () => void;
  pasteCopied?: () => void;
  canCopy?: boolean;
  canPaste?: boolean;

  /* Line Tool Settings */
  activeLineThickness?: number;
  setActiveLineThickness?: (thickness: number) => void;

  /* Corner Radius Active Defaults */
  activeRectangleRadius?: number;
  setActiveRectangleRadius?: (r: number) => void;
  activeRectangleRadii?: { tl: number; tr: number; br: number; bl: number };
  setActiveRectangleRadii?: (radii: { tl: number; tr: number; br: number; bl: number }) => void;
  activeRectangleRadiusLinked?: boolean;
  setActiveRectangleRadiusLinked?: (linked: boolean) => void;
  activePolygonRadius?: number;
  setActivePolygonRadius?: (r: number) => void;
  activePolygonRadiusLinked?: boolean;
  setActivePolygonRadiusLinked?: (linked: boolean) => void;

  /* Drawing Display Mode & Crop (Phase 8E) */
  drawingDisplayMode: DrawingDisplayMode;
  grayscaleIntensity: number;
  setDrawingDisplayMode: (mode: DrawingDisplayMode, intensity?: number) => void;
  crop: CropBox | null;
  applyCrop: (crop: CropBox, cropRect?: Rect) => void;
  resetCrop: () => void;
  planLocked: boolean;
  setPlanLocked: (locked: boolean) => void;
  togglePlanLock: () => void;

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
  backgroundOpacity?: number;
  setBackgroundOpacity?: (opacity: number) => void;
  importError: string | null;
  importImage: (file: File) => Promise<void>;
  importPdf: (file: File, pageNumber?: number) => Promise<void>;
  importMultiplePdfPages: (
    file: File,
    pages: number[],
    onProgress?: (current: number, total: number, pageNumber: number) => void,
  ) => Promise<void>;
  clearBackground: () => void;

  /* A3 sheet, plan placement & real-world scale */
  sheetOrientation: SheetOrientation;
  setSheetOrientation: (orientation: SheetOrientation) => void;
  sheetSize: Size;
  /** Plan rectangle inside the sheet (null when no drawing is loaded). */
  planRect: { x: number; y: number; width: number; height: number } | null;
  planSelected: boolean;
  setPlanSelected: (selected: boolean) => void;
  updatePlanRect: (
    newRect: { x: number; y: number; width: number; height: number },
    opts?: { baseDoc?: EditorDoc; fromRect?: Rect },
  ) => void;
  planLayout: PlanLayout | undefined;
  planScale: number;
  planFit: PlanFitMode;
  setPlanFit: (fit: PlanFitMode) => void;
  setPlanScale: (percent: number) => void;
  nudgePlanBy: (dx: number, dy: number) => void;
  centerPlanOnSheet: () => void;
  resetPlanScale: () => void;
  calibration: PlanCalibration | undefined;
  calibrating: boolean;
  calibrationPoints: { x: number; y: number }[];
  startCalibration: () => void;
  cancelCalibration: () => void;
  addCalibrationPoint: (point: { x: number; y: number }) => void;
  applyCalibration: (value: number, unit: import("@/lib/editor/sheet").DistanceUnit) => boolean;
  clearCalibration: () => void;

  /* Snapping & Guides */
  snapEnabled: boolean;
  setSnapEnabled: (enabled: boolean | ((current: boolean) => boolean)) => void;
  toggleSnap: () => void;

  /* Persistence */
  saveStatus: SaveStatus;
  flushAutosave: () => void;
}

/** Reads the natural pixel size of an image object URL. */
function readImageSize(url: string): Promise<Size> {
  return new Promise<Size>((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Could not read the image file."));
    image.src = url;
  });
}

/**
 * True when two background descriptors describe the same stored bytes.
 * Used to avoid rewriting (and re-syncing) a project on every editor open.
 */
function sameBackgroundMeta(a: FloorBackground, b: FloorBackground): boolean {
  return (
    a.kind === b.kind &&
    a.mime === b.mime &&
    a.sizeBytes === b.sizeBytes &&
    a.width === b.width &&
    a.height === b.height
  );
}

function persistFloor(
  floor: Floor,
  fixtures: FixtureInstance[],
  areas: AreaShape[],
  background: FloorBackground | null,
  modelColors?: ModelColorMap,
  deletedFixtureIds?: string[],
  sheetOrientation?: SheetOrientation,
): Floor {
  const mergedDeleted = Array.from(
    new Set([...(floor.deletedFixtureIds ?? []), ...(deletedFixtureIds ?? [])]),
  );
  const activeFixtures = fixtures.filter((f) => !mergedDeleted.includes(f.id));
  const next: Floor = {
    ...floor,
    fixtures: activeFixtures,
    areas,
    ...(mergedDeleted.length > 0 ? { deletedFixtureIds: mergedDeleted } : {}),
  };
  if (sheetOrientation) {
    next.sheetOrientation = sheetOrientation;
  }
  if (background) {
    next.background = background;
    if (background.opacity !== undefined) {
      next.backgroundOpacity = background.opacity;
    }
  } else {
    delete next.background;
  }
  if (modelColors && Object.keys(modelColors).length > 0) {
    next.modelColors = modelColors;
  } else {
    delete next.modelColors;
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
  const {
    project,
    floorId,
    floorName,
    initialFixtures,
    initialBackground,
    initialBackgroundOpacity,
    initialAreas,
    initialModelColors,
    initialDeletedFixtureIds,
    initialSheetOrientation,
  } = options;

  const initialOpacity =
    initialBackground?.opacity !== undefined
      ? (initialBackground.opacity <= 1 ? Math.round(initialBackground.opacity * 100) : Math.round(initialBackground.opacity))
      : (initialBackgroundOpacity !== undefined
        ? (initialBackgroundOpacity <= 1 ? Math.round(initialBackgroundOpacity * 100) : Math.round(initialBackgroundOpacity))
        : 100);

  const [backgroundOpacity, setBackgroundOpacityState] = React.useState<number>(initialOpacity);

  const [history, setHistory] = React.useState<HistoryState<EditorDoc>>(() => {
    const floorDeleted = project?.floors?.find((f) => f.id === floorId)?.deletedFixtureIds ?? [];
    const mergedDeleted = new Set([...(initialDeletedFixtureIds ?? []), ...floorDeleted]);
    const cleanFixtures = initialFixtures.filter((f) => !mergedDeleted.has(f.id));
    const initialOrientation = normalizeSheetOrientation(initialSheetOrientation);
    return createHistory<EditorDoc>({
      fixtures: cleanFixtures,
      areas: initialAreas ?? [],
      modelColors: resolveFloorModelColors({
        fixtures: cleanFixtures,
        modelColors: initialModelColors,
      }),
      deletedFixtureIds: Array.from(mergedDeleted),
      background: initialBackground ?? null,
      backgroundOpacity: initialOpacity,
      sheetOrientation: initialOrientation,
    });
  });
  const [liveDoc, setLiveDoc] = React.useState<EditorDoc | null>(null);
  const [selection, setSelectionState] = React.useState<FixtureId[]>([]);
  const [selectedAreaId, setSelectedAreaId] = React.useState<string | null>(null);
  const [planSelected, setPlanSelectedState] = React.useState(false);
  const [tool, setTool] = React.useState<EditorTool>("select");
  const [activeTypeId, setActiveTypeIdState] = React.useState<string | null>(null);
  const [activeWattage, setActiveWattageState] = React.useState<number | null>(null);
  const [placementFinish, setPlacementFinish] = React.useState("White");
  const [placementCct, setPlacementCct] = React.useState("3000K");

  const [containerSize, setContainerSizeState] = React.useState<Size>({
    width: 1200,
    height: 800,
  });
  const [viewport, setViewportState] = React.useState<Viewport>(() =>
    fitViewport(
      a3SheetSize(normalizeSheetOrientation(initialSheetOrientation)),
      { width: 1200, height: 800 },
    ),
  );
  const initialFitRef = React.useRef(false);
  const containerSizeRef = React.useRef<Size>({ width: 1200, height: 800 });
  const prevSizeRef = React.useRef<Size>({ width: 0, height: 0 });

  const [backgroundUrl, setBackgroundUrl] = React.useState<string | null>(null);
  const [backgroundMeta, setBackgroundMeta] = React.useState<FloorBackground | null>(
    initialBackground ?? null,
  );
  const backgroundMetaRef = React.useRef<FloorBackground | null>(backgroundMeta);
  React.useEffect(() => {
    backgroundMetaRef.current = backgroundMeta;
  }, [backgroundMeta]);
  const backgroundOpacityRef = React.useRef<number>(initialOpacity);
  React.useEffect(() => {
    backgroundOpacityRef.current = backgroundOpacity;
  }, [backgroundOpacity]);
  const [importError, setImportError] = React.useState<string | null>(null);
  const backgroundUrlRef = React.useRef<string | null>(null);

  const [sheetOrientation, setSheetOrientationState] = React.useState<SheetOrientation>(() =>
    normalizeSheetOrientation(initialSheetOrientation),
  );
  const sheetOrientationRef = React.useRef<SheetOrientation>(
    normalizeSheetOrientation(initialSheetOrientation),
  );
  React.useEffect(() => {
    sheetOrientationRef.current = sheetOrientation;
  }, [sheetOrientation]);
  const [calibrating, setCalibrating] = React.useState(false);
  const [calibrationPoints, setCalibrationPoints] = React.useState<
    { x: number; y: number }[]
  >([]);

  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("saved");
  const [snapEnabled, setSnapEnabled] = React.useState(true);

  const toggleSnap = React.useCallback(() => {
    setSnapEnabled((current) => !current);
  }, []);

  /* ── Derived ─────────────────────────────────────────────────────────── */

  const doc = liveDoc ?? history.present;
  const quantities = React.useMemo(() => computeQuantities(history.present), [history.present]);
  const selectedFixtures = React.useMemo(() => {
    if (selection.length === 0) {
      return [];
    }
    const ids = new Set(selection);
    return doc.fixtures.filter((fixture) => ids.has(fixture.id));
  }, [doc, selection]);

  const contentSize: Size = React.useMemo(() => a3SheetSize(sheetOrientation), [sheetOrientation]);

  /* ── A3 sheet & plan placement ───────────────────────────────────────── */

  const planLayout = backgroundMeta?.plan;
  const planImage: Size | null = React.useMemo(() => {
    if (!backgroundMeta || backgroundMeta.width <= 0 || backgroundMeta.height <= 0) {
      return null;
    }
    if (backgroundMeta.crop && backgroundMeta.crop.width > 0 && backgroundMeta.crop.height > 0) {
      return { width: backgroundMeta.crop.width, height: backgroundMeta.crop.height };
    }
    return { width: backgroundMeta.width, height: backgroundMeta.height };
  }, [backgroundMeta]);
  const planRect = React.useMemo(
    () => resolvePlanRect(planImage, planLayout, sheetOrientation),
    [planImage, planLayout, sheetOrientation],
  );
  const planScale = planScalePercent(planLayout);
  const planFit: PlanFitMode = planLayout?.fit ?? "fit";
  const calibration = backgroundMeta?.calibration;

  const planLocked: boolean = Boolean(backgroundMeta?.locked);

  /* ── Real-world scale calibration ────────────────────────────────────── */

  const startCalibration = React.useCallback(() => {
    setCalibrating(true);
    setCalibrationPoints([]);
  }, []);

  const cancelCalibration = React.useCallback(() => {
    setCalibrating(false);
    setCalibrationPoints([]);
  }, []);

  const addCalibrationPoint = React.useCallback((point: { x: number; y: number }) => {
    setCalibrationPoints((current) => {
      if (current.length >= 2) {
        return [point];
      }
      return [...current, point];
    });
  }, []);

  const applyCalibration = React.useCallback(
    (value: number, unit: import("@/lib/editor/sheet").DistanceUnit): boolean => {
      if (calibrationPoints.length !== 2) {
        return false;
      }
      const result = createCalibration(
        calibrationPoints[0],
        calibrationPoints[1],
        value,
        unit,
      );
      if (!result) {
        return false;
      }
      setBackgroundMeta((current) => (current ? { ...current, calibration: result } : current));
      setCalibrating(false);
      setCalibrationPoints([]);
      return true;
    },
    [calibrationPoints],
  );

  const clearCalibration = React.useCallback(() => {
    setBackgroundMeta((current) => {
      if (!current) {
        return current;
      }
      const next = { ...current };
      delete next.calibration;
      return next;
    });
  }, []);

  /* ── Selection ───────────────────────────────────────────────────────── */

  const setPlanSelected = React.useCallback((selected: boolean) => {
    setPlanSelectedState(selected);
    if (selected) {
      setSelectionState([]);
      setSelectedAreaId(null);
    }
  }, []);

  const setSelection = React.useCallback((ids: readonly FixtureId[]) => {
    setSelectionState([...ids]);
    if (ids.length > 0) {
      setSelectedAreaId(null);
      setPlanSelectedState(false);
    }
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
    setSelectedAreaId(null);
    setPlanSelectedState(false);
  }, []);

  const clearSelection = React.useCallback(() => {
    setSelectionState((current) => (current.length === 0 ? current : []));
  }, []);

  const setActiveTypeId = React.useCallback((typeId: string | null) => {
    setActiveTypeIdState(typeId);
    // A wattage variant belongs to a specific model; reset it when the model
    // changes so the palette can choose the new model's first variant.
    setActiveWattageState(null);
  }, []);

  const setActiveWattage = React.useCallback((wattage: number | null) => {
    setActiveWattageState(wattage);
  }, []);

  /* ── Document actions ────────────────────────────────────────────────── */

  const liveDocRef = React.useRef<EditorDoc | null>(null);
  React.useEffect(() => {
    liveDocRef.current = liveDoc;
  });

  const latestDocRef = React.useRef<EditorDoc>(history.present);
  const historyPresentRef = React.useRef<EditorDoc>(history.present);
  React.useEffect(() => {
    latestDocRef.current = liveDoc ?? history.present;
    historyPresentRef.current = history.present;
  }, [liveDoc, history.present]);

  const flushSaveRef = React.useRef<(explicitDoc?: EditorDoc) => void>(() => { });

  const currentDoc = React.useCallback(
    (): EditorDoc => liveDocRef.current ?? latestDocRef.current,
    [],
  );

  const commit = React.useCallback(
    (next: EditorDoc, opts?: { coalesceKey?: string }) => {
      const fullDoc: EditorDoc = {
        background: next.background !== undefined ? next.background : backgroundMetaRef.current,
        backgroundOpacity:
          next.backgroundOpacity !== undefined
            ? next.backgroundOpacity
            : backgroundOpacityRef.current,
        sheetOrientation:
          next.sheetOrientation !== undefined
            ? next.sheetOrientation
            : sheetOrientationRef.current,
        ...next,
      };
      latestDocRef.current = fullDoc;
      historyPresentRef.current = fullDoc;
      setLiveDoc(null);
      liveDocRef.current = null;
      if (next.background !== undefined && next.background !== backgroundMetaRef.current) {
        backgroundMetaRef.current = next.background;
        setBackgroundMeta(next.background);
      }
      if (
        next.backgroundOpacity !== undefined &&
        next.backgroundOpacity !== backgroundOpacityRef.current
      ) {
        backgroundOpacityRef.current = next.backgroundOpacity;
        setBackgroundOpacityState(next.backgroundOpacity);
      }
      if (
        next.sheetOrientation !== undefined &&
        next.sheetOrientation !== sheetOrientationRef.current
      ) {
        sheetOrientationRef.current = next.sheetOrientation;
        setSheetOrientationState(next.sheetOrientation);
      }
      setHistory((current) => commitHistory(current, fullDoc, opts));
    },
    [],
  );

  const setPlanLocked = React.useCallback(
    (locked: boolean) => {
      const current = backgroundMetaRef.current;
      if (!current) return;
      const nextMeta: FloorBackground = {
        ...current,
        locked,
      };
      setBackgroundMeta(nextMeta);
      if (locked) {
        setPlanSelectedState(false);
      }
      const activeDoc = currentDoc();
      commit({
        ...activeDoc,
        background: nextMeta,
      });
    },
    [commit, currentDoc],
  );

  const togglePlanLock = React.useCallback(() => {
    setPlanLocked(!planLocked);
  }, [planLocked, setPlanLocked]);

  const updatePlanLayout = React.useCallback(
    (updater: (layout: PlanLayout) => PlanLayout) => {
      const current = backgroundMetaRef.current;
      if (!current) {
        return;
      }
      const prevLayout = current.plan ?? DEFAULT_PLAN_LAYOUT;
      const nextLayout = updater(prevLayout);
      if (
        prevLayout.fit === nextLayout.fit &&
        prevLayout.scale === nextLayout.scale &&
        prevLayout.offsetX === nextLayout.offsetX &&
        prevLayout.offsetY === nextLayout.offsetY
      ) {
        return;
      }

      const nextMeta: FloorBackground = { ...current, plan: nextLayout };
      const activeDoc = currentDoc();
      let updatedFixtures = activeDoc.fixtures;
      let updatedAreas = activeDoc.areas ?? [];

      if (current.width > 0 && current.height > 0) {
        const fromRect = resolvePlanRect(
          { width: current.width, height: current.height },
          prevLayout,
          sheetOrientation,
        );
        const toRect = resolvePlanRect(
          { width: current.width, height: current.height },
          nextLayout,
          sheetOrientation,
        );
        if (
          fromRect &&
          toRect &&
          (fromRect.x !== toRect.x ||
            fromRect.y !== toRect.y ||
            fromRect.width !== toRect.width ||
            fromRect.height !== toRect.height)
        ) {
          if (activeDoc.fixtures.length > 0) {
            updatedFixtures = transformFixturesForPlanRectChange(
              activeDoc.fixtures,
              fromRect,
              toRect,
            );
          }
          if (activeDoc.areas && activeDoc.areas.length > 0) {
            updatedAreas = transformAreasForPlanRectChange(
              activeDoc.areas,
              fromRect,
              toRect,
            );
          }
        }
      }

      setBackgroundMeta(nextMeta);
      commit({
        ...activeDoc,
        fixtures: updatedFixtures,
        areas: updatedAreas,
        background: nextMeta,
      });
    },
    [commit, currentDoc, sheetOrientation],
  );

  const setPlanFit = React.useCallback(
    (fit: PlanFitMode) => {
      updatePlanLayout((layout) => withPlanFit(layout, fit));
    },
    [updatePlanLayout],
  );

  const setPlanScale = React.useCallback(
    (percent: number) => {
      updatePlanLayout((layout) => withPlanScale(layout, percent));
    },
    [updatePlanLayout],
  );

  const nudgePlanBy = React.useCallback(
    (dx: number, dy: number) => {
      updatePlanLayout((layout) => nudgePlan(layout, dx, dy));
    },
    [updatePlanLayout],
  );

  const centerPlanOnSheet = React.useCallback(() => {
    updatePlanLayout((layout) => centerPlan(layout));
  }, [updatePlanLayout]);

  const resetPlanScale = React.useCallback(() => {
    updatePlanLayout((layout) => resetPlanScaleLayout(layout));
  }, [updatePlanLayout]);

  const updatePlanRect = React.useCallback(
    (
      toRect: { x: number; y: number; width: number; height: number },
      opts?: { baseDoc?: EditorDoc; fromRect?: Rect },
    ) => {
      const current = backgroundMetaRef.current;
      if (!current || !current.width || !current.height) return;
      const currentLayout = current.plan ?? DEFAULT_PLAN_LAYOUT;
      const imageSize =
        current.crop && current.crop.width > 0 && current.crop.height > 0
          ? { width: current.crop.width, height: current.crop.height }
          : { width: current.width, height: current.height };
      const auto = autoPlanRect(
        imageSize,
        currentLayout.fit,
        sheetOrientation,
      );
      if (auto.width <= 0 || auto.height <= 0) return;

      const fromRect = opts?.fromRect ?? resolvePlanRect(imageSize, currentLayout, sheetOrientation);
      const baseDoc = opts?.baseDoc ?? historyPresentRef.current;

      const newScale = (toRect.width / auto.width) * 100;
      const newOffsetX = (toRect.x + toRect.width / 2) - (auto.x + auto.width / 2);
      const newOffsetY = (toRect.y + toRect.height / 2) - (auto.y + auto.height / 2);

      const nextMeta: FloorBackground = {
        ...current,
        plan: {
          ...currentLayout,
          scale: Math.round(newScale * 100) / 100,
          offsetX: Math.round(newOffsetX * 100) / 100,
          offsetY: Math.round(newOffsetY * 100) / 100,
        },
      };

      let updatedFixtures = baseDoc.fixtures;
      let updatedAreas = baseDoc.areas ?? [];

      if (
        fromRect &&
        (fromRect.x !== toRect.x ||
          fromRect.y !== toRect.y ||
          fromRect.width !== toRect.width ||
          fromRect.height !== toRect.height)
      ) {
        if (baseDoc.fixtures.length > 0) {
          updatedFixtures = transformFixturesForPlanRectChange(
            baseDoc.fixtures,
            fromRect,
            toRect,
          );
        }
        if (baseDoc.areas && baseDoc.areas.length > 0) {
          updatedAreas = transformAreasForPlanRectChange(
            baseDoc.areas,
            fromRect,
            toRect,
          );
        }
      }

      setBackgroundMeta(nextMeta);
      commit({
        ...baseDoc,
        fixtures: updatedFixtures,
        areas: updatedAreas,
        background: nextMeta,
      });
    },
    [commit, sheetOrientation],
  );

  const setSheetOrientation = React.useCallback(
    (orientation: SheetOrientation) => {
      const next = normalizeSheetOrientation(orientation);
      if (next === sheetOrientation) {
        return;
      }
      const current = backgroundMetaRef.current;
      const activeDoc = currentDoc();
      let updatedFixtures = activeDoc.fixtures;
      let updatedAreas = activeDoc.areas ?? [];

      if (current && current.width > 0 && current.height > 0) {
        const fromRect = resolvePlanRect(
          { width: current.width, height: current.height },
          current.plan,
          sheetOrientation,
        );
        const toRect = resolvePlanRect(
          { width: current.width, height: current.height },
          current.plan,
          next,
        );
        if (
          fromRect &&
          toRect &&
          (fromRect.x !== toRect.x ||
            fromRect.y !== toRect.y ||
            fromRect.width !== toRect.width ||
            fromRect.height !== toRect.height)
        ) {
          if (activeDoc.fixtures.length > 0) {
            updatedFixtures = transformFixturesForPlanRectChange(
              activeDoc.fixtures,
              fromRect,
              toRect,
            );
          }
          if (activeDoc.areas && activeDoc.areas.length > 0) {
            updatedAreas = transformAreasForPlanRectChange(
              activeDoc.areas,
              fromRect,
              toRect,
            );
          }
        }
      }
      sheetOrientationRef.current = next;
      setSheetOrientationState(next);
      const container = containerSizeRef.current;
      setViewportState(
        fitViewport(
          a3SheetSize(next),
          container.width > 0 ? container : { width: 1200, height: 800 },
        ),
      );
      commit({
        ...activeDoc,
        fixtures: updatedFixtures,
        areas: updatedAreas,
        background: current,
        sheetOrientation: next,
      });
      updateProject(project.id, (currentProj) => {
        const floors = currentProj.floors ?? [];
        const index = floors.findIndex((floor) => floor.id === floorId);
        if (index < 0) {
          return currentProj;
        }
        const nextFloors = [...floors];
        nextFloors[index] = { ...floors[index], sheetOrientation: next };
        return { ...currentProj, updatedAt: new Date().toISOString(), floors: nextFloors };
      });
    },
    [commit, currentDoc, floorId, project.id, sheetOrientation],
  );

  const placeFixture = React.useCallback(
    (
      entry: FixtureCatalogEntry,
      at: { x: number; y: number },
      options?: CreateFixtureOptions,
    ): FixtureId => {
      const current = currentDoc();
      const modelKey = entry.id || entry.model;
      const assigned = computeAutomaticFixtureColor({
        targetPoint: at,
        existingFixtures: current.fixtures,
        modelKey,
        entry,
        modelColors: current.modelColors,
      });

      if (assigned.isAllAssigned) {
        console.warn(
          "All 20 palette colors are currently in use on this floor. Reusing palette color:",
          assigned.hex,
        );
      }

      const maxCreationIndex = current.fixtures.reduce(
        (max, f) => Math.max(max, f.creationIndex ?? 0),
        0,
      );
      const creationIndex = maxCreationIndex + 1;

      const fixture = createFixtureFromCatalog(
        entry,
        at,
        createFixtureId(),
        {
          hex: assigned.hex,
          paletteIndex: assigned.paletteIndex,
          colorMode: assigned.colorMode,
          creationIndex,
        },
        {
          wattage: options?.wattage ?? activeWattage,
          finish: options?.finish ?? placementFinish,
          cct: options?.cct ?? placementCct,
        },
      );

      const next = addFixture(
        {
          ...current,
          modelColors: assigned.modelColors ?? current.modelColors,
        },
        fixture,
      );
      commit(next.doc);
      setSelectionState([next.id]);
      setSelectedAreaId(null);
      return next.id;
    },
    [activeWattage, commit, currentDoc, placementCct, placementFinish],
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
      commit(current);
    }
  }, [commit]);

  const cancelInteraction = React.useCallback(() => {
    liveDocRef.current = null;
    latestDocRef.current = historyPresentRef.current;
    setLiveDoc(null);
  }, []);

  const deleteSelection = React.useCallback(() => {
    if (selection.length === 0) {
      if (selectedAreaId) {
        const next = deleteArea(currentDoc(), selectedAreaId);
        commit(next);
        setSelectedAreaId(null);
        flushSaveRef.current(next);
      }
      return;
    }
    const next = deleteFixtures(currentDoc(), selection);
    commit(next);
    setSelectionState([]);
    // Immediately persist deletion without waiting for autosave debounce delay
    flushSaveRef.current(next);
  }, [commit, currentDoc, selection, selectedAreaId]);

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

  const alignSelection = React.useCallback(
    (alignment: AlignmentType) => {
      if (selection.length < 2) {
        return;
      }
      const before = currentDoc();
      const next = alignFixtures(before, selection, alignment);
      if (next !== before) {
        commit(next);
      }
    },
    [commit, currentDoc, selection],
  );

  const distributeSelection = React.useCallback(
    (distribution: DistributionType) => {
      if (selection.length < 3) {
        return;
      }
      const before = currentDoc();
      const next = distributeFixtures(before, selection, distribution);
      if (next !== before) {
        commit(next);
      }
    },
    [commit, currentDoc, selection],
  );

  const updateFixtureProps = React.useCallback(
    (id: FixtureId, patch: Partial<Omit<FixtureInstance, "id">>, coalesceKey?: string) => {
      const patchWithMode: Partial<Omit<FixtureInstance, "id">> = { ...patch };
      if (patch.color) {
        patchWithMode.colorMode = "manual";
        const paletteCol = findPaletteColorByHex(patch.color);
        if (paletteCol) {
          patchWithMode.paletteIndex = paletteCol.index;
        }
      }
      const updated = updateFixture(currentDoc(), id, patchWithMode);
      commit(syncAreaColorsWithFixtures(updated), {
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
      const patchWithMode: Partial<Omit<FixtureInstance, "id">> = { ...patch };
      if (patch.color) {
        patchWithMode.colorMode = "manual";
        const paletteCol = findPaletteColorByHex(patch.color);
        if (paletteCol) {
          patchWithMode.paletteIndex = paletteCol.index;
        }
      }
      const updated = updateFixtures(currentDoc(), selection, patchWithMode);
      commit(syncAreaColorsWithFixtures(updated), {
        coalesceKey: `props:multi:${selection.join(",")}`,
      });
    },
    [commit, currentDoc, selection],
  );

  const rotateSelection = React.useCallback(
    (deltaDegrees: number) => {
      if (selection.length === 0) return;
      commit(rotateFixtures(currentDoc(), selection, deltaDegrees));
    },
    [commit, currentDoc, selection],
  );

  const setSelectionRotation = React.useCallback(
    (degrees: number) => {
      if (selection.length === 0) return;
      commit(setFixturesRotation(currentDoc(), selection, degrees));
    },
    [commit, currentDoc, selection],
  );

  const scaleSelection = React.useCallback(
    (deltaFactor: number) => {
      if (selection.length === 0) return;
      commit(scaleFixtures(currentDoc(), selection, deltaFactor));
    },
    [commit, currentDoc, selection],
  );

  const setSelectionScale = React.useCallback(
    (scale: number) => {
      if (selection.length === 0) return;
      commit(setFixturesScale(currentDoc(), selection, scale));
    },
    [commit, currentDoc, selection],
  );

  const resetFixtureColorToAuto = React.useCallback(
    (id: FixtureId) => {
      const current = currentDoc();
      const target = current.fixtures.find((f) => f.id === id);
      if (!target) return;
      const modelKey = getModelKey(target);
      const assigned = computeAutomaticFixtureColor({
        targetPoint: { x: target.x, y: target.y },
        existingFixtures: current.fixtures.filter((f) => f.id !== id),
        modelKey,
        entry: target,
        modelColors: current.modelColors,
      });
      const updated = updateFixture(current, id, {
        color: assigned.hex,
        colorMode: "auto",
        paletteIndex: assigned.paletteIndex,
      });
      const nextDoc = {
        ...updated,
        modelColors: assigned.modelColors ?? current.modelColors,
      };
      commit(syncAreaColorsWithFixtures(nextDoc));
    },
    [commit, currentDoc],
  );

  /* ── Area Marking actions ────────────────────────────────────────────── */

  const addAreaAction = React.useCallback(
    (area: AreaShape) => {
      commit(addArea(currentDoc(), area));
      setSelectedAreaId(area.id);
      setSelectionState([]);
    },
    [commit, currentDoc],
  );

  const updateAreaAction = React.useCallback(
    (id: string, patch: Partial<AreaShape>) => {
      commit(updateArea(currentDoc(), id, patch));
    },
    [commit, currentDoc],
  );

  const deleteAreaAction = React.useCallback(
    (id: string) => {
      commit(deleteArea(currentDoc(), id));
      setSelectedAreaId((current) => (current === id ? null : current));
    },
    [commit, currentDoc],
  );

  const rotateAreaAction = React.useCallback(
    (id: string, deltaDegrees: number) => {
      commit(rotateAreaShape(currentDoc(), id, deltaDegrees));
    },
    [commit, currentDoc],
  );

  const setAreaRotationAction = React.useCallback(
    (id: string, degrees: number) => {
      commit(setAreaShapeRotation(currentDoc(), id, degrees));
    },
    [commit, currentDoc],
  );

  /* ── Line Tool Settings ──────────────────────────────────────────────── */
  const [activeLineThickness, setActiveLineThickness] = React.useState<number>(3);

  /* ── Corner Radius Active Defaults ───────────────────────────────────── */
  const [activeRectangleRadius, setActiveRectangleRadius] = React.useState<number>(0);
  const [activeRectangleRadii, setActiveRectangleRadii] = React.useState<{
    tl: number;
    tr: number;
    br: number;
    bl: number;
  }>({ tl: 0, tr: 0, br: 0, bl: 0 });
  const [activeRectangleRadiusLinked, setActiveRectangleRadiusLinked] =
    React.useState<boolean>(true);
  const [activePolygonRadius, setActivePolygonRadius] = React.useState<number>(0);
  const [activePolygonRadiusLinked, setActivePolygonRadiusLinked] =
    React.useState<boolean>(true);

  /* ── Clipboard (Copy / Paste) ────────────────────────────────────────── */
  const [clipboard, setClipboard] = React.useState<{
    areas?: AreaShape[];
    fixtures?: FixtureInstance[];
  } | null>(null);

  const canCopy = Boolean(selectedAreaId || selection.length > 0);
  const canPaste = Boolean(
    clipboard &&
      ((clipboard.areas && clipboard.areas.length > 0) ||
        (clipboard.fixtures && clipboard.fixtures.length > 0)),
  );

  const copySelected = React.useCallback(() => {
    const toCopy: { areas?: AreaShape[]; fixtures?: FixtureInstance[] } = {};
    const cDoc = currentDoc();
    if (selectedAreaId) {
      const area = (cDoc.areas ?? []).find((a) => a.id === selectedAreaId);
      if (area) {
        toCopy.areas = [JSON.parse(JSON.stringify(area))];
      }
    }
    if (selection.length > 0) {
      const fixtures = cDoc.fixtures.filter((f) => selection.includes(f.id));
      if (fixtures.length > 0) {
        toCopy.fixtures = JSON.parse(JSON.stringify(fixtures));
      }
    }
    if (toCopy.areas?.length || toCopy.fixtures?.length) {
      setClipboard(toCopy);
    }
  }, [selectedAreaId, selection, currentDoc]);

  const pasteCopied = React.useCallback(() => {
    if (!clipboard) return;
    const cDoc = currentDoc();
    const nextAreas = [...(cDoc.areas ?? [])];
    const nextFixtures = [...cDoc.fixtures];
    let pastedAreaId: string | null = null;
    const pastedFixtureIds: string[] = [];

    const offset = 25; // 25px offset so duplicated object is clearly visible

    if (clipboard.areas && clipboard.areas.length > 0) {
      for (const item of clipboard.areas) {
        const newId = createAreaId();
        pastedAreaId = newId;
        const duplicated: AreaShape = {
          ...JSON.parse(JSON.stringify(item)),
          id: newId,
          x: item.x + offset,
          y: item.y + offset,
          points: item.points
            ? item.points.map((p: { x: number; y: number }) => ({ x: p.x + offset, y: p.y + offset }))
            : undefined,
        };
        nextAreas.push(duplicated);
      }
    }

    if (clipboard.fixtures && clipboard.fixtures.length > 0) {
      for (const item of clipboard.fixtures) {
        const newId = generateId("fx");
        pastedFixtureIds.push(newId);
        const duplicated: FixtureInstance = {
          ...JSON.parse(JSON.stringify(item)),
          id: newId,
          x: item.x + offset,
          y: item.y + offset,
          creationIndex: nextFixtures.length + 1,
        };
        nextFixtures.push(duplicated);
      }
    }

    const nextDoc: EditorDoc = {
      ...cDoc,
      areas: nextAreas,
      fixtures: nextFixtures,
    };

    commit(nextDoc);

    if (pastedAreaId) {
      setSelectedAreaId(pastedAreaId);
      setSelectionState([]);
    } else if (pastedFixtureIds.length > 0) {
      setSelectionState(pastedFixtureIds);
      setSelectedAreaId(null);
    }
  }, [clipboard, currentDoc, commit]);

  /* ── Drawing Display Mode & Crop ─────────────────────────────────────── */

  const drawingDisplayMode: DrawingDisplayMode = backgroundMeta?.displayMode ?? "color";
  const grayscaleIntensity: number =
    backgroundMeta?.grayscaleIntensity ?? (drawingDisplayMode === "bw" ? 100 : 0);

  const setDrawingDisplayMode = React.useCallback(
    (mode: DrawingDisplayMode, intensity?: number) => {
      const current = backgroundMetaRef.current;
      if (!current) return;
      const nextMeta: FloorBackground = {
        ...current,
        displayMode: mode,
        grayscaleIntensity: intensity ?? (mode === "bw" ? 100 : 0),
      };
      setBackgroundMeta(nextMeta);
      const activeDoc = currentDoc();
      commit({
        ...activeDoc,
        background: nextMeta,
      });
    },
    [commit, currentDoc],
  );

  const crop: CropBox | null = backgroundMeta?.crop ?? null;

  const applyCrop = React.useCallback(
    (nextCrop: CropBox, cropRect?: Rect) => {
      const current = backgroundMetaRef.current;
      if (!current) return;
      let nextPlan = current.plan ?? DEFAULT_PLAN_LAYOUT;
      if (cropRect && cropRect.width > 0 && cropRect.height > 0) {
        const auto = autoPlanRect(
          { width: nextCrop.width, height: nextCrop.height },
          nextPlan.fit,
          sheetOrientation,
        );
        if (auto.width > 0 && auto.height > 0) {
          const newScale = (cropRect.width / auto.width) * 100;
          const newOffsetX = (cropRect.x + cropRect.width / 2) - (auto.x + auto.width / 2);
          const newOffsetY = (cropRect.y + cropRect.height / 2) - (auto.y + auto.height / 2);
          nextPlan = {
            ...nextPlan,
            scale: Math.round(newScale * 100) / 100,
            offsetX: Math.round(newOffsetX * 100) / 100,
            offsetY: Math.round(newOffsetY * 100) / 100,
          };
        }
      }
      const nextMeta: FloorBackground = {
        ...current,
        crop: nextCrop,
        plan: nextPlan,
      };
      setBackgroundMeta(nextMeta);
      const activeDoc = currentDoc();
      commit({
        ...activeDoc,
        background: nextMeta,
      });
    },
    [commit, currentDoc, sheetOrientation],
  );

  const resetCrop = React.useCallback(() => {
    const current = backgroundMetaRef.current;
    if (!current) return;
    const nextMeta: FloorBackground = {
      ...current,
      crop: null,
      plan: { ...DEFAULT_PLAN_LAYOUT },
    };
    setBackgroundMeta(nextMeta);
    const activeDoc = currentDoc();
    commit({
      ...activeDoc,
      background: nextMeta,
    });
  }, [commit, currentDoc]);

  const syncHistoryToDocument = React.useCallback((targetDoc: EditorDoc) => {
    if (targetDoc.background !== undefined) {
      backgroundMetaRef.current = targetDoc.background;
      setBackgroundMeta(targetDoc.background);
    }
    if (targetDoc.backgroundOpacity !== undefined) {
      backgroundOpacityRef.current = targetDoc.backgroundOpacity;
      setBackgroundOpacityState(targetDoc.backgroundOpacity);
    }
    if (targetDoc.sheetOrientation !== undefined) {
      sheetOrientationRef.current = targetDoc.sheetOrientation;
      setSheetOrientationState(targetDoc.sheetOrientation);
      const container = containerSizeRef.current;
      setViewportState(
        fitViewport(
          a3SheetSize(targetDoc.sheetOrientation),
          container.width > 0 ? container : { width: 1200, height: 800 },
        ),
      );
    }
  }, []);

  const undo = React.useCallback(() => {
    liveDocRef.current = null;
    setLiveDoc(null);
    setHistory((current) => {
      const next = undoHistory(current);
      syncHistoryToDocument(next.present);
      setSelectionState((sel) => pruneSelection(next.present, sel));
      return next;
    });
  }, [syncHistoryToDocument]);

  const redo = React.useCallback(() => {
    liveDocRef.current = null;
    setLiveDoc(null);
    setHistory((current) => {
      const next = redoHistory(current);
      syncHistoryToDocument(next.present);
      setSelectionState((sel) => pruneSelection(next.present, sel));
      return next;
    });
  }, [syncHistoryToDocument]);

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

  const setBackgroundOpacity = React.useCallback(
    (opacity: number) => {
      const normalized = opacity > 1 ? opacity / 100 : Math.max(0, opacity);
      const displayVal = opacity <= 1 ? Math.round(opacity * 100) : Math.round(opacity);
      setBackgroundOpacityState(displayVal);
      backgroundOpacityRef.current = displayVal;
      const current = backgroundMetaRef.current;
      const nextMeta = current ? { ...current, opacity: normalized } : null;
      if (nextMeta) {
        setBackgroundMeta(nextMeta);
      }
      const activeDoc = currentDoc();
      commit(
        {
          ...activeDoc,
          background: nextMeta,
          backgroundOpacity: displayVal,
        },
        { coalesceKey: "floor:opacity" },
      );
    },
    [commit, currentDoc],
  );

  const applyBackground = React.useCallback(
    (url: string, meta: FloorBackground) => {
      if (backgroundUrlRef.current) {
        URL.revokeObjectURL(backgroundUrlRef.current);
      }
      backgroundUrlRef.current = url;
      setBackgroundUrl(url);
      const metaOpacity =
        meta.opacity !== undefined
          ? (meta.opacity > 1 ? meta.opacity / 100 : meta.opacity)
          : (backgroundOpacity / 100);
      const nextMeta: FloorBackground = {
        ...meta,
        opacity: metaOpacity,
      };
      setBackgroundMeta(nextMeta);
      setImportError(null);
      const container = containerSizeRef.current;
      setViewportState(
        fitViewport(a3SheetSize(sheetOrientation), container.width > 0 ? container : DEFAULT_WORLD),
      );
      const activeDoc = currentDoc();
      commit({
        ...activeDoc,
        background: nextMeta,
      });
    },
    [backgroundOpacity, commit, currentDoc, sheetOrientation],
  );

  const importImage = React.useCallback(
    async (file: File): Promise<void> => {
      const url = URL.createObjectURL(file);
      try {
        const size = await readImageSize(url);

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
            plan: { ...DEFAULT_PLAN_LAYOUT },
            ...(cloudResult?.storagePath ? { storagePath: cloudResult.storagePath } : {}),
          },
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
    async (file: File, pageNumber = 1): Promise<void> => {
      try {
        const result = await renderPdfPage(file, pageNumber);
        const url = URL.createObjectURL(result.blob);
        const world: Size = { width: result.width, height: result.height };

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
            pageCount: result.pageCount,
            page: result.page,
            importedAt: new Date().toISOString(),
            plan: { ...DEFAULT_PLAN_LAYOUT },
            ...(cloudResult?.storagePath ? { storagePath: cloudResult.storagePath } : {}),
          },
        );
      } catch (error) {
        setImportError(
          error instanceof Error ? error.message : "Failed to import the PDF.",
        );
      }
    },
    [applyBackground, floorId],
  );

  const importMultiplePdfPages = React.useCallback(
    async (
      file: File,
      pages: number[],
      onProgress?: (current: number, total: number, pageNumber: number) => void,
    ): Promise<void> => {
      try {
        const sortedPages = [...pages].sort((a, b) => a - b);
        if (sortedPages.length === 0) return;

        const currentFloorHasContent =
          Boolean(backgroundMeta) ||
          doc.fixtures.length > 0 ||
          (doc.areas ?? []).length > 0;

        let pagesForNewFloors = sortedPages;
        let firstPageForCurrent: number | null = null;

        if (!currentFloorHasContent) {
          firstPageForCurrent = sortedPages[0];
          pagesForNewFloors = sortedPages.slice(1);
        }

        const totalPagesToImport = sortedPages.length;
        let processedCount = 0;

        // 1. If current floor is empty, apply the first selected page to it
        if (firstPageForCurrent !== null) {
          onProgress?.(++processedCount, totalPagesToImport, firstPageForCurrent);
          const result = await renderPdfPage(file, firstPageForCurrent);
          const url = URL.createObjectURL(result.blob);
          const world: Size = { width: result.width, height: result.height };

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
              pageCount: result.pageCount,
              page: result.page,
              importedAt: new Date().toISOString(),
              plan: { ...DEFAULT_PLAN_LAYOUT },
              ...(cloudResult?.storagePath ? { storagePath: cloudResult.storagePath } : {}),
            },
          );
        }

        // 2. For remaining selected pages (or all pages if current floor had content),
        // create separate new floor entries preserving original PDF page order
        if (pagesForNewFloors.length > 0) {
          const newFloors: Floor[] = [];

          for (const pageNum of pagesForNewFloors) {
            onProgress?.(++processedCount, totalPagesToImport, pageNum);

            const newFloorId = generateId("floor");
            const floorTitle = `Page ${pageNum}`;

            // Render the PDF page
            const result = await renderPdfPage(file, pageNum);

            // Persist the drawing for this floor
            const { cloudResult } = await persistFloorDrawing(newFloorId, file, file.name);

            const newFloor: Floor = {
              id: newFloorId,
              name: floorTitle,
              fixtures: [],
              areas: [],
              background: {
                kind: "pdf",
                name: file.name,
                mime: "application/pdf",
                sizeBytes: file.size,
                width: result.width,
                height: result.height,
                pageCount: result.pageCount,
                page: result.page,
                importedAt: new Date().toISOString(),
                plan: { ...DEFAULT_PLAN_LAYOUT },
                ...(cloudResult?.storagePath ? { storagePath: cloudResult.storagePath } : {}),
              },
            };

            newFloors.push(newFloor);
          }

          // Add the new floors to the project in the shared store
          updateProject(project.id, (current) => ({
            ...current,
            floors: [...(current.floors ?? []), ...newFloors],
          }));
        }
      } catch (error) {
        setImportError(
          error instanceof Error ? error.message : "Failed to import selected PDF pages.",
        );
        throw error;
      }
    },
    [applyBackground, backgroundMeta, doc.areas, doc.fixtures.length, floorId, project.id],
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
    setCalibrating(false);
    setCalibrationPoints([]);
    const activeDoc = currentDoc();
    commit({
      ...activeDoc,
      background: null,
    });
  }, [backgroundMeta?.storagePath, commit, currentDoc, floorId]);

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
          // Trust the cached bytes over the project metadata: cloud sync can
          // leave the floor pointing at an older drawing than the blob stored
          // in IndexedDB. Rendering the wrong branch here would silently drop
          // the drawing on reload.
          const isPdf =
            blob.type === "application/pdf" ||
            (blob.type === "" && initialBackground.kind === "pdf");
          if (isPdf) {
            try {
              const pageToLoad = initialBackground.page || 1;
              const rendered = await renderPdfPage(blob, pageToLoad);
              if (!cancelled) {
                const url = URL.createObjectURL(rendered.blob);
                applyBackground(url, initialBackground);
              }
            } catch (err) {
              console.warn("Failed to render PDF drawing on restore:", err);
            }
          } else {
            const url = URL.createObjectURL(blob);
            const size = await readImageSize(url).catch(() => ({
              width: initialBackground.width || DEFAULT_WORLD.width,
              height: initialBackground.height || DEFAULT_WORLD.height,
            }));
            if (!cancelled) {
              const corrected: FloorBackground = {
                ...initialBackground,
                kind: "image",
                mime: blob.type || initialBackground.mime,
                sizeBytes: blob.size,
                width: size.width,
                height: size.height,
              };
              applyBackground(
                url,
                sameBackgroundMeta(initialBackground, corrected)
                  ? initialBackground
                  : corrected,
              );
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

  /* ── Persistence (debounced into the shared project store with immediate unmount flush) ─ */

  const lastSavedRef = React.useRef<{
    fixtures: FixtureInstance[];
    areas: AreaShape[];
    meta: FloorBackground | null;
    modelColors?: ModelColorMap;
  }>({
    fixtures: initialFixtures,
    areas: initialAreas ?? [],
    meta: initialBackground ?? null,
    modelColors: initialModelColors,
  });

  const latestStateRef = React.useRef<{
    fixtures: FixtureInstance[];
    areas: AreaShape[];
    meta: FloorBackground | null;
    modelColors?: ModelColorMap;
  }>({
    fixtures: initialFixtures,
    areas: initialAreas ?? [],
    meta: initialBackground ?? null,
    modelColors: initialModelColors,
  });

  React.useEffect(() => {
    latestStateRef.current = {
      fixtures: doc.fixtures,
      areas: doc.areas ?? [],
      meta: backgroundMeta,
      modelColors: doc.modelColors,
    };
  }, [doc.fixtures, doc.areas, doc.modelColors, backgroundMeta]);

  const flushSave = React.useCallback(
    (explicitDoc?: EditorDoc): void => {
      if (liveDocRef.current !== null && !explicitDoc) {
        return;
      }
      const docToPersist = explicitDoc ?? latestDocRef.current;
      const fixtures = docToPersist.fixtures;
      const areas = docToPersist.areas ?? [];
      const meta = docToPersist.background !== undefined ? docToPersist.background : backgroundMeta;
      const modelColors = docToPersist.modelColors;
      const deletedFixtureIds = docToPersist.deletedFixtureIds;
      const orientation = docToPersist.sheetOrientation;

      const saved = lastSavedRef.current;
      if (
        !explicitDoc &&
        fixtures === saved.fixtures &&
        areas === saved.areas &&
        meta === saved.meta &&
        modelColors === saved.modelColors
      ) {
        return;
      }

      updateProject(project.id, (current) => {
        const floors = current.floors ?? [];
        const index = floors.findIndex((floor) => floor.id === floorId);
        const nextFloor =
          index >= 0
            ? persistFloor(floors[index], fixtures, areas, meta, modelColors, deletedFixtureIds, orientation)
            : persistFloor(
              { id: floorId, name: floorName, fixtures: [], areas: [] },
              fixtures,
              areas,
              meta,
              modelColors,
              deletedFixtureIds,
              orientation,
            );
        const nextFloors = [...floors];
        nextFloors[index >= 0 ? index : nextFloors.length] = nextFloor;
        return {
          ...current,
          updatedAt: new Date().toISOString(),
          floors: nextFloors,
        };
      });
      lastSavedRef.current = { fixtures, areas, meta, modelColors };
      setSaveStatus("saved");
    },
    [project.id, floorId, floorName, backgroundMeta],
  );

  React.useEffect(() => {
    flushSaveRef.current = flushSave;
  }, [flushSave]);

  React.useEffect(() => {
    // Never persist a mid-drag preview; the commit triggers this again.
    if (liveDoc !== null) {
      return;
    }
    const saved = lastSavedRef.current;
    const areas = doc.areas ?? [];
    if (
      doc.fixtures === saved.fixtures &&
      areas === saved.areas &&
      backgroundMeta === saved.meta &&
      doc.modelColors === saved.modelColors
    ) {
      return;
    }

    const markUnsaved = window.setTimeout(() => setSaveStatus("unsaved"), 0);
    const saveTimer = window.setTimeout(() => {
      setSaveStatus("saving");
      flushSave();
    }, AUTOSAVE_DELAY_MS);

    return () => {
      window.clearTimeout(markUnsaved);
      window.clearTimeout(saveTimer);
    };
  }, [doc, liveDoc, backgroundMeta, flushSave]);

  // Flush any pending unsaved changes immediately on unmount or beforeunload
  React.useEffect(() => {
    const handleBeforeUnload = () => {
      flushSave();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      flushSave();
    };
  }, [flushSave]);

  return {
    doc,
    quantities,
    undoAvailable: canUndo(history),
    redoAvailable: canRedo(history),

    selection,
    selectedFixtures,

    tool,
    activeTypeId,
    activeWattage,
    placementFinish,
    placementCct,
    setTool,
    setActiveTypeId,
    setActiveWattage,
    setPlacementFinish,
    setPlacementCct,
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
    alignSelection,
    distributeSelection,
    rotateSelection,
    setSelectionRotation,
    scaleSelection,
    setSelectionScale,
    updateFixtureProps,
    updateSelectionProps,
    resetFixtureColorToAuto,
    undo,
    redo,

    selectedAreaId,
    setSelectedAreaId,
    addArea: addAreaAction,
    updateArea: updateAreaAction,
    deleteArea: deleteAreaAction,
    rotateArea: rotateAreaAction,
    setAreaRotation: setAreaRotationAction,

    copySelected,
    pasteCopied,
    canCopy,
    canPaste,

    activeLineThickness,
    setActiveLineThickness,

    activeRectangleRadius,
    setActiveRectangleRadius,
    activeRectangleRadii,
    setActiveRectangleRadii,
    activeRectangleRadiusLinked,
    setActiveRectangleRadiusLinked,
    activePolygonRadius,
    setActivePolygonRadius,
    activePolygonRadiusLinked,
    setActivePolygonRadiusLinked,

    drawingDisplayMode,
    grayscaleIntensity,
    setDrawingDisplayMode,
    crop,
    applyCrop,
    resetCrop,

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
    backgroundOpacity,
    setBackgroundOpacity,
    importError,
    importImage,
    importPdf,
    importMultiplePdfPages,
    clearBackground,

    sheetOrientation,
    setSheetOrientation,
    sheetSize: contentSize,
    planRect,
    planSelected,
    setPlanSelected,
    planLocked,
    setPlanLocked,
    togglePlanLock,
    updatePlanRect,
    planLayout,
    planScale,
    planFit,
    setPlanFit,
    setPlanScale,
    nudgePlanBy,
    centerPlanOnSheet,
    resetPlanScale,
    calibration,
    calibrating,
    calibrationPoints,
    startCalibration,
    cancelCalibration,
    addCalibrationPoint,
    applyCalibration,
    clearCalibration,

    snapEnabled,
    setSnapEnabled,
    toggleSnap,

    saveStatus,
    flushAutosave: flushSave,
  };
}
