import type { EditorDoc, FixtureId, FixtureInstance } from "./types";

export const DRAG_THRESHOLD_PX = 2;

export type DragMode = "move" | "copy";

export type CopyableDragState =
  | {
      kind: "move";
      mode: DragMode;
      baseIds: readonly FixtureId[];
      copiedIds?: FixtureId[];
    }
  | {
      kind: "move-area";
      mode: DragMode;
      copyId?: string;
    };

/**
 * Transitions an active drag from `"move"` to `"copy"` when Ctrl is pressed
 * either at pointerdown or mid-drag. Once in `"copy"` mode, it stays latched
 * for the rest of the drag so releasing or re-pressing Ctrl never creates
 * duplicate copies or moves the original object.
 *
 * Returns true only when transitioning from `"move"` into `"copy"`.
 */
export function syncDragCopyMode(
  drag: CopyableDragState,
  ctrlKey: boolean,
  ids: {
    createFixtureId: () => FixtureId;
    createAreaId: () => string;
  },
): boolean {
  if (!ctrlKey || drag.mode === "copy") {
    return false;
  }
  drag.mode = "copy";
  if (drag.kind === "move") {
    if (!drag.copiedIds || drag.copiedIds.length !== drag.baseIds.length) {
      drag.copiedIds = drag.baseIds.map(() => ids.createFixtureId());
    }
  } else if (!drag.copyId) {
    drag.copyId = ids.createAreaId();
  }
  return true;
}

/**
 * Returns true once pointer movement exceeds the screen-pixel drag threshold.
 * Checked in screen pixels so behavior is consistent across all zoom levels.
 */
export function hasExceededDragThreshold(
  startX: number,
  startY: number,
  clientX: number,
  clientY: number,
): boolean {
  return (
    Math.abs(clientX - startX) > DRAG_THRESHOLD_PX ||
    Math.abs(clientY - startY) > DRAG_THRESHOLD_PX
  );
}

/**
 * Returns true when the pointer modifier triggers duplicate-on-drag (`Ctrl + Drag`).
 * `Alt + Drag` must never trigger duplication.
 */
export function isDuplicateDragModifier(event: {
  ctrlKey: boolean;
  altKey?: boolean;
}): boolean {
  return Boolean(event.ctrlKey);
}

/**
 * Resolves the drag mode (`"copy"` or `"move"`) at pointer down.
 */
export function resolveDragMode(event: {
  ctrlKey: boolean;
  altKey?: boolean;
}): DragMode {
  return isDuplicateDragModifier(event) ? "copy" : "move";
}

/**
 * Builds independent copies of `baseIds` fixtures shifted by `(dx, dy)` while
 * keeping all original fixtures in `baseDoc.fixtures` untouched and preserving
 * all fixture properties (model, wattage, color, symbol, rotation, scale, etc.).
 */
export function buildCopiedFixturesDoc(
  baseDoc: EditorDoc,
  baseIds: readonly FixtureId[],
  copiedIds: readonly FixtureId[],
  dx: number,
  dy: number,
  fallbackCreateId: () => FixtureId,
): EditorDoc {
  const idSet = new Set(baseIds);
  let maxCreationIndex = baseDoc.fixtures.reduce(
    (max, f) => Math.max(max, f.creationIndex ?? 0),
    0,
  );
  let copyIdx = 0;
  const copies: FixtureInstance[] = baseDoc.fixtures
    .filter((f) => idSet.has(f.id))
    .map((f) => {
      maxCreationIndex += 1;
      return {
        ...f,
        id: copiedIds[copyIdx++] ?? fallbackCreateId(),
        creationIndex: maxCreationIndex,
        x: Math.round(f.x + dx),
        y: Math.round(f.y + dy),
      };
    });

  return {
    ...baseDoc,
    fixtures: [...baseDoc.fixtures, ...copies],
  };
}

/**
 * Resolves fixture drag selection so `Ctrl + Drag` duplicates the current
 * selection (or clicked fixture) without deselecting it on pointerDown, while
 * `Ctrl + Click` without dragging still toggles selection on pointerUp.
 */
export function resolveFixtureDragSelection(params: {
  selection: FixtureId[];
  fixtureId: FixtureId;
  ctrlCopy: boolean;
  shiftKey: boolean;
  additive: boolean;
}): {
  baseIds: FixtureId[];
  toggleOnClickId?: FixtureId;
  immediateToggle: boolean;
  immediateSelect?: FixtureId[];
} {
  const { selection, fixtureId, ctrlCopy, shiftKey, additive } = params;
  if (ctrlCopy && !shiftKey) {
    return {
      baseIds: selection.includes(fixtureId) ? selection : [fixtureId],
      toggleOnClickId: fixtureId,
      immediateToggle: false,
    };
  }
  if (additive) {
    return {
      baseIds: selection.includes(fixtureId)
        ? selection.filter((id) => id !== fixtureId)
        : [...selection, fixtureId],
      immediateToggle: true,
    };
  }
  return {
    baseIds: selection.includes(fixtureId) ? selection : [fixtureId],
    immediateToggle: false,
    immediateSelect: selection.includes(fixtureId) ? undefined : [fixtureId],
  };
}
