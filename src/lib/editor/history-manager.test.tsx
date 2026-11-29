import { describe, it, expect, beforeEach, vi } from "vitest";
import * as React from "react";
import { renderToString } from "react-dom/server";
import {
  HistoryManager,
  DEFAULT_HISTORY_LIMIT,
  canRedoTimeline,
  canUndoTimeline,
  describeAreaMutation,
  describeFixturePatch,
  getCurrentHistoryEntry,
} from "@/lib/editor/history-manager";
import {
  addFixture,
  alignFixtures,
  deleteFixtures,
  moveFixtures,
  rotateFixtures,
  scaleFixtures,
  updateFixture,
} from "@/lib/editor/fixture-ops";
import {
  addArea,
  createAreaId,
  deleteArea,
  updateArea,
} from "@/lib/editor/area-ops";
import { HistoryPanel } from "@/components/editor/history-panel";
import type { UseEditorResult } from "@/hooks/use-editor";
import type { AreaShape, EditorDoc, FixtureInstance } from "@/lib/editor/types";

function makeFixture(id: string, x: number, y: number): FixtureInstance {
  return {
    id,
    typeId: "lib-spark",
    model: "SPARK",
    wattage: 12,
    finish: "White",
    cct: "3000K",
    color: "#E06D85",
    symbol: "spot",
    rotation: 0,
    scale: 1,
    x,
    y,
  };
}

