/**
 * Area marking, drawing crop, and display mode types.
 */

export type AreaShapeType = "rectangle" | "polygon" | "line" | "circle" | "arrow" | "text";

export interface AreaPoint {
  x: number;
  y: number;
}

export interface CornerRadii {
  tl: number;
  tr: number;
  br: number;
  bl: number;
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
  /** Vertices for custom polygon areas or endpoints for lines (in plan coordinates) */
  points?: AreaPoint[];
  /** Fill and outline color (HEX) */
  color: string;
  /** Fill opacity (0.05 to 1.00, default approx 0.18) */
  opacity: number;
  /** Stroke outline width in plan units (default 1.5 for areas, customizable for lines) */
  strokeWidth?: number;
  /** Stroke outline opacity (default 0.7) */
  strokeOpacity?: number;
  /** Fill style: 'fill' (filled interior), 'outline' (transparent interior with visible border), or 'both' (filled interior with visible border) */
  fillStyle?: "fill" | "outline" | "both";
  /** Associated fixture IDs (if linked to a fixture or fixture group) */
  fixtureIds?: string[];
  /** Uniform corner radius for rectangle (in plan units) */
  borderRadius?: number;
  /** Independent corner radii for rectangle */
  cornerRadii?: CornerRadii;
  /** Whether rectangle corner radii are linked together (default true) */
  radiusLinked?: boolean;
  /** Uniform corner radius for polygon vertices (in plan units) */
  polygonRadius?: number;
  /** Independent per-vertex radii for polygon (matching points array) */
  pointRadii?: number[];
  /** Whether polygon vertex radii are linked together (default true) */
  polygonRadiusLinked?: boolean;
  /** Rotation angle in degrees (0–359) */
  rotation?: number;
  /** Text content for text elements */
  text?: string;
  /** Font size in plan units (default 16, range 8–96) */
  fontSize?: number;
  /** Text alignment */
  textAlign?: "left" | "center" | "right";
  /** Font family (default 'sans-serif') */
  fontFamily?: string;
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


