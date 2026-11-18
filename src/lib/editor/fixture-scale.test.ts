import { describe, expect, it } from "vitest";
import {
  setFixturesScale,
  scaleFixtures,
} from "./fixture-ops";
import type { EditorDoc, FixtureInstance } from "./types";
import { parseProjects } from "../projects";

function createTestDoc(): EditorDoc {
  const f1: FixtureInstance = {
    id: "f1",
    typeId: "entry-1",
    model: "Spark",
    wattage: 12,
    finish: "White",
    cct: "3000K",
    color: "#F59E0B",
    symbol: "downlight",
    x: 100,
    y: 200,
    scale: 1.0,
  };
  const f2: FixtureInstance = {
    id: "f2",
    typeId: "entry-2",
    model: "Beam",
    wattage: 18,
    finish: "Black",
    cct: "4000K",
    color: "#3B82F6",
    symbol: "laser_blade",
    x: 300,
    y: 200,
    scale: 1.0,
  };
  return {
    fixtures: [f1, f2],
  };
}

describe("Fixture Scaling Operations", () => {
  it("scales a single fixture around its own center, preserving (x, y)", () => {
    const doc = createTestDoc();
    const updated = setFixturesScale(doc, ["f1"], 1.5);

    const f1 = updated.fixtures.find((f) => f.id === "f1")!;
    const f2 = updated.fixtures.find((f) => f.id === "f2")!;

    expect(f1.scale).toBe(1.5);
    expect(f1.x).toBe(100);
    expect(f1.y).toBe(200);

    // Untargeted fixture untouched
    expect(f2.scale).toBe(1.0);
    expect(f2.x).toBe(300);
    expect(f2.y).toBe(200);
  });

  it("scales multiple fixtures around each fixture's individual center, preserving distance between centers", () => {
    const doc = createTestDoc();
    const originalDistance = Math.hypot(
      doc.fixtures[1].x - doc.fixtures[0].x,
      doc.fixtures[1].y - doc.fixtures[0].y,
    );

    const updated = setFixturesScale(doc, ["f1", "f2"], 0.8);

    const f1 = updated.fixtures.find((f) => f.id === "f1")!;
    const f2 = updated.fixtures.find((f) => f.id === "f2")!;

    expect(f1.scale).toBe(0.8);
    expect(f2.scale).toBe(0.8);

    // Center positions must remain completely static
    expect(f1.x).toBe(100);
    expect(f1.y).toBe(200);
    expect(f2.x).toBe(300);
    expect(f2.y).toBe(200);

    const newDistance = Math.hypot(f2.x - f1.x, f2.y - f1.y);
    expect(newDistance).toBe(originalDistance);
  });

  it("adjusts scale with scaleFixtures delta, clamping to [0.2, 5.0]", () => {
    const doc = createTestDoc();
    const plus10 = scaleFixtures(doc, ["f1"], 0.1);
    expect(plus10.fixtures[0].scale).toBe(1.1);

    const minus30 = scaleFixtures(plus10, ["f1"], -0.3);
    expect(minus30.fixtures[0].scale).toBe(0.8);

    // Clamp low
    const clampedLow = setFixturesScale(doc, ["f1"], 0.05);
    expect(clampedLow.fixtures[0].scale).toBe(0.2);

    // Clamp high
    const clampedHigh = setFixturesScale(doc, ["f1"], 10.0);
    expect(clampedHigh.fixtures[0].scale).toBe(5.0);
  });

  it("preserves scale, rotation, and wattageLabel across serialization and database parsing", () => {
    const dbPayload = {
      id: "proj-1",
      name: "Villa",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      floors: [
        {
          id: "fl-1",
          name: "Level 1",
          fixtures: [
            {
              id: "fx-1",
              typeId: "entry-1",
              model: "Spark",
              wattage: 12,
              wattageLabel: "7 × 2W",
              finish: "White",
              cct: "3000K",
              color: "#F59E0B",
              symbol: "downlight",
              x: 150,
              y: 250,
              rotation: 45,
              scale: 0.85,
            },
          ],
        },
      ],
    };

    const parsed = parseProjects(JSON.stringify([dbPayload]));
    expect(parsed).toHaveLength(1);
    const floors = parsed[0]?.floors ?? [];
    expect(floors).toHaveLength(1);
    const floor = floors[0]!;
    expect(floor.fixtures).toHaveLength(1);
    const fx = floor.fixtures[0]!;

    expect(fx.scale).toBe(0.85);
    expect(fx.rotation).toBe(45);
    expect(fx.wattageLabel).toBe("7 × 2W");
    expect(fx.x).toBe(150);
    expect(fx.y).toBe(250);
  });
});
