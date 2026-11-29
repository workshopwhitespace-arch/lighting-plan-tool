import { describe, expect, it } from "vitest";
import {
  addArea,
  updateArea,
  deleteArea,
  getAreaBounds,
  pointInArea,
  syncAreaColorsWithFixtures,
  computeMovedAreaRectangle,
  computeResizedAreaRectangle,
} from "./area-ops";
import type { AreaShape, EditorDoc } from "./types";

describe("Area Operations (Phase 8E)", () => {
  const sampleRect: AreaShape = {
    id: "area_rect_1",
    name: "Living Room",
    type: "rectangle",
    x: 100,
    y: 100,
    width: 200,
    height: 150,
    color: "#2563EB",
    opacity: 0.18,
  };

  const samplePolygon: AreaShape = {
    id: "area_poly_1",
    name: "Hallway",
    type: "polygon",
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    points: [
      { x: 10, y: 10 },
      { x: 50, y: 10 },
      { x: 50, y: 80 },
      { x: 10, y: 80 },
    ],
    color: "#16A34A",
    opacity: 0.2,
  };

  it("adds an area to the document", () => {
    const doc: EditorDoc = { fixtures: [], areas: [] };
    const next = addArea(doc, sampleRect);
    expect(next.areas).toHaveLength(1);
    expect(next.areas?.[0].id).toBe("area_rect_1");
  });

  it("updates an area by ID and recalculates polygon bounds", () => {
    const doc: EditorDoc = { fixtures: [], areas: [samplePolygon] };
    const next = updateArea(doc, "area_poly_1", {
      opacity: 0.35,
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 100 },
      ],
    });

    const updated = next.areas?.[0];
    expect(updated?.opacity).toBe(0.35);
    expect(updated?.width).toBe(100);
    expect(updated?.height).toBe(100);
  });

  it("deletes an area by ID", () => {
    const doc: EditorDoc = { fixtures: [], areas: [sampleRect, samplePolygon] };
    const next = deleteArea(doc, "area_rect_1");
    expect(next.areas).toHaveLength(1);
    expect(next.areas?.[0].id).toBe("area_poly_1");
  });

  it("computes area bounds correctly", () => {
    const rectBounds = getAreaBounds(sampleRect);
    expect(rectBounds).toEqual({ x: 100, y: 100, width: 200, height: 150 });

    const polyBounds = getAreaBounds(samplePolygon);
    expect(polyBounds).toEqual({ x: 10, y: 10, width: 40, height: 70 });
  });

  it("tests point in rectangle correctly", () => {
    expect(pointInArea({ x: 150, y: 150 }, sampleRect)).toBe(true);
    expect(pointInArea({ x: 50, y: 50 }, sampleRect)).toBe(false);
  });

  it("tests point in polygon correctly via ray-casting", () => {
    expect(pointInArea({ x: 30, y: 30 }, samplePolygon)).toBe(true);
    expect(pointInArea({ x: 5, y: 5 }, samplePolygon)).toBe(false);
  });

  it("synchronizes area colors with associated fixtures", () => {
    const doc: EditorDoc = {
      fixtures: [
        {
          id: "fx_1",
          typeId: "t1",
          model: "Light 1",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#DC2626", // Ruby Red
          symbol: "downlight",
          x: 100,
          y: 100,
        },
      ],
      areas: [
        {
          ...sampleRect,
          color: "#2563EB", // Sapphire Blue initially
          fixtureIds: ["fx_1"],
        },
      ],
    };

    const synced = syncAreaColorsWithFixtures(doc);
    expect(synced.areas?.[0].color).toBe("#DC2626");
  });

  it("supports hit-testing, moving, and proportional resizing of circle areas", () => {
    const circle: AreaShape = {
      id: "area_circle_1",
      type: "circle",
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      color: "#E06D85",
      opacity: 0.25,
      fillStyle: "outline",
      strokeWidth: 2,
      strokeOpacity: 1,
    };

    // Center (150, 150) is inside; corner (102, 102) is outside the circle radius 50
    expect(pointInArea({ x: 150, y: 150 }, circle)).toBe(true);
    expect(pointInArea({ x: 102, y: 102 }, circle)).toBe(false);

    // Move circle by (60, 40)
    const moved = computeMovedAreaRectangle(circle, 60, 40, { snapEnabled: false });
    expect(moved.x).toBe(160);
    expect(moved.y).toBe(140);
    expect(moved.width).toBe(100);
    expect(moved.height).toBe(100);

    // Resize SE handle by (+50, +30) -> keeps circle proportional (width === height === 150)
    const resizedSe = computeResizedAreaRectangle(circle, "se", 50, 30, { snapEnabled: false });
    expect(resizedSe.x).toBe(100);
    expect(resizedSe.y).toBe(100);
    expect(resizedSe.width).toBe(150);
    expect(resizedSe.height).toBe(150);

    // Resize NW handle by (-20, -20) -> expands toward top-left, keeping bottom-right anchored at (200, 200)
    const resizedNw = computeResizedAreaRectangle(circle, "nw", -20, -20, { snapEnabled: false });
    expect(resizedNw.x).toBe(80);
    expect(resizedNw.y).toBe(80);
    expect(resizedNw.width).toBe(120);
    expect(resizedNw.height).toBe(120);
  });
});

