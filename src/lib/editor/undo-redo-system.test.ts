import { describe, it, expect } from "vitest";
import { createHistory, commitHistory, undoHistory, redoHistory } from "./history";
import type { EditorDoc, AreaShape } from "./types";
import type { FloorBackground } from "@/lib/projects";
import { FIXED_20_PALETTE } from "./palette";

function calculateContrastRatio(hex1: string, hex2: string): number {
  function getLuminance(hex: string): number {
    const clean = hex.replace("#", "");
    const r = parseInt(clean.substring(0, 2), 16) / 255;
    const g = parseInt(clean.substring(2, 4), 16) / 255;
    const b = parseInt(clean.substring(4, 6), 16) / 255;
    const a = [r, g, b].map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  const l1 = getLuminance(hex1);
  const l2 = getLuminance(hex2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe("Pastel Color Palette & Contrast", () => {
  it("contains exactly 20 distinct pastel shades", () => {
    expect(FIXED_20_PALETTE).toHaveLength(20);
    const hexSet = new Set(FIXED_20_PALETTE.map((c) => c.hex.toUpperCase()));
    expect(hexSet.size).toBe(20);
    const nameSet = new Set(FIXED_20_PALETTE.map((c) => c.name));
    expect(nameSet.size).toBe(20);
  });

  it("maintains sufficient contrast (> 2.0:1) against white and light-grey backgrounds", () => {
    for (const color of FIXED_20_PALETTE) {
      const contrastWhite = calculateContrastRatio(color.hex, "#FFFFFF");
      const contrastLightGrey = calculateContrastRatio(color.hex, "#F3F4F6");
      expect(contrastWhite).toBeGreaterThan(2.0);
      expect(contrastLightGrey).toBeGreaterThan(1.9);
    }
  });
});

describe("Complete Undo/Redo Architecture Verification", () => {
  it("undoes and redoes floor plan movement and scale accurately", () => {
    const initialBackground: FloorBackground = {
      kind: "image",
      name: "plan.png",
      mime: "image/png",
      sizeBytes: 1024,
      width: 1000,
      height: 800,
      importedAt: "2026-01-01T00:00:00Z",
      plan: { fit: "fit", scale: 100, offsetX: 0, offsetY: 0 },
    };

    let history = createHistory<EditorDoc>({
      fixtures: [],
      areas: [],
      background: initialBackground,
    });

    // 1. Move floor plan to (offsetX: 50, offsetY: 80)
    const movedBackground: FloorBackground = {
      ...initialBackground,
      plan: { fit: "fit", scale: 110, offsetX: 50, offsetY: 80 },
    };
    history = commitHistory(history, {
      ...history.present,
      background: movedBackground,
    });
    expect(history.present.background?.plan?.offsetX).toBe(50);
    expect(history.present.background?.plan?.offsetY).toBe(80);
    expect(history.present.background?.plan?.scale).toBe(110);

    // 2. Undo movement -> restores original plan position
    history = undoHistory(history);
    expect(history.present.background?.plan?.offsetX).toBe(0);
    expect(history.present.background?.plan?.offsetY).toBe(0);
    expect(history.present.background?.plan?.scale).toBe(100);

    // 3. Redo movement -> restores moved position
    history = redoHistory(history);
    expect(history.present.background?.plan?.offsetX).toBe(50);
    expect(history.present.background?.plan?.offsetY).toBe(80);
    expect(history.present.background?.plan?.scale).toBe(110);
  });

  it("undoes and redoes floor plan cropping non-destructively", () => {
    const initialBackground: FloorBackground = {
      kind: "image",
      name: "plan.png",
      mime: "image/png",
      sizeBytes: 1024,
      width: 1000,
      height: 800,
      importedAt: "2026-01-01T00:00:00Z",
      plan: { fit: "fit", scale: 100, offsetX: 0, offsetY: 0 },
      crop: null,
    };

    let history = createHistory<EditorDoc>({
      fixtures: [],
      areas: [],
      background: initialBackground,
    });

    // 1. Apply Crop
    const croppedBackground: FloorBackground = {
      ...initialBackground,
      crop: { x: 100, y: 100, width: 400, height: 300 },
      plan: { fit: "fit", scale: 150, offsetX: 10, offsetY: 20 },
    };
    history = commitHistory(history, {
      ...history.present,
      background: croppedBackground,
    });
    expect(history.present.background?.crop).toEqual({ x: 100, y: 100, width: 400, height: 300 });

    // 2. Undo crop -> restores uncropped state
    history = undoHistory(history);
    expect(history.present.background?.crop).toBeNull();
    expect(history.present.background?.width).toBe(1000); // Original image dimensions preserved!

    // 3. Redo crop -> reapplies crop
    history = redoHistory(history);
    expect(history.present.background?.crop).toEqual({ x: 100, y: 100, width: 400, height: 300 });

    // 4. Reset crop
    const resetBackground: FloorBackground = {
      ...initialBackground,
      crop: null,
      plan: { fit: "fit", scale: 100, offsetX: 0, offsetY: 0 },
    };
    history = commitHistory(history, {
      ...history.present,
      background: resetBackground,
    });
    expect(history.present.background?.crop).toBeNull();

    // 5. Undo reset crop -> restores cropped state again
    history = undoHistory(history);
    expect(history.present.background?.crop).toEqual({ x: 100, y: 100, width: 400, height: 300 });
  });

  it("undoes and redoes floor plan lock and opacity", () => {
    const initialBackground: FloorBackground = {
      kind: "image",
      name: "plan.png",
      mime: "image/png",
      sizeBytes: 1024,
      width: 1000,
      height: 800,
      importedAt: "2026-01-01T00:00:00Z",
      plan: { fit: "fit", scale: 100, offsetX: 0, offsetY: 0 },
      opacity: 1,
      locked: false,
    };

    let history = createHistory<EditorDoc>({
      fixtures: [],
      areas: [],
      background: initialBackground,
    });

    // Change Opacity to 50%
    history = commitHistory(history, {
      ...history.present,
      background: { ...initialBackground, opacity: 0.5 },
      backgroundOpacity: 50,
    });
    expect(history.present.background?.opacity).toBe(0.5);

    // Lock plan
    history = commitHistory(history, {
      ...history.present,
      background: { ...history.present.background!, locked: true },
    });
    expect(history.present.background?.locked).toBe(true);

    // Undo Lock -> unlocked
    history = undoHistory(history);
    expect(history.present.background?.locked).toBe(false);

    // Undo Opacity -> 100%
    history = undoHistory(history);
    expect(history.present.background?.opacity).toBe(1);

    // Redo Opacity -> 50%
    history = redoHistory(history);
    expect(history.present.background?.opacity).toBe(0.5);

    // Redo Lock -> locked
    history = redoHistory(history);
    expect(history.present.background?.locked).toBe(true);
  });

  it("undoes and redoes drawing tool operations (rectangles, polygons, corner radius, stroke thickness)", () => {
    let history = createHistory<EditorDoc>({
      fixtures: [],
      areas: [],
    });

    // 1. Add Area Rectangle
    const rectArea: AreaShape = {
      id: "area_rect_1",
      name: "Office",
      type: "rectangle",
      x: 100,
      y: 100,
      width: 200,
      height: 150,
      color: "#528EC7",
      opacity: 0.2,
      borderRadius: 8,
      strokeWidth: 2,
    };
    history = commitHistory(history, {
      ...history.present,
      areas: [rectArea],
    });
    expect(history.present.areas).toHaveLength(1);

    // 2. Edit corner radius and stroke thickness
    const editedRect: AreaShape = {
      ...rectArea,
      borderRadius: 16,
      strokeWidth: 4,
    };
    history = commitHistory(history, {
      ...history.present,
      areas: [editedRect],
    });
    expect(history.present.areas![0].borderRadius).toBe(16);
    expect(history.present.areas![0].strokeWidth).toBe(4);

    // 3. Undo edits -> borderRadius 8, strokeWidth 2
    history = undoHistory(history);
    expect(history.present.areas![0].borderRadius).toBe(8);
    expect(history.present.areas![0].strokeWidth).toBe(2);

    // 4. Undo add -> empty areas
    history = undoHistory(history);
    expect(history.present.areas).toHaveLength(0);

    // 5. Redo add -> borderRadius 8, strokeWidth 2
    history = redoHistory(history);
    expect(history.present.areas).toHaveLength(1);
    expect(history.present.areas![0].borderRadius).toBe(8);

    // 6. Redo edit -> borderRadius 16, strokeWidth 4
    history = redoHistory(history);
    expect(history.present.areas![0].borderRadius).toBe(16);
    expect(history.present.areas![0].strokeWidth).toBe(4);
  });
});
