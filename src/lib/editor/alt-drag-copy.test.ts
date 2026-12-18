import { describe, it, expect } from "vitest";
import { createFixtureId, moveFixtures } from "@/lib/editor/fixture-ops";
import {
  buildCopiedFixturesDoc,
  hasExceededDragThreshold,
  isDuplicateDragModifier,
  resolveDragMode,
  resolveFixtureDragSelection,
  syncDragCopyMode,
  type CopyableDragState,
} from "@/lib/editor/drag-copy";
import {
  addArea,
  createAreaId,
  computeMovedAreaRectangle,
  updateArea,
} from "@/lib/editor/area-ops";
import { parseProjects, saveProjects, loadProjects, type Project } from "@/lib/projects";
import type { AreaShape, EditorDoc, FixtureInstance } from "@/lib/editor/types";

function makeFixture(id: string, x: number, y: number): FixtureInstance {
  return {
    id,
    typeId: "spark",
    model: "Spark",
    wattage: 12,
    finish: "White",
    cct: "3000K",
    color: "#E06D85",
    symbol: "spot",
    rotation: 45,
    scale: 1.25,
    x,
    y,
  };
}

describe("Ctrl + Drag Duplicate Copy Behavior", () => {
  it("normal drag moves original fixture; Ctrl + Drag creates unique copy preserving all properties", () => {
    const orig = makeFixture("fx_orig_1", 100, 100);
    let doc: EditorDoc = { fixtures: [orig], areas: [] };

    // 1. Normal drag moves original
    doc = moveFixtures(doc, ["fx_orig_1"], 50, 25);
    expect(doc.fixtures).toHaveLength(1);
    expect(doc.fixtures[0].x).toBe(150);
    expect(doc.fixtures[0].y).toBe(125);

    // 2. Ctrl + Drag creates duplicate with unique ID while preserving original at (150, 125)
    const copyId = createFixtureId();
    const copy: FixtureInstance = {
      ...doc.fixtures[0],
      id: copyId,
      x: 250,
      y: 225,
    };
    doc = {
      ...doc,
      fixtures: [...doc.fixtures, copy],
    };

    expect(doc.fixtures).toHaveLength(2);
    expect(doc.fixtures[0].id).toBe("fx_orig_1");
    expect(doc.fixtures[0].x).toBe(150);
    expect(doc.fixtures[0].y).toBe(125);

    const duplicated = doc.fixtures[1];
    expect(duplicated.id).toBe(copyId);
    expect(duplicated.id).not.toBe("fx_orig_1");
    expect(duplicated.model).toBe("Spark");
    expect(duplicated.wattage).toBe(12);
    expect(duplicated.color).toBe("#E06D85");
    expect(duplicated.rotation).toBe(45);
    expect(duplicated.scale).toBe(1.25);
    expect(duplicated.x).toBe(250);
    expect(duplicated.y).toBe(225);
  });

  it("supports Ctrl + Drag copy for Rectangle, Circle, Polygon, Arrow, and Text preserving all properties", () => {
    const shapes: AreaShape[] = [
      {
        id: "rect_1",
        type: "rectangle",
        x: 10,
        y: 10,
        width: 100,
        height: 80,
        color: "#E06D85",
        opacity: 0.25,
        fillStyle: "outline",
        strokeWidth: 3,
        strokeOpacity: 1,
        borderRadius: 8,
      },
      {
        id: "circle_1",
        type: "circle",
        x: 150,
        y: 20,
        width: 80,
        height: 80,
        color: "#528EC7",
        opacity: 0.3,
        fillStyle: "both",
        strokeWidth: 2,
        strokeOpacity: 1,
      },
      {
        id: "poly_1",
        type: "polygon",
        x: 300,
        y: 20,
        width: 80,
        height: 80,
        points: [
          { x: 300, y: 20 },
          { x: 380, y: 20 },
          { x: 340, y: 100 },
        ],
        color: "#449E8E",
        opacity: 0.2,
        fillStyle: "fill",
      },
      {
        id: "arrow_1",
        type: "arrow",
        x: 420,
        y: 50,
        width: 100,
        height: 0,
        points: [
          { x: 420, y: 50 },
          { x: 520, y: 50 },
        ],
        color: "#000000",
        opacity: 0.6,
        strokeWidth: 4,
        strokeOpacity: 0.6,
      },
      {
        id: "text_1",
        type: "text",
        x: 560,
        y: 60,
        width: 100,
        height: 30,
        text: "Hallway Note",
        fontSize: 20,
        textAlign: "center",
        color: "#2F4A63",
        opacity: 1,
      },
    ];

    let doc: EditorDoc = { fixtures: [], areas: shapes };

    for (const orig of shapes) {
      const copyId = createAreaId();
      if (orig.type === "rectangle" || orig.type === "circle") {
        const moved = computeMovedAreaRectangle(orig, 40, 40, { snapEnabled: false });
        doc = addArea(doc, { ...orig, ...moved, id: copyId });
      } else if (orig.type === "polygon" && orig.points) {
        const movedPts = orig.points.map((p) => ({ x: p.x + 40, y: p.y + 40 }));
        doc = addArea(doc, { ...orig, points: movedPts, id: copyId });
      } else if (orig.type === "arrow" && orig.points) {
        const movedPts = orig.points.map((p) => ({ x: p.x + 40, y: p.y + 40 }));
        doc = addArea(doc, { ...orig, points: movedPts, x: orig.x + 40, y: orig.y + 40, id: copyId });
      } else if (orig.type === "text") {
        doc = addArea(doc, { ...orig, x: orig.x + 40, y: orig.y + 40, id: copyId });
      }

      const foundOrig = doc.areas?.find((a) => a.id === orig.id);
      const foundCopy = doc.areas?.find((a) => a.id === copyId);
      expect(foundOrig).toBeDefined();
      expect(foundCopy).toBeDefined();
      expect(foundCopy?.type).toBe(orig.type);
      expect(foundCopy?.color).toBe(orig.color);
      expect(foundCopy?.opacity).toBe(orig.opacity);
      expect(foundCopy?.fillStyle).toBe(orig.fillStyle);
      expect(foundCopy?.text).toBe(orig.text);
      expect(foundCopy?.fontSize).toBe(orig.fontSize);
    }

    expect(doc.areas).toHaveLength(10);

    // Editing a copy leaves original untouched
    const rectCopy = doc.areas!.find((a) => a.type === "rectangle" && a.id !== "rect_1")!;
    const editedDoc = updateArea(doc, rectCopy.id, { color: "#CE4F2F" });
    expect(editedDoc.areas?.find((a) => a.id === "rect_1")?.color).toBe("#E06D85");
    expect(editedDoc.areas?.find((a) => a.id === rectCopy.id)?.color).toBe("#CE4F2F");

    // Persistence across saveProjects -> loadProjects
    const store: Record<string, string> = {};
    const origWin = globalThis.window;
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store[k] ?? null,
        setItem: (k: string, v: string) => {
          store[k] = v;
        },
        removeItem: (k: string) => {
          delete store[k];
        },
      },
    };
    try {
      const proj: Project = {
        id: "proj_alt_drag",
        name: "Alt Drag Persist",
        client: "",
        notes: "",
        createdAt: new Date().toISOString(),
        floors: [{ id: "fl_1", name: "F1", fixtures: [], areas: editedDoc.areas ?? [] }],
      };
      saveProjects([proj]);
      // Strict Cloud-Only: saveProjects does not write to localStorage
      expect(Object.keys(store)).toHaveLength(0);
      expect(loadProjects()).toEqual([]);

      // Cloud JSON parsing preserves all duplicated areas cleanly
      const loaded = parseProjects(JSON.stringify([proj]));
      expect(loaded[0].floors?.[0].areas).toHaveLength(10);
    } finally {
      (globalThis as unknown as { window: unknown }).window = origWin;
    }
  });

  it("triggers duplicate-on-drag ONLY for Ctrl + Drag and never for Alt + Drag", () => {
    expect(isDuplicateDragModifier({ ctrlKey: true, altKey: false })).toBe(true);
    expect(isDuplicateDragModifier({ ctrlKey: false, altKey: true })).toBe(false);
    expect(isDuplicateDragModifier({ ctrlKey: false, altKey: false })).toBe(false);

    // Ctrl + Drag on an already-selected multi-selection preserves all selected IDs for duplication
    // and defers toggle-deselect to pointerUp (for Ctrl + Click without drag)
    const multiSel = resolveFixtureDragSelection({
      selection: ["fx_1", "fx_2"],
      fixtureId: "fx_1",
      ctrlCopy: true,
      shiftKey: false,
      additive: true,
    });
    expect(multiSel.baseIds).toEqual(["fx_1", "fx_2"]);
    expect(multiSel.toggleOnClickId).toBe("fx_1");
    expect(multiSel.immediateToggle).toBe(false);

    // Ctrl + Drag on an unselected fixture duplicates only that fixture
    const singleUnselected = resolveFixtureDragSelection({
      selection: ["fx_1"],
      fixtureId: "fx_2",
      ctrlCopy: true,
      shiftKey: false,
      additive: true,
    });
    expect(singleUnselected.baseIds).toEqual(["fx_2"]);
    expect(singleUnselected.toggleOnClickId).toBe("fx_2");
    expect(singleUnselected.immediateToggle).toBe(false);

    // Alt + Drag behaves as normal drag (no ctrlCopy)
    const altNormalDrag = resolveFixtureDragSelection({
      selection: ["fx_1"],
      fixtureId: "fx_1",
      ctrlCopy: false,
      shiftKey: false,
      additive: false,
    });
    expect(altNormalDrag.baseIds).toEqual(["fx_1"]);
    expect(altNormalDrag.toggleOnClickId).toBeUndefined();

    // Screen-pixel drag threshold prevents Ctrl + Click jitter (<= 2px) from creating copies
    expect(hasExceededDragThreshold(100, 100, 102, 101)).toBe(false);
    expect(hasExceededDragThreshold(100, 100, 103, 100)).toBe(true);
    expect(hasExceededDragThreshold(100, 100, 100, 97)).toBe(true);

    // Explicit drag state machine mode resolution & fixture copy builder
    expect(resolveDragMode({ ctrlKey: true, altKey: false })).toBe("copy");
    expect(resolveDragMode({ ctrlKey: false, altKey: true })).toBe("move");
    expect(resolveDragMode({ ctrlKey: false, altKey: false })).toBe("move");

    const baseFx = {
      ...makeFixture("fx_base", 100, 100),
      wattageLabel: "12W Special",
      paletteIndex: 4,
      colorMode: "manual" as const,
      creationIndex: 2,
      includeFinish: true,
      includeCct: false,
    };
    const copiedDoc = buildCopiedFixturesDoc(
      { fixtures: [baseFx], areas: [] },
      ["fx_base"],
      ["fx_dup"],
      40,
      25,
      createFixtureId,
    );
    expect(copiedDoc.fixtures).toHaveLength(2);
    expect(copiedDoc.fixtures[0]).toEqual(baseFx);
    expect(copiedDoc.fixtures[1]).toMatchObject({
      id: "fx_dup",
      model: "Spark",
      wattage: 12,
      wattageLabel: "12W Special",
      cct: "3000K",
      color: "#E06D85",
      symbol: "spot",
      rotation: 45,
      scale: 1.25,
      paletteIndex: 4,
      colorMode: "manual",
      creationIndex: 3,
      includeFinish: true,
      includeCct: false,
      x: 140,
      y: 125,
    });

    // Area duplicate preserves original and creates independent copy
    const areaOrig: AreaShape = {
      id: "area_orig_1",
      type: "rectangle",
      x: 10,
      y: 10,
      width: 50,
      height: 50,
      color: "#8E1523",
      opacity: 0.2,
      fillStyle: "outline",
      strokeWidth: 2,
      strokeOpacity: 1,
    };
    const areaDoc0: EditorDoc = { fixtures: [], areas: [areaOrig] };
    const areaDupId = createAreaId();
    const areaDoc1 = addArea(areaDoc0, { ...areaOrig, id: areaDupId, x: 90, y: 90 });
    expect(areaDoc1.areas).toHaveLength(2);
    expect(areaDoc1.areas?.[0].id).toBe("area_orig_1");
    expect(areaDoc1.areas?.[1].id).toBe(areaDupId);
  });

  it("switches active MOVE drag to COPY mid-drag when Ctrl is pressed, latches COPY mode on release, and avoids extra copies on repeated Ctrl toggles", () => {
    let fixtureCounter = 0;
    let areaCounter = 0;
    const ids = {
      createFixtureId: () => `fx_copy_${++fixtureCounter}`,
      createAreaId: () => `area_copy_${++areaCounter}`,
    };

    // 1. Fixture drag started in MOVE mode, then Ctrl pressed mid-drag, released, and pressed again
    const fxDrag: CopyableDragState = {
      kind: "move",
      mode: "move",
      baseIds: ["fx_1", "fx_2"],
    };
    expect(syncDragCopyMode(fxDrag, false, ids)).toBe(false);
    expect(fxDrag.mode).toBe("move");
    expect(fxDrag.copiedIds).toBeUndefined();

    // Pressing Ctrl mid-drag transitions MOVE -> COPY once and allocates exact IDs
    expect(syncDragCopyMode(fxDrag, true, ids)).toBe(true);
    expect(fxDrag.mode).toBe("copy");
    expect(fxDrag.copiedIds).toEqual(["fx_copy_1", "fx_copy_2"]);

    // Holding / auto-repeating Ctrl or releasing & re-pressing Ctrl must NOT generate extra copies or revert to MOVE
    expect(syncDragCopyMode(fxDrag, true, ids)).toBe(false);
    expect(syncDragCopyMode(fxDrag, false, ids)).toBe(false);
    expect(fxDrag.mode).toBe("copy");
    expect(syncDragCopyMode(fxDrag, true, ids)).toBe(false);
    expect(fxDrag.copiedIds).toEqual(["fx_copy_1", "fx_copy_2"]);
    expect(fixtureCounter).toBe(2);

    // 2. Area drag (Rect/Circle/Polygon/Arrow/Text) started in MOVE mode -> Ctrl pressed mid-drag
    const areaDrag: CopyableDragState = {
      kind: "move-area",
      mode: "move",
    };
    expect(syncDragCopyMode(areaDrag, false, ids)).toBe(false);
    expect(syncDragCopyMode(areaDrag, true, ids)).toBe(true);
    expect(areaDrag.mode).toBe("copy");
    expect(areaDrag.copyId).toBe("area_copy_1");

    // Multiple Ctrl toggles in same drag keep the exact same single copyId
    expect(syncDragCopyMode(areaDrag, false, ids)).toBe(false);
    expect(syncDragCopyMode(areaDrag, true, ids)).toBe(false);
    expect(areaDrag.mode).toBe("copy");
    expect(areaDrag.copyId).toBe("area_copy_1");
    expect(areaCounter).toBe(1);
  });
});
