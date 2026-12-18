"use client";

import * as React from "react";
import { persistFloorDrawing, loadFloorDrawing, removeFloorDrawing } from "@/lib/editor/drawing-loader";
import { renderPdfPage } from "@/lib/editor/pdf-import";
import {
  updateProject,
  waitForPendingSync,
  retryProjectCloudSync,
  getPendingSyncProjectIds,
  getProjectSyncStatus,
} from "@/hooks/use-projects";
import { isUserAuthenticated } from "@/lib/repositories/projects-repository";
import { isCloudConfigured } from "@/lib/supabase/client";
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
  shiftSequentialPaletteColor,
  findPaletteColorByHex,
  getModelWattageKey,
  resolveFloorModelColors,
  resolveLastColorSequence,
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
  applyVariantColorMappingToDoc,
  applyVariantColorMappingToOtherFloors,
  createFixtureFromCatalog,
  createFixtureId,
  deleteFixtures,
  distributeFixtures,
  duplicateFixtures,
  nudgeFixtures,
  rotateFixtures,
  setFixturesRotation,
  scaleFixtures,
  setFixturesScale,
  updateFixture,
  updateFixtures,
  type AlignmentType,
  type CreateFixtureOptions,
  type DistributionType,
  type VariantColorUpdate,
} from "@/lib/editor/fixture-ops";
import {
  areEditorDocsEqual,
  buildScopeKey,
  canRedoTimeline,
  canUndoTimeline,
  cloneEditorDocSnapshot,
  describeAreaMutation,
  describeFixturePatch,
  editorHistoryManager,
  getCurrentHistoryEntry,
  HISTORY_COALESCE_WINDOW_MS,
  type CommitHistoryMeta,
  type HistoryCategory,
  type HistoryEntry,
  type HistoryTimelineState,
} from "@/lib/editor/history-manager";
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
  PlanRotation,
} from "@/lib/editor/types";
import {
  getCompletePlanBounds,
  getRotatedSize,
  getSourceImageSize,
  normalizePlanRotation,
  resetPlanDocumentRotation,
  rotatePlanDocument,
} from "@/lib/editor/plan-rotation";
import type { FixtureCatalogEntry } from "@/lib/fixtures/catalog";
import {
  DEFAULT_PLAN_LAYOUT,
  a3SheetRect,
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

export type SaveMode = "cloud" | "local";
export type SaveStatus = "saved" | "unsaved" | "saving" | "pending_sync" | "error";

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
  /** Complete plan rotation in degrees clockwise (0, 90, 180, 270). */
  initialPlanRotation?: PlanRotation;
  /** Initial floor plan opacity (0-100 or 0-1) */
  initialBackgroundOpacity?: number;
  /** Custom area marking shapes (Phase 8E) */
  initialAreas?: AreaShape[];
  /** Floor-level model color assignments */
  initialModelColors?: ModelColorMap;
  /** Floor-level last assigned sequential color counter */
  initialColorSequence?: number;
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
  historyEntries?: readonly HistoryEntry<EditorDoc>[];
  historyIndex?: number;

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
  beginInteraction: () => EditorDoc | void;
  previewInteraction: (next: EditorDoc) => void;
  commitInteraction: (action?: string, category?: HistoryCategory) => void;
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
  updateSelectionProps: (
    patch: Partial<Omit<FixtureInstance, "id">>,
    opts?: { coalesceKey?: string },
  ) => void;
  resetFixtureColorToAuto: (id: FixtureId) => void;
  undo: () => void;
  redo: () => void;
  jumpToHistory?: (index: number) => void;

  /* Area Marking (Phase 8E) */
  selectedAreaId: string | null;
  setSelectedAreaId: (id: string | null) => void;
  addArea: (area: AreaShape, action?: string) => void;
  updateArea: (
    id: string,
    patch: Partial<AreaShape>,
    opts?: { coalesceKey?: string; action?: string; category?: HistoryCategory },
  ) => void;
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

  /* Arrow Tool Settings */
  activeArrowOpacity?: number;
  setActiveArrowOpacity?: (opacity: number) => void;

  /* Text Tool Settings */
  activeFontSize?: number;
  setActiveFontSize?: (size: number) => void;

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

  /* Shape Fill Style Settings */
  activeAreaFillStyle?: "fill" | "outline" | "both";
  setActiveAreaFillStyle?: (style: "fill" | "outline" | "both") => void;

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
  planRotation?: PlanRotation;
  rotatePlan?: (deltaDegrees: number) => void;
  resetPlanRotation?: () => void;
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
  saveMode?: SaveMode;
  saveError?: string | null;
  flushAutosave: () => void;
  flushAndWaitForSave?: () => Promise<{ saved: boolean; error?: string }>;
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

function isSameBackground(
  a: FloorBackground | null | undefined,
  b: FloorBackground | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.storagePath === b.storagePath &&
    a.kind === b.kind &&
    a.name === b.name &&
    a.mime === b.mime &&
    a.sizeBytes === b.sizeBytes &&
    a.width === b.width &&
    a.height === b.height &&
    a.pageCount === b.pageCount &&
    a.page === b.page &&
    a.importedAt === b.importedAt &&
    a.displayMode === b.displayMode &&
    a.grayscaleIntensity === b.grayscaleIntensity &&
    Boolean(a.whiteBackground) === Boolean(b.whiteBackground) &&
    a.opacity === b.opacity &&
    Boolean(a.locked) === Boolean(b.locked) &&
    normalizePlanRotation(a.rotation) === normalizePlanRotation(b.rotation) &&
    JSON.stringify(a.crop ?? null) === JSON.stringify(b.crop ?? null) &&
    JSON.stringify(a.plan ?? null) === JSON.stringify(b.plan ?? null) &&
    JSON.stringify(a.calibration ?? null) === JSON.stringify(b.calibration ?? null)
  );
}

function fitViewportToUnionBounds(
  doc: Pick<EditorDoc, "fixtures" | "areas" | "background" | "planRotation" | "sheetOrientation">,
  sheetOrientation: SheetOrientation,
  container: Size,
): Viewport {
  const sheet = a3SheetRect(sheetOrientation);
  const planBounds = getCompletePlanBounds(doc, sheetOrientation);
  const minX = Math.min(sheet.x, planBounds.x);
  const minY = Math.min(sheet.y, planBounds.y);
  const maxX = Math.max(sheet.x + sheet.width, planBounds.x + planBounds.width);
  const maxY = Math.max(sheet.y + sheet.height, planBounds.y + planBounds.height);
  const unionW = Math.max(1, maxX - minX);
  const unionH = Math.max(1, maxY - minY);
  const vp = fitViewport({ width: unionW, height: unionH }, container);
  return {
    ...vp,
    x: minX + unionW / 2 - vp.width / 2,
    y: minY + unionH / 2 - vp.height / 2,
  };
}

function isDocStateUnchanged(
  doc: EditorDoc,
  backgroundMeta: FloorBackground | null,
  saved: {
    fixtures: FixtureInstance[];
    areas: AreaShape[];
    meta: FloorBackground | null;
    modelColors?: ModelColorMap;
    colorSequence?: number;
    planRotation?: PlanRotation;
    sheetOrientation?: SheetOrientation;
    deletedFixtureIds?: string[];
  },
): boolean {
  if (doc.fixtures !== saved.fixtures) {
    return false;
  }
  if (normalizePlanRotation(doc.planRotation) !== normalizePlanRotation(saved.planRotation)) {
    return false;
  }
  if (
    saved.sheetOrientation !== undefined &&
    normalizeSheetOrientation(doc.sheetOrientation) !== normalizeSheetOrientation(saved.sheetOrientation)
  ) {
    return false;
  }
  const docAreas = doc.areas;
  const savedAreas = saved.areas;
  const areasEqual =
    docAreas === savedAreas ||
    ((!docAreas || docAreas.length === 0) && (!savedAreas || savedAreas.length === 0));
  if (!areasEqual) {
    return false;
  }
  if (!isSameBackground(backgroundMeta, saved.meta)) {
    return false;
  }
  if (Boolean(backgroundMeta?.locked) !== Boolean(saved.meta?.locked)) {
    return false;
  }
  const docColors = doc.modelColors;
  const savedColors = saved.modelColors;
  const colorsEqual =
    docColors === savedColors ||
    ((!docColors || Object.keys(docColors).length === 0) &&
      (!savedColors || Object.keys(savedColors).length === 0));
  if (!colorsEqual) {
    return false;
  }
  if ((doc.colorSequence ?? 0) !== (saved.colorSequence ?? 0)) {
    return false;
  }
  const docDel = doc.deletedFixtureIds ?? [];
  const savedDel = saved.deletedFixtureIds ?? [];
  if (docDel !== savedDel && (docDel.length !== savedDel.length || docDel.some((id, idx) => id !== savedDel[idx]))) {
    return false;
  }
  return true;
}

