/**
 * Core types for the lighting plan editor.
 *
 * All fixture positions are stored in *plan units* — the natural pixel grid
 * of the imported drawing (or the default world when no drawing is loaded).
 * Plan units are independent of zoom level and viewport size, so persisted
 * coordinates never depend on screen pixels.
 */

import type { AreaShape } from "@/lib/editor/area-types";
import type { FloorBackground } from "@/lib/projects";
import type { SheetOrientation } from "@/lib/editor/sheet";
export * from "@/lib/editor/area-types";

export type FixtureId = string;

export type SymbolType =
  | "trimless"
  | "cob"
  | "square_cob"
  | "rectangle_cob"
  | "downlight"
  | "surface"
  | "magnetic_track"
  | "wall_washer"
  | "laser_blade"
  | "belt_light"
  | "spot"
  | "batten"
  | "emergency"
  | "flood";

export interface FixtureInstance {
  id: FixtureId;
  /** Catalog entry this instance was created from. */
  typeId: string;
  model: string;
  /** Watts, per fixture. */
  wattage: number;
  /** Optional formatted wattage label for multiplier variants (e.g. "7 × 2W"). */
  wattageLabel?: string;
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
  /** Color assignment mode: automatic or manual override (Phase 8E) */
  colorMode?: "auto" | "manual";
  /** 1-based index (1-20) in the fixed 20-color palette */
  paletteIndex?: number;
  /** Persistent 1-based creation sequence index */
  creationIndex?: number;
  /** Whether Body Finish is included in export (defaults to true) */
  includeFinish?: boolean;
  /** Whether CCT is included in export (defaults to true) */
  includeCct?: boolean;
  /** Rotation angle in degrees (0–359) */
  rotation?: number;
  /** Uniform scale multiplier (e.g. 1.0 = 100%, 0.8 = 80%, 1.2 = 120%) */
  scale?: number;
}

/** Mapping of model identifiers to assigned drawing colors and palette indices. */
export type ModelColorMap = Record<string, { hex: string; paletteIndex: number }>;

export type PlanRotation = 0 | 90 | 180 | 270;

/** The editable document of a floor: fixture layout and area marking overlays. */
export interface EditorDoc {
  fixtures: FixtureInstance[];
  areas?: AreaShape[];
  /** Model-based color assignments */
  modelColors?: ModelColorMap;
  /** Monotonically increasing count/sequence of the last assigned automatic palette color (1..20..N) */
  colorSequence?: number;
  /** Tombstones for reliably preventing deleted fixtures from reappearing */
  deletedFixtureIds?: string[];
  /** Floor background drawing metadata (including plan layout, crop, opacity, lock, etc.) */
  background?: FloorBackground | null;
  /** Direct floor plan background opacity override (0 to 100) */
  backgroundOpacity?: number;
  /** Fixed A3 sheet orientation for this floor */
  sheetOrientation?: SheetOrientation;
  /** Complete plan rotation in degrees clockwise (0, 90, 180, 270) */
  planRotation?: PlanRotation;
}

export type EditorTool =
  | "select"
  | "place"
  | "pan"
  | "crop"
  | "area-rect"
  | "area-polygon"
  | "area-circle"
  | "line"
  | "arrow"
  | "text";

export const EMPTY_DOC: EditorDoc = { fixtures: [], areas: [] };
