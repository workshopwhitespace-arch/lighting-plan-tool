import { describe, expect, it } from "vitest";
import {
  canRedo,
  canUndo,
  commitHistory,
  createHistory,
  redoHistory,
  undoHistory,
  COALESCE_WINDOW_MS,
  HISTORY_LIMIT,
} from "@/lib/editor/history";
import {
  alignFixtures,
  createFixtureFromCatalog,
  distributeFixtures,
} from "@/lib/editor/fixture-ops";
import type { EditorDoc } from "@/lib/editor/types";
import { FIXTURE_CATALOG } from "@/lib/fixtures/catalog";

const entry = FIXTURE_CATALOG[0];

function docWith(n: number): EditorDoc {
  return {
    fixtures: Array.from({ length: n }, (_, index) =>
      createFixtureFromCatalog(entry, { x: index, y: index }, `fx_${index}`),
    ),
  };
}

describe("undo / redo", () => {
  it("starts empty (nothing to undo or redo)", () => {
    const history = createHistory(docWith(0));
    expect(canUndo(history)).toBe(false);
    expect(canRedo(history)).toBe(false);
    expect(undoHistory(history)).toBe(history);
    expect(redoHistory(history)).toBe(history);
  });

  it("undoes and redoes a placement", () => {
    let history = createHistory(docWith(0));
    history = commitHistory(history, docWith(1));
    expect(history.present.fixtures).toHaveLength(1);
    expect(canUndo(history)).toBe(true);

    history = undoHistory(history);
    expect(history.present.fixtures).toHaveLength(0);
    expect(canRedo(history)).toBe(true);

    history = redoHistory(history);
    expect(history.present.fixtures).toHaveLength(1);
    expect(canRedo(history)).toBe(false);
  });

  it("supports a full place → move → delete → undo → redo sequence", () => {
    let history = createHistory(docWith(0));

    // Place
    const placed = docWith(1);
    history = commitHistory(history, placed);
    // Move (same count, different coordinates)
    const moved: EditorDoc = {
      fixtures: [{ ...placed.fixtures[0], x: 99, y: 99 }],
    };
    history = commitHistory(history, moved);
    // Delete
    history = commitHistory(history, { fixtures: [] });
    expect(history.present.fixtures).toHaveLength(0);

    // Undo delete → back to the moved fixture
    history = undoHistory(history);
    expect(history.present.fixtures[0].x).toBe(99);
    // Undo move → back to the placed position
    history = undoHistory(history);
    expect(history.present.fixtures[0].x).toBe(0);
    // Undo placement → empty
    history = undoHistory(history);
    expect(history.present.fixtures).toHaveLength(0);
    expect(canUndo(history)).toBe(false);

    // Redo everything
    history = redoHistory(history);
    history = redoHistory(history);
    history = redoHistory(history);
    expect(history.present.fixtures).toHaveLength(0); // delete again
    history = undoHistory(history);
    expect(history.present.fixtures[0].x).toBe(99);
  });

  it("clears the redo stack when a new edit is committed", () => {
    let history = createHistory(docWith(0));
    history = commitHistory(history, docWith(1));
    history = undoHistory(history);
    expect(canRedo(history)).toBe(true);

    history = commitHistory(history, docWith(3));
    expect(canRedo(history)).toBe(false);
    expect(history.present.fixtures).toHaveLength(3);
  });

  it("ignores commits of the same document reference", () => {
    const doc = docWith(2);
    const history = createHistory(doc);
    expect(commitHistory(history, doc)).toBe(history);
    expect(canUndo(history)).toBe(false);
  });

  it("coalesces rapid edits that share a key into one entry", () => {
    const start = 1_000_000;
    let history = createHistory<EditorDoc>({ fixtures: [] });

    history = commitHistory(history, docWith(1), {
      coalesceKey: "props:fx_0:wattage",
      now: start,
    });
    history = commitHistory(history, docWith(2), {
      coalesceKey: "props:fx_0:wattage",
      now: start + 100,
    });
    history = commitHistory(history, docWith(3), {
      coalesceKey: "props:fx_0:wattage",
      now: start + 200,
    });

    // All three merged into a single undo step.
    expect(history.past).toHaveLength(1);
    expect(history.present.fixtures).toHaveLength(3);

    history = undoHistory(history);
    expect(history.present.fixtures).toHaveLength(0);
  });

  it("does not coalesce across the time window or across keys", () => {
    const start = 1_000_000;
    let history = createHistory<EditorDoc>({ fixtures: [] });

    history = commitHistory(history, docWith(1), { coalesceKey: "a", now: start });
    history = commitHistory(history, docWith(2), {
      coalesceKey: "a",
      now: start + COALESCE_WINDOW_MS + 1,
    });
    expect(history.past).toHaveLength(2);

    history = commitHistory(history, docWith(3), {
      coalesceKey: "b",
      now: start + COALESCE_WINDOW_MS + 2,
    });
    expect(history.past).toHaveLength(3);
  });

  it("never coalesces without a key", () => {
    let history = createHistory<EditorDoc>({ fixtures: [] });
    history = commitHistory(history, docWith(1), { now: 5 });
    history = commitHistory(history, docWith(2), { now: 6 });
    expect(history.past).toHaveLength(2);
  });

  it("caps the stack at HISTORY_LIMIT entries", () => {
    let history = createHistory<EditorDoc>({ fixtures: [] });
    for (let index = 0; index < HISTORY_LIMIT + 25; index += 1) {
      history = commitHistory(history, docWith(index + 1), { now: index + 1 });
    }
    expect(history.past).toHaveLength(HISTORY_LIMIT);
    // Oldest states were dropped; undo still works.
    expect(canUndo(history)).toBe(true);
  });

  it("supports undo and redo for alignment operations (Phase 8C)", () => {
    const initialDoc: EditorDoc = {
      fixtures: [
        createFixtureFromCatalog(entry, { x: 100, y: 10 }, "fx_1"),
        createFixtureFromCatalog(entry, { x: 250, y: 20 }, "fx_2"),
        createFixtureFromCatalog(entry, { x: 400, y: 30 }, "fx_3"),
      ],
    };
    let history = createHistory(initialDoc);

    const aligned = alignFixtures(initialDoc, ["fx_1", "fx_2", "fx_3"], "left");
    expect(aligned).not.toBe(initialDoc);
    history = commitHistory(history, aligned);

    expect(history.present.fixtures.every((f) => f.x === 100)).toBe(true);
    expect(canUndo(history)).toBe(true);

    // Undo alignment: restored to original X positions
    history = undoHistory(history);
    expect(history.present.fixtures[0].x).toBe(100);
    expect(history.present.fixtures[1].x).toBe(250);
    expect(history.present.fixtures[2].x).toBe(400);

    // Redo alignment: back to aligned state
    history = redoHistory(history);
    expect(history.present.fixtures.every((f) => f.x === 100)).toBe(true);
  });

  it("supports undo and redo for distribution operations (Phase 8C)", () => {
    const initialDoc: EditorDoc = {
      fixtures: [
        createFixtureFromCatalog(entry, { x: 100, y: 0 }, "fx_1"),
        createFixtureFromCatalog(entry, { x: 120, y: 0 }, "fx_2"), // uneven
        createFixtureFromCatalog(entry, { x: 300, y: 0 }, "fx_3"),
      ],
    };
    let history = createHistory(initialDoc);

    // Span = 200, intermediate expected at 200
    const distributed = distributeFixtures(initialDoc, ["fx_1", "fx_2", "fx_3"], "horizontal");
    expect(distributed).not.toBe(initialDoc);
    history = commitHistory(history, distributed);

    expect(history.present.fixtures[1].x).toBe(200);

    // Undo distribution: restored to uneven position 120
    history = undoHistory(history);
    expect(history.present.fixtures[1].x).toBe(120);

    // Redo distribution: back to 200
    history = redoHistory(history);
    expect(history.present.fixtures[1].x).toBe(200);
  });
});