function persistFloor(
  floor: Floor,
  fixtures: FixtureInstance[],
  areas: AreaShape[],
  background: FloorBackground | null,
  modelColors?: ModelColorMap,
  deletedFixtureIds?: string[],
  sheetOrientation?: SheetOrientation,
  planRotation?: PlanRotation,
  colorSequence?: number,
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
  if (typeof colorSequence === "number" && Number.isFinite(colorSequence) && colorSequence > 0) {
    next.colorSequence = Math.floor(colorSequence);
  }
  if (sheetOrientation) {
    next.sheetOrientation = sheetOrientation;
  }
  const normalizedRot = normalizePlanRotation(planRotation ?? background?.rotation);
  if (normalizedRot !== 0) {
    next.rotation = normalizedRot;
  } else {
    delete next.rotation;
  }
  if (background) {
    next.background = normalizedRot !== 0 ? { ...background, rotation: normalizedRot } : background;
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

const coalescedColorShiftByScope = new Map<
  string,
  {
    key: string;
    lastAt: number;
    baseSequence: number;
    baseById: Record<string, { color: string; paletteIndex?: number; colorMode?: "auto" | "manual" }>;
  }
>();

function clearCoalescedColorShift(scopeKey: string): void {
  coalescedColorShiftByScope.delete(scopeKey);
}

/**
 * Central editor state: document + Photoshop-style floor-scoped HistoryManager,
 * selection, tools, viewport, background and debounced persistence into the
 * shared project store.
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
    initialColorSequence,
    initialDeletedFixtureIds,
    initialSheetOrientation,
    initialPlanRotation,
  } = options;

  const resolvedInitialPlanRotation = normalizePlanRotation(
    initialPlanRotation ?? initialBackground?.rotation,
  );

  const initialOpacity =
    initialBackground?.opacity !== undefined
      ? (initialBackground.opacity <= 1 ? Math.round(initialBackground.opacity * 100) : Math.round(initialBackground.opacity))
      : (initialBackgroundOpacity !== undefined
        ? (initialBackgroundOpacity <= 1 ? Math.round(initialBackgroundOpacity * 100) : Math.round(initialBackgroundOpacity))
        : 100);

  const projectFloorsRef = React.useRef(project.floors ?? []);
  const projectColorSequenceRef = React.useRef<number>(
    resolveLastColorSequence({
      projectColorSequence: project.colorSequence,
      projectFloors: project.floors,
    }),
  );
  React.useEffect(() => {
    projectFloorsRef.current = project.floors ?? [];
    const resolved = resolveLastColorSequence({
      projectColorSequence: project.colorSequence,
      projectFloors: project.floors,
    });
    if (resolved > projectColorSequenceRef.current) {
      projectColorSequenceRef.current = resolved;
    }
  }, [project.colorSequence, project.floors]);

  const activeScopeRef = React.useRef({
    projectId: project.id,
    floorId,
    floorName,
  });
  const wasFloorPresentRef = React.useRef(
    Boolean(project.floors?.some((f) => f.id === floorId)),
  );
  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const syncWaitSeqRef = React.useRef(0);
  const autosaveTimersRef = React.useRef<{ markUnsaved?: number; saveTimer?: number }>({});

  const buildInitialDocFromOptions = React.useCallback((): EditorDoc => {
    const floorFromProject = project.floors?.find((f) => f.id === floorId);
    const floorDeleted = floorFromProject?.deletedFixtureIds ?? [];
    const mergedDeleted = new Set([...(initialDeletedFixtureIds ?? []), ...floorDeleted]);
    const cleanFixtures = initialFixtures.filter((f) => !mergedDeleted.has(f.id));
    const initialOrientation = normalizeSheetOrientation(initialSheetOrientation);
    const resolvedModelColors = resolveFloorModelColors({
      fixtures: cleanFixtures,
      modelColors: initialModelColors,
    });
    const resolvedSeq = resolveLastColorSequence({
      projectColorSequence: project.colorSequence,
      explicitSequence: initialColorSequence ?? floorFromProject?.colorSequence,
      existingFixtures: cleanFixtures,
      modelColors: resolvedModelColors,
      projectFloors: project.floors,
    });
    return {
      fixtures: cleanFixtures,
      areas: initialAreas ?? [],
      modelColors: resolvedModelColors,
      ...(resolvedSeq > 0 ? { colorSequence: resolvedSeq } : {}),
      deletedFixtureIds: Array.from(mergedDeleted),
      background: initialBackground ?? null,
      backgroundOpacity: initialOpacity,
      sheetOrientation: initialOrientation,
      planRotation: resolvedInitialPlanRotation,
    };
  }, [
    floorId,
    initialAreas,
    initialBackground,
    initialColorSequence,
    initialDeletedFixtureIds,
    initialFixtures,
    initialModelColors,
    initialOpacity,
    initialSheetOrientation,
    project.colorSequence,
    project.floors,
    resolvedInitialPlanRotation,
  ]);

  const [backgroundOpacity, setBackgroundOpacityState] = React.useState<number>(initialOpacity);

  const [timeline, setTimeline] = React.useState<HistoryTimelineState<EditorDoc>>(() => {
    const initialDoc = buildInitialDocFromOptions();
    editorHistoryManager.pruneOtherProjects(project.id);
    const existing = editorHistoryManager.getTimeline(project.id, floorId, initialDoc);
    if (!areEditorDocsEqual(getCurrentHistoryEntry(existing).snapshot, initialDoc)) {
      return editorHistoryManager.syncExternal(project.id, floorId, initialDoc) ?? existing;
    }
    return existing;
  });
  const docState = getCurrentHistoryEntry(timeline).snapshot;
  const [liveDoc, setLiveDoc] = React.useState<EditorDoc | null>(null);
  const [selection, setSelectionState] = React.useState<FixtureId[]>([]);
  const [selectedAreaId, setSelectedAreaId] = React.useState<string | null>(null);
  const selectionRef = React.useRef<FixtureId[]>([]);
  const selectedAreaIdRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    selectionRef.current = selection;
    selectedAreaIdRef.current = selectedAreaId;
  }, [selection, selectedAreaId]);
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
  const drawingHydrationSeqRef = React.useRef(0);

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
  const [saveMode, setSaveMode] = React.useState<SaveMode>("local");
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const saveStatusRef = React.useRef<SaveStatus>(saveStatus);
  const saveModeRef = React.useRef<SaveMode>(saveMode);
  const saveErrorRef = React.useRef<string | null>(saveError);
  const lastHydratedProjectTimeRef = React.useRef<number>(
    new Date(project.updatedAt || project.createdAt).getTime(),
  );
  React.useEffect(() => {
    saveStatusRef.current = saveStatus;
  }, [saveStatus]);
  React.useEffect(() => {
    saveModeRef.current = saveMode;
  }, [saveMode]);
  React.useEffect(() => {
    saveErrorRef.current = saveError;
  }, [saveError]);

  React.useEffect(() => {
    if (!isCloudConfigured()) {
      return;
    }

    let mounted = true;
    void isUserAuthenticated().then((isAuth) => {
      if (!mounted) return;
      if (isAuth) {
        setSaveMode("cloud");
        if (saveStatusRef.current === "unsaved" || saveStatusRef.current === "saving") {
          return;
        }
        const syncStatus = getProjectSyncStatus(project.id);
        const pending = getPendingSyncProjectIds();
        if (syncStatus.status === "error") {
          setSaveStatus("error");
          setSaveError(syncStatus.error ?? "Cloud sync failed");
        } else if (pending.has(project.id) || syncStatus.status === "pending") {
          setSaveStatus("pending_sync");
          setSaveError(null);
        } else {
          setSaveStatus("saved");
          setSaveError(null);
        }
      } else {
        setSaveMode("local");
        setSaveError(null);
        if (saveStatusRef.current !== "unsaved" && saveStatusRef.current !== "saving") {
          setSaveStatus("saved");
        }
      }
    });

    return () => {
      mounted = false;
    };
  }, [project.id]);

  const [snapEnabled, setSnapEnabled] = React.useState(true);

  const toggleSnap = React.useCallback(() => {
    setSnapEnabled((current) => !current);
  }, []);

  /* ── Derived ─────────────────────────────────────────────────────────── */

  const isScopeMismatch = timeline.scopeKey !== buildScopeKey(project.id, floorId);
  const doc = React.useMemo(
    () => (isScopeMismatch ? buildInitialDocFromOptions() : (liveDoc ?? docState)),
    [isScopeMismatch, buildInitialDocFromOptions, liveDoc, docState],
  );
  const quantities = React.useMemo(
    () => computeQuantities(isScopeMismatch ? doc : docState),
    [isScopeMismatch, doc, docState],
  );
  const selectedFixtures = React.useMemo(() => {
    if (selection.length === 0) {
      return [];
    }
    const ids = new Set(selection);
    return doc.fixtures.filter((fixture) => ids.has(fixture.id));
  }, [doc, selection]);

  const contentSize: Size = React.useMemo(() => a3SheetSize(sheetOrientation), [sheetOrientation]);

  /* ── A3 sheet & plan placement ───────────────────────────────────────── */

  const planRotation: PlanRotation = normalizePlanRotation(
    doc.planRotation ?? backgroundMeta?.rotation,
  );
  const planRotationRef = React.useRef<PlanRotation>(planRotation);
  React.useEffect(() => {
    planRotationRef.current = planRotation;
  }, [planRotation]);

  const planLayout = backgroundMeta?.plan;
  const planImage: Size | null = React.useMemo(() => {
    const src = getSourceImageSize(backgroundMeta);
    return src ? getRotatedSize(src, planRotation) : null;
  }, [backgroundMeta, planRotation]);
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

  const latestDocRef = React.useRef<EditorDoc>(docState);
  const committedDocRef = React.useRef<EditorDoc>(docState);
  React.useEffect(() => {
    latestDocRef.current = liveDoc ?? docState;
    committedDocRef.current = docState;
  }, [liveDoc, docState]);

  const flushSaveRef = React.useRef<(explicitDoc?: EditorDoc) => void>(() => { });

  const currentDoc = React.useCallback(
    (): EditorDoc => liveDocRef.current ?? latestDocRef.current,
    [],
  );

  const commit = React.useCallback(
    (next: EditorDoc, meta?: Partial<CommitHistoryMeta>) => {
      if (
        activeScopeRef.current.projectId !== project.id ||
        activeScopeRef.current.floorId !== floorId
      ) {
        return;
      }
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
        planRotation:
          next.planRotation !== undefined
            ? next.planRotation
            : planRotationRef.current,
        ...next,
      };
      latestDocRef.current = fullDoc;
      committedDocRef.current = fullDoc;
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
      planRotationRef.current = normalizePlanRotation(
        fullDoc.planRotation ?? fullDoc.background?.rotation,
      );
      const nextTimeline = editorHistoryManager.commit(project.id, floorId, fullDoc, {
        action: meta?.action ?? "Edit Plan",
        category: meta?.category ?? "system",
        coalesceKey: meta?.coalesceKey,
        now: meta?.now,
        selection: meta?.selection ?? {
          fixtureIds: [...selectionRef.current],
          areaId: selectedAreaIdRef.current,
        },
      });
      setTimeline(nextTimeline);
    },
    [floorId, project.id],
  );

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
      const current = backgroundMetaRef.current;
      if (current) {
        const nextMeta: FloorBackground = { ...current, calibration: result };
        backgroundMetaRef.current = nextMeta;
        setBackgroundMeta(nextMeta);
        const activeDoc = currentDoc();
        commit(
          {
            ...activeDoc,
            background: nextMeta,
          },
          { action: "Calibrate Floor Plan Scale", category: "plan" },
        );
      }
      setCalibrating(false);
      setCalibrationPoints([]);
      return true;
    },
    [calibrationPoints, commit, currentDoc],
  );

  const clearCalibration = React.useCallback(() => {
    const current = backgroundMetaRef.current;
    if (!current || !current.calibration) {
      return;
    }
    const nextMeta: FloorBackground = { ...current };
    delete nextMeta.calibration;
    backgroundMetaRef.current = nextMeta;
    setBackgroundMeta(nextMeta);
    const activeDoc = currentDoc();
    commit(
      {
        ...activeDoc,
        background: nextMeta,
      },
      { action: "Clear Floor Plan Calibration", category: "plan" },
    );
  }, [commit, currentDoc]);

  const restoreTimelineState = React.useCallback(
    (nextTimeline: HistoryTimelineState<EditorDoc> | null) => {
      if (!nextTimeline) return;
      const entry = getCurrentHistoryEntry(nextTimeline);
      const targetDoc = cloneEditorDocSnapshot(entry.snapshot);
      liveDocRef.current = null;
      setLiveDoc(null);
      latestDocRef.current = targetDoc;
      committedDocRef.current = targetDoc;
      planRotationRef.current = normalizePlanRotation(
        targetDoc.planRotation ?? targetDoc.background?.rotation,
      );
      setTimeline(nextTimeline);

      if (targetDoc.background !== undefined) {
        backgroundMetaRef.current = targetDoc.background;
        setBackgroundMeta(targetDoc.background);
        if (targetDoc.background?.locked) {
          setPlanSelectedState(false);
        }
      }
      if (targetDoc.backgroundOpacity !== undefined) {
        backgroundOpacityRef.current = targetDoc.backgroundOpacity;
        setBackgroundOpacityState(targetDoc.backgroundOpacity);
      }
      if (targetDoc.sheetOrientation !== undefined && targetDoc.sheetOrientation !== sheetOrientationRef.current) {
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

      const validFixtureIds = new Set(targetDoc.fixtures.map((f) => f.id));
      const validAreaIds = new Set((targetDoc.areas ?? []).map((a) => a.id));
      const candidateFixtures = (entry.selection?.fixtureIds ?? selectionRef.current).filter((id) =>
        validFixtureIds.has(id),
      );
      const candidateArea =
        entry.selection?.areaId && validAreaIds.has(entry.selection.areaId)
          ? entry.selection.areaId
          : selectedAreaIdRef.current && validAreaIds.has(selectedAreaIdRef.current)
            ? selectedAreaIdRef.current
            : null;
      selectionRef.current = candidateFixtures;
      selectedAreaIdRef.current = candidateArea;
      setSelectionState(candidateFixtures);
      setSelectedAreaId(candidateArea);
    },
    [],
  );

  const undo = React.useCallback(() => {
    clearCoalescedColorShift(buildScopeKey(project.id, floorId));
    const nextTimeline = editorHistoryManager.undo(project.id, floorId);
    restoreTimelineState(nextTimeline);
  }, [floorId, project.id, restoreTimelineState]);

  const redo = React.useCallback(() => {
    clearCoalescedColorShift(buildScopeKey(project.id, floorId));
    const nextTimeline = editorHistoryManager.redo(project.id, floorId);
    restoreTimelineState(nextTimeline);
  }, [floorId, project.id, restoreTimelineState]);

  const jumpToHistory = React.useCallback(
    (index: number) => {
      clearCoalescedColorShift(buildScopeKey(project.id, floorId));
      const nextTimeline = editorHistoryManager.jumpTo(project.id, floorId, index);
      restoreTimelineState(nextTimeline);
    },
    [floorId, project.id, restoreTimelineState],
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
      commit(
        {
          ...activeDoc,
          background: nextMeta,
        },
        {
          action: "Import Floor Plan",
          category: "plan",
        },
      );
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
        const srcSize = getSourceImageSize(current) ?? { width: current.width, height: current.height };
        const effSize = getRotatedSize(srcSize, planRotationRef.current);
        const fromRect = resolvePlanRect(
          effSize,
          prevLayout,
          sheetOrientation,
        );
        const toRect = resolvePlanRect(
          effSize,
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
      commit(
        {
          ...activeDoc,
          fixtures: updatedFixtures,
          areas: updatedAreas,
          background: nextMeta,
        },
        { action: "Adjust Floor Plan Layout", category: "plan" },
      );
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
      const imageSize = getSourceImageSize(current);
      if (!imageSize) return;
      const effImageSize = getRotatedSize(imageSize, planRotationRef.current);
      const currentLayout = current.plan ?? DEFAULT_PLAN_LAYOUT;
      const auto = autoPlanRect(
        effImageSize,
        currentLayout.fit,
        sheetOrientation,
      );
      if (auto.width <= 0 || auto.height <= 0) return;

      const fromRect = opts?.fromRect ?? resolvePlanRect(effImageSize, currentLayout, sheetOrientation);
      const baseDoc = opts?.baseDoc ?? committedDocRef.current;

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
      commit(
        {
          ...baseDoc,
          fixtures: updatedFixtures,
          areas: updatedAreas,
          background: nextMeta,
        },
        { action: "Resize / Move Floor Plan", category: "plan" },
      );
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
        const srcSize = getSourceImageSize(current) ?? { width: current.width, height: current.height };
        const effSize = getRotatedSize(srcSize, planRotationRef.current);
        const fromRect = resolvePlanRect(
          effSize,
          current.plan,
          sheetOrientation,
        );
        const toRect = resolvePlanRect(
          effSize,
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
      commit(
        {
          ...activeDoc,
          fixtures: updatedFixtures,
          areas: updatedAreas,
          background: current,
          sheetOrientation: next,
        },
        { action: "Change Sheet Orientation", category: "plan" },
      );
    },
    [commit, currentDoc, sheetOrientation],
  );

  const rotatePlan = React.useCallback(
    (deltaDegrees: number) => {
      const normalizedDelta = normalizePlanRotation(deltaDegrees);
      if (normalizedDelta === 0) return;
      const activeDoc = currentDoc();
      const rotatedDoc = rotatePlanDocument(activeDoc, normalizedDelta, sheetOrientation);
      const label =
        normalizedDelta === 90
          ? "Rotate Plan Right 90°"
          : normalizedDelta === 270
            ? "Rotate Plan Left 90°"
            : "Rotate Plan 180°";
      commit(rotatedDoc, {
        action: label,
        category: "plan",
      });
    },
    [commit, currentDoc, sheetOrientation],
  );

  const resetPlanRotation = React.useCallback(() => {
    const activeDoc = currentDoc();
    const currentRot = normalizePlanRotation(
      activeDoc.planRotation ?? activeDoc.background?.rotation ?? backgroundMetaRef.current?.rotation,
    );
    if (currentRot === 0) return;
    const resetDoc = resetPlanDocumentRotation(activeDoc, sheetOrientation);
    commit(resetDoc, {
      action: "Reset Plan Rotation",
      category: "plan",
    });
  }, [commit, currentDoc, sheetOrientation]);

  const placeFixture = React.useCallback(
    (
      entry: FixtureCatalogEntry,
      at: { x: number; y: number },
      options?: CreateFixtureOptions,
    ): FixtureId => {
      const current = currentDoc();
      const effectiveWattage = options?.wattage ?? activeWattage ?? entry.wattages?.[0] ?? null;
      const modelKey = getModelWattageKey(entry, effectiveWattage);
      const effectiveProjectSeq = Math.max(
        project.colorSequence ?? 0,
        projectColorSequenceRef.current,
      );
      const assigned = computeAutomaticFixtureColor({
        targetPoint: at,
        existingFixtures: current.fixtures,
        modelKey,
        entry,
        wattage: effectiveWattage,
        modelColors: current.modelColors,
        projectFloors: projectFloorsRef.current,
        projectColorSequence: effectiveProjectSeq,
        lastColorSequence: Math.max(effectiveProjectSeq, current.colorSequence ?? 0),
      });
      if (
        typeof assigned.nextColorSequence === "number" &&
        assigned.nextColorSequence > projectColorSequenceRef.current
      ) {
        projectColorSequenceRef.current = assigned.nextColorSequence;
      }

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
          ...(typeof assigned.nextColorSequence === "number" && assigned.nextColorSequence > 0
            ? { colorSequence: assigned.nextColorSequence }
            : {}),
        },
        fixture,
      );
      setSelectionState([next.id]);
      setSelectedAreaId(null);
      selectionRef.current = [next.id];
      selectedAreaIdRef.current = null;
      commit(next.doc, {
        action: `Add ${entry.model}`,
        category: "fixture",
        selection: { fixtureIds: [next.id], areaId: null },
      });
      clearCoalescedColorShift(buildScopeKey(project.id, floorId));
      flushSaveRef.current(next.doc);
      return next.id;
    },
    [
      activeWattage,
      commit,
      currentDoc,
      floorId,
      placementCct,
      placementFinish,
      project.colorSequence,
      project.id,
    ],
  );

  const beginInteraction = React.useCallback((): EditorDoc => {
    const base = committedDocRef.current;
    liveDocRef.current = base;
    setLiveDoc(base);
    return base;
  }, []);

  const previewInteraction = React.useCallback((next: EditorDoc) => {
    liveDocRef.current = next;
    setLiveDoc(next);
  }, []);

  const commitInteraction = React.useCallback(
    (action?: string, category?: HistoryCategory) => {
      const current = liveDocRef.current;
      liveDocRef.current = null;
      setLiveDoc(null);
      if (current !== null) {
        commit(current, {
          action: action ?? "Transform Selection",
          category: category ?? "system",
        });
        flushSaveRef.current(current);
      }
    },
    [commit],
  );

  const cancelInteraction = React.useCallback(() => {
    liveDocRef.current = null;
    latestDocRef.current = committedDocRef.current;
    setLiveDoc(null);
  }, []);

  const deleteSelection = React.useCallback(() => {
    const cDoc = currentDoc();
    if (selection.length === 0) {
      if (selectedAreaId) {
        const target = (cDoc.areas ?? []).find((a) => a.id === selectedAreaId);
        const desc = describeAreaMutation("delete", target?.type);
        const next = deleteArea(cDoc, selectedAreaId);
        setSelectedAreaId(null);
        selectedAreaIdRef.current = null;
        commit(next, {
          action: desc.action,
          category: desc.category,
          selection: { fixtureIds: [], areaId: null },
        });
        flushSaveRef.current(next);
      }
      return;
    }
    const delCount = selection.length;
    const next = deleteFixtures(cDoc, selection);
    setSelectionState([]);
    selectionRef.current = [];
    commit(next, {
      action: delCount > 1 ? `Delete ${delCount} Fixtures` : "Delete Fixture",
      category: "fixture",
      selection: { fixtureIds: [], areaId: null },
    });
    // Immediately persist deletion without waiting for autosave debounce delay
    flushSaveRef.current(next);
  }, [commit, currentDoc, selection, selectedAreaId]);

  const duplicateSelection = React.useCallback(() => {
    if (selection.length === 0) {
      return;
    }
    const { doc: next, ids } = duplicateFixtures(currentDoc(), selection);
    setSelectionState(ids);
    selectionRef.current = ids;
    commit(next, {
      action: ids.length > 1 ? `Duplicate ${ids.length} Fixtures` : "Duplicate Fixture",
      category: "fixture",
      selection: { fixtureIds: ids, areaId: null },
    });
    flushSaveRef.current(next);
  }, [commit, currentDoc, selection]);

  const nudgeSelection = React.useCallback(
    (direction: "up" | "down" | "left" | "right", step = 1) => {
      if (selection.length === 0) {
        return;
      }
      commit(nudgeFixtures(currentDoc(), selection, direction, step), {
        action: selection.length > 1 ? `Nudge ${selection.length} Fixtures` : "Nudge Fixture",
        category: "fixture",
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
        commit(next, { action: `Align Fixtures (${alignment})`, category: "fixture" });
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
        commit(next, { action: `Distribute Fixtures (${distribution})`, category: "fixture" });
      }
    },
    [commit, currentDoc, selection],
  );

  const applySequentialColorShiftForChanges = React.useCallback(
    (
      prevDoc: EditorDoc,
      nextDoc: EditorDoc,
      targetIds: readonly FixtureId[],
      patch: Partial<Omit<FixtureInstance, "id">>,
      coalesceKey?: string,
    ): EditorDoc => {
      const scopeKey = buildScopeKey(project.id, floorId);
      if (patch.color) {
        clearCoalescedColorShift(scopeKey);
        return nextDoc;
      }

      const touchesFixtureOrWattage =
        patch.typeId !== undefined ||
        patch.model !== undefined ||
        patch.symbol !== undefined ||
        patch.wattage !== undefined ||
        patch.wattageLabel !== undefined;
      if (!touchesFixtureOrWattage) {
        return nextDoc;
      }

      const prevById = new Map(prevDoc.fixtures.map((f) => [f.id, f]));
      const afterById = new Map(nextDoc.fixtures.map((f) => [f.id, f]));
      const changedIds = targetIds.filter((fid) => {
        const before = prevById.get(fid);
        const after = afterById.get(fid);
        if (!before || !after) return false;
        return (
          before.typeId !== after.typeId ||
          before.model !== after.model ||
          before.symbol !== after.symbol ||
          before.wattage !== after.wattage ||
          before.wattageLabel !== after.wattageLabel
        );
      });
      if (changedIds.length === 0) {
        return nextDoc;
      }

      // Preserve the starting color across rapid coalesced keystrokes (e.g. typing into Model name)
      // within HISTORY_COALESCE_WINDOW_MS so a single rename shifts one step instead of skipping per keystroke,
      // while separate editing sessions after the window advance to the next color in sequence.
      const now = Date.now();
      const existingCoalesce = coalescedColorShiftByScope.get(scopeKey);
      let baseById: Record<
        string,
        { color: string; paletteIndex?: number; colorMode?: "auto" | "manual" }
      >;
      let runningSequence: number;
      if (
        coalesceKey &&
        existingCoalesce?.key === coalesceKey &&
        now - existingCoalesce.lastAt <= HISTORY_COALESCE_WINDOW_MS
      ) {
        baseById = existingCoalesce.baseById;
        runningSequence = existingCoalesce.baseSequence;
        coalescedColorShiftByScope.set(scopeKey, {
          key: coalesceKey,
          lastAt: now,
          baseSequence: runningSequence,
          baseById,
        });
      } else {
        baseById = {};
        for (const fid of changedIds) {
          const before = prevById.get(fid);
          if (before) {
            baseById[fid] = {
              color: before.color,
              paletteIndex: before.paletteIndex,
              colorMode: before.colorMode,
            };
          }
        }
        const effectiveProjectSeq = Math.max(
          project.colorSequence ?? 0,
          projectColorSequenceRef.current,
        );
        runningSequence = resolveLastColorSequence({
          projectColorSequence: effectiveProjectSeq,
          explicitSequence: prevDoc.colorSequence,
          existingFixtures: prevDoc.fixtures,
          modelColors: prevDoc.modelColors,
          projectFloors: projectFloorsRef.current,
        });
        if (coalesceKey) {
          coalescedColorShiftByScope.set(scopeKey, {
            key: coalesceKey,
            lastAt: now,
            baseSequence: runningSequence,
            baseById,
          });
        } else {
          clearCoalescedColorShift(scopeKey);
        }
      }

      const changedSet = new Set(changedIds);
      const staticFixtures = nextDoc.fixtures.filter((other) => !changedSet.has(other.id));
      const occupiedFixtures: FixtureInstance[] = [...staticFixtures];
      let updatedDoc = nextDoc;
      let nextModelColors = resolveFloorModelColors({
        fixtures: occupiedFixtures,
        modelColors: nextDoc.modelColors,
      });
      const batchGroupColors = new Map<string, { hex: string; paletteIndex: number }>();

      for (const fid of changedIds) {
        const f = afterById.get(fid);
        if (!f) continue;
        const base = baseById[fid] ?? {
          color: f.color,
          paletteIndex: f.paletteIndex,
          colorMode: f.colorMode,
        };
        const variantKey = getModelWattageKey(f);
        const baseIndex =
          findPaletteColorByHex(base.color)?.index ?? base.paletteIndex ?? 0;
        const batchKey = `${variantKey}::from_${baseIndex}`;

        let shifted = batchGroupColors.get(batchKey);
        if (!shifted) {
          const assigned = shiftSequentialPaletteColor({
            currentColor: base.color,
            currentPaletteIndex: base.paletteIndex,
            currentColorMode: base.colorMode,
            existingFixtures: occupiedFixtures,
            modelKey: variantKey || undefined,
            modelColors: nextModelColors,
            projectFloors: projectFloorsRef.current,
            projectColorSequence: runningSequence,
            lastColorSequence: runningSequence,
          });
          nextModelColors = assigned.modelColors ?? nextModelColors;
          runningSequence = assigned.nextColorSequence ?? (runningSequence + 1);
          shifted = { hex: assigned.hex, paletteIndex: assigned.paletteIndex };
          if (variantKey) {
            batchGroupColors.set(batchKey, shifted);
          }
        }

        const updatedFixture: FixtureInstance = {
          ...f,
          color: shifted.hex,
          paletteIndex: shifted.paletteIndex,
          colorMode: "auto",
        };
        occupiedFixtures.push(updatedFixture);
        updatedDoc = updateFixture(updatedDoc, fid, {
          color: shifted.hex,
          paletteIndex: shifted.paletteIndex,
          colorMode: "auto",
        });
      }

      if (runningSequence > projectColorSequenceRef.current) {
        projectColorSequenceRef.current = runningSequence;
      }

      const prunedModelColors = resolveFloorModelColors({
        fixtures: updatedDoc.fixtures,
        modelColors: nextModelColors,
      });

      return {
        ...updatedDoc,
        modelColors: prunedModelColors,
        colorSequence: runningSequence,
      };
    },
    [floorId, project.colorSequence, project.id],
  );

  const propagateVariantColorsToProject = React.useCallback(
    (variantUpdates: Readonly<Record<string, VariantColorUpdate>>, currentFloorDoc?: EditorDoc) => {
      if (Object.keys(variantUpdates).length === 0) return;

      const updatedRef = applyVariantColorMappingToOtherFloors(
        projectFloorsRef.current,
        floorId,
        variantUpdates,
      );
      if (updatedRef.changed) {
        projectFloorsRef.current = updatedRef.floors;
      }

      const nowIso = new Date().toISOString();
      const nowTime = new Date(nowIso).getTime();
      lastHydratedProjectTimeRef.current = Math.max(lastHydratedProjectTimeRef.current, nowTime);

      const updatedProj = updateProject(project.id, (current) => {
        const res = applyVariantColorMappingToOtherFloors(
          current.floors ?? [],
          floorId,
          variantUpdates,
        );
        const nextFloors = [...res.floors];
        if (currentFloorDoc) {
          const idx = nextFloors.findIndex((f) => f.id === floorId);
          if (idx >= 0) {
            nextFloors[idx] = persistFloor(
              nextFloors[idx],
              currentFloorDoc.fixtures,
              currentFloorDoc.areas ?? [],
              currentFloorDoc.background ?? backgroundMetaRef.current,
              currentFloorDoc.modelColors,
              currentFloorDoc.deletedFixtureIds,
              currentFloorDoc.sheetOrientation,
              currentFloorDoc.planRotation,
              currentFloorDoc.colorSequence,
            );
          }
        }
        if (!res.changed && !currentFloorDoc) return current;
        const nextProjectSeq = Math.max(
          current.colorSequence ?? 0,
          currentFloorDoc?.colorSequence ?? 0,
          projectColorSequenceRef.current,
        );
        return {
          ...current,
          ...(nextProjectSeq > 0 ? { colorSequence: nextProjectSeq } : {}),
          updatedAt: nowIso,
          floors: nextFloors,
        };
      });
      if (updatedProj) {
        const updatedTime = new Date(updatedProj.updatedAt || updatedProj.createdAt).getTime();
        lastHydratedProjectTimeRef.current = Math.max(lastHydratedProjectTimeRef.current, updatedTime);
      }
    },
    [floorId, project.id],
  );

  const buildVariantColorUpdatesForTargets = React.useCallback(
    (
      doc: EditorDoc,
      targetIds: readonly FixtureId[],
      hex: string,
      colorMode: "auto" | "manual",
      explicitPaletteIndex?: number,
    ): Record<string, VariantColorUpdate> => {
      const paletteCol = findPaletteColorByHex(hex);
      const idSet = new Set(targetIds);
      const updates: Record<string, VariantColorUpdate> = {};
      for (const f of doc.fixtures) {
        if (!idSet.has(f.id)) continue;
        const key = getModelWattageKey(f);
        if (!key) continue;
        updates[key] = {
          hex,
          paletteIndex:
            explicitPaletteIndex ??
            paletteCol?.index ??
            doc.modelColors?.[key]?.paletteIndex ??
            f.paletteIndex ??
            0,
          colorMode,
        };
      }
      return updates;
    },
    [],
  );

  const updateFixtureProps = React.useCallback(
    (id: FixtureId, patch: Partial<Omit<FixtureInstance, "id">>, coalesceKey?: string) => {
      const patchWithMode: Partial<Omit<FixtureInstance, "id">> = { ...patch };
      if (patch.wattage !== undefined && patch.wattageLabel === undefined) {
        // Clear any stale wattageLabel when numeric wattage changes so getModelWattageKey and exports stay in sync.
        patchWithMode.wattageLabel = undefined;
      }
      const paletteCol = patch.color ? findPaletteColorByHex(patch.color) : undefined;
      if (patch.color) {
        patchWithMode.colorMode = "manual";
        if (paletteCol) {
          patchWithMode.paletteIndex = paletteCol.index;
        }
      }
      const prevDoc = currentDoc();
      let updated = updateFixture(prevDoc, id, patchWithMode);
      updated = applySequentialColorShiftForChanges(prevDoc, updated, [id], patch, coalesceKey);
      let finalDoc = syncAreaColorsWithFixtures(updated);
      if (patch.color) {
        const variantUpdates = buildVariantColorUpdatesForTargets(
          updated,
          [id],
          patch.color,
          "manual",
          paletteCol?.index,
        );
        finalDoc = syncAreaColorsWithFixtures(applyVariantColorMappingToDoc(updated, variantUpdates));
        propagateVariantColorsToProject(variantUpdates, finalDoc);
      }
      const desc = describeFixturePatch(patch, 1);
      const nextSelection = selectionRef.current.includes(id)
        ? selectionRef.current
        : [...selectionRef.current, id];
      selectionRef.current = nextSelection;
      setSelectionState(nextSelection);
      commit(finalDoc, {
        action: desc.action,
        category: desc.category,
        coalesceKey,
        selection: { fixtureIds: nextSelection, areaId: null },
      });
      if (!coalesceKey) {
        flushSaveRef.current(finalDoc);
      }
    },
    [
      buildVariantColorUpdatesForTargets,
      commit,
      currentDoc,
      propagateVariantColorsToProject,
      applySequentialColorShiftForChanges,
    ],
  );

  const updateSelectionProps = React.useCallback(
    (patch: Partial<Omit<FixtureInstance, "id">>, opts?: { coalesceKey?: string }) => {
      if (selection.length === 0) {
        return;
      }
      const patchWithMode: Partial<Omit<FixtureInstance, "id">> = { ...patch };
      if (patch.wattage !== undefined && patch.wattageLabel === undefined) {
        // Clear any stale wattageLabel when numeric wattage changes so getModelWattageKey and exports stay in sync.
        patchWithMode.wattageLabel = undefined;
      }
      const paletteCol = patch.color ? findPaletteColorByHex(patch.color) : undefined;
      if (patch.color) {
        patchWithMode.colorMode = "manual";
        if (paletteCol) {
          patchWithMode.paletteIndex = paletteCol.index;
        }
      }
      const prevDoc = currentDoc();
      let updated = updateFixtures(prevDoc, selection, patchWithMode);
      updated = applySequentialColorShiftForChanges(
        prevDoc,
        updated,
        selection,
        patch,
        opts?.coalesceKey,
      );
      let finalDoc = syncAreaColorsWithFixtures(updated);
      if (patch.color) {
        const variantUpdates = buildVariantColorUpdatesForTargets(
          updated,
          selection,
          patch.color,
          "manual",
          paletteCol?.index,
        );
        finalDoc = syncAreaColorsWithFixtures(applyVariantColorMappingToDoc(updated, variantUpdates));
        propagateVariantColorsToProject(variantUpdates, finalDoc);
      }
      const desc = describeFixturePatch(patch, selection.length);
      commit(finalDoc, {
        action: desc.action,
        category: desc.category,
        coalesceKey: opts?.coalesceKey,
      });
      if (!opts?.coalesceKey) {
        flushSaveRef.current(finalDoc);
      }
    },
    [
      buildVariantColorUpdatesForTargets,
      commit,
      currentDoc,
      propagateVariantColorsToProject,
      applySequentialColorShiftForChanges,
      selection,
    ],
  );

  const rotateSelection = React.useCallback(
    (deltaDegrees: number) => {
      if (selection.length === 0) return;
      commit(rotateFixtures(currentDoc(), selection, deltaDegrees), {
        action: selection.length > 1 ? `Rotate ${selection.length} Fixtures` : "Rotate Fixture",
        category: "fixture",
      });
    },
    [commit, currentDoc, selection],
  );

  const setSelectionRotation = React.useCallback(
    (degrees: number) => {
      if (selection.length === 0) return;
      commit(setFixturesRotation(currentDoc(), selection, degrees), {
        action: selection.length > 1 ? `Rotate ${selection.length} Fixtures` : "Rotate Fixture",
        category: "fixture",
        coalesceKey: `fx-rot:${selection.join(",")}`,
      });
    },
    [commit, currentDoc, selection],
  );

  const scaleSelection = React.useCallback(
    (deltaFactor: number) => {
      if (selection.length === 0) return;
      commit(scaleFixtures(currentDoc(), selection, deltaFactor), {
        action: selection.length > 1 ? `Resize ${selection.length} Fixtures` : "Resize Fixture",
        category: "fixture",
      });
    },
    [commit, currentDoc, selection],
  );

  const setSelectionScale = React.useCallback(
    (scale: number) => {
      if (selection.length === 0) return;
      commit(setFixturesScale(currentDoc(), selection, scale), {
        action: selection.length > 1 ? `Resize ${selection.length} Fixtures` : "Resize Fixture",
        category: "fixture",
        coalesceKey: `fx-scale:${selection.join(",")}`,
      });
    },
    [commit, currentDoc, selection],
  );

  const resetFixtureColorToAuto = React.useCallback(
    (id: FixtureId) => {
      const current = currentDoc();
      const target = current.fixtures.find((f) => f.id === id);
      if (!target) return;
      const modelKey = getModelWattageKey(target);

      const clearedModelColors = { ...(current.modelColors ?? {}) };
      if (modelKey) delete clearedModelColors[modelKey];
      const clearedProjectFloors = projectFloorsRef.current.map((fl) => {
        const nextFloorModelColors = { ...(fl.modelColors ?? {}) };
        if (modelKey) delete nextFloorModelColors[modelKey];
        return {
          fixtures: (fl.fixtures ?? []).filter((f) => !modelKey || getModelWattageKey(f) !== modelKey),
          modelColors: nextFloorModelColors,
        };
      });

      const effectiveProjectSeq = Math.max(
        project.colorSequence ?? 0,
        projectColorSequenceRef.current,
      );
      const assigned = computeAutomaticFixtureColor({
        targetPoint: { x: target.x, y: target.y },
        existingFixtures: current.fixtures.filter((f) =>
          modelKey ? getModelWattageKey(f) !== modelKey : f.id !== id,
        ),
        modelKey,
        entry: target,
        wattage: target.wattageLabel || target.wattage,
        modelColors: clearedModelColors,
        projectFloors: clearedProjectFloors,
        projectColorSequence: effectiveProjectSeq,
        lastColorSequence: Math.max(effectiveProjectSeq, current.colorSequence ?? 0),
      });

      const nextDoc = updateFixture(current, id, {
        color: assigned.hex,
        colorMode: "auto",
        paletteIndex: assigned.paletteIndex,
      });
      const nextColorSequence = assigned.nextColorSequence ?? current.colorSequence;
      if (
        typeof nextColorSequence === "number" &&
        nextColorSequence > projectColorSequenceRef.current
      ) {
        projectColorSequenceRef.current = nextColorSequence;
      }
      let syncedDoc: EditorDoc;
      if (modelKey) {
        const variantUpdates: Record<string, VariantColorUpdate> = {
          [modelKey]: {
            hex: assigned.hex,
            paletteIndex: assigned.paletteIndex,
            colorMode: "auto",
          },
        };
        syncedDoc = syncAreaColorsWithFixtures({
          ...applyVariantColorMappingToDoc(nextDoc, variantUpdates),
          ...(typeof nextColorSequence === "number" ? { colorSequence: nextColorSequence } : {}),
        });
        propagateVariantColorsToProject(variantUpdates, syncedDoc);
      } else {
        syncedDoc = syncAreaColorsWithFixtures({
          ...nextDoc,
          modelColors: assigned.modelColors ?? current.modelColors,
          ...(typeof nextColorSequence === "number" ? { colorSequence: nextColorSequence } : {}),
        });
      }
      commit(syncedDoc, {
        action: "Reset Fixture Color",
        category: "fixture",
      });
      clearCoalescedColorShift(buildScopeKey(project.id, floorId));
      flushSaveRef.current(syncedDoc);
    },
    [
      commit,
      currentDoc,
      floorId,
      project.colorSequence,
      project.id,
      propagateVariantColorsToProject,
    ],
  );

  /* ── Area Marking actions ────────────────────────────────────────────── */

  const addAreaAction = React.useCallback(
    (area: AreaShape, actionLabel?: string) => {
      const desc = describeAreaMutation("create", area.type);
      setSelectedAreaId(area.id);
      setSelectionState([]);
      selectedAreaIdRef.current = area.id;
      selectionRef.current = [];
      commit(addArea(currentDoc(), area), {
        action: actionLabel ?? desc.action,
        category: desc.category,
        selection: { fixtureIds: [], areaId: area.id },
      });
    },
    [commit, currentDoc],
  );

  const updateAreaAction = React.useCallback(
    (
      id: string,
      patch: Partial<AreaShape>,
      opts?: { coalesceKey?: string; action?: string; category?: HistoryCategory },
    ) => {
      const cDoc = currentDoc();
      const target = (cDoc.areas ?? []).find((a) => a.id === id);
      const inferred = describeAreaMutation("update", target?.type, patch);
      commit(updateArea(cDoc, id, patch), {
        action: opts?.action ?? inferred.action,
        category: opts?.category ?? inferred.category,
        coalesceKey: opts?.coalesceKey,
      });
    },
    [commit, currentDoc],
  );

  const deleteAreaAction = React.useCallback(
    (id: string) => {
      const cDoc = currentDoc();
      const target = (cDoc.areas ?? []).find((a) => a.id === id);
      const desc = describeAreaMutation("delete", target?.type);
      const nextAreaId = selectedAreaIdRef.current === id ? null : selectedAreaIdRef.current;
      selectedAreaIdRef.current = nextAreaId;
      setSelectedAreaId(nextAreaId);
      commit(deleteArea(cDoc, id), {
        action: desc.action,
        category: desc.category,
        selection: { fixtureIds: selectionRef.current, areaId: nextAreaId },
      });
    },
    [commit, currentDoc],
  );

  const rotateAreaAction = React.useCallback(
    (id: string, deltaDegrees: number) => {
      const cDoc = currentDoc();
      const target = (cDoc.areas ?? []).find((a) => a.id === id);
      const desc = describeAreaMutation("rotate", target?.type);
      commit(rotateAreaShape(cDoc, id, deltaDegrees), {
        action: desc.action,
        category: desc.category,
      });
    },
    [commit, currentDoc],
  );

  const setAreaRotationAction = React.useCallback(
    (id: string, degrees: number) => {
      const cDoc = currentDoc();
      const target = (cDoc.areas ?? []).find((a) => a.id === id);
      const desc = describeAreaMutation("rotate", target?.type);
      commit(setAreaShapeRotation(cDoc, id, degrees), {
        action: desc.action,
        category: desc.category,
        coalesceKey: `area-rot:${id}`,
      });
    },
    [commit, currentDoc],
  );

  /* ── Line Tool Settings ──────────────────────────────────────────────── */
  const [activeLineThickness, setActiveLineThickness] = React.useState<number>(3);

  /* ── Arrow Tool Settings ─────────────────────────────────────────────── */
  const [activeArrowOpacity, setActiveArrowOpacity] = React.useState<number>(0.6);

  /* ── Text Tool Settings ──────────────────────────────────────────────── */
  const [activeFontSize, setActiveFontSize] = React.useState<number>(16);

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

  /* ── Shape Fill Style Settings ────────────────────────────────────────── */
  const [activeAreaFillStyle, setActiveAreaFillStyle] =
    React.useState<"fill" | "outline" | "both">("fill");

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
      let maxCreationIndex = nextFixtures.reduce(
        (max, f) => Math.max(max, f.creationIndex ?? 0),
        0,
      );
      for (const item of clipboard.fixtures) {
        const newId = generateId("fx");
        maxCreationIndex += 1;
        pastedFixtureIds.push(newId);
        const duplicated: FixtureInstance = {
          ...JSON.parse(JSON.stringify(item)),
          id: newId,
          x: item.x + offset,
          y: item.y + offset,
          creationIndex: maxCreationIndex,
        };
        nextFixtures.push(duplicated);
      }
    }

    const nextDoc: EditorDoc = {
      ...cDoc,
      areas: nextAreas,
      fixtures: nextFixtures,
    };

    const nextSelection = pastedAreaId
      ? { fixtureIds: [] as FixtureId[], areaId: pastedAreaId }
      : { fixtureIds: pastedFixtureIds, areaId: null as string | null };

    selectionRef.current = nextSelection.fixtureIds;
    selectedAreaIdRef.current = nextSelection.areaId;
    setSelectionState(nextSelection.fixtureIds);
    setSelectedAreaId(nextSelection.areaId);

    commit(nextDoc, {
      action:
        pastedFixtureIds.length > 0
          ? pastedFixtureIds.length > 1
            ? `Paste ${pastedFixtureIds.length} Fixtures`
            : "Paste Fixture"
          : "Paste Shape",
      category: pastedFixtureIds.length > 0 ? "fixture" : "shape",
      selection: nextSelection,
    });
    flushSaveRef.current(nextDoc);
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
      commit(
        {
          ...activeDoc,
          background: nextMeta,
        },
        {
          action: mode === "bw" ? "Switch Plan to B&W" : "Switch Plan to Color",
          category: "plan",
        },
      );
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
        const effCropSize = getRotatedSize(
          { width: nextCrop.width, height: nextCrop.height },
          planRotationRef.current,
        );
        const auto = autoPlanRect(
          effCropSize,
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
      commit(
        {
          ...activeDoc,
          background: nextMeta,
        },
        {
          action: "Crop Floor Plan",
          category: "plan",
        },
      );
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
    commit(
      {
        ...activeDoc,
        background: nextMeta,
      },
      { action: "Reset Floor Plan Crop", category: "plan" },
    );
  }, [commit, currentDoc]);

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
        setViewportState(fitViewportToUnionBounds(currentDoc(), sheetOrientation, size));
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
    [currentDoc, sheetOrientation],
  );

  const fitToScreen = React.useCallback(() => {
    if (containerSize.width <= 0 || containerSize.height <= 0) {
      return;
    }
    setViewportState(fitViewportToUnionBounds(currentDoc(), sheetOrientation, containerSize));
  }, [containerSize, currentDoc, sheetOrientation]);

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
        {
          action: "Change Plan Opacity",
          category: "plan",
          coalesceKey: "floor:opacity",
        },
      );
    },
    [commit, currentDoc],
  );

  const applyBackground = React.useCallback(
    (url: string, meta: FloorBackground, options?: { resetRotation?: boolean }) => {
      if (backgroundUrlRef.current) {
        URL.revokeObjectURL(backgroundUrlRef.current);
      }
      backgroundUrlRef.current = url;
      setBackgroundUrl(url);
      const metaOpacity =
        meta.opacity !== undefined
          ? (meta.opacity > 1 ? meta.opacity / 100 : meta.opacity)
          : (backgroundOpacity / 100);
      const activeDoc = currentDoc();
      const nextRotation = options?.resetRotation
        ? 0
        : normalizePlanRotation(meta.rotation ?? activeDoc.planRotation);
      const nextMeta: FloorBackground = {
        ...meta,
        opacity: metaOpacity,
        ...(nextRotation !== 0 ? { rotation: nextRotation } : {}),
      };
      setBackgroundMeta(nextMeta);
      setImportError(null);
      const container = containerSizeRef.current;
      setViewportState(
        fitViewportToUnionBounds(
          { ...activeDoc, background: nextMeta, planRotation: nextRotation },
          sheetOrientation,
          container.width > 0 ? container : DEFAULT_WORLD,
        ),
      );
      commit(
        {
          ...activeDoc,
          background: nextMeta,
          planRotation: nextRotation,
        },
        {
          action: "Import Floor Plan",
          category: "plan",
        },
      );
    },
    [backgroundOpacity, commit, currentDoc, sheetOrientation],
  );

  const importImage = React.useCallback(
    async (file: File): Promise<void> => {
      const targetProjectId = project.id;
      const targetFloorId = floorId;
      const url = URL.createObjectURL(file);
      try {
        const size = await readImageSize(url);

        // Persist locally in IndexedDB & to Supabase Cloud if authenticated
        const { cloudResult } = await persistFloorDrawing(targetFloorId, file, file.name);
        if (
          !mountedRef.current ||
          activeScopeRef.current.projectId !== targetProjectId ||
          activeScopeRef.current.floorId !== targetFloorId
        ) {
          URL.revokeObjectURL(url);
          return;
        }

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
          { resetRotation: true },
        );
      } catch (error) {
        URL.revokeObjectURL(url);
        if (
          mountedRef.current &&
          activeScopeRef.current.projectId === targetProjectId &&
          activeScopeRef.current.floorId === targetFloorId
        ) {
          setImportError(
            error instanceof Error ? error.message : "Failed to import the image.",
          );
        }
      }
    },
    [applyBackground, floorId, project.id],
  );

  const importPdf = React.useCallback(
    async (file: File, pageNumber = 1): Promise<void> => {
      const targetProjectId = project.id;
      const targetFloorId = floorId;
      try {
        const result = await renderPdfPage(file, pageNumber);
        const url = URL.createObjectURL(result.blob);
        const world: Size = { width: result.width, height: result.height };

        // Persist the original PDF file locally and in cloud storage
        const { cloudResult } = await persistFloorDrawing(targetFloorId, file, file.name);
        if (
          !mountedRef.current ||
          activeScopeRef.current.projectId !== targetProjectId ||
          activeScopeRef.current.floorId !== targetFloorId
        ) {
          URL.revokeObjectURL(url);
          return;
        }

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
          { resetRotation: true },
        );
      } catch (error) {
        if (
          mountedRef.current &&
          activeScopeRef.current.projectId === targetProjectId &&
          activeScopeRef.current.floorId === targetFloorId
        ) {
          setImportError(
            error instanceof Error ? error.message : "Failed to import the PDF.",
          );
        }
      }
    },
    [applyBackground, floorId, project.id],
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
            { resetRotation: true },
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
          const updatedProj = updateProject(project.id, (current) => ({
            ...current,
            floors: [...(current.floors ?? []), ...newFloors],
          }));
          if (updatedProj) {
            const updatedTime = new Date(updatedProj.updatedAt || updatedProj.createdAt).getTime();
            lastHydratedProjectTimeRef.current = Math.max(
              lastHydratedProjectTimeRef.current,
              updatedTime,
            );
          }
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
    commit(
      {
        ...activeDoc,
        background: null,
      },
      { action: "Clear Floor Plan", category: "plan" },
    );
  }, [backgroundMeta?.storagePath, commit, currentDoc, floorId]);

  // Restore drawing automatically on reload/refresh
  React.useEffect(() => {
    let cancelled = false;
    const targetProjectId = project.id;
    const targetFloorId = floorId;
    if (initialBackground && !backgroundUrlRef.current) {
      const seq = ++drawingHydrationSeqRef.current;
      loadFloorDrawing(targetFloorId, initialBackground.storagePath)
        .then(async (result) => {
          if (
            cancelled ||
            !result ||
            seq !== drawingHydrationSeqRef.current ||
            activeScopeRef.current.projectId !== targetProjectId ||
            activeScopeRef.current.floorId !== targetFloorId
          ) {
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
              if (
                cancelled ||
                seq !== drawingHydrationSeqRef.current ||
                activeScopeRef.current.projectId !== targetProjectId ||
                activeScopeRef.current.floorId !== targetFloorId
              ) {
                return;
              }
              const url = URL.createObjectURL(rendered.blob);
              if (backgroundUrlRef.current) {
                URL.revokeObjectURL(backgroundUrlRef.current);
              }
              backgroundUrlRef.current = url;
              setBackgroundUrl(url);
              setBackgroundMeta(initialBackground);
              backgroundMetaRef.current = initialBackground;
              setImportError(null);
              const container = containerSizeRef.current;
              const activeDoc = currentDoc();
              setViewportState(
                fitViewportToUnionBounds(
                  {
                    ...activeDoc,
                    background: initialBackground,
                    planRotation: normalizePlanRotation(
                      initialBackground.rotation ?? activeDoc.planRotation,
                    ),
                  },
                  sheetOrientationRef.current,
                  container.width > 0 ? container : DEFAULT_WORLD,
                ),
              );
            } catch (err) {
              console.warn("Failed to render PDF drawing on restore:", err);
            }
          } else {
            const url = URL.createObjectURL(blob);
            const size = await readImageSize(url).catch(() => ({
              width: initialBackground.width || DEFAULT_WORLD.width,
              height: initialBackground.height || DEFAULT_WORLD.height,
            }));
            if (
              cancelled ||
              seq !== drawingHydrationSeqRef.current ||
              activeScopeRef.current.projectId !== targetProjectId ||
              activeScopeRef.current.floorId !== targetFloorId
            ) {
              URL.revokeObjectURL(url);
              return;
            }
            const hasStoredSize =
              initialBackground.width > 0 && initialBackground.height > 0;
            const corrected: FloorBackground = {
              ...initialBackground,
              kind: "image",
              mime: blob.type || initialBackground.mime,
              sizeBytes: blob.size,
              width: hasStoredSize ? initialBackground.width : size.width,
              height: hasStoredSize ? initialBackground.height : size.height,
            };
            if (sameBackgroundMeta(initialBackground, corrected) || hasStoredSize) {
              if (backgroundUrlRef.current) {
                URL.revokeObjectURL(backgroundUrlRef.current);
              }
              backgroundUrlRef.current = url;
              setBackgroundUrl(url);
              setBackgroundMeta(initialBackground);
              backgroundMetaRef.current = initialBackground;
              setImportError(null);
              const container = containerSizeRef.current;
              const activeDoc = currentDoc();
              setViewportState(
                fitViewportToUnionBounds(
                  {
                    ...activeDoc,
                    background: initialBackground,
                    planRotation: normalizePlanRotation(
                      initialBackground.rotation ?? activeDoc.planRotation,
                    ),
                  },
                  sheetOrientationRef.current,
                  container.width > 0 ? container : DEFAULT_WORLD,
                ),
              );
            } else {
              applyBackground(url, corrected);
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
  }, [project.id, floorId, initialBackground, applyBackground, currentDoc]);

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
    colorSequence?: number;
    planRotation?: PlanRotation;
    sheetOrientation?: SheetOrientation;
    deletedFixtureIds?: string[];
  }>({
    fixtures: docState.fixtures,
    areas: initialAreas ?? [],
    meta: initialBackground ?? null,
    modelColors: docState.modelColors,
    colorSequence: docState.colorSequence,
    planRotation: resolvedInitialPlanRotation,
    sheetOrientation: normalizeSheetOrientation(initialSheetOrientation),
    deletedFixtureIds: docState.deletedFixtureIds,
  });

  const latestStateRef = React.useRef<{
    fixtures: FixtureInstance[];
    areas: AreaShape[];
    meta: FloorBackground | null;
    modelColors?: ModelColorMap;
    colorSequence?: number;
    planRotation?: PlanRotation;
    sheetOrientation?: SheetOrientation;
    deletedFixtureIds?: string[];
  }>({
    fixtures: docState.fixtures,
    areas: initialAreas ?? [],
    meta: initialBackground ?? null,
    modelColors: docState.modelColors,
    colorSequence: docState.colorSequence,
    planRotation: resolvedInitialPlanRotation,
    sheetOrientation: normalizeSheetOrientation(initialSheetOrientation),
    deletedFixtureIds: docState.deletedFixtureIds,
  });

  React.useEffect(() => {
    latestStateRef.current = {
      fixtures: doc.fixtures,
      areas: doc.areas ?? [],
      meta: backgroundMeta,
      modelColors: doc.modelColors,
      colorSequence: doc.colorSequence,
      planRotation,
      sheetOrientation,
      deletedFixtureIds: doc.deletedFixtureIds,
    };
  }, [doc.fixtures, doc.areas, doc.modelColors, doc.colorSequence, doc.deletedFixtureIds, backgroundMeta, planRotation, sheetOrientation]);

  const clearPendingAutosaveTimers = React.useCallback(() => {
    if (autosaveTimersRef.current.markUnsaved !== undefined) {
      window.clearTimeout(autosaveTimersRef.current.markUnsaved);
      autosaveTimersRef.current.markUnsaved = undefined;
    }
    if (autosaveTimersRef.current.saveTimer !== undefined) {
      window.clearTimeout(autosaveTimersRef.current.saveTimer);
      autosaveTimersRef.current.saveTimer = undefined;
    }
  }, []);

  const persistFloorSnapshotForScope = React.useCallback(
    (
      scope: { projectId: string; floorId: string; floorName: string; wasFloorPresent: boolean },
      docToPersist: EditorDoc,
      metaToPersist: FloorBackground | null,
      explicitDoc?: boolean,
    ): void => {
      const fixtures = docToPersist.fixtures;
      const areas = docToPersist.areas ?? [];
      const meta = docToPersist.background !== undefined ? docToPersist.background : metaToPersist;
      const modelColors = docToPersist.modelColors;
      const colorSequence = docToPersist.colorSequence;
      const deletedFixtureIds = docToPersist.deletedFixtureIds;
      const orientation = docToPersist.sheetOrientation;
      const rotationToPersist = normalizePlanRotation(docToPersist.planRotation ?? meta?.rotation);

      const saved = lastSavedRef.current;
      if (!explicitDoc && isDocStateUnchanged(docToPersist, meta, saved)) {
        return;
      }

      const nowIso = new Date().toISOString();
      const nowTime = new Date(nowIso).getTime();
      lastHydratedProjectTimeRef.current = Math.max(lastHydratedProjectTimeRef.current, nowTime);

      const updatedProj = updateProject(scope.projectId, (current) => {
        const floors = current.floors ?? [];
        const index = floors.findIndex((floor) => floor.id === scope.floorId);
        if (index < 0 && scope.wasFloorPresent) {
          // Floor was deleted from this project; never resurrect it on unmount/flush.
          return current;
        }
        const nextFloor =
          index >= 0
            ? persistFloor(
              floors[index],
              fixtures,
              areas,
              meta,
              modelColors,
              deletedFixtureIds,
              orientation,
              rotationToPersist,
              colorSequence,
            )
            : persistFloor(
              { id: scope.floorId, name: scope.floorName, fixtures: [], areas: [] },
              fixtures,
              areas,
              meta,
              modelColors,
              deletedFixtureIds,
              orientation,
              rotationToPersist,
              colorSequence,
            );
        const nextFloors = [...floors];
        nextFloors[index >= 0 ? index : nextFloors.length] = nextFloor;
        const nextProjectSeq = Math.max(
          current.colorSequence ?? 0,
          colorSequence ?? 0,
          activeScopeRef.current.projectId === scope.projectId ? projectColorSequenceRef.current : 0,
        );
        return {
          ...current,
          ...(nextProjectSeq > 0 ? { colorSequence: nextProjectSeq } : {}),
          updatedAt: nowIso,
          floors: nextFloors,
        };
      });

      if (updatedProj) {
        const updatedTime = new Date(updatedProj.updatedAt || updatedProj.createdAt).getTime();
        lastHydratedProjectTimeRef.current = Math.max(
          lastHydratedProjectTimeRef.current,
          updatedTime,
        );
      }

      lastSavedRef.current = {
        fixtures,
        areas,
        meta,
        modelColors,
        colorSequence,
        planRotation: rotationToPersist,
        sheetOrientation: orientation,
        deletedFixtureIds,
      };

      const isCurrentActiveScope = () =>
        mountedRef.current &&
        activeScopeRef.current.projectId === scope.projectId &&
        activeScopeRef.current.floorId === scope.floorId;

      if (!isCurrentActiveScope()) {
        return;
      }

      if (isCloudConfigured()) {
        const waitSeq = ++syncWaitSeqRef.current;
        setSaveStatus("pending_sync");
        void (async () => {
          try {
            const isAuth = await isUserAuthenticated();
            if (!isCurrentActiveScope() || waitSeq !== syncWaitSeqRef.current) {
              return;
            }
            if (!isAuth) {
              setSaveMode("local");
              setSaveError("Sign in to Supabase Cloud to save changes (in-memory only).");
              if (saveStatusRef.current === "pending_sync") {
                setSaveStatus("error");
              }
              return;
            }

            setSaveMode("cloud");
            console.log(`[Autosave] Waiting for server confirmation on project ${scope.projectId}...`);
            await waitForPendingSync(scope.projectId);
            if (!isCurrentActiveScope() || waitSeq !== syncWaitSeqRef.current) {
              return;
            }
            const pending = getPendingSyncProjectIds();
            const syncStatus = getProjectSyncStatus(scope.projectId);
            console.log(`[Autosave] Cloud sync status resolved:`, {
              projectId: scope.projectId,
              pending: Array.from(pending),
              syncStatus,
              currentSaveStatus: saveStatusRef.current,
            });

            if (syncStatus?.lastSyncedAt) {
              lastHydratedProjectTimeRef.current = Math.max(
                lastHydratedProjectTimeRef.current,
                new Date(syncStatus.lastSyncedAt).getTime(),
              );
            }

            // Strictly require server confirmation: if project is still in pendingSync, do NOT mark saved!
            if (saveStatusRef.current === "unsaved" || saveStatusRef.current === "saving") {
              return;
            }

            if (syncStatus.status === "error") {
              setSaveStatus("error");
              setSaveError(syncStatus.error ?? "Cloud sync failed");
              console.error(`[Autosave] Cloud sync error for project ${scope.projectId}:`, syncStatus.error);
            } else if (!pending.has(scope.projectId) && syncStatus.status === "synced") {
              setSaveStatus("saved");
              setSaveError(null);
              console.log(`[Autosave] Server write confirmed! Status set to "saved" for project ${scope.projectId}`);
            } else {
              setSaveStatus("pending_sync");
              setSaveError(null);
            }
          } catch (err) {
            if (!isCurrentActiveScope() || waitSeq !== syncWaitSeqRef.current) {
              return;
            }
            const msg = err instanceof Error ? err.message : "Sync failed";
            if (saveStatusRef.current !== "unsaved" && saveStatusRef.current !== "saving") {
              setSaveStatus("error");
              setSaveError(msg);
            }
          }
        })();
      } else {
        setSaveMode("local");
        setSaveError("Cloud not configured — changes kept in memory for this session only.");
        setSaveStatus("error");
      }
    },
    [],
  );

  const flushSave = React.useCallback(
    (explicitDoc?: EditorDoc): void => {
      if (
        activeScopeRef.current.projectId !== project.id ||
        activeScopeRef.current.floorId !== floorId
      ) {
        return;
      }
      clearPendingAutosaveTimers();
      const docToPersist =
        explicitDoc ?? (liveDocRef.current !== null ? committedDocRef.current : latestDocRef.current);
      persistFloorSnapshotForScope(
        {
          projectId: project.id,
          floorId,
          floorName,
          wasFloorPresent: wasFloorPresentRef.current,
        },
        docToPersist,
        backgroundMetaRef.current,
        Boolean(explicitDoc),
      );
    },
    [clearPendingAutosaveTimers, floorId, floorName, persistFloorSnapshotForScope, project.id],
  );

  React.useEffect(() => {
    flushSaveRef.current = flushSave;
  }, [flushSave]);

  const flushAndWaitForSave = React.useCallback(async (): Promise<{
    saved: boolean;
    error?: string;
  }> => {
    const scopeProjectId = activeScopeRef.current.projectId;
    flushSave();
    if (!isCloudConfigured()) {
      return { saved: true };
    }
    try {
      const isAuth = await isUserAuthenticated();
      if (!isAuth) {
        const msg = "Sign in to Supabase Cloud to save changes.";
        if (mountedRef.current) {
          setSaveMode("local");
          setSaveError(msg);
          setSaveStatus("error");
        }
        return { saved: false, error: msg };
      }

      let syncStatus = getProjectSyncStatus(scopeProjectId);
      const hasPending = getPendingSyncProjectIds().has(scopeProjectId);
      if (syncStatus.status === "error" || (hasPending && syncStatus.status !== "synced")) {
        syncStatus = await retryProjectCloudSync(scopeProjectId);
      } else {
        await waitForPendingSync(scopeProjectId);
        syncStatus = getProjectSyncStatus(scopeProjectId);
      }

      if (syncStatus.lastSyncedAt) {
        lastHydratedProjectTimeRef.current = Math.max(
          lastHydratedProjectTimeRef.current,
          new Date(syncStatus.lastSyncedAt).getTime(),
        );
      }

      const stillPending = getPendingSyncProjectIds().has(scopeProjectId);
      if (syncStatus.status === "error") {
        const errMsg = syncStatus.error ?? "Cloud sync failed";
        if (mountedRef.current) {
          setSaveStatus("error");
          setSaveError(errMsg);
        }
        return { saved: false, error: errMsg };
      }
      if (stillPending) {
        const errMsg = "Changes are still waiting to finish uploading to Supabase Cloud.";
        if (mountedRef.current) {
          setSaveStatus("pending_sync");
        }
        return { saved: false, error: errMsg };
      }

      if (mountedRef.current) {
        setSaveStatus("saved");
        setSaveError(null);
      }
      return { saved: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to save changes to Supabase Cloud.";
      if (mountedRef.current) {
        setSaveStatus("error");
        setSaveError(msg);
      }
      return { saved: false, error: msg };
    }
  }, [flushSave]);

  // Handle direct floorId / project.id prop changes safely even when caller does not remount via key.
  React.useEffect(() => {
    const prevScope = activeScopeRef.current;
    if (prevScope.projectId === project.id && prevScope.floorId === floorId) {
      return;
    }

    // 1. Cancel any pending autosave timers from the previous floor so they cannot write under the new floorId
    clearPendingAutosaveTimers();
    syncWaitSeqRef.current += 1;
    drawingHydrationSeqRef.current += 1;

    // 2. Persist any pending committed edits for the previous floor under its own floorId
    const prevDocToPersist =
      liveDocRef.current !== null ? committedDocRef.current : latestDocRef.current;
    persistFloorSnapshotForScope(
      {
        ...prevScope,
        wasFloorPresent: wasFloorPresentRef.current,
      },
      prevDocToPersist,
      backgroundMetaRef.current,
      false,
    );

    // 3. Clean up previous floor drawing object URL
    if (backgroundUrlRef.current) {
      URL.revokeObjectURL(backgroundUrlRef.current);
      backgroundUrlRef.current = null;
    }

    // 4. Switch active scope and hydrate state strictly for the newly selected floor
    const projectChanged = prevScope.projectId !== project.id;
    activeScopeRef.current = {
      projectId: project.id,
      floorId,
      floorName,
    };
    if (projectChanged) {
      projectColorSequenceRef.current = resolveLastColorSequence({
        projectColorSequence: project.colorSequence,
        projectFloors: project.floors,
      });
    } else {
      const floorMax = resolveLastColorSequence({
        projectColorSequence: project.colorSequence,
        projectFloors: project.floors,
      });
      if (floorMax > projectColorSequenceRef.current) {
        projectColorSequenceRef.current = floorMax;
      }
    }
    wasFloorPresentRef.current = Boolean(project.floors?.some((f) => f.id === floorId));

    const builtInitialDoc = buildInitialDocFromOptions();
    const monotonicSeq = Math.max(
      projectColorSequenceRef.current,
      builtInitialDoc.colorSequence ?? 0,
    );
    const nextInitialDoc: EditorDoc =
      monotonicSeq > 0 ? { ...builtInitialDoc, colorSequence: monotonicSeq } : builtInitialDoc;
    editorHistoryManager.pruneOtherProjects(project.id);
    const existing = editorHistoryManager.getTimeline(project.id, floorId, nextInitialDoc);
    const nextTimeline = !areEditorDocsEqual(getCurrentHistoryEntry(existing).snapshot, nextInitialDoc)
      ? (editorHistoryManager.syncExternal(project.id, floorId, nextInitialDoc) ?? existing)
      : existing;
    const nextSnapshot = getCurrentHistoryEntry(nextTimeline).snapshot;
    const nextOrientation = normalizeSheetOrientation(
      nextSnapshot.sheetOrientation ?? initialSheetOrientation,
    );
    const nextMeta = nextSnapshot.background ?? initialBackground ?? null;
    const nextRotation = normalizePlanRotation(
      nextSnapshot.planRotation ?? nextMeta?.rotation ?? resolvedInitialPlanRotation,
    );

    liveDocRef.current = null;
    latestDocRef.current = nextSnapshot;
    committedDocRef.current = nextSnapshot;
    backgroundMetaRef.current = nextMeta;
    backgroundOpacityRef.current = initialOpacity;
    sheetOrientationRef.current = nextOrientation;
    planRotationRef.current = nextRotation;
    selectionRef.current = [];
    selectedAreaIdRef.current = null;
    initialFitRef.current = false;
    lastHydratedProjectTimeRef.current = new Date(project.updatedAt || project.createdAt).getTime();
    lastSavedRef.current = {
      fixtures: nextSnapshot.fixtures,
      areas: nextSnapshot.areas ?? [],
      meta: nextMeta,
      modelColors: nextSnapshot.modelColors,
      colorSequence: nextSnapshot.colorSequence,
      planRotation: nextRotation,
      sheetOrientation: nextOrientation,
      deletedFixtureIds: nextSnapshot.deletedFixtureIds,
    };

    setLiveDoc(null);
    setTimeline(nextTimeline);
    setBackgroundUrl(null);
    setBackgroundMeta(nextMeta);
    setBackgroundOpacityState(initialOpacity);
    setSheetOrientationState(nextOrientation);
    setSelectionState([]);
    setSelectedAreaId(null);
    setPlanSelectedState(false);
    setCalibrating(false);
    setCalibrationPoints([]);
    setImportError(null);
    setSaveError(null);
    setSaveStatus("saved");
  }, [
    buildInitialDocFromOptions,
    clearPendingAutosaveTimers,
    floorId,
    floorName,
    initialBackground,
    initialOpacity,
    initialSheetOrientation,
    persistFloorSnapshotForScope,
    project.colorSequence,
    project.createdAt,
    project.floors,
    project.id,
    project.updatedAt,
    resolvedInitialPlanRotation,
  ]);

  React.useEffect(() => {
    // Never persist a mid-drag preview; the commit triggers this again.
    if (liveDoc !== null) {
      return;
    }
    if (
      activeScopeRef.current.projectId !== project.id ||
      activeScopeRef.current.floorId !== floorId
    ) {
      return;
    }
    const saved = lastSavedRef.current;
    if (isDocStateUnchanged(doc, backgroundMeta, saved)) {
      return;
    }

    const scheduledProjectId = project.id;
    const scheduledFloorId = floorId;
    console.log(`[Autosave] Local document changes detected, scheduling autosave for project ${scheduledProjectId}`);
    const markUnsaved = window.setTimeout(() => {
      if (
        mountedRef.current &&
        activeScopeRef.current.projectId === scheduledProjectId &&
        activeScopeRef.current.floorId === scheduledFloorId
      ) {
        setSaveStatus("unsaved");
      }
    }, 0);
    const saveTimer = window.setTimeout(() => {
      if (
        mountedRef.current &&
        activeScopeRef.current.projectId === scheduledProjectId &&
        activeScopeRef.current.floorId === scheduledFloorId
      ) {
        setSaveStatus("saving");
        flushSave();
      }
    }, AUTOSAVE_DELAY_MS);

    autosaveTimersRef.current = { markUnsaved, saveTimer };

    return () => {
      window.clearTimeout(markUnsaved);
      window.clearTimeout(saveTimer);
      autosaveTimersRef.current = {};
    };
  }, [doc, liveDoc, backgroundMeta, flushSave, project.id, floorId]);

  // Flush any pending unsaved changes immediately on unmount or beforeunload, and warn on close if unsaved
  React.useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      flushSaveRef.current();
      const hasUnsavedOrPending =
        liveDocRef.current !== null ||
        saveStatusRef.current === "unsaved" ||
        saveStatusRef.current === "saving" ||
        saveStatusRef.current === "pending_sync" ||
        saveStatusRef.current === "error" ||
        getPendingSyncProjectIds().has(activeScopeRef.current.projectId);
      if (hasUnsavedOrPending) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      flushSaveRef.current();
    };
  }, []);

  // ── Multi-PC Realtime Hydration: Update editor when external project state arrives ──
  React.useEffect(() => {
    if (
      activeScopeRef.current.projectId !== project.id ||
      activeScopeRef.current.floorId !== floorId
    ) {
      return;
    }
    const currentFloor = project.floors?.find((f) => f.id === floorId);
    if (!currentFloor) return;

    const projTime = new Date(project.updatedAt || project.createdAt).getTime();
    if (projTime <= lastHydratedProjectTimeRef.current) {
      return;
    }

    // Only hydrate from cloud when user does NOT have active unsaved or pending-sync edits in progress
    const hasUnsavedChanges =
      saveStatusRef.current === "unsaved" ||
      saveStatusRef.current === "saving" ||
      saveStatusRef.current === "pending_sync" ||
      getPendingSyncProjectIds().has(project.id) ||
      liveDocRef.current !== null ||
      !isDocStateUnchanged(latestDocRef.current, backgroundMetaRef.current, lastSavedRef.current);

    if (hasUnsavedChanges) {
      lastHydratedProjectTimeRef.current = projTime;
      return;
    }

    console.log(`[RealtimeHydration] Applying external cloud update for project ${project.id}, floor ${floorId} (timestamp: ${project.updatedAt})`);
    const incomingFixtures = currentFloor.fixtures ?? [];
    const incomingAreas = currentFloor.areas ?? [];
    const incomingModelColors = currentFloor.modelColors ?? {};
    const incomingColorSequence = Math.max(
      project.colorSequence ?? 0,
      currentFloor.colorSequence ?? 0,
      projectColorSequenceRef.current,
    );
    if (incomingColorSequence > projectColorSequenceRef.current) {
      projectColorSequenceRef.current = incomingColorSequence;
    }
    const incomingOrientation = normalizeSheetOrientation(currentFloor.sheetOrientation);
    const incomingBackground = currentFloor.background ?? null;
    const incomingPlanRotation = normalizePlanRotation(
      currentFloor.rotation ?? incomingBackground?.rotation,
    );
    const incomingDeletedIds = currentFloor.deletedFixtureIds;

    lastHydratedProjectTimeRef.current = projTime;
    lastSavedRef.current = {
      fixtures: incomingFixtures,
      areas: incomingAreas,
      meta: incomingBackground,
      modelColors: incomingModelColors,
      colorSequence: incomingColorSequence,
      planRotation: incomingPlanRotation,
      sheetOrientation: incomingOrientation,
      deletedFixtureIds: incomingDeletedIds,
    };

    const baseExternal = committedDocRef.current;
    const synced = editorHistoryManager.syncExternal(project.id, floorId, {
      ...baseExternal,
      fixtures: incomingFixtures,
      areas: incomingAreas,
      modelColors: incomingModelColors,
      ...(incomingColorSequence > 0 ? { colorSequence: incomingColorSequence } : {}),
      ...(incomingDeletedIds ? { deletedFixtureIds: incomingDeletedIds } : {}),
      sheetOrientation: incomingOrientation,
      planRotation: incomingPlanRotation,
      background: incomingBackground ?? baseExternal.background,
    });
    if (synced) {
      committedDocRef.current = getCurrentHistoryEntry(synced).snapshot;
      latestDocRef.current = getCurrentHistoryEntry(synced).snapshot;
      setTimeline(synced);
    }

    setSelectionState((sel) => sel.filter((id) => incomingFixtures.some((f) => f.id === id)));

    // Live-reconcile background drawing if added, replaced, or deleted on another device
    const currentMeta = backgroundMetaRef.current;
    if (
      isSameBackground(currentMeta, incomingBackground) &&
      Boolean(currentMeta?.locked) !== Boolean(incomingBackground?.locked)
    ) {
      queueMicrotask(() => {
        if (
          mountedRef.current &&
          activeScopeRef.current.projectId === project.id &&
          activeScopeRef.current.floorId === floorId
        ) {
          setBackgroundMeta(incomingBackground);
        }
      });
    } else if (!isSameBackground(currentMeta, incomingBackground)) {
      if (!incomingBackground) {
        // Drawing deleted on another device
        if (backgroundUrlRef.current) {
          URL.revokeObjectURL(backgroundUrlRef.current);
          backgroundUrlRef.current = null;
        }
        queueMicrotask(() => {
          if (
            mountedRef.current &&
            activeScopeRef.current.projectId === project.id &&
            activeScopeRef.current.floorId === floorId
          ) {
            setBackgroundUrl(null);
            setBackgroundMeta(null);
            setCalibrating(false);
            setCalibrationPoints([]);
          }
        });
        void removeFloorDrawing(floorId);
      } else {
        // Drawing added or replaced on another device
        const targetProjectId = project.id;
        const targetFloorId = floorId;
        const loadSeq = ++drawingHydrationSeqRef.current;
        void (async () => {
          try {
            const hasActiveLocalEdits = () =>
              (saveStatusRef.current as SaveStatus) === "unsaved" ||
              (saveStatusRef.current as SaveStatus) === "saving" ||
              liveDocRef.current !== null ||
              activeScopeRef.current.projectId !== targetProjectId ||
              activeScopeRef.current.floorId !== targetFloorId;

            const result = await loadFloorDrawing(
              targetFloorId,
              incomingBackground.storagePath,
              { forceCloud: Boolean(incomingBackground.storagePath) },
            );
            if (
              !result ||
              !mountedRef.current ||
              loadSeq !== drawingHydrationSeqRef.current ||
              hasActiveLocalEdits()
            ) {
              return;
            }

            const blob = result.blob;
            const isPdf =
              blob.type === "application/pdf" ||
              (blob.type === "" && incomingBackground.kind === "pdf");

            if (isPdf) {
              const pageToLoad = incomingBackground.page || 1;
              const rendered = await renderPdfPage(blob, pageToLoad);
              if (
                !mountedRef.current ||
                loadSeq !== drawingHydrationSeqRef.current ||
                hasActiveLocalEdits()
              ) {
                return;
              }
              if (backgroundUrlRef.current) {
                URL.revokeObjectURL(backgroundUrlRef.current);
              }
              const url = URL.createObjectURL(rendered.blob);
              backgroundUrlRef.current = url;
              setBackgroundUrl(url);
              setBackgroundMeta(incomingBackground);
              lastSavedRef.current.meta = incomingBackground;
            } else {
              const url = URL.createObjectURL(blob);
              const size = await readImageSize(url).catch(() => ({
                width: incomingBackground.width || DEFAULT_WORLD.width,
                height: incomingBackground.height || DEFAULT_WORLD.height,
              }));
              if (
                !mountedRef.current ||
                loadSeq !== drawingHydrationSeqRef.current ||
                hasActiveLocalEdits()
              ) {
                URL.revokeObjectURL(url);
                return;
              }
              if (backgroundUrlRef.current) {
                URL.revokeObjectURL(backgroundUrlRef.current);
              }
              backgroundUrlRef.current = url;
              const finalMeta: FloorBackground = {
                ...incomingBackground,
                width: size.width,
                height: size.height,
              };
              setBackgroundUrl(url);
              setBackgroundMeta(finalMeta);
              lastSavedRef.current.meta = finalMeta;
            }
          } catch (err) {
            console.warn("Failed to live-hydrate background drawing from cloud:", err);
          }
        })();
      }
    }
  }, [project, floorId]);

  return {
    doc,
    quantities,
    undoAvailable: canUndoTimeline(timeline),
    redoAvailable: canRedoTimeline(timeline),
    historyEntries: timeline.entries,
    historyIndex: timeline.currentIndex,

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
    jumpToHistory,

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

    activeArrowOpacity,
    setActiveArrowOpacity,

    activeFontSize,
    setActiveFontSize,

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

    activeAreaFillStyle,
    setActiveAreaFillStyle,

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
    planRotation,
    rotatePlan,
    resetPlanRotation,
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
    saveMode,
    saveError,
    flushAutosave: flushSave,
    flushAndWaitForSave,
  };
}
