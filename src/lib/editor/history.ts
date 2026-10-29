/**
 * A minimal undo/redo stack with optional coalescing.
 *
 * Coalescing lets rapid edits of the same target (typing in a field, dragging
 * a color picker) collapse into a single history entry instead of one per
 * keystroke.
 */

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
  /** Key of the most recent committed edit, for coalescing. */
  lastKey: string | null;
  lastAt: number;
}

export const HISTORY_LIMIT = 100;
export const COALESCE_WINDOW_MS = 900;

export function createHistory<T>(present: T): HistoryState<T> {
  return { past: [], present, future: [], lastKey: null, lastAt: 0 };
}

export interface CommitOptions {
  /** Edits sharing this key within the coalesce window merge into one entry. */
  coalesceKey?: string;
  now?: number;
}

/** Commits a new document state, pushing the previous one onto the stack. */
export function commitHistory<T>(
  state: HistoryState<T>,
  next: T,
  options?: CommitOptions,
): HistoryState<T> {
  if (Object.is(state.present, next)) {
    return state;
  }

  const now = options?.now ?? Date.now();
  const key = options?.coalesceKey ?? null;
  const coalesce =
    key !== null &&
    state.lastKey === key &&
    state.past.length > 0 &&
    now - state.lastAt <= COALESCE_WINDOW_MS;

  if (coalesce) {
    // Replace the present without growing the stack.
    return { ...state, present: next, lastAt: now };
  }

  const past = [...state.past, state.present];
  return {
    past: past.slice(Math.max(0, past.length - HISTORY_LIMIT)),
    present: next,
    future: [],
    lastKey: key,
    lastAt: now,
  };
}

/** Moves one step back in history. No-op when there is nothing to undo. */
export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) {
    return state;
  }
  const previous = state.past[state.past.length - 1];
  return {
    past: state.past.slice(0, -1),
    present: previous,
    future: [state.present, ...state.future],
    lastKey: null,
    lastAt: 0,
  };
}

/** Moves one step forward. No-op when there is nothing to redo. */
export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) {
    return state;
  }
  const [next, ...rest] = state.future;
  return {
    past: [...state.past, state.present],
    present: next,
    future: rest,
    lastKey: null,
    lastAt: 0,
  };
}

export function canUndo<T>(state: HistoryState<T>): boolean {
  return state.past.length > 0;
}

export function canRedo<T>(state: HistoryState<T>): boolean {
  return state.future.length > 0;
}
