"use client";

import * as React from "react";
import { FixtureSymbol } from "@/components/editor/fixture-symbol";
import { AlignmentToolbar } from "@/components/editor/alignment-toolbar";
import { DraggableToolbar } from "@/components/editor/draggable-toolbar";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import type { UseEditorResult } from "@/hooks/use-editor";
import {
  clientToPlan,
  panBy,
  zoomAt,
  type Viewport,
} from "@/lib/editor/geometry";
import { moveFixtures, updateFixture } from "@/lib/editor/fixture-ops";
import {
  createAreaId,
  getAreaBounds,
  computeResizedAreaRectangle,
  computeMovedAreaRectangle,
  updateArea as updateAreaOp,
} from "@/lib/editor/area-ops";
import {
  snapPointToAreaShapes,
  snapPolygonMoveToAreaShapes,
} from "@/lib/editor/area-snapping";
import { snapLinePoint, snapLineMove } from "@/lib/editor/line-snapping";
import {
  computeSnapAndGuides,
  type AlignmentGuide,
} from "@/lib/editor/snapping";
import {
  getRectangleRadii,
  getRoundedRectPath,
  getPolygonRadii,
  getRoundedPolygonPath,
} from "@/lib/editor/corner-radius";
import {
  a3LegendRect,
  transformFixturesForPlanRectChange,
  transformAreasForPlanRectChange,
  computePlanResizeRect,
  type PlanResizeHandle,
  type Rect,
} from "@/lib/editor/sheet";
import { getDrawingPreviewFilter } from "@/lib/editor/drawing-detection";
import type {
  AreaPoint,
  AreaShape,
  CropBox,
  EditorDoc,
  FixtureId,
  FixtureInstance,
  ResizeHandle,
} from "@/lib/editor/types";
import type { FixtureCatalogEntry } from "@/lib/fixtures/catalog";
import { getCatalogEntry, resolveCatalogWattage } from "@/lib/fixtures/catalog";
import { computeAutomaticFixtureColor, DEFAULT_PALETTE_COLOR } from "@/lib/editor/palette";
import {
  CheckIcon,
  CropIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";

/**
 * The SVG plan workspace.
 *
 * The SVG `viewBox` *is* the viewport, expressed in plan units, so every
 * pointer position converts to stable drawing coordinates regardless of zoom
 * or window size. All interactions (pan, zoom, place, move, marquee) are
 * handled here; document mutation goes through the `useEditor` actions.
 */

interface MoveDrag {
  kind: "move";
  startX: number;
  startY: number;
  rect: DOMRect;
  baseDoc: EditorDoc;
  baseIds: FixtureId[];
  primaryId: FixtureId;
  moved: boolean;
}

interface MoveAreaDrag {
  kind: "move-area";
  startX: number;
  startY: number;
  rect: DOMRect;
  areaId: string;
  initialArea: AreaShape;
  baseDoc: EditorDoc;
  moved: boolean;
}

interface ResizeAreaDrag {
  kind: "resize-area";
  handle: ResizeHandle;
  startX: number;
  startY: number;
  rect: DOMRect;
  areaId: string;
  initialArea: AreaShape;
  baseDoc: EditorDoc;
  moved: boolean;
}

interface DrawRectDrag {
  kind: "draw-rect";
  startX: number;
  startY: number;
  startPlanX: number;
  startPlanY: number;
  rect: DOMRect;
  currentX: number;
  currentY: number;
  moved: boolean;
}

interface CropDrag {
  kind: "crop-drag";
  startX: number;
  startY: number;
  rect: DOMRect;
  currentX: number;
  currentY: number;
  moved: boolean;
}

interface PanDrag {
  kind: "pan";
  startX: number;
  startY: number;
  startView: Viewport;
}

interface MarqueeDrag {
  kind: "marquee";
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  rect: DOMRect;
  additive: boolean;
  moved: boolean;
}

interface VertexPolygonDrag {
  kind: "vertex-polygon";
  areaId: string;
  vertexIndex: number;
  initialPoints: AreaPoint[];
  startX: number;
  startY: number;
  rect: DOMRect;
  baseDoc: EditorDoc;
  moved: boolean;
}

interface DrawLineDrag {
  kind: "draw-line";
  startX: number;
  startY: number;
  startPlanX: number;
  startPlanY: number;
  rect: DOMRect;
  currentX: number;
  currentY: number;
  moved: boolean;
}

interface LineHandleDrag {
  kind: "line-handle";
  areaId: string;
  handleType: "start" | "end";
  startX: number;
  startY: number;
  rect: DOMRect;
  baseDoc: EditorDoc;
  initialArea: AreaShape;
  moved: boolean;
}

interface ResizePlanDrag {
  kind: "resize-plan";
  handle: PlanResizeHandle;
  startX: number;
  startY: number;
  rect: DOMRect;
  initialPlanRect: Rect;
  baseDoc: EditorDoc;
  moved: boolean;
}

interface MovePlanDrag {
  kind: "move-plan";
  startX: number;
  startY: number;
  rect: DOMRect;
  initialPlanRect: Rect;
  baseDoc: EditorDoc;
  moved: boolean;
}

interface RotateFixtureDrag {
  kind: "rotate-fixture";
  fixtureId: FixtureId;
  centerX: number;
  centerY: number;
  rect: DOMRect;
  baseDoc: EditorDoc;
  initialRotation: number;
  currentRotation: number;
  moved: boolean;
}

interface ScaleFixtureDrag {
  kind: "scale-fixture";
  fixtureId: FixtureId;
  centerX: number;
  centerY: number;
  rect: DOMRect;
  baseDoc: EditorDoc;
  initialScale: number;
  currentScale: number;
  baseDistance: number;
  moved: boolean;
}

type Drag =
  | MoveDrag
  | MoveAreaDrag
  | ResizeAreaDrag
  | VertexPolygonDrag
  | DrawRectDrag
  | DrawLineDrag
  | LineHandleDrag
  | ResizePlanDrag
  | MovePlanDrag
  | RotateFixtureDrag
  | ScaleFixtureDrag
  | CropDrag
  | PanDrag
  | MarqueeDrag;

/** Marquee rectangle in plan units (rendered inside the SVG). */
interface MarqueeBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const GHOST_FIXTURE = (
  entry: FixtureCatalogEntry,
  x: number,
  y: number,
  options?: {
    color?: string;
    wattage?: number | null;
    finish?: string;
    cct?: string;
  },
): FixtureInstance => ({
  id: "ghost",
  typeId: entry.id,
  model: entry.model,
  wattage: resolveCatalogWattage(entry, options?.wattage),
  finish: options?.finish?.trim() || "White",
  cct: options?.cct?.trim() || "3000K",
  color: options?.color ?? DEFAULT_PALETTE_COLOR.hex,
  symbol: entry.symbol,
  x,
  y,
});

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}

/** Captures the pointer; synthetic/test pointers may not be capturable. */
function tryCapture(svg: SVGSVGElement, pointerId: number): void {
  try {
    svg.setPointerCapture(pointerId);
  } catch {
    // Ignore: drag still works via the element's pointer listeners.
  }
}

export interface PlanCanvasProps {
  editor: UseEditorResult;
  /** Selected palette entry when the place tool is active. */
  activeEntry: FixtureCatalogEntry | null;
  backgroundOpacity?: number;
  activeAreaColor?: string;
  activeAreaOpacity?: number;
  floorName?: string;
}

