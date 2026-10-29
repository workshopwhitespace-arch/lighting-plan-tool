"use client";

import * as React from "react";
import { FixtureSymbol } from "@/components/editor/fixture-symbol";
import type { UseEditorResult } from "@/hooks/use-editor";
import {
  clientToPlan,
  panBy,
  zoomAt,
  type Viewport,
} from "@/lib/editor/geometry";
import { moveFixtures } from "@/lib/editor/fixture-ops";
import type { EditorDoc, FixtureId, FixtureInstance } from "@/lib/editor/types";
import type { FixtureCatalogEntry } from "@/lib/fixtures/catalog";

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

type Drag = MoveDrag | PanDrag | MarqueeDrag;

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
): FixtureInstance => ({
  id: "ghost",
  typeId: entry.id,
  model: entry.model,
  wattage: entry.wattage,
  finish: entry.finish,
  cct: entry.cct,
  color: entry.color,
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
  backgroundOpacity: number;
}

export function PlanCanvas({
  editor,
  activeEntry,
  backgroundOpacity,
}: PlanCanvasProps) {
  const {
    doc,
    selection,
    tool,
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
  } = editor;

  const wrapRef = React.useRef<HTMLDivElement | null>(null);
  const svgRef = React.useRef<SVGSVGElement | null>(null);
  const dragRef = React.useRef<Drag | null>(null);
  const spaceRef = React.useRef(false);

  const [marqueeBox, setMarqueeBox] = React.useState<MarqueeBox | null>(null);
  const [ghost, setGhost] = React.useState<{ x: number; y: number } | null>(null);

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

    if (tool === "place") {
      if (activeEntry) {
        placeFixture(activeEntry, point);
      }
      return;
    }

    const fixtureId = fixtureIdFromEvent(event.target);
    if (fixtureId) {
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
        moved: false,
      };
      tryCapture(svg, event.pointerId);
      return;
    }

    // Empty space: marquee selection.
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

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;

    if (!drag) {
      if (tool === "place" && activeEntry) {
        const point = svgPoint(event.clientX, event.clientY);
        setGhost((current) =>
          current && Math.abs(current.x - point.x) < 0.01 && Math.abs(current.y - point.y) < 0.01
            ? current
            : point,
        );
      } else if (ghost) {
        setGhost(null);
      }
      return;
    }

    if (drag.kind === "pan") {
      const dx = event.clientX - drag.startX;
      const dy = event.clientY - drag.startY;
      setViewport(panBy(drag.startView, dx, dy, editor.containerSize));
      return;
    }

    if (drag.kind === "move") {
      if (
        Math.abs(event.clientX - drag.startX) > 2 ||
        Math.abs(event.clientY - drag.startY) > 2
      ) {
        drag.moved = true;
      }
      if (drag.moved && drag.baseIds.length > 0) {
        const dx =
          ((event.clientX - drag.startX) / drag.rect.width) * viewport.width;
        const dy =
          ((event.clientY - drag.startY) / drag.rect.height) * viewport.height;
        previewInteraction(moveFixtures(drag.baseDoc, drag.baseIds, dx, dy));
      }
      return;
    }

    // Marquee
    drag.currentX = event.clientX;
    drag.currentY = event.clientY;
    if (
      Math.abs(event.clientX - drag.startX) > 3 ||
      Math.abs(event.clientY - drag.startY) > 3
    ) {
      drag.moved = true;
    }
    const start = clientToPlan(drag.startX, drag.startY, drag.rect, viewport);
    const current = clientToPlan(event.clientX, event.clientY, drag.rect, viewport);
    setMarqueeBox({
      x: Math.min(start.x, current.x),
      y: Math.min(start.y, current.y),
      width: Math.abs(current.x - start.x),
      height: Math.abs(current.y - start.y),
    });
  };

  const finishDrag = (event: React.PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setGhost(null);
    try {
      svgRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      // Pointer capture may already be released.
    }
    if (!drag) {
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
    }

    switch (event.key) {
      case "Delete":
      case "Backspace":
        event.preventDefault();
        deleteSelection();
        return;
      case "Escape":
        event.preventDefault();
        setTool("select");
        clearSelection();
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
  const cursor = tool === "pan" ? "grab" : tool === "place" ? "crosshair" : "default";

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
      className="relative h-full w-full overflow-hidden bg-[#fbfcfd] outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 focus-visible:ring-inset"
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
        }}
      >
        <defs>
          <pattern
            id="plan-grid"
            width="50"
            height="50"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 50 0 L 0 0 0 50"
              fill="none"
              stroke="#E8EAEE"
              strokeWidth="1"
            />
          </pattern>
        </defs>

        {/* Workspace extents (drawing area = plan-unit coordinate space). */}
        <rect
          x={0}
          y={0}
          width={contentSize.width}
          height={contentSize.height}
          fill="url(#plan-grid)"
        />

        {/* Imported drawing (session-only bytes). */}
        {backgroundUrl && (
          <image
            href={backgroundUrl}
            x={0}
            y={0}
            width={contentSize.width}
            height={contentSize.height}
            opacity={backgroundOpacity / 100}
            preserveAspectRatio="none"
            pointerEvents="none"
          />
        )}
        <rect
          x={0}
          y={0}
          width={contentSize.width}
          height={contentSize.height}
          fill="none"
          stroke="#D0D5DD"
          strokeWidth={1}
          strokeDasharray="6 5"
          pointerEvents="none"
        />

        {/* Fixture layer — always above the drawing. */}
        <g>
          {doc.fixtures.map((fixture) => (
            <FixtureSymbol
              key={fixture.id}
              fixture={fixture}
              selected={selectionSet.has(fixture.id)}
            />
          ))}
        </g>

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
          <g opacity={0.5} pointerEvents="none">
            <FixtureSymbol
              fixture={GHOST_FIXTURE(activeEntry, ghost.x, ghost.y)}
              selected={false}
            />
          </g>
        )}
      </svg>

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

      {/* Placement-mode helper */}
      {tool === "place" && activeEntry && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 rounded-full border bg-card/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur">
          Click to place <span className="font-semibold">{activeEntry.model}</span> ·
          press <kbd className="font-mono">Esc</kbd> to exit
        </div>
      )}
    </div>
  );
}