describe("Photoshop-Style Centralized HistoryManager & Operations", () => {
  let hm: HistoryManager;

  beforeEach(() => {
    hm = new HistoryManager(DEFAULT_HISTORY_LIMIT);
  });

  it("1. Supports Fixture lifecycle: Add -> Move -> Rotate -> Resize -> Wattage/CCT/Color -> Delete -> Undo -> Redo", () => {
    const initial: EditorDoc = { fixtures: [], areas: [] };
    hm.getTimeline("proj-1", "fl-1", initial);

    const f1 = makeFixture("fx-1", 100, 100);
    let doc = addFixture(initial, f1).doc;
    hm.commit("proj-1", "fl-1", doc, {
      action: "Add SPARK",
      category: "fixture",
      selection: { fixtureIds: ["fx-1"], areaId: null },
    });

    doc = moveFixtures(doc, ["fx-1"], 50, 40);
    hm.commit("proj-1", "fl-1", doc, { action: "Move Fixture", category: "fixture" });

    doc = rotateFixtures(doc, ["fx-1"], 45);
    hm.commit("proj-1", "fl-1", doc, { action: "Rotate Fixture", category: "fixture" });

    doc = scaleFixtures(doc, ["fx-1"], 0.25);
    hm.commit("proj-1", "fl-1", doc, { action: "Resize Fixture", category: "fixture" });

    doc = updateFixture(doc, "fx-1", { wattage: 18, cct: "4000K", color: "#528EC7" });
    hm.commit("proj-1", "fl-1", doc, {
      ...describeFixturePatch({ wattage: 18 }),
      selection: { fixtureIds: ["fx-1"], areaId: null },
    });

    doc = deleteFixtures(doc, ["fx-1"]);
    hm.commit("proj-1", "fl-1", doc, {
      action: "Delete Fixture",
      category: "fixture",
      selection: { fixtureIds: [], areaId: null },
    });

    let timeline = hm.getTimeline("proj-1", "fl-1");
    expect(timeline.entries).toHaveLength(7); // init + 6 edits
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures).toHaveLength(0);

    // Undo Delete -> restores fixture with updated wattage/color
    timeline = hm.undo("proj-1", "fl-1")!;
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures).toHaveLength(1);
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures[0].wattage).toBe(18);
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures[0].color).toBe("#528EC7");

    // Undo property change -> rotation -> scale -> move -> add
    hm.undo("proj-1", "fl-1");
    hm.undo("proj-1", "fl-1");
    hm.undo("proj-1", "fl-1");
    hm.undo("proj-1", "fl-1");
    timeline = hm.undo("proj-1", "fl-1")!;
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures).toHaveLength(0);
    expect(canUndoTimeline(timeline)).toBe(false);
    expect(canRedoTimeline(timeline)).toBe(true);

    // Redo step-by-step back to moved position
    hm.redo("proj-1", "fl-1");
    timeline = hm.redo("proj-1", "fl-1")!;
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures[0].x).toBe(150);
    expect(getCurrentHistoryEntry(timeline).snapshot.fixtures[0].y).toBe(140);
  });

  it("2. Clears Redo stack cleanly whenever a new edit happens after Undo (Photoshop behavior)", () => {
    const initial: EditorDoc = { fixtures: [], areas: [] };
    hm.getTimeline("proj-1", "fl-1", initial);

    const d1 = addFixture(initial, makeFixture("fx-1", 10, 10)).doc;
    hm.commit("proj-1", "fl-1", d1, { action: "Add Fx 1", category: "fixture" });

    const d2 = addFixture(d1, makeFixture("fx-2", 50, 50)).doc;
    hm.commit("proj-1", "fl-1", d2, { action: "Add Fx 2", category: "fixture" });

    const d3 = addFixture(d2, makeFixture("fx-3", 90, 90)).doc;
    hm.commit("proj-1", "fl-1", d3, { action: "Add Fx 3", category: "fixture" });

    // Undo twice -> back to Add Fx 1
    hm.undo("proj-1", "fl-1");
    let tl = hm.undo("proj-1", "fl-1")!;
    expect(tl.currentIndex).toBe(1);
    expect(canRedoTimeline(tl)).toBe(true);

    // Perform new edit -> future redo branch (Add Fx 2, Add Fx 3) must clear!
    const dNew = moveFixtures(d1, ["fx-1"], 30, 30);
    tl = hm.commit("proj-1", "fl-1", dNew, { action: "Move Fixture", category: "fixture" });

    expect(canRedoTimeline(tl)).toBe(false);
    expect(tl.entries).toHaveLength(3); // Open Floor Plan, Add Fx 1, Move Fixture
    expect(tl.entries.map((e) => e.action)).toEqual([
      "Open Floor Plan",
      "Add Fx 1",
      "Move Fixture",
    ]);
  });

  it("3. Shapes, Fill/Outline/Both, Circle resize, Arrow & Text create/edit/delete Undo/Redo", () => {
    const initial: EditorDoc = { fixtures: [], areas: [] };
    hm.getTimeline("proj-1", "fl-1", initial);

    const rect: AreaShape = {
      id: createAreaId(),
      type: "rectangle",
      x: 50,
      y: 50,
      width: 120,
      height: 80,
      color: "#E06D85",
      opacity: 0.25,
      fillStyle: "outline",
      strokeWidth: 2,
    };
    let doc = addArea(initial, rect);
    hm.commit("proj-1", "fl-1", doc, describeAreaMutation("create", "rectangle"));

    doc = updateArea(doc, rect.id, { fillStyle: "both", strokeWidth: 4 });
    hm.commit("proj-1", "fl-1", doc, describeAreaMutation("update", "rectangle", { fillStyle: "both" }));

    const circle: AreaShape = {
      id: createAreaId(),
      type: "circle",
      x: 200,
      y: 200,
      width: 60,
      height: 60,
      color: "#528EC7",
      opacity: 0.4,
    };
    doc = addArea(doc, circle);
    hm.commit("proj-1", "fl-1", doc, describeAreaMutation("create", "circle"));

    doc = updateArea(doc, circle.id, { width: 120, height: 120 });
    hm.commit("proj-1", "fl-1", doc, describeAreaMutation("resize", "circle"));

    const arrow: AreaShape = {
      id: createAreaId(),
      type: "arrow",
      x: 10,
      y: 10,
      width: 100,
      height: 0,
      points: [
        { x: 10, y: 10 },
        { x: 110, y: 10 },
      ],
      color: "#000000",
      opacity: 0.6,
      strokeWidth: 3,
    };
    doc = addArea(doc, arrow);
    hm.commit("proj-1", "fl-1", doc, describeAreaMutation("create", "arrow"));

    const textArea: AreaShape = {
      id: createAreaId(),
      type: "text",
      x: 300,
      y: 300,
      width: 80,
      height: 24,
      text: "Living Room",
      fontSize: 16,
      color: "#000000",
      opacity: 1,
    };
    doc = addArea(doc, textArea);
    hm.commit("proj-1", "fl-1", doc, describeAreaMutation("create", "text"));

    doc = updateArea(doc, textArea.id, { text: "Master Lounge", fontSize: 24 });
    hm.commit("proj-1", "fl-1", doc, describeAreaMutation("update", "text", { text: "Master Lounge" }));

    // Undo text edit -> still "Living Room"
    let tl = hm.undo("proj-1", "fl-1")!;
    expect(getCurrentHistoryEntry(tl).snapshot.areas?.find((a) => a.id === textArea.id)?.text).toBe(
      "Living Room",
    );

    // Undo text add -> arrow add -> circle resize -> circle create -> fillStyle change
    hm.undo("proj-1", "fl-1"); // Living Room removed
    hm.undo("proj-1", "fl-1"); // arrow removed
    tl = hm.undo("proj-1", "fl-1")!; // circle resize reverted to 60x60
    expect(getCurrentHistoryEntry(tl).snapshot.areas?.find((a) => a.id === circle.id)?.width).toBe(60);

    hm.undo("proj-1", "fl-1"); // circle removed
    tl = hm.undo("proj-1", "fl-1")!; // rect fillStyle back to "outline"
    expect(getCurrentHistoryEntry(tl).snapshot.areas?.find((a) => a.id === rect.id)?.fillStyle).toBe(
      "outline",
    );

    // Redo restores "both"
    tl = hm.redo("proj-1", "fl-1")!;
    expect(getCurrentHistoryEntry(tl).snapshot.areas?.find((a) => a.id === rect.id)?.fillStyle).toBe(
      "both",
    );

    // Delete & Undo
    doc = deleteArea(getCurrentHistoryEntry(tl).snapshot, rect.id);
    tl = hm.commit("proj-1", "fl-1", doc, describeAreaMutation("delete", "rectangle"));
    expect(getCurrentHistoryEntry(tl).snapshot.areas).toHaveLength(0);
    tl = hm.undo("proj-1", "fl-1")!;
    expect(getCurrentHistoryEntry(tl).snapshot.areas).toHaveLength(1);
  });

  it("4. Suppresses no-op / cancelled drags and creates single history entry for multi-move and alignment", () => {
    const f1 = makeFixture("fx-1", 100, 100);
    const f2 = makeFixture("fx-2", 240, 180);
    const initial: EditorDoc = { fixtures: [f1, f2], areas: [] };
    hm.getTimeline("proj-1", "fl-1", initial);

    // Cancelled / identical snapshot produces zero new entries
    let tl = hm.commit("proj-1", "fl-1", initial, { action: "Move Fixture", category: "fixture" });
    expect(tl.entries).toHaveLength(1);

    // Multi-move creates 1 entry
    const moved = moveFixtures(initial, ["fx-1", "fx-2"], 40, -20);
    tl = hm.commit("proj-1", "fl-1", moved, { action: "Move 2 Fixtures", category: "fixture" });
    expect(tl.entries).toHaveLength(2);

    // Alignment creates 1 entry
    const aligned = alignFixtures(moved, ["fx-1", "fx-2"], "top");
    tl = hm.commit("proj-1", "fl-1", aligned, { action: "Align Fixtures (top)", category: "fixture" });
    expect(tl.entries).toHaveLength(3);

    tl = hm.undo("proj-1", "fl-1")!;
    expect(getCurrentHistoryEntry(tl).snapshot.fixtures[1].y).toBe(160);
  });

  it("5. Strictly isolates history across floors and prunes old projects on switch", () => {
    const docA: EditorDoc = { fixtures: [], areas: [] };
    const docB: EditorDoc = { fixtures: [], areas: [] };

    hm.getTimeline("proj-1", "floor-a", docA);
    hm.getTimeline("proj-1", "floor-b", docB);

    hm.commit("proj-1", "floor-a", addFixture(docA, makeFixture("fx-a", 10, 10)).doc, {
      action: "Add Floor A",
      category: "fixture",
    });

    // Floor B must stay empty and non-undoable
    const tlB = hm.getTimeline("proj-1", "floor-b");
    expect(canUndoTimeline(tlB)).toBe(false);
    expect(getCurrentHistoryEntry(tlB).snapshot.fixtures).toHaveLength(0);

    // Undoing Floor A leaves Floor B untouched
    hm.commit("proj-1", "floor-b", addFixture(docB, makeFixture("fx-b", 20, 20)).doc, {
      action: "Add Floor B",
      category: "fixture",
    });
    const tlAAfterUndo = hm.undo("proj-1", "floor-a")!;
    expect(getCurrentHistoryEntry(tlAAfterUndo).snapshot.fixtures).toHaveLength(0);
    expect(getCurrentHistoryEntry(hm.getTimeline("proj-1", "floor-b")).snapshot.fixtures).toHaveLength(1);

    // Switching projects prunes proj-1 history cleanly
    hm.pruneOtherProjects("proj-2");
    const freshA = hm.getTimeline("proj-1", "floor-a", { fixtures: [], areas: [] });
    expect(freshA.entries).toHaveLength(1);
  });

  it("6. Prevents external Supabase realtime sync from creating misleading Undo entries and enforces limit", () => {
    const smallHm = new HistoryManager(5);
    let doc: EditorDoc = { fixtures: [], areas: [] };
    smallHm.getTimeline("proj-1", "fl-1", doc);

    // Commit 8 steps (> limit 5) -> retains last 5 actions + baseline (6 entries)
    for (let i = 1; i <= 8; i++) {
      doc = addFixture(doc, makeFixture(`fx-${i}`, i * 10, i * 10)).doc;
      smallHm.commit("proj-1", "fl-1", doc, { action: `Add #${i}`, category: "fixture" });
    }
    const tl = smallHm.getTimeline("proj-1", "fl-1");
    expect(tl.entries.length).toBeLessThanOrEqual(6);

    // External realtime update replaces baseline snapshot cleanly without pushing Undo entry
    const countBefore = tl.entries.length;
    const syncedDoc: EditorDoc = {
      ...getCurrentHistoryEntry(tl).snapshot,
      areas: [
        {
          id: "ext-area",
          type: "rectangle",
          x: 1,
          y: 2,
          width: 30,
          height: 30,
          color: "#000",
          opacity: 0.2,
        },
      ],
    };
    const afterSync = smallHm.syncExternal("proj-1", "fl-1", syncedDoc)!;
    expect(afterSync.entries.length).toBe(countBefore);
    expect(getCurrentHistoryEntry(afterSync).snapshot.areas).toHaveLength(1);
  });

  it("7. Renders Photoshop-style HistoryPanel and supports jumping directly to any entry", () => {
    const initial: EditorDoc = { fixtures: [], areas: [] };
    hm.getTimeline("proj-1", "fl-1", initial);
    const d1 = addFixture(initial, makeFixture("fx-1", 10, 10)).doc;
    hm.commit("proj-1", "fl-1", d1, { action: "Add SPARK", category: "fixture" });
    const d2 = moveFixtures(d1, ["fx-1"], 20, 30);
    const tl = hm.commit("proj-1", "fl-1", d2, { action: "Move Fixture", category: "fixture" });

    // Jump directly back to index 1 ("Add SPARK")
    const jumped = hm.jumpTo("proj-1", "fl-1", 1)!;
    expect(jumped.currentIndex).toBe(1);
    expect(getCurrentHistoryEntry(jumped).snapshot.fixtures[0].x).toBe(10);
    expect(canRedoTimeline(jumped)).toBe(true);

    const mockEditor = {
      historyEntries: jumped.entries,
      historyIndex: jumped.currentIndex,
      undoAvailable: canUndoTimeline(jumped),
      redoAvailable: canRedoTimeline(jumped),
      undo: vi.fn(),
      redo: vi.fn(),
      jumpToHistory: vi.fn(),
    } as unknown as UseEditorResult;

    const html = renderToString(<HistoryPanel editor={mockEditor} />);
    expect(html).toContain('data-testid="history-panel"');
    expect(html).toContain("Open Floor Plan");
    expect(html).toContain("Add SPARK");
    expect(html).toContain("Move Fixture");
    expect(html).toContain("Current");
    expect(html).toContain(`data-testid="history-entry-1" data-active="true"`);
    expect(html).toContain(`data-testid="history-entry-2" data-active="false" data-future="true"`);
    void tl;
  });
});
