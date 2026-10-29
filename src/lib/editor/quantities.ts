import type { EditorDoc, FixtureId, FixtureInstance } from "@/lib/editor/types";

/** Live quantity metrics derived from the editor document. */

export interface Quantities {
  /** Number of fixture instances on the plan. */
  count: number;
  /** Sum of fixture wattages, in watts. */
  wattage: number;
}

export function computeQuantities(doc: EditorDoc): Quantities {
  let wattage = 0;
  for (const fixture of doc.fixtures) {
    const value = Number(fixture.wattage);
    if (Number.isFinite(value) && value > 0) {
      wattage += value;
    }
  }
  return {
    count: doc.fixtures.length,
    wattage: Math.round(wattage * 10) / 10,
  };
}

/** Formats wattage for display, e.g. "120 W" / "7.5 W". */
export function formatWattage(wattage: number): string {
  const rounded = Math.round(wattage * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)} W`;
}

/** Computes the count of automated fixtures on the plan. */
export function computeAutomationCount(doc: EditorDoc): number {
  return doc.fixtures.filter((fixture) => Boolean(fixture.isAutomated)).length;
}

/** Finds a fixture by id. */
export function findFixture(doc: EditorDoc, id: FixtureId): FixtureInstance | undefined {
  return doc.fixtures.find((fixture) => fixture.id === id);
}
