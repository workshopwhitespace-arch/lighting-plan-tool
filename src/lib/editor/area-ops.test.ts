import { describe, expect, it } from "vitest";
import {
  addArea,
  updateArea,
  deleteArea,
  getAreaBounds,
  pointInArea,
  syncAreaColorsWithFixtures,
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
});

