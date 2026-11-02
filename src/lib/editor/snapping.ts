import { roundPlanCoord } from "@/lib/editor/geometry";
import { getFixtureBounds, getFixtureHalfDimensions } from "@/lib/editor/fixture-ops";
import type { FixtureId, FixtureInstance, SymbolType } from "@/lib/editor/types";

export type GuideAxis = "x" | "y";

export type AlignmentGuideType =
  | "center-x"
  | "left"
  | "right"
  | "center-y"
  | "top"
  | "bottom"
  | "vertex"
  | "edge";

export interface AlignmentGuide {
  id: string;
  axis: GuideAxis;
  type: AlignmentGuideType;
  /** Plan coordinate along the guide axis (x for vertical lines, y for horizontal lines). */
  coordinate: number;
  /** Start of the reference line in plan coordinates. */
  x1: number;
  y1: number;
  /** End of the reference line in plan coordinates. */
  x2: number;
  y2: number;
  /** Target fixture ids contributing to this alignment guide. */
  targetFixtureIds?: FixtureId[];
}

export interface SnapOptions {
  /** Unconstrained center position of the moving fixture in plan units. */
  movingPoint: { x: number; y: number };
  /** Symbol of the moving fixture (defaults to "downlight"). */
  movingSymbol?: SymbolType | string;
  /** Rotation in degrees of the moving fixture (if applicable). */
  movingRotation?: number;
  /** Static fixtures to snap against. */
  staticFixtures: readonly FixtureInstance[];
  /** Fixture ids to ignore (e.g. fixtures in the active drag selection). */
  ignoreIds?: ReadonlySet<FixtureId> | readonly FixtureId[];
  /** Tolerance in screen pixels (default 8). */
  toleranceScreenPx?: number;
  /** Ratio of plan units per screen pixel: viewport.width / rect.width. Default 1. */
  planPerPixel?: number;
  /** Whether magnetic coordinate snapping is enabled. Defaults to true. */
  snapEnabled?: boolean;
  /** Explicit dimensions of the moving item (overriding symbol-based bounds). */
  movingDimensions?: { width: number; height: number };
}

export interface SnapResult {
  /** Snapped or unconstrained center point of the moving fixture in plan units. */
  point: { x: number; y: number };
  /** Delta between the snapped point and original movingPoint (plan units). */
  snapDelta: { dx: number; dy: number };
  /** Active alignment reference lines to render. */
  guides: AlignmentGuide[];
  /** Whether X was snapped. */
  snappedX: boolean;
  /** Whether Y was snapped. */
  snappedY: boolean;
}

interface CandidateX {
  targetX: number;
  guideCoord: number;
  type: AlignmentGuideType;
  delta: number;
  targetFixture: FixtureInstance;
  targetBounds: ReturnType<typeof getFixtureBounds>;
}

interface CandidateY {
  targetY: number;
  guideCoord: number;
  type: AlignmentGuideType;
  delta: number;
  targetFixture: FixtureInstance;
  targetBounds: ReturnType<typeof getFixtureBounds>;
}

/**
 * Computes magnetic snapping and smart alignment reference lines for a moving fixture.
 *
 * Checks center-to-center and visual edge-to-edge alignment (left, right, top, bottom)
 * against static fixtures, accounting for each fixture's symbol dimensions and rotation.
 */