export function PlanCanvas({
  editor,
  activeEntry,
  backgroundOpacity = 100,
  activeAreaColor = "#2563EB",
  activeAreaOpacity = 0.18,
  floorName,
}: PlanCanvasProps) {
  const {
    doc,
    selection,
    tool,
    activeWattage,
    placementFinish,
    placementCct,
    viewport,
    contentSize,
    setViewport,
    setContainerSize,
    backgroundUrl,
    backgroundMeta,
    placeFixture,
    beginInteraction,
    previewInteraction,
    commitInteraction,
    cancelInteraction,
    toggleSelection,
    setSelection,
    clearSelection,
    setTool,
    deleteSelection,
    duplicateSelection,
    nudgeSelection,
    undo,
    redo,
    snapEnabled,
    selectedAreaId,
    setSelectedAreaId,
    addArea,
    deleteArea,
    drawingDisplayMode,
    grayscaleIntensity,
    crop,
    applyCrop,
    resetCrop,
    sheetOrientation,
    planRect,
    planSelected,
    setPlanSelected,
    planLocked,
    updatePlanRect,
    calibrating,
    calibrationPoints,
    addCalibrationPoint,
  } = editor;

  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const svgRef = React.useRef<SVGSVGElement | null>(null);
  const dragRef = React.useRef<Drag | null>(null);
  const spaceRef = React.useRef(false);
  const rafIdRef = React.useRef<number | null>(null);
  const pendingMoveRef = React.useRef<{ clientX: number; clientY: number; shiftKey?: boolean } | null>(null);

  React.useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const [marqueeBox, setMarqueeBox] = React.useState<MarqueeBox | null>(null);
  const [ghost, setGhost] = React.useState<{ x: number; y: number } | null>(null);
  const [activeGuides, setActiveGuides] = React.useState<AlignmentGuide[]>([]);
  const [planRectPreview, setPlanRectPreview] = React.useState<Rect | null>(null);
  const activePlanRect = planRectPreview ?? planRect;

  // Phase 8E Drawing Tools State
  const [polyPoints, setPolyPoints] = React.useState<AreaPoint[]>([]);
  const [polyCursor, setPolyCursor] = React.useState<AreaPoint | null>(null);
  const [activeCropDraft, setActiveCropDraft] = React.useState<CropBox | null>(null);
  const [drawRectBox, setDrawRectBox] = React.useState<CropBox | null>(null);
  const [drawLineData, setDrawLineData] = React.useState<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
  } | null>(null);

  const { canCopy, canPaste, copySelected, pasteCopied } = editor;
  React.useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod) {
        const key = e.key.toLowerCase();
        if (key === "z") {
          e.preventDefault();
          if (tool === "area-polygon" && polyPoints.length > 0) {
            setPolyPoints((prev) => prev.slice(0, -1));
            return;
          }
          if (e.shiftKey) {
            redo();
          } else {
            undo();
          }
        } else if (key === "y") {
          e.preventDefault();
          redo();
        } else if (key === "c" && canCopy) {
          e.preventDefault();
          copySelected?.();
        } else if (key === "v" && canPaste) {
          e.preventDefault();
          pasteCopied?.();
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [canCopy, canPaste, copySelected, pasteCopied, polyPoints.length, redo, tool, undo]);

  const finishPolygon = React.useCallback(() => {
    if (polyPoints.length < 3) return;
    const closed = [...polyPoints];
    const bounds = getAreaBounds({
      id: "temp",
      type: "polygon",
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      points: closed,
      color: activeAreaColor,
      opacity: activeAreaOpacity,
    });
    addArea({
      id: createAreaId(),
      type: "polygon",
      points: closed,
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      color: activeAreaColor,
      opacity: activeAreaOpacity,
      polygonRadius: editor.activePolygonRadius,
      polygonRadiusLinked: editor.activePolygonRadiusLinked,
      pointRadii:
        (editor.activePolygonRadius ?? 0) > 0
          ? Array(closed.length).fill(editor.activePolygonRadius ?? 0)
          : undefined,
    });
    setPolyPoints([]);
    setPolyCursor(null);
    setTool("select");
  }, [
    addArea,
    activeAreaColor,
    activeAreaOpacity,
    polyPoints,
    setTool,
    editor.activePolygonRadius,
    editor.activePolygonRadiusLinked,
  ]);

  const handleApplyCrop = React.useCallback(() => {
    if (
      activeCropDraft &&
      activeCropDraft.width >= 10 &&
      activeCropDraft.height >= 10 &&
      activePlanRect &&
      backgroundMeta &&
      backgroundMeta.width > 0 &&
      backgroundMeta.height > 0
    ) {
      const baseW = crop ? crop.width : backgroundMeta.width;
      const baseH = crop ? crop.height : backgroundMeta.height;
      const baseX = crop ? crop.x : 0;
      const baseY = crop ? crop.y : 0;

      const relX = (activeCropDraft.x - activePlanRect.x) / activePlanRect.width;
      const relY = (activeCropDraft.y - activePlanRect.y) / activePlanRect.height;
      const relW = activeCropDraft.width / activePlanRect.width;
      const relH = activeCropDraft.height / activePlanRect.height;

      const nextCrop: CropBox = {
        x: Math.max(0, Math.round(baseX + relX * baseW)),
        y: Math.max(0, Math.round(baseY + relY * baseH)),
        width: Math.min(backgroundMeta.width, Math.max(10, Math.round(relW * baseW))),
        height: Math.min(backgroundMeta.height, Math.max(10, Math.round(relH * baseH))),
      };

      applyCrop(nextCrop, activeCropDraft);
      setActiveCropDraft(null);
      setTool("select");
    }
  }, [activeCropDraft, activePlanRect, applyCrop, backgroundMeta, crop, setTool]);

  const nextAssignedColor = React.useMemo(() => {
    return computeAutomaticFixtureColor({
      existingFixtures: doc.fixtures,
      modelKey: activeEntry?.id ?? activeEntry?.model,
      entry: activeEntry ?? undefined,
      modelColors: doc.modelColors,
    });
  }, [doc.fixtures, doc.modelColors, activeEntry]);

  /* ── Container measurement (drives fit/reset/zoom %) ─────────────────── */

  React.useEffect(() => {
    const element = wrapRef.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) {
        return;
      }
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) {
        setContainerSize({ width, height });
      }
    });
    observer.observe(element);
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setContainerSize({ width: rect.width, height: rect.height });
    }
    return () => observer.disconnect();
  }, [setContainerSize]);

  /* Focus the workspace so shortcuts work right after landing on the page. */
  React.useEffect(() => {
    wrapRef.current?.focus({ preventScroll: true });
  }, []);

  /* ── Wheel zoom at the cursor (non-passive listener required) ────────── */

  React.useEffect(() => {
    const element = wrapRef.current;
    const svg = svgRef.current;
    if (!element || !svg) {
      return;
    }
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = svg.getBoundingClientRect();
      const anchor = clientToPlan(event.clientX, event.clientY, rect, viewport);
      const factor = Math.exp(event.deltaY * 0.0015);
      setViewport(zoomAt(viewport, factor, anchor));
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [viewport, setViewport]);

  /* ── Multi-touch pinch zoom & two-finger pan for tablets and mobile ──── */

  const touchRef = React.useRef<{ dist: number; midX: number; midY: number } | null>(null);

  React.useEffect(() => {
    const element = wrapRef.current;
    const svg = svgRef.current;
    if (!element || !svg) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        touchRef.current = { dist, midX, midY };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && touchRef.current) {
        e.preventDefault();
        const t1 = e.touches[0];
        const t2 = e.touches[1];
        const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
        const midX = (t1.clientX + t2.clientX) / 2;
        const midY = (t1.clientY + t2.clientY) / 2;
        const rect = svg.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const dxPixels = touchRef.current.midX - midX;
        const dyPixels = touchRef.current.midY - midY;

        let factor = 1;
        if (touchRef.current.dist > 0 && dist > 0) {
          factor = touchRef.current.dist / dist;
        }

        const anchor = clientToPlan(midX, midY, rect, viewport);
        let nextVp = panBy(viewport, dxPixels, dyPixels, {
          width: rect.width,
          height: rect.height,
        });
        if (Math.abs(factor - 1) > 0.005) {
          nextVp = zoomAt(nextVp, factor, anchor);
        }
        setViewport(nextVp);
        touchRef.current = { dist, midX, midY };
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        touchRef.current = null;
      }
    };

    element.addEventListener("touchstart", onTouchStart, { passive: false });
    element.addEventListener("touchmove", onTouchMove, { passive: false });
    element.addEventListener("touchend", onTouchEnd);
    element.addEventListener("touchcancel", onTouchEnd);

    return () => {
      element.removeEventListener("touchstart", onTouchStart);
      element.removeEventListener("touchmove", onTouchMove);
      element.removeEventListener("touchend", onTouchEnd);
      element.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [viewport, setViewport]);

  /* ── Helpers ─────────────────────────────────────────────────────────── */

  const svgPoint = React.useCallback(
    (clientX: number, clientY: number) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) {
        return { x: 0, y: 0 };
      }
      return clientToPlan(clientX, clientY, rect, viewport);
    },
    [viewport],
  );

  const fixtureIdFromEvent = (target: EventTarget | null): FixtureId | null => {
    if (!(target instanceof Element)) {
      return null;
    }
    const host = target.closest("[data-fixture-id]");
    return host?.getAttribute("data-fixture-id") ?? null;
  };

  const areaIdFromEvent = (target: EventTarget | null): string | null => {
    if (!(target instanceof Element)) {
      return null;
    }
    const host = target.closest("[data-area-id]");
    return host?.getAttribute("data-area-id") ?? null;
  };

  /* ── Pointer interactions ────────────────────────────────────────────── */

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button === 2) {
      return;
    }
    wrapRef.current?.focus({ preventScroll: true });
    const svg = svgRef.current;
    if (!svg) {
      return;
    }
    const rect = svg.getBoundingClientRect();
    const additive = event.shiftKey || event.metaKey || event.ctrlKey;

    // Pan: middle button, space held, or pan tool.
    if (event.button === 1 || spaceRef.current || tool === "pan") {
      dragRef.current = {
        kind: "pan",
        startX: event.clientX,
        startY: event.clientY,
        startView: viewport,
      };
      tryCapture(svg, event.pointerId);
      return;
    }

    const point = clientToPlan(event.clientX, event.clientY, rect, viewport);

    // Calibration picks two points on the plan before any other interaction.
    if (calibrating) {
      addCalibrationPoint({ x: Math.round(point.x * 100) / 100, y: Math.round(point.y * 100) / 100 });
      return;
    }

    if (tool === "place") {
      if (activeEntry) {
        placeFixture(
          activeEntry,
          ghost ?? point,
          activeWattage ? { wattage: activeWattage } : undefined,
        );
        setActiveGuides([]);
      }
      return;
    }

    // Crop Tool
    if (tool === "crop" && !planLocked) {
      dragRef.current = {
        kind: "crop-drag",
        startX: event.clientX,
        startY: event.clientY,
        rect,
        currentX: event.clientX,
        currentY: event.clientY,
        moved: false,
      };
      setActiveCropDraft({
        x: Math.round(point.x),
        y: Math.round(point.y),
        width: 0,
        height: 0,
      });
      tryCapture(svg, event.pointerId);
      return;
    }

    // Vertex handle click on an existing polygon area takes top priority
    const vertexTarget = (event.target as Element).closest("[data-vertex-index]");
    if (vertexTarget) {
      const vIdx = parseInt(vertexTarget.getAttribute("data-vertex-index") ?? "-1", 10);
      const areaId = areaIdFromEvent(event.target);
      const foundArea = (doc.areas ?? []).find((a) => a.id === areaId);
      if (vIdx >= 0 && foundArea && foundArea.type === "polygon" && foundArea.points) {
        setSelectedAreaId(foundArea.id);
        clearSelection();
        beginInteraction();
        dragRef.current = {
          kind: "vertex-polygon",
          areaId: foundArea.id,
          vertexIndex: vIdx,
          initialPoints: [...foundArea.points],
          startX: event.clientX,
          startY: event.clientY,
          rect,
          baseDoc: doc,
          moved: false,
        };
        tryCapture(svg, event.pointerId);
        return;
      }
    }

    // Resize handle click on an existing rectangle or line area takes top priority
    const handleTarget = (event.target as Element).closest("[data-handle]");
    if (handleTarget) {
      const handle = handleTarget.getAttribute("data-handle");
      const areaId = areaIdFromEvent(event.target);
      const foundArea = (doc.areas ?? []).find((a) => a.id === areaId);
      if (handle && foundArea && foundArea.type === "rectangle") {
        setSelectedAreaId(foundArea.id);
        clearSelection();
        beginInteraction();
        dragRef.current = {
          kind: "resize-area",
          handle: handle as ResizeHandle,
          startX: event.clientX,
          startY: event.clientY,
          rect,
          areaId: foundArea.id,
          initialArea: { ...foundArea },
          baseDoc: doc,
          moved: false,
        };
        tryCapture(svg, event.pointerId);
        return;
      }
      if ((handle === "line-start" || handle === "line-end") && foundArea && foundArea.type === "line") {
        setSelectedAreaId(foundArea.id);
        clearSelection();
        beginInteraction();
        dragRef.current = {
          kind: "line-handle",
          areaId: foundArea.id,
          handleType: handle === "line-start" ? "start" : "end",
          startX: event.clientX,
          startY: event.clientY,
          rect,
          baseDoc: doc,
          initialArea: { ...foundArea },
          moved: false,
        };
        tryCapture(svg, event.pointerId);
        return;
      }
      if (handle === "fixture-rotate") {
        const fixtureId = handleTarget.getAttribute("data-fixture-id") as FixtureId | null;
        const targetFixture = fixtureId ? doc.fixtures.find((f) => f.id === fixtureId) : null;
        if (targetFixture) {
          beginInteraction();
          dragRef.current = {
            kind: "rotate-fixture",
            fixtureId: targetFixture.id,
            centerX: targetFixture.x,
            centerY: targetFixture.y,
            rect,
            baseDoc: doc,
            initialRotation: targetFixture.rotation ?? 0,
            currentRotation: targetFixture.rotation ?? 0,
            moved: false,
          };
          tryCapture(svg, event.pointerId);
          return;
        }
      }
      if (handle === "fixture-scale") {
        const fixtureId = handleTarget.getAttribute("data-fixture-id") as FixtureId | null;
        const targetFixture = fixtureId ? doc.fixtures.find((f) => f.id === fixtureId) : null;
        if (targetFixture) {
          const planPoint = clientToPlan(event.clientX, event.clientY, rect, viewport);
          const initialDist = Math.hypot(planPoint.x - targetFixture.x, planPoint.y - targetFixture.y);
          beginInteraction();
          dragRef.current = {
            kind: "scale-fixture",
            fixtureId: targetFixture.id,
            centerX: targetFixture.x,
            centerY: targetFixture.y,
            rect,
            baseDoc: doc,
            initialScale: targetFixture.scale ?? 1.0,
            currentScale: targetFixture.scale ?? 1.0,
            baseDistance: Math.max(10, initialDist),
            moved: false,
          };
          tryCapture(svg, event.pointerId);
          return;
        }
      }
    }

    // Plan resize handle click on the floor plan takes top priority when plan is selected
    const planHandleTarget = (event.target as Element).closest("[data-plan-handle]");
    if (planHandleTarget && planRect && tool === "select" && !planLocked) {
      const handle = planHandleTarget.getAttribute("data-plan-handle") as "nw" | "ne" | "se" | "sw" | "n" | "s" | "e" | "w";
      clearSelection();
      setSelectedAreaId(null);
      setPlanSelected(true);
      beginInteraction();
      dragRef.current = {
        kind: "resize-plan",
        handle,
        startX: event.clientX,
        startY: event.clientY,
        rect,
        initialPlanRect: { ...planRect },
        baseDoc: doc,
        moved: false,
      };
      tryCapture(svg, event.pointerId);
      return;
    }

    // Area Rectangle Tool
    if (tool === "area-rect") {
      const planPerPixel = rect.width > 0 ? viewport.width / rect.width : 1;
      const snapResult = snapPointToAreaShapes({
        point,
        staticAreas: doc.areas ?? [],
        planPerPixel,
        snapEnabled,
      });
      const startPlanX = snapResult.point.x;
      const startPlanY = snapResult.point.y;
      setActiveGuides(snapResult.guides);

      dragRef.current = {
        kind: "draw-rect",
        startX: event.clientX,
        startY: event.clientY,
        startPlanX,
        startPlanY,
        rect,
        currentX: event.clientX,
        currentY: event.clientY,
        moved: false,
      };
      setDrawRectBox({
        x: startPlanX,
        y: startPlanY,
        width: 0,
        height: 0,
      });
      tryCapture(svg, event.pointerId);
      return;
    }

    // Area Polygon Tool
    if (tool === "area-polygon") {
      const planPerPixel = rect.width > 0 ? viewport.width / rect.width : 1;
      const snapResult = snapPointToAreaShapes({
        point,
        staticAreas: doc.areas ?? [],
        planPerPixel,
        snapEnabled,
      });
      const newPt: AreaPoint = snapResult.point;
      if (polyPoints.length >= 2 && event.detail >= 2) {
        finishPolygon();
        return;
      }
      if (polyPoints.length >= 3) {
        const firstPt = polyPoints[0];
        const distToFirst = Math.hypot(newPt.x - firstPt.x, newPt.y - firstPt.y);
        if (distToFirst <= 16) {
          finishPolygon();
          return;
        }
      }
      setPolyPoints((prev) => [...prev, newPt]);
      return;
    }

    // Line Tool
    if (tool === "line") {
      const planPerPixel = rect.width > 0 ? viewport.width / rect.width : 1;
      const snapStart = snapLinePoint({
        point,
        fixtures: doc.fixtures,
        areas: doc.areas ?? [],
        planPerPixel,
        snapEnabled: !event.shiftKey,
      });
      const startPlanX = snapStart.point.x;
      const startPlanY = snapStart.point.y;
      setActiveGuides(snapStart.guides);
      dragRef.current = {
        kind: "draw-line",
        startX: event.clientX,
        startY: event.clientY,
        startPlanX,
        startPlanY,
        rect,
        currentX: event.clientX,
        currentY: event.clientY,
        moved: false,
      };
      setDrawLineData({
        x1: startPlanX,
        y1: startPlanY,
        x2: startPlanX,
        y2: startPlanY,
      });
      tryCapture(svg, event.pointerId);
      return;
    }

    const fixtureId = fixtureIdFromEvent(event.target);
    if (fixtureId) {
      setSelectedAreaId(null);
      // Compute the resulting selection synchronously for the drag below.
      let baseIds: FixtureId[];
      if (additive) {
        baseIds = selection.includes(fixtureId)
          ? selection.filter((id) => id !== fixtureId)
          : [...selection, fixtureId];
        toggleSelection(fixtureId, true);
      } else {
        baseIds = selection.includes(fixtureId) ? selection : [fixtureId];
        if (!selection.includes(fixtureId)) {
          setSelection([fixtureId]);
        }
      }
      beginInteraction();
      dragRef.current = {
        kind: "move",
        startX: event.clientX,
        startY: event.clientY,
        rect,
        baseDoc: doc,
        baseIds,
        primaryId: baseIds.includes(fixtureId) ? fixtureId : (baseIds[0] ?? fixtureId),
        moved: false,
      };
      tryCapture(svg, event.pointerId);
      return;
    }

    const areaId = areaIdFromEvent(event.target);
    if (areaId) {
      setSelectedAreaId(areaId);
      clearSelection();
      const foundArea = (doc.areas ?? []).find((a) => a.id === areaId);
      if (foundArea) {
        beginInteraction();
        dragRef.current = {
          kind: "move-area",
          startX: event.clientX,
          startY: event.clientY,
          rect,
          areaId,
          initialArea: {
            ...foundArea,
            points: foundArea.points ? [...foundArea.points] : undefined,
          },
          baseDoc: doc,
          moved: false,
        };
        tryCapture(svg, event.pointerId);
      }
      return;
    }

    // Check if clicked directly on the floor-plan image or its border
    const planBodyTarget = (event.target as Element).closest("[data-plan-body]");
    if (planBodyTarget && planRect && tool === "select" && !planLocked) {
      clearSelection();
      setSelectedAreaId(null);
      setPlanSelected(true);
      beginInteraction();
      dragRef.current = {
        kind: "move-plan",
        startX: event.clientX,
        startY: event.clientY,
        rect,
        initialPlanRect: { ...planRect },
        baseDoc: doc,
        moved: false,
      };
      tryCapture(svg, event.pointerId);
      return;
    }

    // Empty space: marquee selection & deselect area and plan.
    setSelectedAreaId(null);
    setPlanSelected(false);
    dragRef.current = {
      kind: "marquee",
      startX: event.clientX,
      startY: event.clientY,
      currentX: event.clientX,
      currentY: event.clientY,
      rect,
      additive,
      moved: false,
    };
    setMarqueeBox({ x: point.x, y: point.y, width: 0, height: 0 });
    tryCapture(svg, event.pointerId);
  };

  const processPointerMove = React.useCallback(
    (clientX: number, clientY: number, shiftKey?: boolean) => {
      const drag = dragRef.current;

      if (!drag) {
        if (calibrating) {
          if (ghost) {
            setGhost(null);
          }
          setActiveGuides((prev) => (prev.length > 0 ? [] : prev));
          return;
        }
        if (tool === "area-polygon") {
          const pt = svgPoint(clientX, clientY);
          const rect = svgRef.current?.getBoundingClientRect();
          if (rect && rect.width > 0) {
            const planPerPixel = viewport.width / rect.width;
            const snapResult = snapPointToAreaShapes({
              point: pt,
              staticAreas: doc.areas ?? [],
              planPerPixel,
              snapEnabled,
            });
            setPolyCursor(snapResult.point);
            setActiveGuides(snapResult.guides);
          } else {
            setPolyCursor({ x: Math.round(pt.x), y: Math.round(pt.y) });
            setActiveGuides([]);
          }
        } else if (tool === "area-rect") {
          const pt = svgPoint(clientX, clientY);
          const rect = svgRef.current?.getBoundingClientRect();
          if (rect && rect.width > 0) {
            const planPerPixel = viewport.width / rect.width;
            const snapResult = snapPointToAreaShapes({
              point: pt,
              staticAreas: doc.areas ?? [],
              planPerPixel,
              snapEnabled,
            });
            setActiveGuides(snapResult.guides);
          }
        } else if (tool === "line") {
          const pt = svgPoint(clientX, clientY);
          const rect = svgRef.current?.getBoundingClientRect();
          if (rect && rect.width > 0) {
            const planPerPixel = viewport.width / rect.width;
            const snapResult = snapLinePoint({
              point: pt,
              fixtures: doc.fixtures,
              areas: doc.areas ?? [],
              planPerPixel,
              snapEnabled,
            });
            setActiveGuides(snapResult.guides);
          } else {
            setActiveGuides((prev) => (prev.length > 0 ? [] : prev));
          }
        } else if (tool === "place" && activeEntry) {
          const rawPoint = svgPoint(clientX, clientY);
          const rect = svgRef.current?.getBoundingClientRect();
          if (rect && rect.width > 0) {
            const planPerPixel = viewport.width / rect.width;
            const snapResult = computeSnapAndGuides({
              movingPoint: rawPoint,
              staticFixtures: doc.fixtures,
              planPerPixel,
              snapEnabled,
              movingSymbol: activeEntry.symbol,
            });
            setGhost((current) =>
              current &&
                Math.abs(current.x - snapResult.point.x) < 0.01 &&
                Math.abs(current.y - snapResult.point.y) < 0.01
                ? current
                : snapResult.point,
            );
            setActiveGuides(snapResult.guides);
          } else {
            setGhost((current) =>
              current &&
                Math.abs(current.x - rawPoint.x) < 0.01 &&
                Math.abs(current.y - rawPoint.y) < 0.01
                ? current
                : rawPoint,
            );
            setActiveGuides((prev) => (prev.length > 0 ? [] : prev));
          }
        } else {
          if (ghost) {
            setGhost(null);
          }
          setActiveGuides((prev) => (prev.length > 0 ? [] : prev));
        }
        return;
      }

      if (drag.kind === "pan") {
        setActiveGuides((prev) => (prev.length > 0 ? [] : prev));
        const dx = clientX - drag.startX;
        const dy = clientY - drag.startY;
        setViewport(panBy(drag.startView, dx, dy, editor.containerSize));
        return;
      }

      if (drag.kind === "draw-rect") {
        drag.currentX = clientX;
        drag.currentY = clientY;
        drag.moved = true;
        const current = clientToPlan(clientX, clientY, drag.rect, viewport);
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        const snapResult = snapPointToAreaShapes({
          point: current,
          staticAreas: doc.areas ?? [],
          planPerPixel,
          snapEnabled,
        });
        const currentPlanX = snapResult.point.x;
        const currentPlanY = snapResult.point.y;
        setActiveGuides(snapResult.guides);

        const x = Math.min(drag.startPlanX, currentPlanX);
        const y = Math.min(drag.startPlanY, currentPlanY);
        const width = Math.abs(currentPlanX - drag.startPlanX);
        const height = Math.abs(currentPlanY - drag.startPlanY);

        setDrawRectBox({
          x,
          y,
          width,
          height,
        });
        return;
      }

      if (drag.kind === "draw-line") {
        drag.currentX = clientX;
        drag.currentY = clientY;
        drag.moved = true;
        const current = clientToPlan(clientX, clientY, drag.rect, viewport);
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        const snapResult = snapLinePoint({
          point: current,
          startPoint: { x: drag.startPlanX, y: drag.startPlanY },
          fixtures: doc.fixtures,
          areas: doc.areas ?? [],
          planPerPixel,
          snapEnabled,
        });
        setDrawLineData({
          x1: drag.startPlanX,
          y1: drag.startPlanY,
          x2: snapResult.point.x,
          y2: snapResult.point.y,
        });
        setActiveGuides(snapResult.guides);
        return;
      }

      if (drag.kind === "crop-drag") {
        drag.currentX = clientX;
        drag.currentY = clientY;
        drag.moved = true;
        const start = clientToPlan(drag.startX, drag.startY, drag.rect, viewport);
        const current = clientToPlan(clientX, clientY, drag.rect, viewport);
        const bounds = activePlanRect ?? { x: 0, y: 0, width: contentSize.width, height: contentSize.height };
        const rawMinX = Math.min(start.x, current.x);
        const rawMinY = Math.min(start.y, current.y);
        const rawMaxX = Math.max(start.x, current.x);
        const rawMaxY = Math.max(start.y, current.y);

        const clampedMinX = Math.max(bounds.x, Math.min(bounds.x + bounds.width, rawMinX));
        const clampedMinY = Math.max(bounds.y, Math.min(bounds.y + bounds.height, rawMinY));
        const clampedMaxX = Math.max(bounds.x, Math.min(bounds.x + bounds.width, rawMaxX));
        const clampedMaxY = Math.max(bounds.y, Math.min(bounds.y + bounds.height, rawMaxY));

        setActiveCropDraft({
          x: Math.round(clampedMinX),
          y: Math.round(clampedMinY),
          width: Math.round(Math.max(0, clampedMaxX - clampedMinX)),
          height: Math.round(Math.max(0, clampedMaxY - clampedMinY)),
        });
        return;
      }

      if (drag.kind === "move-area") {
        const rawDx = ((clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((clientY - drag.startY) / drag.rect.height) * viewport.height;
        if (Math.abs(rawDx) > 1 || Math.abs(rawDy) > 1) {
          drag.moved = true;
        }
        if (drag.moved) {
          const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
          if (drag.initialArea.type === "rectangle") {
            const moved = computeMovedAreaRectangle(
              drag.initialArea,
              rawDx,
              rawDy,
              {
                bounds: contentSize.width > 0 && contentSize.height > 0 ? contentSize : undefined,
                snapEnabled,
                staticAreas: drag.baseDoc.areas ?? [],
                planPerPixel,
              },
            );
            const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, moved);
            previewInteraction(nextDoc);
            setActiveGuides(moved.guides ?? []);
          } else if (drag.initialArea.type === "polygon" && drag.initialArea.points) {
            const moved = snapPolygonMoveToAreaShapes({
              polygon: drag.initialArea,
              dx: rawDx,
              dy: rawDy,
              staticAreas: drag.baseDoc.areas ?? [],
              planPerPixel,
              snapEnabled,
            });
            const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, { points: moved.points });
            previewInteraction(nextDoc);
            setActiveGuides(moved.guides);
          } else if (drag.initialArea.type === "line" && drag.initialArea.points) {
            const moved = snapLineMove({
              line: drag.initialArea,
              dx: rawDx,
              dy: rawDy,
              fixtures: drag.baseDoc.fixtures ?? [],
              staticAreas: drag.baseDoc.areas ?? [],
              planPerPixel,
              snapEnabled,
            });
            const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, { points: moved.points });
            previewInteraction(nextDoc);
            setActiveGuides(moved.guides);
          }
        }
        return;
      }

      if (drag.kind === "line-handle") {
        const rawDx = ((clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((clientY - drag.startY) / drag.rect.height) * viewport.height;
        if (Math.abs(rawDx) > 1 || Math.abs(rawDy) > 1) {
          drag.moved = true;
        }
        if (drag.moved && drag.initialArea.points && drag.initialArea.points.length >= 2) {
          const p0 = drag.initialArea.points[0];
          const p1 = drag.initialArea.points[1];
          const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;

          const unconstrained =
            drag.handleType === "start"
              ? { x: p0.x + rawDx, y: p0.y + rawDy }
              : { x: p1.x + rawDx, y: p1.y + rawDy };
          const fixedPoint = drag.handleType === "start" ? p1 : p0;

          const snapResult = snapLinePoint({
            point: unconstrained,
            startPoint: fixedPoint,
            fixtures: doc.fixtures,
            areas: drag.baseDoc.areas ?? [],
            ignoreAreaId: drag.areaId,
            planPerPixel,
            snapEnabled,
          });

          const newPoints =
            drag.handleType === "start"
              ? [snapResult.point, p1]
              : [p0, snapResult.point];
          const minX = Math.min(newPoints[0].x, newPoints[1].x);
          const minY = Math.min(newPoints[0].y, newPoints[1].y);
          const width = Math.abs(newPoints[0].x - newPoints[1].x);
          const height = Math.abs(newPoints[0].y - newPoints[1].y);
          const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, {
            points: newPoints,
            x: minX,
            y: minY,
            width,
            height,
          });
          previewInteraction(nextDoc);
          setActiveGuides(snapResult.guides);
        }
        return;
      }

      if (drag.kind === "resize-area") {
        const rawDx = ((clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((clientY - drag.startY) / drag.rect.height) * viewport.height;
        if (Math.abs(rawDx) > 1 || Math.abs(rawDy) > 1) {
          drag.moved = true;
        }
        if (drag.moved) {
          const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
          const resized = computeResizedAreaRectangle(
            drag.initialArea,
            drag.handle,
            rawDx,
            rawDy,
            {
              bounds: contentSize.width > 0 && contentSize.height > 0 ? contentSize : undefined,
              snapEnabled,
              staticAreas: drag.baseDoc.areas ?? [],
              planPerPixel,
            },
          );
          const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, resized);
          previewInteraction(nextDoc);
          setActiveGuides(resized.guides ?? []);
        }
        return;
      }

      if (drag.kind === "move-plan") {
        const rawDx = ((clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((clientY - drag.startY) / drag.rect.height) * viewport.height;
        if (Math.abs(rawDx) > 1 || Math.abs(rawDy) > 1) {
          drag.moved = true;
        }
        if (drag.moved) {
          const toRect: Rect = {
            ...drag.initialPlanRect,
            x: Math.round((drag.initialPlanRect.x + rawDx) * 10) / 10,
            y: Math.round((drag.initialPlanRect.y + rawDy) * 10) / 10,
          };
          setPlanRectPreview(toRect);
          const updatedFixtures = transformFixturesForPlanRectChange(
            drag.baseDoc.fixtures,
            drag.initialPlanRect,
            toRect,
          );
          const updatedAreas = transformAreasForPlanRectChange(
            drag.baseDoc.areas ?? [],
            drag.initialPlanRect,
            toRect,
          );
          previewInteraction({
            ...drag.baseDoc,
            fixtures: updatedFixtures,
            areas: updatedAreas,
          });
        }
        return;
      }

      if (drag.kind === "resize-plan") {
        const rawDx = ((clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((clientY - drag.startY) / drag.rect.height) * viewport.height;
        if (Math.abs(rawDx) > 1 || Math.abs(rawDy) > 1) {
          drag.moved = true;
        }
        if (drag.moved) {
          const toRect = computePlanResizeRect(drag.initialPlanRect, drag.handle, rawDx, rawDy);
          setPlanRectPreview(toRect);
          const updatedFixtures = transformFixturesForPlanRectChange(
            drag.baseDoc.fixtures,
            drag.initialPlanRect,
            toRect,
          );
          const updatedAreas = transformAreasForPlanRectChange(
            drag.baseDoc.areas ?? [],
            drag.initialPlanRect,
            toRect,
          );
          previewInteraction({
            ...drag.baseDoc,
            fixtures: updatedFixtures,
            areas: updatedAreas,
          });
        }
        return;
      }

      if (drag.kind === "vertex-polygon") {
        const current = clientToPlan(clientX, clientY, drag.rect, viewport);
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        const snap = snapPointToAreaShapes({
          point: current,
          staticAreas: drag.baseDoc.areas ?? [],
          ignoreAreaId: drag.areaId,
          planPerPixel,
          snapEnabled,
        });
        const movedPoints = drag.initialPoints.map((p, i) =>
          i === drag.vertexIndex ? snap.point : p,
        );
        const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, { points: movedPoints });
        previewInteraction(nextDoc);
        setActiveGuides(snap.guides);
        drag.moved = true;
        return;
      }

      if (drag.kind === "rotate-fixture") {
        drag.moved = true;
        const planPoint = clientToPlan(clientX, clientY, drag.rect, viewport);
        const angleRad = Math.atan2(planPoint.y - drag.centerY, planPoint.x - drag.centerX);
        let deg = Math.round(((angleRad + Math.PI / 2) * 180) / Math.PI);
        deg = ((deg % 360) + 360) % 360;
        if (shiftKey) {
          deg = (Math.round(deg / 15) * 15) % 360;
        }
        drag.currentRotation = deg;
        const nextDoc = updateFixture(drag.baseDoc, drag.fixtureId, { rotation: deg });
        previewInteraction(nextDoc);
        return;
      }

      if (drag.kind === "scale-fixture") {
        drag.moved = true;
        const planPoint = clientToPlan(clientX, clientY, drag.rect, viewport);
        const currentDist = Math.hypot(planPoint.x - drag.centerX, planPoint.y - drag.centerY);
        let newScale = Math.round((drag.initialScale * (currentDist / Math.max(10, drag.baseDistance))) * 100) / 100;
        if (shiftKey) {
          newScale = Math.round(newScale * 10) / 10;
        }
        newScale = Math.max(0.2, Math.min(5.0, newScale));
        drag.currentScale = newScale;
        const nextDoc = updateFixture(drag.baseDoc, drag.fixtureId, { scale: newScale });
        previewInteraction(nextDoc);
        return;
      }

      if (drag.kind === "move") {
        if (
          Math.abs(clientX - drag.startX) > 2 ||
          Math.abs(clientY - drag.startY) > 2
        ) {
          drag.moved = true;
        }
        if (drag.moved && drag.baseIds.length > 0) {
          const rawDx =
            ((clientX - drag.startX) / drag.rect.width) * viewport.width;
          const rawDy =
            ((clientY - drag.startY) / drag.rect.height) * viewport.height;

          const primary = drag.baseDoc.fixtures.find(
            (f) => f.id === drag.primaryId,
          );
          if (primary) {
            const rawTargetX = primary.x + rawDx;
            const rawTargetY = primary.y + rawDy;
            const planPerPixel =
              drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;

            const snapResult = computeSnapAndGuides({
              movingPoint: { x: rawTargetX, y: rawTargetY },
              staticFixtures: drag.baseDoc.fixtures,
              planPerPixel,
              snapEnabled,
              ignoreIds: drag.baseIds,
              movingSymbol: primary.symbol,
            });

            const effectiveDx = snapResult.point.x - primary.x;
            const effectiveDy = snapResult.point.y - primary.y;
            previewInteraction(
              moveFixtures(drag.baseDoc, drag.baseIds, effectiveDx, effectiveDy),
            );
            setActiveGuides(snapResult.guides);
          } else {
            previewInteraction(
              moveFixtures(drag.baseDoc, drag.baseIds, rawDx, rawDy),
            );
            setActiveGuides((prev) => (prev.length > 0 ? [] : prev));
          }
        }
        return;
      }

      // Marquee
      setActiveGuides((prev) => (prev.length > 0 ? [] : prev));
      drag.currentX = clientX;
      drag.currentY = clientY;
      if (
        Math.abs(clientX - drag.startX) > 3 ||
        Math.abs(clientY - drag.startY) > 3
      ) {
        drag.moved = true;
      }
      const start = clientToPlan(drag.startX, drag.startY, drag.rect, viewport);
      const current = clientToPlan(clientX, clientY, drag.rect, viewport);
      setMarqueeBox({
        x: Math.min(start.x, current.x),
        y: Math.min(start.y, current.y),
        width: Math.abs(current.x - start.x),
        height: Math.abs(current.y - start.y),
      });
    },
    [
      activePlanRect,
      activeEntry,
      calibrating,
      contentSize,
      doc.fixtures,
      doc.areas,
      editor.containerSize,
      ghost,
      previewInteraction,
      setViewport,
      snapEnabled,
      svgPoint,
      tool,
      viewport,
    ],
  );

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    pendingMoveRef.current = {
      clientX: event.clientX,
      clientY: event.clientY,
      shiftKey: event.shiftKey,
    };
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        if (pendingMoveRef.current) {
          processPointerMove(
            pendingMoveRef.current.clientX,
            pendingMoveRef.current.clientY,
            pendingMoveRef.current.shiftKey,
          );
        }
      });
    }
  };

  const finishDrag = (event: React.PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const drag = dragRef.current;
    dragRef.current = null;
    pendingMoveRef.current = null;
    setGhost(null);
    setActiveGuides([]);
    try {
      svgRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
    if (!drag) {
      return;
    }

    if (drag.kind === "rotate-fixture") {
      if (cancelled || !drag.moved) {
        cancelInteraction();
      } else {
        const nextDoc = updateFixture(drag.baseDoc, drag.fixtureId, { rotation: drag.currentRotation });
        previewInteraction(nextDoc);
        commitInteraction();
      }
      return;
    }

    if (drag.kind === "scale-fixture") {
      if (cancelled || !drag.moved) {
        cancelInteraction();
      } else {
        const nextDoc = updateFixture(drag.baseDoc, drag.fixtureId, { scale: drag.currentScale });
        previewInteraction(nextDoc);
        commitInteraction();
      }
      return;
    }

    if (drag.kind === "move") {
      if (cancelled || !drag.moved) {
        cancelInteraction();
      } else {
        commitInteraction();
      }
      return;
    }

    if (drag.kind === "move-plan") {
      const wasMoved = drag.moved;
      const currentPreview = planRectPreview;
      setPlanRectPreview(null);
      cancelInteraction();
      if (!cancelled && wasMoved) {
        const rawDx = ((event.clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((event.clientY - drag.startY) / drag.rect.height) * viewport.height;
        const finalToRect: Rect = {
          ...drag.initialPlanRect,
          x: Math.round((drag.initialPlanRect.x + rawDx) * 10) / 10,
          y: Math.round((drag.initialPlanRect.y + rawDy) * 10) / 10,
        };
        updatePlanRect(currentPreview ?? finalToRect, {
          baseDoc: drag.baseDoc,
          fromRect: drag.initialPlanRect,
        });
      }
      return;
    }

    if (drag.kind === "resize-plan") {
      const wasMoved = drag.moved;
      const currentPreview = planRectPreview;
      setPlanRectPreview(null);
      cancelInteraction();
      if (!cancelled && wasMoved) {
        const rawDx = ((event.clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((event.clientY - drag.startY) / drag.rect.height) * viewport.height;
        const finalToRect = computePlanResizeRect(drag.initialPlanRect, drag.handle, rawDx, rawDy);
        updatePlanRect(currentPreview ?? finalToRect, {
          baseDoc: drag.baseDoc,
          fromRect: drag.initialPlanRect,
        });
      }
      return;
    }

    if (drag.kind === "vertex-polygon") {
      setActiveGuides([]);
      if (cancelled || !drag.moved) {
        cancelInteraction();
      } else {
        const current = clientToPlan(event.clientX, event.clientY, drag.rect, viewport);
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        const snap = snapPointToAreaShapes({
          point: current,
          staticAreas: drag.baseDoc.areas ?? [],
          ignoreAreaId: drag.areaId,
          planPerPixel,
          snapEnabled,
        });
        const movedPoints = drag.initialPoints.map((p, i) =>
          i === drag.vertexIndex ? snap.point : p,
        );
        const hasChanged = movedPoints.some(
          (p, idx) =>
            !drag.initialPoints[idx] ||
            p.x !== drag.initialPoints[idx].x ||
            p.y !== drag.initialPoints[idx].y,
        );
        if (!hasChanged) {
          cancelInteraction();
        } else {
          const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, { points: movedPoints });
          previewInteraction(nextDoc);
          commitInteraction();
        }
      }
      return;
    }

    if (drag.kind === "resize-area") {
      setActiveGuides([]);
      if (cancelled || !drag.moved) {
        cancelInteraction();
      } else {
        const rawDx = ((event.clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((event.clientY - drag.startY) / drag.rect.height) * viewport.height;
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        const resized = computeResizedAreaRectangle(
          drag.initialArea,
          drag.handle,
          rawDx,
          rawDy,
          {
            bounds: contentSize.width > 0 && contentSize.height > 0 ? contentSize : undefined,
            snapEnabled,
            staticAreas: drag.baseDoc.areas ?? [],
            planPerPixel,
          },
        );
        const hasChanged =
          resized.x !== drag.initialArea.x ||
          resized.y !== drag.initialArea.y ||
          resized.width !== drag.initialArea.width ||
          resized.height !== drag.initialArea.height;

        if (!hasChanged) {
          cancelInteraction();
        } else {
          const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, resized);
          previewInteraction(nextDoc);
          commitInteraction();
        }
      }
      return;
    }

    if (drag.kind === "move-area") {
      setActiveGuides([]);
      if (cancelled || !drag.moved) {
        cancelInteraction();
      } else {
        const rawDx = ((event.clientX - drag.startX) / drag.rect.width) * viewport.width;
        const rawDy = ((event.clientY - drag.startY) / drag.rect.height) * viewport.height;
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        if (drag.initialArea.type === "rectangle") {
          const moved = computeMovedAreaRectangle(
            drag.initialArea,
            rawDx,
            rawDy,
            {
              bounds: contentSize.width > 0 && contentSize.height > 0 ? contentSize : undefined,
              snapEnabled,
              staticAreas: drag.baseDoc.areas ?? [],
              planPerPixel,
            },
          );
          const hasChanged =
            moved.x !== drag.initialArea.x ||
            moved.y !== drag.initialArea.y ||
            moved.width !== drag.initialArea.width ||
            moved.height !== drag.initialArea.height;

          if (!hasChanged) {
            cancelInteraction();
          } else {
            const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, moved);
            previewInteraction(nextDoc);
            commitInteraction();
          }
        } else if (drag.initialArea.type === "polygon" && drag.initialArea.points) {
          const moved = snapPolygonMoveToAreaShapes({
            polygon: drag.initialArea,
            dx: rawDx,
            dy: rawDy,
            staticAreas: drag.baseDoc.areas ?? [],
            planPerPixel,
            snapEnabled,
          });
          const hasChanged = moved.points.some(
            (p, idx) =>
              !drag.initialArea.points?.[idx] ||
              p.x !== drag.initialArea.points[idx].x ||
              p.y !== drag.initialArea.points[idx].y,
          );
          if (!hasChanged) {
            cancelInteraction();
          } else {
            const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, { points: moved.points });
            previewInteraction(nextDoc);
            commitInteraction();
          }
        } else if (drag.initialArea.type === "line" && drag.initialArea.points) {
          const moved = snapLineMove({
            line: drag.initialArea,
            dx: rawDx,
            dy: rawDy,
            fixtures: drag.baseDoc.fixtures ?? [],
            staticAreas: drag.baseDoc.areas ?? [],
            planPerPixel,
            snapEnabled,
          });
          const minX = Math.min(moved.points[0].x, moved.points[1].x);
          const minY = Math.min(moved.points[0].y, moved.points[1].y);
          const width = Math.abs(moved.points[0].x - moved.points[1].x);
          const height = Math.abs(moved.points[0].y - moved.points[1].y);
          const hasChanged =
            minX !== drag.initialArea.x ||
            minY !== drag.initialArea.y ||
            width !== drag.initialArea.width ||
            height !== drag.initialArea.height ||
            moved.points.some(
              (p, idx) =>
                !drag.initialArea.points?.[idx] ||
                p.x !== drag.initialArea.points[idx].x ||
                p.y !== drag.initialArea.points[idx].y,
            );
          if (!hasChanged) {
            cancelInteraction();
          } else {
            const nextDoc = updateAreaOp(drag.baseDoc, drag.areaId, {
              points: moved.points,
              x: minX,
              y: minY,
              width,
              height,
            });
            previewInteraction(nextDoc);
            commitInteraction();
          }
        } else {
          cancelInteraction();
        }
      }
      return;
    }

    if (drag.kind === "line-handle") {
      setActiveGuides([]);
      if (cancelled || !drag.moved) {
        cancelInteraction();
      } else {
        commitInteraction();
      }
      return;
    }

    if (drag.kind === "draw-line") {
      setDrawLineData(null);
      setActiveGuides([]);
      if (!cancelled) {
        const current = clientToPlan(event.clientX, event.clientY, drag.rect, viewport);
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        const snapResult = snapLinePoint({
          point: current,
          startPoint: { x: drag.startPlanX, y: drag.startPlanY },
          fixtures: doc.fixtures,
          areas: doc.areas ?? [],
          planPerPixel,
          snapEnabled: !event.shiftKey,
        });
        const finalEndX = snapResult.point.x;
        const finalEndY = snapResult.point.y;
        const dx = finalEndX - drag.startPlanX;
        const dy = finalEndY - drag.startPlanY;
        const length = Math.hypot(dx, dy);
        if (length >= 5) {
          const strokeW = editor.activeLineThickness ?? 3;
          const minX = Math.min(drag.startPlanX, finalEndX);
          const minY = Math.min(drag.startPlanY, finalEndY);
          const newLineArea: AreaShape = {
            id: createAreaId(),
            type: "line",
            x: minX,
            y: minY,
            width: Math.abs(dx),
            height: Math.abs(dy),
            points: [
              { x: drag.startPlanX, y: drag.startPlanY },
              { x: finalEndX, y: finalEndY },
            ],
            color: activeAreaColor,
            opacity: 1.0,
            strokeWidth: strokeW,
            strokeOpacity: 1.0,
            fixtureIds: [],
          };
          addArea(newLineArea);
          setSelectedAreaId(newLineArea.id);
          setTool("select");
        }
      }
      return;
    }

    if (drag.kind === "draw-rect") {
      setDrawRectBox(null);
      setActiveGuides([]);
      if (!cancelled) {
        const current = clientToPlan(event.clientX, event.clientY, drag.rect, viewport);
        const planPerPixel = drag.rect.width > 0 ? viewport.width / drag.rect.width : 1;
        const snapResult = snapPointToAreaShapes({
          point: current,
          staticAreas: doc.areas ?? [],
          planPerPixel,
          snapEnabled,
        });
        const currentPlanX = snapResult.point.x;
        const currentPlanY = snapResult.point.y;

        const x = Math.min(drag.startPlanX, currentPlanX);
        const y = Math.min(drag.startPlanY, currentPlanY);
        const width = Math.abs(currentPlanX - drag.startPlanX);
        const height = Math.abs(currentPlanY - drag.startPlanY);

        if (width >= 10 && height >= 10) {
          const newArea: AreaShape = {
            id: createAreaId(),
            type: "rectangle",
            x,
            y,
            width,
            height,
            color: activeAreaColor,
            opacity: activeAreaOpacity,
            strokeWidth: 0,
            strokeOpacity: 0,
            fixtureIds: [],
            borderRadius: editor.activeRectangleRadius,
            radiusLinked: editor.activeRectangleRadiusLinked,
            cornerRadii: editor.activeRectangleRadii
              ? { ...editor.activeRectangleRadii }
              : undefined,
          };
          addArea(newArea);
          setSelectedAreaId(newArea.id);
          setTool("select");
        }
      }
      return;
    }

    if (drag.kind === "crop-drag") {
      // Crop defined, leaves activeCrop on screen for user to review and apply
      return;
    }

    if (drag.kind === "marquee") {
      setMarqueeBox(null);
      if (cancelled) {
        return;
      }
      if (!drag.moved) {
        if (!drag.additive) {
          clearSelection();
        }
        return;
      }
      const rect = drag.rect;
      const a = clientToPlan(
        Math.min(drag.startX, drag.currentX),
        Math.min(drag.startY, drag.currentY),
        rect,
        viewport,
      );
      const b = clientToPlan(
        Math.max(drag.startX, drag.currentX),
        Math.max(drag.startY, drag.currentY),
        rect,
        viewport,
      );
      const pad = 14; // catch symbols whose centre sits just outside the box
      const hits = doc.fixtures
        .filter(
          (fixture) =>
            fixture.x >= a.x - pad &&
            fixture.x <= b.x + pad &&
            fixture.y >= a.y - pad &&
            fixture.y <= b.y + pad,
        )
        .map((fixture) => fixture.id);
      if (drag.additive) {
        const merged = new Set([...selection, ...hits]);
        setSelection([...merged]);
      } else {
        setSelection(hits);
      }
    }
  };

  /* ── Keyboard (scoped to the focused workspace) ──────────────────────── */

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isEditableTarget(event.target)) {
      return;
    }
    const mod = event.ctrlKey || event.metaKey;

    if (event.key === " ") {
      spaceRef.current = true;
      event.preventDefault();
      return;
    }

    if (mod) {
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (tool === "area-polygon" && polyPoints.length > 0) {
          setPolyPoints((prev) => prev.slice(0, -1));
          return;
        }
        if (event.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if (key === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (key === "d") {
        event.preventDefault();
        duplicateSelection();
        return;
      }
      if (key === "a") {
        event.preventDefault();
        setSelection(doc.fixtures.map((fixture) => fixture.id));
        return;
      }
      if (key === "c") {
        event.preventDefault();
        editor.copySelected?.();
        return;
      }
      if (key === "v") {
        event.preventDefault();
        editor.pasteCopied?.();
        return;
      }
    }

    switch (event.key) {
      case "Delete":
      case "Backspace":
        event.preventDefault();
        if (selection.length > 0) {
          deleteSelection();
        } else if (selectedAreaId) {
          deleteArea(selectedAreaId);
          setSelectedAreaId(null);
        }
        return;
      case "Escape":
        event.preventDefault();
        if (polyPoints.length > 0) {
          setPolyPoints([]);
          setPolyCursor(null);
        }
        if (tool === "crop") {
          setActiveCropDraft(null);
        }
        setTool("select");
        clearSelection();
        setSelectedAreaId(null);
        setDrawRectBox(null);
        setGhost(null);
        setActiveGuides([]);
        return;
      case "ArrowUp":
        event.preventDefault();
        nudgeSelection("up", event.shiftKey ? 10 : 1);
        return;
      case "ArrowDown":
        event.preventDefault();
        nudgeSelection("down", event.shiftKey ? 10 : 1);
        return;
      case "ArrowLeft":
        event.preventDefault();
        nudgeSelection("left", event.shiftKey ? 10 : 1);
        return;
      case "ArrowRight":
        event.preventDefault();
        nudgeSelection("right", event.shiftKey ? 10 : 1);
        return;
      default:
        break;
    }

    if (!mod && !event.altKey) {
      const key = event.key.toLowerCase();
      if (key === "v") {
        setTool("select");
      } else if (key === "h") {
        setTool("pan");
      }
    }
  };

  const onKeyUp = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === " ") {
      spaceRef.current = false;
    }
  };

  /* ── Render ──────────────────────────────────────────────────────────── */

  const selectionSet = React.useMemo(() => new Set(selection), [selection]);
  const cursor = calibrating
    ? "crosshair"
    : tool === "pan"
      ? "grab"
      : tool === "place"
        ? "crosshair"
        : "default";

  const showEmptyHint =
    doc.fixtures.length === 0 && !backgroundUrl && marqueeBox === null;

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      role="application"
      aria-label="Lighting plan canvas"
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      onBlur={() => {
        spaceRef.current = false;
      }}
      className="relative h-full w-full overflow-hidden bg-white outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 focus-visible:ring-inset"
      style={{ cursor }}
    >
      <svg
        ref={svgRef}
        className="absolute inset-0 h-full w-full touch-none select-none"
        viewBox={`${viewport.x} ${viewport.y} ${viewport.width} ${viewport.height}`}
        preserveAspectRatio="none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => finishDrag(event, false)}
        onPointerCancel={(event) => finishDrag(event, true)}
        onPointerLeave={() => {
          if (tool === "place") {
            setGhost(null);
          }
          setActiveGuides([]);
        }}
        onDragOver={(event) => {
          if (
            event.dataTransfer.types.includes("application/json") ||
            event.dataTransfer.types.includes("text/plain")
          ) {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          const svg = svgRef.current;
          if (!svg) return;
          const raw =
            event.dataTransfer.getData("application/json") ||
            event.dataTransfer.getData("text/plain");
          if (!raw) return;
          try {
            const data = JSON.parse(raw);
            const entryId =
              data?.type === "fixture-drag"
                ? data.entryId
                : typeof data?.id === "string"
                  ? data.id
                  : null;
            if (!entryId) return;
            const entry = getCatalogEntry(entryId);
            if (entry) {
              const rect = svg.getBoundingClientRect();
              const point = clientToPlan(event.clientX, event.clientY, rect, viewport);
              const planPerPixel = rect.width > 0 ? viewport.width / rect.width : 1;
              const snapResult = computeSnapAndGuides({
                movingPoint: point,
                staticFixtures: doc.fixtures,
                planPerPixel,
                snapEnabled,
                movingSymbol: entry.symbol,
              });
              const droppedWattage =
                typeof data?.wattage === "number" && data.wattage > 0
                  ? data.wattage
                  : activeWattage ?? undefined;
              placeFixture(
                entry,
                snapResult.point,
                droppedWattage ? { wattage: droppedWattage } : undefined,
              );
              setActiveGuides([]);
            }
          } catch (err) {
            console.warn("Could not handle dropped fixture:", err);
          }
        }}
      >
        {/* Workspace outside the A3 sheet — visually distinct from the paper. */}
        <rect
          data-testid="drawing-canvas-outside"
          x={viewport.x}
          y={viewport.y}
          width={viewport.width}
          height={viewport.height}
          fill="#E9ECF1"
          pointerEvents="none"
        />

        {/* Fixed A3 sheet (white paper). Dimensions never change with zoom. */}
        <rect
          data-testid="drawing-canvas-white-backing"
          x={0}
          y={0}
          width={contentSize.width}
          height={contentSize.height}
          fill="#FFFFFF"
        />
        <rect
          data-testid="a3-sheet-border"
          x={0.5}
          y={0.5}
          width={Math.max(contentSize.width - 1, 1)}
          height={Math.max(contentSize.height - 1, 1)}
          fill="none"
          stroke="#94A3B8"
          strokeWidth={1}
          pointerEvents="none"
        />
        <text
          data-testid="a3-sheet-label"
          x={contentSize.width / 2}
          y={contentSize.height + 26}
          textAnchor="middle"
          className="fill-slate-500 text-[10px] font-medium"
          pointerEvents="none"
        >
          {`A3 · ${sheetOrientation === "portrait" ? "297 × 420" : "420 × 297"} mm`}
        </text>

        {/* Page Title & Divider line across A3 sheet matching PDF/PPTX layout */}
        <g data-testid="a3-page-header" pointerEvents="none">
          <text
            data-testid="a3-page-title"
            x={60}
            y={64}
            fill="#111827"
            fontSize={14}
            fontWeight="bold"
            letterSpacing={0.5}
          >
            {`LIGHTING LAYOUT PLAN – ${(floorName || "FLOOR PLAN").trim().toUpperCase()}`}
          </text>
          <line
            x1={60}
            y1={80}
            x2={contentSize.width - 60}
            y2={80}
            stroke="#E5E7EB"
            strokeWidth={1.5}
          />
        </g>

        {/* Reserved FIXTURE LEGEND area on A3 sheet */}
        {(() => {
          const legend = a3LegendRect(sheetOrientation);
          const legendModels: { model: string; color: string }[] = [];
          const seen = new Set<string>();
          for (const f of doc.fixtures) {
            const m = f.model || "Unknown Fixture";
            if (!seen.has(m)) {
              seen.add(m);
              legendModels.push({ model: m, color: f.color });
            }
          }
          return (
            <g data-testid="reserved-fixture-legend" pointerEvents="none">
              <rect
                data-testid="legend-background"
                x={legend.x}
                y={legend.y}
                width={legend.width}
                height={legend.height}
                fill="#FFFFFF"
                stroke="#E5E7EB"
                strokeWidth={1.5}
                rx={4}
              />
              <text
                data-testid="legend-header-title"
                x={legend.x + 16}
                y={legend.y + 26}
                fill="#D97706"
                fontSize={12}
                fontWeight="bold"
                letterSpacing={0.8}
              >
                FIXTURE LEGEND
              </text>
              {legendModels.length === 0 ? (
                <text
                  x={legend.x + 16}
                  y={legend.y + 60}
                  fill="#9CA3AF"
                  fontSize={11}
                  fontStyle="italic"
                >
                  No fixtures placed yet
                </text>
              ) : (
                legendModels.slice(0, 24).map((item, idx) => {
                  const itemY = legend.y + 44 + idx * 28;
                  return (
                    <g key={item.model + idx} data-testid={`legend-item-${idx}`}>
                      <rect
                        x={legend.x + 16}
                        y={itemY}
                        width={36}
                        height={16}
                        fill={item.color}
                        fillOpacity={0.25}
                        rx={2}
                      />
                      <circle
                        cx={legend.x + 16 + 18}
                        cy={itemY + 8}
                        r={5}
                        fill={item.color}
                      />
                      <text
                        x={legend.x + 60}
                        y={itemY + 12}
                        fill="#374151"
                        fontSize={11}
                        fontWeight="500"
                      >
                        {item.model.length > 18 ? item.model.slice(0, 17) + "…" : item.model}
                      </text>
                    </g>
                  );
                })
              )}
            </g>
          );
        })()}

        {/* Imported drawing placed inside the A3 sheet drawing area. */}
        {backgroundUrl && activePlanRect && (
          <svg
            data-testid="drawing-plan-image-svg"
            x={activePlanRect.x}
            y={activePlanRect.y}
            width={activePlanRect.width}
            height={activePlanRect.height}
            viewBox={
              crop && crop.width > 0 && crop.height > 0
                ? `${crop.x} ${crop.y} ${crop.width} ${crop.height}`
                : `0 0 ${backgroundMeta?.width ?? activePlanRect.width} ${backgroundMeta?.height ?? activePlanRect.height}`
            }
            preserveAspectRatio="none"
            overflow="hidden"
            pointerEvents="none"
          >
            <image
              href={backgroundUrl}
              x={0}
              y={0}
              width={backgroundMeta?.width ?? activePlanRect.width}
              height={backgroundMeta?.height ?? activePlanRect.height}
              opacity={backgroundOpacity / 100}
              preserveAspectRatio="none"
              style={{
                filter: getDrawingPreviewFilter({
                  isBw: drawingDisplayMode === "bw",
                  grayscaleIntensity,
                }),
              }}
            />
          </svg>
        )}
        {activePlanRect && (
          <rect
            data-plan-body="true"
            data-testid="drawing-plan-frame"
            x={activePlanRect.x}
            y={activePlanRect.y}
            width={activePlanRect.width}
            height={activePlanRect.height}
            fill="transparent"
            stroke={planSelected && !planLocked ? "#3B82F6" : "#D0D5DD"}
            strokeWidth={planSelected && !planLocked ? 2 : 1}
            strokeDasharray={planSelected && !planLocked ? undefined : "6 5"}
            style={{
              cursor: planLocked
                ? "default"
                : tool === "select"
                  ? (planSelected ? "move" : "pointer")
                  : "default",
              pointerEvents: tool === "select" && !planLocked ? "all" : "none",
            }}
          />
        )}

        {/* Plan Locked Indicator Badge */}
        {planLocked && activePlanRect && (
          <g data-testid="plan-locked-indicator" pointerEvents="none">
            <rect
              x={activePlanRect.x + 8}
              y={activePlanRect.y + 8}
              width={88}
              height={20}
              rx={4}
              fill="#1E293B"
              fillOpacity={0.88}
            />
            <text
              x={activePlanRect.x + 52}
              y={activePlanRect.y + 22}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize={10}
              fontWeight="600"
              fontFamily="sans-serif"
            >
              🔒 Plan Locked
            </text>
          </g>
        )}

        {/* Plan selection handles and dimensions when plan is selected in Select mode */}
        {planSelected && activePlanRect && tool === "select" && !planLocked && (
          <g data-testid="plan-selection-handles">
            {/* Dimension readout tag */}
            <g pointerEvents="none">
              <rect
                x={activePlanRect.x}
                y={activePlanRect.y - 22}
                width={96}
                height={18}
                rx={3}
                fill="#1E293B"
                fillOpacity={0.88}
              />
              <text
                x={activePlanRect.x + 48}
                y={activePlanRect.y - 9}
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize={10}
                fontFamily="monospace"
                fontWeight="bold"
              >
                {`${Math.round(activePlanRect.width)} × ${Math.round(activePlanRect.height)}`}
              </text>
            </g>

            {/* 8 Plan resize handles (4 corners + 4 edge midpoints) */}
            {([
              { id: "nw", x: activePlanRect.x, y: activePlanRect.y, cursor: "nwse-resize" },
              { id: "n", x: activePlanRect.x + activePlanRect.width / 2, y: activePlanRect.y, cursor: "ns-resize" },
              { id: "ne", x: activePlanRect.x + activePlanRect.width, y: activePlanRect.y, cursor: "nesw-resize" },
              { id: "e", x: activePlanRect.x + activePlanRect.width, y: activePlanRect.y + activePlanRect.height / 2, cursor: "ew-resize" },
              { id: "se", x: activePlanRect.x + activePlanRect.width, y: activePlanRect.y + activePlanRect.height, cursor: "nwse-resize" },
              { id: "s", x: activePlanRect.x + activePlanRect.width / 2, y: activePlanRect.y + activePlanRect.height, cursor: "ns-resize" },
              { id: "sw", x: activePlanRect.x, y: activePlanRect.y + activePlanRect.height, cursor: "nesw-resize" },
              { id: "w", x: activePlanRect.x, y: activePlanRect.y + activePlanRect.height / 2, cursor: "ew-resize" },
            ] as const).map((h) => {
              const zoomScale = viewport.width / Math.max(1, editor.containerSize.width || 1000);
              const handleSize = Math.max(8, Math.min(22, 10 * zoomScale));
              const half = handleSize / 2;
              return (
                <g
                  key={h.id}
                  data-plan-handle={h.id}
                  data-testid={`plan-handle-${h.id}`}
                  style={{ cursor: h.cursor }}
                >
                  <rect
                    x={h.x - half * 1.5}
                    y={h.y - half * 1.5}
                    width={handleSize * 1.5}
                    height={handleSize * 1.5}
                    fill="transparent"
                  />
                  <rect
                    x={h.x - half}
                    y={h.y - half}
                    width={handleSize}
                    height={handleSize}
                    fill="#FFFFFF"
                    stroke="#2563EB"
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </g>
        )}

        {/* Real-world calibration overlay: the two picked reference points. */}
        {calibrating && (
          <g data-testid="calibration-overlay" pointerEvents="none">
            {calibrationPoints.length === 2 && (
              <line
                data-testid="calibration-line"
                x1={calibrationPoints[0].x}
                y1={calibrationPoints[0].y}
                x2={calibrationPoints[1].x}
                y2={calibrationPoints[1].y}
                stroke="#F59E0B"
                strokeWidth={Math.max(1, viewport.width / 800)}
                strokeDasharray={`${Math.max(4, viewport.width / 150)} ${Math.max(3, viewport.width / 220)}`}
              />
            )}
            {calibrationPoints.map((point, index) => (
              <g key={index} data-testid={`calibration-point-${index}`}>
                <circle
                  cx={point.x}
                  cy={point.y}
                  r={Math.max(4, viewport.width / 140)}
                  fill="#F59E0B"
                  fillOpacity={0.25}
                  stroke="#B45309"
                  strokeWidth={Math.max(1, viewport.width / 900)}
                />
                <circle cx={point.x} cy={point.y} r={Math.max(1.5, viewport.width / 500)} fill="#B45309" />
              </g>
            ))}
          </g>
        )}

        {/* ── Area marking layer — above drawing, below fixtures ──────── */}
        <g data-testid="area-shapes-layer">
          {(doc.areas ?? []).map((area) => {
            const isSelected = selectedAreaId === area.id;
            const zoomScale = viewport.width / Math.max(1, editor.containerSize.width || 1000);
            const handleSize = Math.max(7, Math.min(20, 8 * zoomScale));
            const halfH = handleSize / 2;

            if (area.type === "rectangle") {
              const handles: Array<{ id: ResizeHandle; x: number; y: number; cursor: string }> = [
                { id: "nw", x: area.x, y: area.y, cursor: "nwse-resize" },
                { id: "n", x: area.x + area.width / 2, y: area.y, cursor: "ns-resize" },
                { id: "ne", x: area.x + area.width, y: area.y, cursor: "nesw-resize" },
                { id: "e", x: area.x + area.width, y: area.y + area.height / 2, cursor: "ew-resize" },
                { id: "se", x: area.x + area.width, y: area.y + area.height, cursor: "nwse-resize" },
                { id: "s", x: area.x + area.width / 2, y: area.y + area.height, cursor: "ns-resize" },
                { id: "sw", x: area.x, y: area.y + area.height, cursor: "nesw-resize" },
                { id: "w", x: area.x, y: area.y + area.height / 2, cursor: "ew-resize" },
              ];

              const radii = getRectangleRadii(area);
              const isUniform =
                radii.tl === radii.tr && radii.tr === radii.br && radii.br === radii.bl;

              return (
                <g key={area.id} data-area-id={area.id}>
                  {isUniform ? (
                    <rect
                      data-testid={`area-rect-${area.id}`}
                      x={area.x}
                      y={area.y}
                      width={area.width}
                      height={area.height}
                      rx={radii.tl > 0 ? radii.tl : undefined}
                      ry={radii.tl > 0 ? radii.tl : undefined}
                      fill={area.color}
                      fillOpacity={area.opacity}
                      stroke={isSelected ? "#F59E0B" : "none"}
                      strokeWidth={isSelected ? 2 : 0}
                      strokeOpacity={isSelected ? 1 : 0}
                      strokeDasharray={isSelected ? "4 3" : undefined}
                      vectorEffect="non-scaling-stroke"
                      style={{ cursor: isSelected ? "move" : "pointer" }}
                    />
                  ) : (
                    <path
                      data-testid={`area-rect-${area.id}`}
                      d={getRoundedRectPath(area.x, area.y, area.width, area.height, radii)}
                      fill={area.color}
                      fillOpacity={area.opacity}
                      stroke={isSelected ? "#F59E0B" : "none"}
                      strokeWidth={isSelected ? 2 : 0}
                      strokeOpacity={isSelected ? 1 : 0}
                      strokeDasharray={isSelected ? "4 3" : undefined}
                      vectorEffect="non-scaling-stroke"
                      style={{ cursor: isSelected ? "move" : "pointer" }}
                    />
                  )}
                  {isSelected && (
                    <>
                      {/* 8 Resizing Handles */}
                      {handles.map((h) => (
                        <g
                          key={h.id}
                          data-handle={h.id}
                          data-area-id={area.id}
                          style={{ cursor: h.cursor }}
                        >
                          {/* Expanded hit target for comfortable dragging at any zoom */}
                          <rect
                            x={h.x - handleSize}
                            y={h.y - handleSize}
                            width={handleSize * 2}
                            height={handleSize * 2}
                            fill="transparent"
                          />
                          {/* Visible handle */}
                          <rect
                            data-testid={`area-resize-${h.id}`}
                            x={h.x - halfH}
                            y={h.y - halfH}
                            width={handleSize}
                            height={handleSize}
                            fill="#FFFFFF"
                            stroke="#F59E0B"
                            strokeWidth={1.5}
                            vectorEffect="non-scaling-stroke"
                          />
                        </g>
                      ))}

                      {/* Dimension readout badge */}
                      <g pointerEvents="none">
                        <rect
                          x={area.x + area.width / 2 - 42 * zoomScale}
                          y={area.y - 20 * zoomScale}
                          width={84 * zoomScale}
                          height={16 * zoomScale}
                          rx={3 * zoomScale}
                          fill="#0F172A"
                          fillOpacity={0.88}
                        />
                        <text
                          x={area.x + area.width / 2}
                          y={area.y - 8 * zoomScale}
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize={9 * zoomScale}
                          fontWeight="bold"
                          fontFamily="monospace"
                        >
                          {`${Math.round(area.width)} × ${Math.round(area.height)} px`}
                        </text>
                      </g>
                    </>
                  )}
                  {area.name && (
                    <text
                      x={area.x + 8}
                      y={area.y + 16}
                      fill={area.color}
                      fontSize={11}
                      fontWeight="bold"
                      pointerEvents="none"
                    >
                      {area.name}
                    </text>
                  )}
                </g>
              );
            }

            if (area.type === "line") {
              const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
              const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
              const strokeW = area.strokeWidth || 3;
              return (
                <g key={area.id} data-area-id={area.id} className="cursor-pointer">
                  {/* Expanded hit target for selection */}
                  <line
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke="transparent"
                    strokeWidth={Math.max(16, strokeW + 12)}
                    strokeLinecap="round"
                    style={{ cursor: isSelected ? "move" : "pointer" }}
                  />
                  <line
                    data-testid={`area-line-${area.id}`}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={area.color}
                    strokeWidth={strokeW}
                    strokeOpacity={area.opacity}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    style={{ cursor: isSelected ? "move" : "pointer" }}
                  />
                  {isSelected && (
                    <>
                      <line
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#F59E0B"
                        strokeWidth={strokeW + 4}
                        strokeOpacity={0.6}
                        strokeDasharray="4 3"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        pointerEvents="none"
                      />
                      <g data-handle="line-start" data-area-id={area.id} style={{ cursor: "crosshair" }}>
                        <circle cx={p1.x} cy={p1.y} r={handleSize} fill="transparent" />
                        <circle
                          data-testid="line-handle-start"
                          cx={p1.x}
                          cy={p1.y}
                          r={Math.max(3.5, 4 * zoomScale)}
                          fill="#FFFFFF"
                          stroke="#F59E0B"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                      <g data-handle="line-end" data-area-id={area.id} style={{ cursor: "crosshair" }}>
                        <circle cx={p2.x} cy={p2.y} r={handleSize} fill="transparent" />
                        <circle
                          data-testid="line-handle-end"
                          cx={p2.x}
                          cy={p2.y}
                          r={Math.max(3.5, 4 * zoomScale)}
                          fill="#FFFFFF"
                          stroke="#F59E0B"
                          strokeWidth={1.5}
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    </>
                  )}
                  {area.name && (
                    <text
                      x={Math.min(p1.x, p2.x) + 8}
                      y={Math.min(p1.y, p2.y) - 6}
                      fill={area.color}
                      fontSize={11}
                      fontWeight="bold"
                      pointerEvents="none"
                    >
                      {area.name}
                    </text>
                  )}
                </g>
              );
            }

            // Polygon
            const polyRadii = getPolygonRadii(area);
            const hasPolyRounding = polyRadii.some((r) => r > 0) && (area.points?.length ?? 0) >= 3;
            const polyRoundedPath =
              hasPolyRounding && area.points ? getRoundedPolygonPath(area.points, polyRadii) : "";
            const pointsStr = (area.points ?? []).map((p) => `${p.x},${p.y}`).join(" ");
            return (
              <g key={area.id} data-area-id={area.id} className="cursor-pointer">
                {hasPolyRounding ? (
                  <path
                    data-testid={`area-polygon-${area.id}`}
                    d={polyRoundedPath}
                    fill={area.color}
                    fillOpacity={area.opacity}
                    stroke={isSelected ? "#F59E0B" : "none"}
                    strokeWidth={isSelected ? 2 : 0}
                    strokeOpacity={isSelected ? 1 : 0}
                    strokeDasharray={isSelected ? "4 3" : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                ) : (
                  <polygon
                    data-testid={`area-polygon-${area.id}`}
                    points={pointsStr}
                    fill={area.color}
                    fillOpacity={area.opacity}
                    stroke={isSelected ? "#F59E0B" : "none"}
                    strokeWidth={isSelected ? 2 : 0}
                    strokeOpacity={isSelected ? 1 : 0}
                    strokeDasharray={isSelected ? "4 3" : undefined}
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {isSelected &&
                  (area.points ?? []).map((p, idx) => (
                    <g
                      key={idx}
                      data-vertex-index={idx}
                      data-area-id={area.id}
                      style={{ cursor: "crosshair" }}
                    >
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={handleSize}
                        fill="transparent"
                      />
                      <circle
                        data-testid={`polygon-vertex-${idx}`}
                        cx={p.x}
                        cy={p.y}
                        r={Math.max(3.5, 4 * zoomScale)}
                        fill="#FFFFFF"
                        stroke="#F59E0B"
                        strokeWidth={1.5}
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  ))}
                {area.name && (
                  <text
                    x={area.x + 8}
                    y={area.y + 16}
                    fill={area.color}
                    fontSize={11}
                    fontWeight="bold"
                    pointerEvents="none"
                  >
                    {area.name}
                  </text>
                )}
              </g>
            );
          })}
        </g>

        {/* Fixture layer — always above the drawing and area marks. */}
        <g>
          {doc.fixtures.map((fixture) => (
            <FixtureSymbol
              key={fixture.id}
              fixture={fixture}
              selected={selectionSet.has(fixture.id)}
            />
          ))}
        </g>

        {/* Interactive Fixture Rotation Handle (when a single fixture is selected) */}
        {selection.length === 1 && tool === "select" && !planLocked && (() => {
          const sf = doc.fixtures.find((f) => f.id === selection[0]);
          if (!sf) return null;
          const zoomScale = viewport.width / Math.max(1, editor.containerSize.width || 1000);
          const stemLength = Math.max(22, 24 * zoomScale);
          const handleR = Math.max(4.5, 4.5 * zoomScale);
          const hX = sf.x;
          const hY = sf.y - stemLength;
          return (
            <g data-testid={`fixture-rotate-overlay-${sf.id}`} className="select-none">
              {/* Connecting Stem */}
              <line
                x1={sf.x}
                y1={sf.y - 12}
                x2={hX}
                y2={hY}
                stroke="#F59E0B"
                strokeWidth={1.5}
                strokeDasharray="2 2"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
              {/* Handle target */}
              <g
                data-handle="fixture-rotate"
                data-fixture-id={sf.id}
                style={{ cursor: "grab" }}
              >
                {/* Expanded hit area */}
                <circle cx={hX} cy={hY} r={handleR + 6} fill="transparent" />
                {/* Visible handle circle */}
                <circle
                  data-testid="fixture-rotate-handle"
                  cx={hX}
                  cy={hY}
                  r={handleR}
                  fill="#FFFFFF"
                  stroke="#F59E0B"
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                />
              </g>
              {/* Angle Readout Badge when rotated */}
              {sf.rotation !== undefined && sf.rotation !== 0 && (
                <g pointerEvents="none">
                  <rect
                    x={hX - 16 * zoomScale}
                    y={hY - 18 * zoomScale}
                    width={32 * zoomScale}
                    height={14 * zoomScale}
                    rx={3 * zoomScale}
                    fill="#0F172A"
                    fillOpacity={0.88}
                  />
                  <text
                    x={hX}
                    y={hY - 8 * zoomScale}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize={8.5 * zoomScale}
                    fontWeight="bold"
                    fontFamily="monospace"
                  >
                    {`${sf.rotation}°`}
                  </text>
                </g>
              )}
              {/* Interactive Scale Handle */}
              {(() => {
                const currentScale = sf.scale ?? 1.0;
                const ringR = (22 / 2 + 2) * currentScale;
                const scaleX = sf.x + ringR * Math.SQRT1_2;
                const scaleY = sf.y + ringR * Math.SQRT1_2;
                const sHandleSize = Math.max(7, 7 * zoomScale);
                return (
                  <g
                    data-handle="fixture-scale"
                    data-fixture-id={sf.id}
                    style={{ cursor: "nwse-resize" }}
                  >
                    {/* Expanded hit area */}
                    <circle cx={scaleX} cy={scaleY} r={handleR + 6} fill="transparent" />
                    {/* Visible handle square */}
                    <rect
                      data-testid="fixture-scale-handle"
                      x={scaleX - sHandleSize / 2}
                      y={scaleY - sHandleSize / 2}
                      width={sHandleSize}
                      height={sHandleSize}
                      rx={1.5}
                      fill="#FFFFFF"
                      stroke="#F59E0B"
                      strokeWidth={2}
                      vectorEffect="non-scaling-stroke"
                    />
                    {/* Scale Readout Badge when scaled */}
                    {sf.scale !== undefined && sf.scale !== 1.0 && (
                      <g pointerEvents="none">
                        <rect
                          x={scaleX + 6 * zoomScale}
                          y={scaleY - 7 * zoomScale}
                          width={32 * zoomScale}
                          height={14 * zoomScale}
                          rx={3 * zoomScale}
                          fill="#0F172A"
                          fillOpacity={0.88}
                        />
                        <text
                          x={scaleX + 22 * zoomScale}
                          y={scaleY + 3 * zoomScale}
                          textAnchor="middle"
                          fill="#FFFFFF"
                          fontSize={8.5 * zoomScale}
                          fontWeight="bold"
                          fontFamily="monospace"
                        >
                          {`${Math.round(sf.scale * 100)}%`}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })()}
            </g>
          );
        })()}

        {/* Smart Alignment Guides (active during drag or placement) */}
        {activeGuides.length > 0 && (
          <g data-testid="smart-alignment-guides" pointerEvents="none">
            {activeGuides.map((guide) => (
              <React.Fragment key={guide.id}>
                {/* Contrast underlay */}
                <line
                  data-testid="alignment-guide-underlay"
                  x1={guide.x1}
                  y1={guide.y1}
                  x2={guide.x2}
                  y2={guide.y2}
                  stroke="#FFFFFF"
                  strokeWidth={3}
                  strokeOpacity={0.8}
                  vectorEffect="non-scaling-stroke"
                />
                {/* Visible dashed guide */}
                <line
                  data-testid={`alignment-guide-${guide.axis}`}
                  data-guide-type={guide.type}
                  x1={guide.x1}
                  y1={guide.y1}
                  x2={guide.x2}
                  y2={guide.y2}
                  stroke="#F59E0B"
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  vectorEffect="non-scaling-stroke"
                />
              </React.Fragment>
            ))}
          </g>
        )}

        {/* Active rectangle drawing preview */}
        {drawRectBox && (
          <rect
            data-testid="drawing-rect-preview"
            x={drawRectBox.x}
            y={drawRectBox.y}
            width={drawRectBox.width}
            height={drawRectBox.height}
            fill={activeAreaColor}
            fillOpacity={activeAreaOpacity}
            stroke={activeAreaColor}
            strokeWidth={1.5}
            strokeDasharray="4 3"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        )}

        {/* Active line drawing preview */}
        {drawLineData && (
          <line
            data-testid="drawing-line-preview"
            x1={drawLineData.x1}
            y1={drawLineData.y1}
            x2={drawLineData.x2}
            y2={drawLineData.y2}
            stroke={activeAreaColor}
            strokeWidth={editor.activeLineThickness ?? 3}
            strokeOpacity={activeAreaOpacity}
            strokeDasharray="4 3"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
            pointerEvents="none"
          />
        )}

        {/* Active polygon drawing preview */}
        {tool === "area-polygon" && polyPoints.length > 0 && (
          <g data-testid="drawing-polygon-preview" pointerEvents="none">
            <polyline
              points={polyPoints.map((p) => `${p.x},${p.y}`).join(" ")}
              fill="none"
              stroke={activeAreaColor}
              strokeWidth={1.5}
              strokeDasharray="4 2"
              vectorEffect="non-scaling-stroke"
            />
            {polyCursor && polyPoints.length > 0 && (
              <line
                x1={polyPoints[polyPoints.length - 1].x}
                y1={polyPoints[polyPoints.length - 1].y}
                x2={polyCursor.x}
                y2={polyCursor.y}
                stroke={activeAreaColor}
                strokeWidth={1.5}
                strokeDasharray="2 2"
                vectorEffect="non-scaling-stroke"
              />
            )}
            {polyPoints.map((p, idx) => (
              <circle
                key={idx}
                cx={p.x}
                cy={p.y}
                r={idx === 0 ? 5 : 3.5}
                fill={idx === 0 ? "#10B981" : "#FFFFFF"}
                stroke={activeAreaColor}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </g>
        )}

        {/* Active crop overlay */}
        {tool === "crop" && !planLocked && activeCropDraft && (
          <g data-testid="active-crop-overlay" pointerEvents="none">
            <rect
              x={activeCropDraft.x}
              y={activeCropDraft.y}
              width={activeCropDraft.width}
              height={activeCropDraft.height}
              fill="rgba(245, 158, 11, 0.08)"
              stroke="#F59E0B"
              strokeWidth={2}
              strokeDasharray="6 3"
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x={activeCropDraft.x - 4}
              y={activeCropDraft.y - 4}
              width={8}
              height={8}
              fill="#FFFFFF"
              stroke="#F59E0B"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x={activeCropDraft.x + activeCropDraft.width - 4}
              y={activeCropDraft.y - 4}
              width={8}
              height={8}
              fill="#FFFFFF"
              stroke="#F59E0B"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x={activeCropDraft.x + activeCropDraft.width - 4}
              y={activeCropDraft.y + activeCropDraft.height - 4}
              width={8}
              height={8}
              fill="#FFFFFF"
              stroke="#F59E0B"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x={activeCropDraft.x - 4}
              y={activeCropDraft.y + activeCropDraft.height - 4}
              width={8}
              height={8}
              fill="#FFFFFF"
              stroke="#F59E0B"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )}

        {/* Marquee */}
        {marqueeBox && (
          <rect
            x={marqueeBox.x}
            y={marqueeBox.y}
            width={marqueeBox.width}
            height={marqueeBox.height}
            fill="rgba(245, 158, 11, 0.12)"
            stroke="#F59E0B"
            strokeWidth={1}
            strokeDasharray="4 3"
            pointerEvents="none"
          />
        )}

        {/* Placement ghost */}
        {tool === "place" && activeEntry && ghost && (
          <g opacity={0.65} pointerEvents="none">
            <FixtureSymbol
              fixture={GHOST_FIXTURE(activeEntry, ghost.x, ghost.y, {
                color: nextAssignedColor.hex,
                wattage: activeWattage,
                finish: placementFinish,
                cct: placementCct,
              })}
              selected={false}
            />
          </g>
        )}
      </svg>

      {/* Floating Crop Control Bar (top-center during crop mode) */}
      {tool === "crop" && !planLocked && (
        <div
          data-testid="crop-floating-bar"
          className="absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-xl border bg-card/95 px-3 py-1.5 shadow-lg backdrop-blur-md text-xs select-none"
        >
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-foreground">
            <CropIcon className="size-3.5 text-amber-500" />
            {activeCropDraft && activeCropDraft.width > 0 ? (
              <span>
                {Math.round(activeCropDraft.width)} × {Math.round(activeCropDraft.height)} px
                <span className="ml-1 text-[10px] text-muted-foreground">
                  ({(activeCropDraft.width / Math.max(1, activeCropDraft.height)).toFixed(2)}:1)
                </span>
              </span>
            ) : (
              <span className="text-muted-foreground">Drag on plan to define crop box</span>
            )}
          </div>

          <Separator orientation="vertical" className="h-4" />

          <Button
            type="button"
            size="xs"
            variant="default"
            onClick={handleApplyCrop}
            disabled={!activeCropDraft || activeCropDraft.width < 10 || activeCropDraft.height < 10}
            data-testid="apply-crop-btn"
            className="h-6 px-2 text-xs gap-1 bg-amber-600 hover:bg-amber-700 text-white"
          >
            <CheckIcon className="size-3" /> Apply Crop
          </Button>

          {crop && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => {
                resetCrop();
                setActiveCropDraft(null);
                setTool("select");
              }}
              data-testid="crop-reset-btn"
              className="h-6 px-2 text-xs gap-1"
            >
              <RotateCcwIcon className="size-3" /> Reset Full
            </Button>
          )}

          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              setActiveCropDraft(null);
              setTool("select");
            }}
            data-testid="cancel-crop-btn"
            className="h-6 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
          >
            <XIcon className="size-3" /> Cancel
          </Button>
        </div>
      )}

      {/* Floating Polygon Drawing Helper */}
      {tool === "area-polygon" && polyPoints.length > 0 && (
        <div
          data-testid="polygon-helper-bar"
          className="absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 rounded-full border bg-card/95 px-3 py-1 shadow-md backdrop-blur text-xs select-none"
        >
          <span className="text-[11px] text-muted-foreground">
            {polyPoints.length} point{polyPoints.length > 1 ? "s" : ""} added
          </span>
          <Separator orientation="vertical" className="h-3" />
          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={polyPoints.length < 3}
            onClick={finishPolygon}
            data-testid="finish-polygon-btn"
            className="h-5 px-2 text-[10px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <CheckIcon className="size-2.5" /> Finish Polygon
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              setPolyPoints([]);
              setPolyCursor(null);
              setTool("select");
            }}
            className="h-5 px-1.5 text-[10px] text-muted-foreground"
          >
            Cancel (<kbd className="font-mono text-[9px]">Esc</kbd>)
          </Button>
        </div>
      )}

      {/* Empty state hint */}
      {showEmptyHint && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="max-w-sm rounded-xl border border-dashed bg-card/85 px-6 py-5 text-center shadow-sm backdrop-blur-sm">
            <p className="text-sm font-semibold text-foreground">
              {backgroundMeta
                ? "No fixtures placed yet"
                : "Start with a drawing or place fixtures directly"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {backgroundMeta
                ? "Pick a fixture in the palette, then click on the plan."
                : "Import a JPG/PNG/PDF on the left, or choose a fixture type and click anywhere on the canvas."}
            </p>
          </div>
        </div>
      )}

      {/* Floating alignment & distribution toolbar for multi-selection (draggable, non-overlapping default) */}
      {selection.length >= 2 && (
        <DraggableToolbar
          testId="alignment-toolbar-draggable"
          defaultPosition={{ x: 12, y: 60 }}
          dragHandleAriaLabel="Drag to move Multi-selection alignment tools"
        >
          <AlignmentToolbar
            editor={editor}
            variant="floating"
          />
        </DraggableToolbar>
      )}

      {/* Placement-mode helper */}
      {tool === "place" && activeEntry && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border bg-card/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur">
          Click to place <span className="font-semibold">{activeEntry.model}</span>{" "}
          ({resolveCatalogWattage(activeEntry, activeWattage)} W) · press{" "}
          <kbd className="font-mono">Esc</kbd> to exit
        </div>
      )}

      {/* Rectangle-mode helper */}
      {tool === "area-rect" && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border bg-card/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur">
          Drag on plan to mark rectangular area · Grid snap active · press <kbd className="font-mono">Esc</kbd> to exit
        </div>
      )}

      {/* Polygon-mode helper when no points yet */}
      {tool === "area-polygon" && polyPoints.length === 0 && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border bg-card/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur">
          Click on plan to place polygon vertices · double-click to close · press <kbd className="font-mono">Esc</kbd> to exit
        </div>
      )}
    </div>
  );
}
