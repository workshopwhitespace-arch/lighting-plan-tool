import type {
  AreaShape,
  EditorDoc,
  FixtureId,
  FixtureInstance,
  ModelColorMap,
} from "@/lib/editor/types";

/** Default maximum number of undoable editing actions retained per floor. */
export const DEFAULT_HISTORY_LIMIT = 100;

/** Rapid slider/typing edits sharing the same coalesce key merge within this window. */
export const HISTORY_COALESCE_WINDOW_MS = 600;

export type HistoryCategory =
  | "system"
  | "fixture"
  | "shape"
  | "arrow"
  | "text"
  | "selection"
  | "plan"
  | "external";

export interface HistorySelectionSnapshot {
  fixtureIds: FixtureId[];
  areaId: string | null;
}

export interface HistoryEntry<T = EditorDoc> {
  readonly id: string;
  readonly action: string;
  readonly category: HistoryCategory;
  readonly timestamp: number;
  readonly snapshot: T;
  readonly selection?: HistorySelectionSnapshot;
}

export interface CommitHistoryMeta {
  action: string;
  category?: HistoryCategory;
  coalesceKey?: string;
  now?: number;
  selection?: HistorySelectionSnapshot;
}

export interface HistoryTimelineState<T = EditorDoc> {
  readonly scopeKey: string;
  readonly limit: number;
  readonly entries: readonly HistoryEntry<T>[];
  readonly currentIndex: number;
  readonly lastCoalesceKey: string | null;
  readonly lastCommitAt: number;
}

let nextHistorySeq = 1;
function createHistoryEntryId(prefix = "hist"): string {
  const id = `${prefix}_${nextHistorySeq++}`;
  return id;
}

/**
 * Produces a structural, immutable snapshot of an EditorDoc without duplicating
 * binary files/blobs (drawings live in IndexedDB and are only referenced by metadata).
 */
export function cloneEditorDocSnapshot(doc: EditorDoc): EditorDoc {
  const fixtures: FixtureInstance[] = doc.fixtures.map((f) => ({ ...f }));
  const areas: AreaShape[] | undefined = doc.areas
    ? doc.areas.map((a) => ({
        ...a,
        ...(a.points ? { points: a.points.map((p) => ({ x: p.x, y: p.y })) } : {}),
        ...(a.fixtureIds ? { fixtureIds: [...a.fixtureIds] } : {}),
        ...(a.cornerRadii ? { cornerRadii: { ...a.cornerRadii } } : {}),
      }))
    : undefined;
  const modelColors: ModelColorMap | undefined = doc.modelColors
    ? Object.fromEntries(
        Object.entries(doc.modelColors).map(([k, v]) => [k, { ...v }]),
      )
    : undefined;
  const deletedFixtureIds: string[] | undefined = doc.deletedFixtureIds
    ? [...doc.deletedFixtureIds]
    : undefined;
  const background = doc.background
    ? {
        ...doc.background,
        ...(doc.background.crop ? { crop: { ...doc.background.crop } } : {}),
        ...(doc.background.plan ? { plan: { ...doc.background.plan } } : {}),
        ...(doc.background.calibration
          ? { calibration: { ...doc.background.calibration } }
          : {}),
      }
    : doc.background;

  return {
    fixtures,
    ...(areas !== undefined ? { areas } : {}),
    ...(modelColors !== undefined ? { modelColors } : {}),
    ...(typeof doc.colorSequence === "number" && Number.isFinite(doc.colorSequence)
      ? { colorSequence: doc.colorSequence }
      : {}),
    ...(deletedFixtureIds !== undefined ? { deletedFixtureIds } : {}),
    ...(background !== undefined ? { background } : {}),
    ...(doc.backgroundOpacity !== undefined
      ? { backgroundOpacity: doc.backgroundOpacity }
      : {}),
    ...(doc.sheetOrientation !== undefined
      ? { sheetOrientation: doc.sheetOrientation }
      : {}),
    ...(doc.planRotation !== undefined
      ? { planRotation: doc.planRotation }
      : {}),
  };
}

