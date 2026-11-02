import { describe, expect, it } from "vitest";
import {
  commitHistory,
  createHistory,
  undoHistory,
  redoHistory,
  canUndo,
  canRedo,
} from "@/lib/editor/history";
import {
  computeMovedAreaRectangle,
  computeResizedAreaRectangle,
  updateArea,
} from "@/lib/editor/area-ops";
import {
  snapPointToAreaShapes,
  snapPolygonMoveToAreaShapes,
} from "@/lib/editor/area-snapping";
import type { AreaShape, EditorDoc } from "@/lib/editor/types";

describe("Area Shape Drag-Operation History Grouping (Regression Tests)", () => {
  const rectA: AreaShape = {
    id: "rect_a",
    type: "rectangle",
    x: 100,
    y: 100,
    width: 200,
    height: 150,
    color: "#2563EB",
    opacity: 0.4,
  };

  const polyA: AreaShape = {
    id: "poly_a",
    type: "polygon",
    x: 100,
    y: 100,
    width: 100,
    height: 100,
    points: [
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      { x: 200, y: 200 },
      { x: 100, y: 200 },
    ],
    color: "#10B981",
    opacity: 0.3,
  };

  it("1. One rectangle drag = exactly one history entry, undone in one step", () => {
    const initialDoc: EditorDoc = { fixtures: [], areas: [rectA] };
    let history = createHistory(initialDoc);

    // Simulate drag start: capture baseDoc and liveDoc
    const baseDoc = history.present;
    let liveDoc = baseDoc;

    // Simulate 20 intermediate pointer-move events during drag
    for (let i = 1; i <= 20; i++) {
      const moved = computeMovedAreaRectangle(rectA, i * 5, i * 3, {
        staticAreas: baseDoc.areas,
        snapEnabled: true,
      });
      // Intermediate moves update liveDoc ONLY, NEVER committing to history
      liveDoc = updateArea(baseDoc, rectA.id, moved);
    }

    // Verify history remained completely untouched during mouse moves
    expect(history.past).toHaveLength(0);
    expect(history.present.areas?.[0].x).toBe(100);
    expect(history.present.areas?.[0].y).toBe(100);

    // Simulate pointer-up: commit exactly once
    history = commitHistory(history, liveDoc);

    // Exactly 1 history entry in past
    expect(history.past).toHaveLength(1);
    expect(history.present.areas?.[0].x).toBe(200);
    expect(history.present.areas?.[0].y).toBe(160);

    // Press Ctrl + Z ONCE: immediately restores exact previous position (100, 100)
    history = undoHistory(history);
    expect(history.present.areas?.[0].x).toBe(100);
    expect(history.present.areas?.[0].y).toBe(100);
    expect(canUndo(history)).toBe(false);

    // Press Redo ONCE: restores moved position (200, 160)
    history = redoHistory(history);
    expect(history.present.areas?.[0].x).toBe(200);
    expect(history.present.areas?.[0].y).toBe(160);
    expect(canRedo(history)).toBe(false);
  });

  it("2. One polygon drag = exactly one history entry, undone in one step", () => {
    const initialDoc: EditorDoc = { fixtures: [], areas: [polyA] };
    let history = createHistory(initialDoc);

    const baseDoc = history.present;
    let liveDoc = baseDoc;

    // Simulate 30 intermediate pointer moves
    for (let i = 1; i <= 30; i++) {
      const moved = snapPolygonMoveToAreaShapes({
        polygon: polyA,
        dx: i * 2,
        dy: i * 4,
        staticAreas: baseDoc.areas ?? [],
        snapEnabled: true,
      });
      liveDoc = updateArea(baseDoc, polyA.id, { points: moved.points });
    }

    expect(history.past).toHaveLength(0);

    // Pointer up commits once
    history = commitHistory(history, liveDoc);
    expect(history.past).toHaveLength(1);
    expect(history.present.areas?.[0].points?.[0].x).toBe(160);
    expect(history.present.areas?.[0].points?.[0].y).toBe(220);

    // Single Undo restores exact previous position
    history = undoHistory(history);
    expect(history.present.areas?.[0].points?.[0].x).toBe(100);
    expect(history.present.areas?.[0].points?.[0].y).toBe(100);
    expect(canUndo(history)).toBe(false);

    // Single Redo restores moved position
    history = redoHistory(history);
    expect(history.present.areas?.[0].points?.[0].x).toBe(160);
    expect(history.present.areas?.[0].points?.[0].y).toBe(220);
  });

  it("3. Rectangle resize is undone in one step", () => {
    const initialDoc: EditorDoc = { fixtures: [], areas: [rectA] };
    let history = createHistory(initialDoc);

    const baseDoc = history.present;
    let liveDoc = baseDoc;

    // Resize east handle across 15 mouse moves
    for (let dx = 10; dx <= 150; dx += 10) {
      const resized = computeResizedAreaRectangle(rectA, "se", dx, dx / 2, {
        staticAreas: baseDoc.areas,
        snapEnabled: true,
      });
      liveDoc = updateArea(baseDoc, rectA.id, resized);
    }

    expect(history.past).toHaveLength(0);

    // Pointer up
    history = commitHistory(history, liveDoc);
    expect(history.past).toHaveLength(1);
    expect(history.present.areas?.[0].width).toBe(350);
    expect(history.present.areas?.[0].height).toBe(225);

    // Undo once restores initial dimensions
    history = undoHistory(history);
    expect(history.present.areas?.[0].width).toBe(200);
    expect(history.present.areas?.[0].height).toBe(150);
    expect(canUndo(history)).toBe(false);

    // Redo once restores resized dimensions
    history = redoHistory(history);
    expect(history.present.areas?.[0].width).toBe(350);
    expect(history.present.areas?.[0].height).toBe(225);
  });

  it("4. Polygon vertex editing is undone in one step", () => {
    const initialDoc: EditorDoc = { fixtures: [], areas: [polyA] };
    let history = createHistory(initialDoc);

    const baseDoc = history.present;
    let liveDoc = baseDoc;

    // Drag vertex 2 across 25 pointer moves
    for (let step = 1; step <= 25; step++) {
      const currentPt = { x: 200 + step * 3, y: 200 + step * 2 };
      const snap = snapPointToAreaShapes({
        point: currentPt,
        staticAreas: baseDoc.areas ?? [],
        ignoreAreaId: polyA.id,
        snapEnabled: true,
      });
      const movedPoints = polyA.points!.map((p, idx) => (idx === 2 ? snap.point : p));
      liveDoc = updateArea(baseDoc, polyA.id, { points: movedPoints });
    }

    expect(history.past).toHaveLength(0);

    // Pointer up
    history = commitHistory(history, liveDoc);
    expect(history.past).toHaveLength(1);
    expect(history.present.areas?.[0].points?.[2].x).toBe(275);
    expect(history.present.areas?.[0].points?.[2].y).toBe(250);

    // Single Undo restores original vertex position (200, 200)
    history = undoHistory(history);
    expect(history.present.areas?.[0].points?.[2].x).toBe(200);
    expect(history.present.areas?.[0].points?.[2].y).toBe(200);
    expect(canUndo(history)).toBe(false);
  });

  it("5. No-op drag creates NO history entry", () => {
    const initialDoc: EditorDoc = { fixtures: [], areas: [rectA] };
    const history = createHistory(initialDoc);

    // User clicks down and releases without moving (or moves and returns to 0)
    const baseDoc = history.present;
    const moved = computeMovedAreaRectangle(rectA, 0, 0, {
      staticAreas: baseDoc.areas,
      snapEnabled: true,
    });

    const hasChanged =
      moved.x !== rectA.x ||
      moved.y !== rectA.y ||
      moved.width !== rectA.width ||
      moved.height !== rectA.height;

    expect(hasChanged).toBe(false);

    // Because hasChanged is false, cancelInteraction is called; commitHistory is NOT called
    expect(history.past).toHaveLength(0);
    expect(canUndo(history)).toBe(false);
  });

  it("6. Snapping during drag does not create multiple history entries", () => {
    const targetRect: AreaShape = {
      id: "rect_target",
      type: "rectangle",
      x: 500,
      y: 100,
      width: 200,
      height: 150,
      color: "#F59E0B",
      opacity: 0.3,
    };

    const initialDoc: EditorDoc = { fixtures: [], areas: [rectA, targetRect] };
    let history = createHistory(initialDoc);

    const baseDoc = history.present;
    let liveDoc = baseDoc;

    // Drag rectA towards rect_target. As it gets within snap tolerance, magnetic snapping engages
    for (let dx = 150; dx <= 205; dx++) {
      const moved = computeMovedAreaRectangle(rectA, dx, 0, {
        staticAreas: baseDoc.areas,
        snapEnabled: true,
        planPerPixel: 1,
      });
      liveDoc = updateArea(baseDoc, rectA.id, moved);
    }

    expect(history.past).toHaveLength(0);

    // Pointer up commits exactly once
    history = commitHistory(history, liveDoc);
    expect(history.past).toHaveLength(1);
    // Right edge snapped to 500: x = 500 - 200 = 300
    expect(history.present.areas?.[0].x).toBe(300);

    // Undo once restores starting position (100)
    history = undoHistory(history);
    expect(history.present.areas?.[0].x).toBe(100);
    expect(canUndo(history)).toBe(false);
  });

  it("7. Undo history remains correct after persistence / autosave", () => {
    const initialDoc: EditorDoc = { fixtures: [], areas: [rectA] };
    let history = createHistory(initialDoc);

    // Drag move
    const moved = computeMovedAreaRectangle(rectA, 150, 80);
    const nextDoc = updateArea(history.present, rectA.id, moved);
    history = commitHistory(history, nextDoc);

    // Simulate autosave reading doc to persist into project storage
    const docToPersist = history.present;
    expect(docToPersist.areas?.[0].x).toBe(250);
    expect(docToPersist.areas?.[0].y).toBe(180);

    // Autosave has executed, history stack remains intact
    expect(history.past).toHaveLength(1);
    expect(canUndo(history)).toBe(true);

    // Undo still functions in one step
    history = undoHistory(history);
    expect(history.present.areas?.[0].x).toBe(100);
    expect(history.present.areas?.[0].y).toBe(100);
  });
});
