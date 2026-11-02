import {
  DEFAULT_LIBRARY_FIXTURES,
  loadFixtureLibrary,
  normalizeWattages,
  type FixtureLibraryEntry,
} from "@/lib/fixtures/library";

/**
 * Catalog entries are the library records exposed to the editor. They keep the
 * same shape so a placed instance can always be traced back to its library
 * model (including all available wattage variants).
 */
export type FixtureCatalogEntry = FixtureLibraryEntry;

export const FIXTURE_CATALOG: readonly FixtureCatalogEntry[] = DEFAULT_LIBRARY_FIXTURES;

export function getCatalogEntry(typeId: string): FixtureCatalogEntry | undefined {
  if (typeof window !== "undefined") {
    try {
      const library = loadFixtureLibrary();
      const found = library.find((entry) => entry.id === typeId);
      if (found) {
        return found;
      }
    } catch {
      // Fallback
    }
  }
  return DEFAULT_LIBRARY_FIXTURES.find((entry) => entry.id === typeId);
}

export function toCatalogEntry(entry: FixtureLibraryEntry): FixtureCatalogEntry {
  return entry;
}

/**
 * Resolves the wattage that should be placed for an entry. Falls back to the
 * first variant when the preferred value is not offered by the model.
 */
export function resolveCatalogWattage(
  entry: FixtureCatalogEntry,
  preferred?: number | null,
): number {
  const wattages = normalizeWattages(entry.wattages);
  if (wattages.length === 0) {
    return 0;
  }
  if (
    typeof preferred === "number" &&
    Number.isFinite(preferred) &&
    wattages.includes(preferred)
  ) {
    return preferred;
  }
  return wattages[0];
}