function areSelectionSnapshotsEqual(
  a?: HistorySelectionSnapshot,
  b?: HistorySelectionSnapshot,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.areaId !== b.areaId) return false;
  if (a.fixtureIds.length !== b.fixtureIds.length) return false;
  for (let i = 0; i < a.fixtureIds.length; i++) {
    if (a.fixtureIds[i] !== b.fixtureIds[i]) return false;
  }
  return true;
}

/** Deep-equality check for lightweight EditorDoc snapshots so no-op drags create 0 entries. */
export function areEditorDocsEqual(a: EditorDoc, b: EditorDoc): boolean {
  if (Object.is(a, b)) return true;
  if (a.backgroundOpacity !== b.backgroundOpacity) return false;
  if (a.sheetOrientation !== b.sheetOrientation) return false;
  if ((a.planRotation ?? 0) !== (b.planRotation ?? 0)) return false;
  if ((a.colorSequence ?? 0) !== (b.colorSequence ?? 0)) return false;
  if (a.fixtures.length !== b.fixtures.length) return false;

  const areasA = a.areas ?? [];
  const areasB = b.areas ?? [];
  if (areasA.length !== areasB.length) return false;

  const delA = a.deletedFixtureIds ?? [];
  const delB = b.deletedFixtureIds ?? [];
  if (delA.length !== delB.length) return false;

  if (JSON.stringify(a.fixtures) !== JSON.stringify(b.fixtures)) return false;
  if (JSON.stringify(areasA) !== JSON.stringify(areasB)) return false;
  if (JSON.stringify(a.modelColors ?? {}) !== JSON.stringify(b.modelColors ?? {})) return false;
  if (JSON.stringify(delA) !== JSON.stringify(delB)) return false;
  if (JSON.stringify(a.background ?? null) !== JSON.stringify(b.background ?? null)) return false;
  return true;
}

/**
 * Pure Photoshop-style history state manager backed by an ordered timeline of
 * snapshots and an active pointer (`currentIndex`).
 *
 * - `entries[0]` is always the initial baseline state for a floor.
 * - `entries[1..currentIndex]` are committed undoable steps.
 * - `entries[currentIndex + 1..]` are redoable steps until a new action truncates them.
 */
