/**
 * Core types for the lighting plan editor.
 *
 * All fixture positions are stored in *plan units* — the natural pixel grid
 * of the imported drawing (or the default world when no drawing is loaded).
 * Plan units are independent of zoom level and viewport size, so persisted
 * coordinates never depend on screen pixels.
 */

export type FixtureId = string;

export type SymbolType = "downlight" | "spot" | "batten" | "emergency" | "flood";

export interface FixtureInstance {
  id: FixtureId;
  /** Catalog entry this instance was created from. */
  typeId: string;
  model: string;
  /** Watts, per fixture. */
  wattage: number;
  /** Body finish, e.g. "White" or "Black". */
  finish: string;
  /** Correlated colour temperature, e.g. "3000K". */
  cct: string;
  /** Colour used when drawing the symbol on the plan. */
  color: string;
  symbol: SymbolType;
  /** X position in plan units. */
  x: number;
  /** Y position in plan units. */
  y: number;
  /** Whether this instance is automated (defaults to variant's automation eligibility). */
  isAutomated?: boolean;
}

/** The editable document of a floor: the fixture layout. */
export interface EditorDoc {
  fixtures: FixtureInstance[];
}

export type EditorTool = "select" | "place" | "pan";

export const EMPTY_DOC: EditorDoc = { fixtures: [] };
