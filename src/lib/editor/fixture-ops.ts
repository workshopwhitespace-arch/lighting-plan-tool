import type { FixtureCatalogEntry } from "@/lib/fixtures/catalog";
import { roundPlanCoord } from "@/lib/editor/geometry";
import type { EditorDoc, FixtureId, FixtureInstance } from "@/lib/editor/types";

/**
 * Pure, immutable operations on the editor document. Every function returns
 * a new document and never mutates its input, which keeps undo/redo and
 * testing straightforward.
 */

let idCounter = 0;

/** Generates a stable, unique id for a fixture instance. */
export function createFixtureId(): FixtureId {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `fx_${crypto.randomUUID()}`;
  }
  idCounter += 1;
  return `fx_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/** Creates a fixture instance from a catalog entry at a plan position. */
export function createFixtureFromCatalog(
  entry: FixtureCatalogEntry,
  at: { x: number; y: number },
  id: FixtureId = createFixtureId(),
): FixtureInstance {
  return {
    id,
    typeId: entry.id,
    model: entry.model,
    wattage: entry.wattage,
    finish: entry.finish,
    cct: entry.cct,
    color: entry.color,
    symbol: entry.symbol,
    x: roundPlanCoord(at.x),
    y: roundPlanCoord(at.y),
    isAutomated: Boolean(entry.automationEligible),
  };
}

/** Places a new fixture on the document. Returns the new doc and its id. */
export function addFixture(
  doc: EditorDoc,
  fixture: FixtureInstance,
): { doc: EditorDoc; id: FixtureId } {
  return {
    doc: { fixtures: [...doc.fixtures, fixture] },
    id: fixture.id,
  };
}

function mapFixtures(
  doc: EditorDoc,
  ids: ReadonlySet<FixtureId>,
  map: (fixture: FixtureInstance) => FixtureInstance,
): EditorDoc {
  let changed = false;
  const fixtures = doc.fixtures.map((fixture) => {
    if (!ids.has(fixture.id)) {
      return fixture;
    }
    const next = map(fixture);
    changed = changed || next !== fixture;
    return next;
  });
  return changed ? { fixtures } : doc;
}

/** Moves the given fixtures by a delta (plan units). */
export function moveFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  dx: number,
  dy: number,
): EditorDoc {
  if (ids.length === 0 || (dx === 0 && dy === 0)) {
    return doc;
  }
  const set = new Set(ids);
  return mapFixtures(doc, set, (fixture) => ({
    ...fixture,
    x: roundPlanCoord(fixture.x + dx),
    y: roundPlanCoord(fixture.y + dy),
  }));
}

/** Applies a partial property patch to one fixture. */
export function updateFixture(
  doc: EditorDoc,
  id: FixtureId,
  patch: Partial<Omit<FixtureInstance, "id">>,
): EditorDoc {
  const set = new Set([id]);
  return mapFixtures(doc, set, (fixture) => ({ ...fixture, ...patch }));
}

/** Applies the same patch to several fixtures (bulk edit). */
export function updateFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  patch: Partial<Omit<FixtureInstance, "id">>,
): EditorDoc {
  if (ids.length === 0) {
    return doc;
  }
  return mapFixtures(doc, new Set(ids), (fixture) => ({ ...fixture, ...patch }));
}

/** Duplicates the given fixtures with new ids, offset by `offset`. */
export function duplicateFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  offset: { x: number; y: number } = { x: 24, y: 24 },
): { doc: EditorDoc; ids: FixtureId[] } {
  const set = new Set(ids);
  const created: FixtureInstance[] = [];
  for (const fixture of doc.fixtures) {
    if (!set.has(fixture.id)) {
      continue;
    }
    const id = createFixtureId();
    created.push({
      ...fixture,
      id,
      x: roundPlanCoord(fixture.x + offset.x),
      y: roundPlanCoord(fixture.y + offset.y),
    });
  }
  return {
    doc: { fixtures: [...doc.fixtures, ...created] },
    ids: created.map((fixture) => fixture.id),
  };
}

/** Deletes the given fixtures. */
export function deleteFixtures(doc: EditorDoc, ids: readonly FixtureId[]): EditorDoc {
  if (ids.length === 0) {
    return doc;
  }
  const set = new Set(ids);
  const fixtures = doc.fixtures.filter((fixture) => !set.has(fixture.id));
  if (fixtures.length === doc.fixtures.length) {
    return doc;
  }
  return { fixtures };
}

/** Nudges the selection with the arrow keys (plan units). */
export function nudgeFixtures(
  doc: EditorDoc,
  ids: readonly FixtureId[],
  direction: "up" | "down" | "left" | "right",
  step: number,
): EditorDoc {
  const delta = {
    up: { x: 0, y: -step },
    down: { x: 0, y: step },
    left: { x: -step, y: 0 },
    right: { x: step, y: 0 },
  }[direction];
  return moveFixtures(doc, ids, delta.x, delta.y);
}

/** Drops ids that no longer exist in the document (selection hygiene). */
export function pruneSelection(doc: EditorDoc, selection: readonly FixtureId[]): FixtureId[] {
  const existing = new Set(doc.fixtures.map((fixture) => fixture.id));
  return selection.filter((id) => existing.has(id));
}