export function createHistoryTimeline(
  scopeKey: string,
  initialSnapshot: EditorDoc,
  options?: {
    limit?: number;
    initialAction?: string;
    initialSelection?: HistorySelectionSnapshot;
    now?: number;
  },
): HistoryTimelineState<EditorDoc> {
  const limit = Math.max(1, options?.limit ?? DEFAULT_HISTORY_LIMIT);
  const initialEntry: HistoryEntry<EditorDoc> = {
    id: createHistoryEntryId("init"),
    action: options?.initialAction ?? "Open Floor Plan",
    category: "system",
    timestamp: options?.now ?? Date.now(),
    snapshot: cloneEditorDocSnapshot(initialSnapshot),
    selection: options?.initialSelection
      ? {
          fixtureIds: [...options.initialSelection.fixtureIds],
          areaId: options.initialSelection.areaId,
        }
      : { fixtureIds: [], areaId: null },
  };
  return {
    scopeKey,
    limit,
    entries: [initialEntry],
    currentIndex: 0,
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

export function getCurrentHistoryEntry<T>(
  state: HistoryTimelineState<T>,
): HistoryEntry<T> {
  return state.entries[state.currentIndex] ?? state.entries[0];
}

export function canUndoTimeline<T>(state: HistoryTimelineState<T>): boolean {
  return state.currentIndex > 0;
}

export function canRedoTimeline<T>(state: HistoryTimelineState<T>): boolean {
  return state.currentIndex < state.entries.length - 1;
}

/**
 * Commits a completed operation into the timeline.
 * - Skips identical no-op snapshots (e.g. cancelled or zero-distance drags).
 * - Clears any redo branch ahead of `currentIndex`.
 * - Coalesces rapid continuous property updates sharing `coalesceKey`.
 * - Enforces `limit` actions per floor without corrupting timeline indices.
 */
export function commitToHistoryTimeline(
  state: HistoryTimelineState<EditorDoc>,
  nextSnapshot: EditorDoc,
  meta: CommitHistoryMeta,
): HistoryTimelineState<EditorDoc> {
  const currentEntry = getCurrentHistoryEntry(state);
  const clonedNext = cloneEditorDocSnapshot(nextSnapshot);

  if (areEditorDocsEqual(currentEntry.snapshot, clonedNext)) {
    return state;
  }

  const now = meta.now ?? Date.now();
  const coalesceKey = meta.coalesceKey ?? null;
  const shouldCoalesce =
    coalesceKey !== null &&
    state.currentIndex > 0 &&
    state.currentIndex === state.entries.length - 1 &&
    state.lastCoalesceKey === coalesceKey &&
    now - state.lastCommitAt <= HISTORY_COALESCE_WINDOW_MS;

  const clonedSelection: HistorySelectionSnapshot | undefined = meta.selection
    ? {
        fixtureIds: [...meta.selection.fixtureIds],
        areaId: meta.selection.areaId,
      }
    : currentEntry.selection
      ? {
          fixtureIds: [...currentEntry.selection.fixtureIds],
          areaId: currentEntry.selection.areaId,
        }
      : undefined;

  if (shouldCoalesce) {
    const updatedEntry: HistoryEntry<EditorDoc> = {
      ...currentEntry,
      action: meta.action,
      category: meta.category ?? currentEntry.category,
      timestamp: now,
      snapshot: clonedNext,
      ...(clonedSelection ? { selection: clonedSelection } : {}),
    };
    const nextEntries = [...state.entries];
    nextEntries[state.currentIndex] = updatedEntry;
    return {
      ...state,
      entries: nextEntries,
      lastCommitAt: now,
    };
  }

  // Photoshop behavior: new edit after Undo clears the redo branch cleanly.
  const retainedEntries = state.entries.slice(0, state.currentIndex + 1);
  const newEntry: HistoryEntry<EditorDoc> = {
    id: createHistoryEntryId(),
    action: meta.action,
    category: meta.category ?? "system",
    timestamp: now,
    snapshot: clonedNext,
    ...(clonedSelection ? { selection: clonedSelection } : {}),
  };

  let nextEntries = [...retainedEntries, newEntry];
  const maxTotalEntries = state.limit + 1; // +1 for baseline initial state
  if (nextEntries.length > maxTotalEntries) {
    nextEntries = nextEntries.slice(nextEntries.length - maxTotalEntries);
  }

  return {
    ...state,
    entries: nextEntries,
    currentIndex: nextEntries.length - 1,
    lastCoalesceKey: coalesceKey,
    lastCommitAt: now,
  };
}

/** Moves `currentIndex` back one step if possible. */
export function undoHistoryTimeline(
  state: HistoryTimelineState<EditorDoc>,
): HistoryTimelineState<EditorDoc> {
  if (!canUndoTimeline(state)) {
    return state;
  }
  return {
    ...state,
    currentIndex: state.currentIndex - 1,
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

/** Moves `currentIndex` forward one step if possible. */
export function redoHistoryTimeline(
  state: HistoryTimelineState<EditorDoc>,
): HistoryTimelineState<EditorDoc> {
  if (!canRedoTimeline(state)) {
    return state;
  }
  return {
    ...state,
    currentIndex: state.currentIndex + 1,
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

/** Jumps directly to any entry in the Photoshop-style History panel. */
export function jumpToHistoryIndex(
  state: HistoryTimelineState<EditorDoc>,
  targetIndex: number,
): HistoryTimelineState<EditorDoc> {
  if (
    !Number.isInteger(targetIndex) ||
    targetIndex < 0 ||
    targetIndex >= state.entries.length ||
    targetIndex === state.currentIndex
  ) {
    return state;
  }
  return {
    ...state,
    currentIndex: targetIndex,
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

/**
 * Reconciles an incoming external update (e.g. from Supabase realtime sync on
 * another PC) into the active entry without creating a local Undo step.
 */
export function applyExternalSnapshotToHistoryTimeline(
  state: HistoryTimelineState<EditorDoc>,
  externalSnapshot: EditorDoc,
): HistoryTimelineState<EditorDoc> {
  const currentEntry = getCurrentHistoryEntry(state);
  const cloned = cloneEditorDocSnapshot(externalSnapshot);
  if (areEditorDocsEqual(currentEntry.snapshot, cloned)) {
    return state;
  }
  const nextEntries = [...state.entries];
  nextEntries[state.currentIndex] = {
    ...currentEntry,
    snapshot: cloned,
  };
  return {
    ...state,
    entries: nextEntries,
    lastCoalesceKey: null,
    lastCommitAt: 0,
  };
}

export function buildScopeKey(projectId: string, floorId: string): string {
  return `${projectId}::${floorId}`;
}

/**
 * Centralized project+floor-scoped HistoryManager maintaining isolated undo/redo
 * timelines per `(projectId, floorId)` pair with memory-bounded history limits.
 */
export class HistoryManager {
  private timelines = new Map<string, HistoryTimelineState<EditorDoc>>();
  private readonly defaultLimit: number;

  constructor(defaultLimit = DEFAULT_HISTORY_LIMIT) {
    this.defaultLimit = Math.max(1, defaultLimit);
  }

  getTimeline(
    projectId: string,
    floorId: string,
    initialSnapshot?: EditorDoc,
    initialSelection?: HistorySelectionSnapshot,
  ): HistoryTimelineState<EditorDoc> {
    const key = buildScopeKey(projectId, floorId);
    const existing = this.timelines.get(key);
    if (existing) {
      return existing;
    }
    const created = createHistoryTimeline(
      key,
      initialSnapshot ?? { fixtures: [], areas: [] },
      {
        limit: this.defaultLimit,
        initialSelection,
      },
    );
    this.timelines.set(key, created);
    return created;
  }

  commit(
    projectId: string,
    floorId: string,
    nextSnapshot: EditorDoc,
    meta: CommitHistoryMeta,
  ): HistoryTimelineState<EditorDoc> {
    const current = this.getTimeline(projectId, floorId, nextSnapshot);
    const updated = commitToHistoryTimeline(current, nextSnapshot, meta);
    this.timelines.set(current.scopeKey, updated);
    return updated;
  }

  undo(projectId: string, floorId: string): HistoryTimelineState<EditorDoc> | null {
    const key = buildScopeKey(projectId, floorId);
    const current = this.timelines.get(key);
    if (!current) return null;
    const updated = undoHistoryTimeline(current);
    this.timelines.set(key, updated);
    return updated;
  }

  redo(projectId: string, floorId: string): HistoryTimelineState<EditorDoc> | null {
    const key = buildScopeKey(projectId, floorId);
    const current = this.timelines.get(key);
    if (!current) return null;
    const updated = redoHistoryTimeline(current);
    this.timelines.set(key, updated);
    return updated;
  }

  jumpTo(
    projectId: string,
    floorId: string,
    targetIndex: number,
  ): HistoryTimelineState<EditorDoc> | null {
    const key = buildScopeKey(projectId, floorId);
    const current = this.timelines.get(key);
    if (!current) return null;
    const updated = jumpToHistoryIndex(current, targetIndex);
    this.timelines.set(key, updated);
    return updated;
  }

  syncExternal(
    projectId: string,
    floorId: string,
    externalSnapshot: EditorDoc,
  ): HistoryTimelineState<EditorDoc> | null {
    const key = buildScopeKey(projectId, floorId);
    const current = this.timelines.get(key);
    if (!current) return null;
    const updated = applyExternalSnapshotToHistoryTimeline(current, externalSnapshot);
    this.timelines.set(key, updated);
    return updated;
  }

  /** Clears all floor timelines belonging to another project when switching projects. */
  pruneOtherProjects(activeProjectId: string): void {
    const prefix = `${activeProjectId}::`;
    for (const key of Array.from(this.timelines.keys())) {
      if (!key.startsWith(prefix)) {
        this.timelines.delete(key);
      }
    }
  }

  clearProject(projectId: string): void {
    const prefix = `${projectId}::`;
    for (const key of Array.from(this.timelines.keys())) {
      if (key.startsWith(prefix)) {
        this.timelines.delete(key);
      }
    }
  }

  clearFloor(projectId: string, floorId: string): void {
    this.timelines.delete(buildScopeKey(projectId, floorId));
  }

  clearAll(): void {
    this.timelines.clear();
  }
}

/** Shared application-level HistoryManager singleton scoped by `(projectId, floorId)`. */
export const editorHistoryManager = new HistoryManager(DEFAULT_HISTORY_LIMIT);

/**
 * Infers human-readable Photoshop-style action descriptions from area/shape mutations
 * when callers don't pass an explicit label.
 */
export function describeAreaMutation(
  actionKind: "create" | "update" | "delete" | "duplicate" | "move" | "resize" | "rotate",
  areaType?: AreaShape["type"],
  patch?: Partial<AreaShape>,
): { action: string; category: HistoryCategory } {
  const category: HistoryCategory =
    areaType === "arrow" || areaType === "line"
      ? "arrow"
      : areaType === "text"
        ? "text"
        : "shape";

  const typeLabel =
    areaType === "rectangle"
      ? "Rectangle"
      : areaType === "circle"
        ? "Circle"
        : areaType === "polygon"
          ? "Polygon"
          : areaType === "arrow"
            ? "Arrow"
            : areaType === "line"
              ? "Line"
              : areaType === "text"
                ? "Text"
                : "Shape";

  if (actionKind === "create") {
    return {
      action: areaType === "text" ? "Add Text" : `Create ${typeLabel}`,
      category,
    };
  }
  if (actionKind === "delete") {
    return { action: `Delete ${typeLabel}`, category };
  }
  if (actionKind === "duplicate") {
    return { action: `Duplicate ${typeLabel}`, category };
  }
  if (actionKind === "move") {
    return { action: `Move ${typeLabel}`, category };
  }
  if (actionKind === "resize") {
    return { action: `Resize ${typeLabel}`, category };
  }
  if (actionKind === "rotate") {
    return { action: `Rotate ${typeLabel}`, category };
  }

  if (patch) {
    if (patch.text !== undefined) return { action: "Edit Text", category: "text" };
    if (patch.fontSize !== undefined) return { action: "Change Font Size", category: "text" };
    if (patch.fillStyle !== undefined) return { action: "Change Fill Style", category };
    if (patch.color !== undefined) return { action: `Change ${typeLabel} Color`, category };
    if (patch.opacity !== undefined) return { action: `Change ${typeLabel} Opacity`, category };
    if (patch.strokeWidth !== undefined) {
      return { action: "Change Border Thickness", category };
    }
    if (patch.strokeOpacity !== undefined) {
      return { action: "Change Border Opacity", category };
    }
    if (
      patch.borderRadius !== undefined ||
      patch.cornerRadii !== undefined ||
      patch.polygonRadius !== undefined
    ) {
      return { action: "Change Corner Radius", category };
    }
    if (patch.points !== undefined && patch.x === undefined) {
      return { action: `Edit ${typeLabel}`, category };
    }
    if (patch.width !== undefined || patch.height !== undefined) {
      return { action: `Resize ${typeLabel}`, category };
    }
    if (patch.x !== undefined || patch.y !== undefined) {
      return { action: `Move ${typeLabel}`, category };
    }
    if (patch.rotation !== undefined) {
      return { action: `Rotate ${typeLabel}`, category };
    }
  }

  return { action: `Edit ${typeLabel}`, category };
}

/**
 * Infers descriptive labels for fixture property updates cleanly.
 */
export function describeFixturePatch(
  patch: Partial<Omit<FixtureInstance, "id">>,
  count = 1,
): { action: string; category: HistoryCategory } {
  const plural = count > 1 ? ` (${count} Fixtures)` : "";
  if (patch.wattage !== undefined || patch.wattageLabel !== undefined) {
    return { action: `Change Wattage${plural}`, category: "fixture" };
  }
  if (patch.cct !== undefined) {
    return { action: `Change CCT${plural}`, category: "fixture" };
  }
  if (patch.finish !== undefined) {
    return { action: `Change Finish${plural}`, category: "fixture" };
  }
  if (patch.color !== undefined) {
    return { action: `Change Fixture Color${plural}`, category: "fixture" };
  }
  if (patch.rotation !== undefined) {
    return { action: `Rotate Fixture${plural}`, category: "fixture" };
  }
  if (patch.scale !== undefined) {
    return { action: `Resize Fixture${plural}`, category: "fixture" };
  }
  if (patch.x !== undefined || patch.y !== undefined) {
    return { action: `Move Fixture${plural}`, category: "fixture" };
  }
  if (patch.isAutomated !== undefined) {
    return { action: `Toggle Automation${plural}`, category: "fixture" };
  }
  return { action: `Edit Fixture${plural}`, category: "fixture" };
}

export { areSelectionSnapshotsEqual };
