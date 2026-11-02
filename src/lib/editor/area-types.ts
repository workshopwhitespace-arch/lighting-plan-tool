/**
 * Area marking, drawing crop, and display mode types.
 */

export type AreaShapeType = "rectangle" | "polygon";

export interface AreaPoint {
  x: number;
  y: number;
}

export interface AreaShape {
  id: string;
  name?: string;
  type: AreaShapeType;
  /** X position of top-left corner in plan coordinates */
  x: number;
  /** Y position of top-left corner in plan coordinates */
  y: number;
  /** Width in plan units */
  width: number;
  /** Height in plan units */
  height: number;
  /** Vertices for custom polygon areas (in plan coordinates) */
  points?: AreaPoint[];
  /** Fill and outline color (HEX) */
  color: string;
  /** Fill opacity (0.05 to 1.00, default approx 0.18) */
  opacity: number;
  /** Stroke outline width in plan units (default 1.5) */
  strokeWidth?: number;
  /** Stroke outline opacity (default 0.7) */
  strokeOpacity?: number;
  /** Associated fixture IDs (if linked to a fixture or fixture group) */
  fixtureIds?: string[];
}

export interface CropBox {
  /** Left coordinate of the crop selection in plan units */
  x: number;
  /** Top coordinate of the crop selection in plan units */
  y: number;
  /** Width of the crop selection in plan units */
  width: number;
  /** Height of the crop selection in plan units */
  height: number;
}

export type DrawingDisplayMode = "color" | "bw";

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";


