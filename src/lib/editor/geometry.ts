/**
 * Pure viewport / coordinate math for the plan canvas.
 *
 * A `Viewport` is the SVG viewBox expressed in plan units. All conversion
 * between screen pixels and plan units goes through these functions, so
 * persisted fixture coordinates never depend on the screen.
 */

export interface Viewport {
  /** Left edge, plan units. */
  x: number;
  /** Top edge, plan units. */
  y: number;
  /** Width, plan units. */
  width: number;
  /** Height, plan units. */
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

/** World shown before any drawing is imported (plan units). */
export const DEFAULT_WORLD: Size = { width: 1200, height: 800 };

export const MIN_VIEW_WIDTH = 40;
export const MAX_VIEW_WIDTH = 20000;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts a client (screen) point to plan units given the SVG element's
 * bounding rect and the current viewport. Mirrors `getScreenCTM().inverse()`
 * without requiring a live DOM node, so it is unit-testable.
 */
export function clientToPlan(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  view: Viewport,
): Point {
  if (rect.width <= 0 || rect.height <= 0) {
    return { x: view.x, y: view.y };
  }
  return {
    x: view.x + ((clientX - rect.left) / rect.width) * view.width,
    y: view.y + ((clientY - rect.top) / rect.height) * view.height,
  };
}

/** Converts plan units back to client (screen) pixels. */
export function planToClient(
  point: Point,
  rect: { left: number; top: number; width: number; height: number },
  view: Viewport,
): Point {
  return {
    x: rect.left + ((point.x - view.x) / view.width) * rect.width,
    y: rect.top + ((point.y - view.y) / view.height) * rect.height,
  };
}

/**
 * Aspect-correct viewport that shows all of `content` inside `container`,
 * scaled by `scale` (1 = fits entirely) and centred on the content.
 *
 * The returned view always matches the container's aspect ratio, so the SVG
 * viewBox maps 1:1 onto the element rectangle and coordinate conversion stays
 * exact (screen pixels never leak into plan coordinates).
 */
export function fitViewport(
  content: Size,
  container: Size,
  options?: { scale?: number; padding?: number },
): Viewport {
  const padding = options?.padding ?? 40;
  const scaleBoost = options?.scale ?? 1;
  const viewWidth = Math.max(container.width, 1);
  const viewHeight = Math.max(container.height, 1);

  const availableWidth = Math.max(viewWidth - padding * 2, 1);
  const availableHeight = Math.max(viewHeight - padding * 2, 1);

  const safeWidth = Math.max(content.width, 1);
  const safeHeight = Math.max(content.height, 1);
  const ratio =
    Math.min(availableWidth / safeWidth, availableHeight / safeHeight) * scaleBoost;

  const width = viewWidth / ratio;
  const height = viewHeight / ratio;
  const centerX = safeWidth / 2;
  const centerY = safeHeight / 2;

  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  };
}

/** Viewport at 100% (1 plan unit = 1 CSS pixel), centred on the content. */
export function resetViewport(content: Size, container: Size): Viewport {
  const width = Math.max(container.width, 1);
  const height = Math.max(container.height, 1);
  const centerX = Math.max(content.width, 1) / 2;
  const centerY = Math.max(content.height, 1) / 2;
  return {
    x: centerX - width / 2,
    y: centerY - height / 2,
    width,
    height,
  };
}

/** Zooms the viewport by `factor` keeping `anchor` (plan point) stationary. */
export function zoomAt(view: Viewport, factor: number, anchor: Point): Viewport {
  const nextWidth = clamp(view.width * factor, MIN_VIEW_WIDTH, MAX_VIEW_WIDTH);
  const clampedFactor = nextWidth / view.width;
  const nextHeight = view.height * clampedFactor;

  return {
    x: anchor.x - (anchor.x - view.x) * clampedFactor,
    y: anchor.y - (anchor.y - view.y) * clampedFactor,
    width: nextWidth,
    height: nextHeight,
  };
}

/** Zooms around the center of the viewport (for toolbar buttons). */
export function zoomCenter(view: Viewport, factor: number): Viewport {
  return zoomAt(view, factor, {
    x: view.x + view.width / 2,
    y: view.y + view.height / 2,
  });
}

/** Current zoom percentage relative to 100% (1 plan unit = 1 CSS pixel). */
export function zoomPercent(view: Viewport, containerWidth: number): number {
  if (view.width <= 0) {
    return 100;
  }
  return Math.round((containerWidth / view.width) * 100);
}

/** Pans the viewport by a screen-pixel delta. */
export function panBy(view: Viewport, dxPixels: number, dyPixels: number, container: Size): Viewport {
  if (container.width <= 0 || container.height <= 0) {
    return view;
  }
  return {
    ...view,
    x: view.x - (dxPixels / container.width) * view.width,
    y: view.y - (dyPixels / container.height) * view.height,
  };
}

/** Rounds a plan coordinate for stable, human-friendly persisted values. */
export function roundPlanCoord(value: number): number {
  return Math.round(value * 100) / 100;
}