export function computeSnapAndGuides(options: SnapOptions): SnapResult {
  const {
    movingPoint,
    movingSymbol = "downlight",
    movingRotation,
    staticFixtures,
    ignoreIds,
    toleranceScreenPx = 8,
    planPerPixel = 1,
    snapEnabled = true,
  } = options;

  const ignoreSet =
    ignoreIds instanceof Set
      ? ignoreIds
      : new Set(ignoreIds ?? []);

  // Convert screen pixel tolerance to plan units based on current zoom level
  const tolerancePlan = Math.max(0.01, toleranceScreenPx * (planPerPixel > 0 ? planPerPixel : 1));

  const movingHalf = options.movingDimensions
    ? {
        halfWidth: options.movingDimensions.width / 2,
        halfHeight: options.movingDimensions.height / 2,
        width: options.movingDimensions.width,
        height: options.movingDimensions.height,
      }
    : getFixtureHalfDimensions(movingSymbol, movingRotation);
  const movingLeft = movingPoint.x - movingHalf.halfWidth;
  const movingRight = movingPoint.x + movingHalf.halfWidth;
  const movingTop = movingPoint.y - movingHalf.halfHeight;
  const movingBottom = movingPoint.y + movingHalf.halfHeight;

  const candidatesX: CandidateX[] = [];
  const candidatesY: CandidateY[] = [];

  for (const target of staticFixtures) {
    if (ignoreSet.has(target.id)) {
      continue;
    }

    const targetBounds = getFixtureBounds(target);

    // ── X Axis (Vertical reference lines) ─────────────────────────────

    // 1. Center-to-Center: moving centerX -> target.centerX
    const centerDelta = targetBounds.centerX - movingPoint.x;
    if (Math.abs(centerDelta) <= tolerancePlan) {
      candidatesX.push({
        targetX: targetBounds.centerX,
        guideCoord: targetBounds.centerX,
        type: "center-x",
        delta: centerDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 2. Left-to-Left: moving left edge -> target.left edge
    const leftToLeftDelta = targetBounds.left - movingLeft;
    if (Math.abs(leftToLeftDelta) <= tolerancePlan) {
      candidatesX.push({
        targetX: targetBounds.left + movingHalf.halfWidth,
        guideCoord: targetBounds.left,
        type: "left",
        delta: leftToLeftDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 3. Right-to-Right: moving right edge -> target.right edge
    const rightToRightDelta = targetBounds.right - movingRight;
    if (Math.abs(rightToRightDelta) <= tolerancePlan) {
      candidatesX.push({
        targetX: targetBounds.right - movingHalf.halfWidth,
        guideCoord: targetBounds.right,
        type: "right",
        delta: rightToRightDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 4. Left-to-Right: moving left edge -> target.right edge (adjacent flush)
    const leftToRightDelta = targetBounds.right - movingLeft;
    if (Math.abs(leftToRightDelta) <= tolerancePlan) {
      candidatesX.push({
        targetX: targetBounds.right + movingHalf.halfWidth,
        guideCoord: targetBounds.right,
        type: "left",
        delta: leftToRightDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 5. Right-to-Left: moving right edge -> target.left edge (adjacent flush)
    const rightToLeftDelta = targetBounds.left - movingRight;
    if (Math.abs(rightToLeftDelta) <= tolerancePlan) {
      candidatesX.push({
        targetX: targetBounds.left - movingHalf.halfWidth,
        guideCoord: targetBounds.left,
        type: "right",
        delta: rightToLeftDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // ── Y Axis (Horizontal reference lines) ───────────────────────────

    // 1. Center-to-Center: moving centerY -> target.centerY
    const middleDelta = targetBounds.centerY - movingPoint.y;
    if (Math.abs(middleDelta) <= tolerancePlan) {
      candidatesY.push({
        targetY: targetBounds.centerY,
        guideCoord: targetBounds.centerY,
        type: "center-y",
        delta: middleDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 2. Top-to-Top: moving top edge -> target.top edge
    const topToTopDelta = targetBounds.top - movingTop;
    if (Math.abs(topToTopDelta) <= tolerancePlan) {
      candidatesY.push({
        targetY: targetBounds.top + movingHalf.halfHeight,
        guideCoord: targetBounds.top,
        type: "top",
        delta: topToTopDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 3. Bottom-to-Bottom: moving bottom edge -> target.bottom edge
    const bottomToBottomDelta = targetBounds.bottom - movingBottom;
    if (Math.abs(bottomToBottomDelta) <= tolerancePlan) {
      candidatesY.push({
        targetY: targetBounds.bottom - movingHalf.halfHeight,
        guideCoord: targetBounds.bottom,
        type: "bottom",
        delta: bottomToBottomDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 4. Top-to-Bottom: moving top edge -> target.bottom edge (adjacent flush)
    const topToBottomDelta = targetBounds.bottom - movingTop;
    if (Math.abs(topToBottomDelta) <= tolerancePlan) {
      candidatesY.push({
        targetY: targetBounds.bottom + movingHalf.halfHeight,
        guideCoord: targetBounds.bottom,
        type: "top",
        delta: topToBottomDelta,
        targetFixture: target,
        targetBounds,
      });
    }

    // 5. Bottom-to-Top: moving bottom edge -> target.top edge (adjacent flush)
    const bottomToTopDelta = targetBounds.top - movingBottom;
    if (Math.abs(bottomToTopDelta) <= tolerancePlan) {
      candidatesY.push({
        targetY: targetBounds.top - movingHalf.halfHeight,
        guideCoord: targetBounds.top,
        type: "bottom",
        delta: bottomToTopDelta,
        targetFixture: target,
        targetBounds,
      });
    }
  }

  // ── Select nearest X candidate ─────────────────────────────────────
  let snappedX = false;
  let finalX = movingPoint.x;
  let selectedCandidateX: CandidateX | null = null;

  if (candidatesX.length > 0) {
    candidatesX.sort((a, b) => {
      const diffA = Math.abs(a.delta);
      const diffB = Math.abs(b.delta);
      if (Math.abs(diffA - diffB) > 0.001) {
        return diffA - diffB;
      }
      // Tie breaker: perpendicular distance (Y distance) to moving item
      const distA = Math.abs(a.targetFixture.y - movingPoint.y);
      const distB = Math.abs(b.targetFixture.y - movingPoint.y);
      return distA - distB;
    });

    selectedCandidateX = candidatesX[0];
    if (snapEnabled) {
      finalX = roundPlanCoord(selectedCandidateX.targetX);
      snappedX = true;
    }
  }

  // ── Select nearest Y candidate ─────────────────────────────────────
  let snappedY = false;
  let finalY = movingPoint.y;
  let selectedCandidateY: CandidateY | null = null;

  if (candidatesY.length > 0) {
    candidatesY.sort((a, b) => {
      const diffA = Math.abs(a.delta);
      const diffB = Math.abs(b.delta);
      if (Math.abs(diffA - diffB) > 0.001) {
        return diffA - diffB;
      }
      // Tie breaker: perpendicular distance (X distance) to moving item
      const distA = Math.abs(a.targetFixture.x - movingPoint.x);
      const distB = Math.abs(b.targetFixture.x - movingPoint.x);
      return distA - distB;
    });

    selectedCandidateY = candidatesY[0];
    if (snapEnabled) {
      finalY = roundPlanCoord(selectedCandidateY.targetY);
      snappedY = true;
    }
  }

  // ── Generate reference lines ───────────────────────────────────────
  const guides: AlignmentGuide[] = [];

  // Extension padding past the outermost aligned fixture bounds (in plan units)
  const linePad = 25;

  if (selectedCandidateX) {
    const coord = selectedCandidateX.guideCoord;
    // Collect all candidates matching this exact guide line coordinate
    const matching = candidatesX.filter(
      (c) => Math.abs(c.guideCoord - coord) < 0.001,
    );
    const targetIds = Array.from(new Set(matching.map((m) => m.targetFixture.id)));

    const minY = Math.min(
      finalY - movingHalf.halfHeight,
      ...matching.map((m) => m.targetBounds.top),
    );
    const maxY = Math.max(
      finalY + movingHalf.halfHeight,
      ...matching.map((m) => m.targetBounds.bottom),
    );

    guides.push({
      id: `guide-x-${roundPlanCoord(coord)}`,
      axis: "x",
      type: selectedCandidateX.type,
      coordinate: roundPlanCoord(coord),
      x1: roundPlanCoord(coord),
      y1: roundPlanCoord(minY - linePad),
      x2: roundPlanCoord(coord),
      y2: roundPlanCoord(maxY + linePad),
      targetFixtureIds: targetIds,
    });
  }

  if (selectedCandidateY) {
    const coord = selectedCandidateY.guideCoord;
    const matching = candidatesY.filter(
      (c) => Math.abs(c.guideCoord - coord) < 0.001,
    );
    const targetIds = Array.from(new Set(matching.map((m) => m.targetFixture.id)));

    const minX = Math.min(
      finalX - movingHalf.halfWidth,
      ...matching.map((m) => m.targetBounds.left),
    );
    const maxX = Math.max(
      finalX + movingHalf.halfWidth,
      ...matching.map((m) => m.targetBounds.right),
    );

    guides.push({
      id: `guide-y-${roundPlanCoord(coord)}`,
      axis: "y",
      type: selectedCandidateY.type,
      coordinate: roundPlanCoord(coord),
      x1: roundPlanCoord(minX - linePad),
      y1: roundPlanCoord(coord),
      x2: roundPlanCoord(maxX + linePad),
      y2: roundPlanCoord(coord),
      targetFixtureIds: targetIds,
    });
  }

  return {
    point: { x: finalX, y: finalY },
    snapDelta: {
      dx: roundPlanCoord(finalX - movingPoint.x),
      dy: roundPlanCoord(finalY - movingPoint.y),
    },
    guides,
    snappedX,
    snappedY,
  };
}

