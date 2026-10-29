import type { SymbolType } from "@/lib/editor/types";
import {
  DEFAULT_LIBRARY_FIXTURES,
  loadFixtureLibrary,
  type FixtureLibraryEntry,
} from "@/lib/fixtures/library";

export interface FixtureCatalogEntry {
  id: string;
  model: string;
  description: string;
  wattage: number;
  finish: string;
  cct: string;
  color: string;
  symbol: SymbolType;
  family?: string;
  imageUrl?: string;
  automationEligible?: boolean;
}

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
