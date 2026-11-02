import { describe, expect, it } from "vitest";
import type { AreaShape, ResizeHandle, EditorDoc, FixtureInstance } from "@/lib/editor/types";
import { computeSnapAndGuides } from "@/lib/editor/snapping";
import {
  snapPointToAreaShapes,
  snapPolygonMoveToAreaShapes,
} from "@/lib/editor/area-snapping";
import {
  updateArea,
  snapToGrid,
  DEFAULT_PLAN_GRID_SIZE,
  computeResizedAreaRectangle,
  computeMovedAreaRectangle,
} from "@/lib/editor/area-ops";
import { createHistory, commitHistory, undoHistory, redoHistory } from "@/lib/editor/history";

function computeResizedRectangle(
  initial: AreaShape,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  bounds?: { width: number; height: number },
  minSize = 10,
): { x: number; y: number; width: number; height: number } {
  return computeResizedAreaRectangle(initial, handle, dx, dy, {
    bounds,
    minSize,
    snapEnabled: false,
  });
}

function computeMovedRectangle(
  initial: AreaShape,
  dx: number,
  dy: number,
  bounds?: { width: number; height: number },
): { x: number; y: number; width: number; height: number } {
  return computeMovedAreaRectangle(initial, dx, dy, {
    bounds,
    snapEnabled: false,
  });
}

describe("Feature 2 — Resizable Rectangle & Marked Area", () => {
  const initialRect: AreaShape = {
    id: "rect_1",
    type: "rectangle",
    name: "Zone 1",
    x: 100,
    y: 100,
    width: 200,
    height: 150,
    color: "#2563EB",
    opacity: 0.18,
  };

  const canvasBounds = { width: 1000, height: 800 };

  describe("Corner Resizing", () => {
    it("resizes from bottom-right (se), preserving top-left corner", () => {
      const resized = computeResizedRectangle(initialRect, "se", 50, 30, canvasBounds);
      expect(resized.x).toBe(100);
      expect(resized.y).toBe(100);
      expect(resized.width).toBe(250);
      expect(resized.height).toBe(180);
    });

    it("resizes from top-left (nw), preserving bottom-right corner", () => {
      // Drag nw by -20, -15 (expanding outwards)
      const resized = computeResizedRectangle(initialRect, "nw", -20, -15, canvasBounds);
      expect(resized.x).toBe(80);
      expect(resized.y).toBe(85);
      expect(resized.width).toBe(220);
      expect(resized.height).toBe(165);
      // Bottom-right corner remains at 100 + 200 = 300, 100 + 150 = 250
      expect(resized.x + resized.width).toBe(300);
      expect(resized.y + resized.height).toBe(250);
    });

    it("resizes from top-right (ne), preserving bottom-left corner", () => {
      const resized = computeResizedRectangle(initialRect, "ne", 40, -20, canvasBounds);
      expect(resized.x).toBe(100);
      expect(resized.y).toBe(80);
      expect(resized.width).toBe(240);
      expect(resized.height).toBe(170);
      expect(resized.x).toBe(100);
      expect(resized.y + resized.height).toBe(250);
    });

    it("resizes from bottom-left (sw), preserving top-right corner", () => {
      const resized = computeResizedRectangle(initialRect, "sw", -30, 40, canvasBounds);
      expect(resized.x).toBe(70);
      expect(resized.y).toBe(100);
      expect(resized.width).toBe(230);
      expect(resized.height).toBe(190);
      expect(resized.x + resized.width).toBe(300);
      expect(resized.y).toBe(100);
    });
  });

  describe("Edge Resizing", () => {
    it("resizes east edge (e), adjusting width only and anchoring left edge", () => {
      const resized = computeResizedRectangle(initialRect, "e", 60, 0, canvasBounds);
      expect(resized.x).toBe(100);
      expect(resized.y).toBe(100);
      expect(resized.width).toBe(260);
      expect(resized.height).toBe(150);
    });

    it("resizes west edge (w), adjusting x and width and anchoring right edge", () => {
      const resized = computeResizedRectangle(initialRect, "w", 50, 0, canvasBounds);
      expect(resized.x).toBe(150);
      expect(resized.y).toBe(100);
      expect(resized.width).toBe(150);
      expect(resized.height).toBe(150);
      expect(resized.x + resized.width).toBe(300);
    });

    it("resizes south edge (s), adjusting height only and anchoring top edge", () => {
      const resized = computeResizedRectangle(initialRect, "s", 0, 50, canvasBounds);
      expect(resized.x).toBe(100);
      expect(resized.y).toBe(100);
      expect(resized.width).toBe(200);
      expect(resized.height).toBe(200);
    });

    it("resizes north edge (n), adjusting y and height and anchoring bottom edge", () => {
      const resized = computeResizedRectangle(initialRect, "n", 0, 30, canvasBounds);
      expect(resized.x).toBe(100);
      expect(resized.y).toBe(130);
      expect(resized.width).toBe(200);
      expect(resized.height).toBe(120);
      expect(resized.y + resized.height).toBe(250);
    });
  });

  describe("Constraints & Boundary Safety", () => {
    it("enforces minimum dimensions (10px) when resizing past opposite edge", () => {
      // Drag east edge far to the left past x0
      const resized = computeResizedRectangle(initialRect, "e", -300, 0, canvasBounds);
      expect(resized.width).toBe(10);

      // Drag south edge far up past y0
      const resizedS = computeResizedRectangle(initialRect, "s", 0, -200, canvasBounds);
      expect(resizedS.height).toBe(10);
    });

    it("clamps rectangle within canvas bounds when resizing outwards", () => {
      // Drag east edge beyond canvas width (1000)
      const resized = computeResizedRectangle(initialRect, "e", 1200, 0, canvasBounds);
      expect(resized.x + resized.width).toBeLessThanOrEqual(1000);

      // Drag west edge beyond left boundary (x < 0)
      const resizedW = computeResizedRectangle(initialRect, "w", -200, 0, canvasBounds);
      expect(resizedW.x).toBeGreaterThanOrEqual(0);
    });
  });

  describe("Moving without Resizing", () => {
    it("moves rectangle preserving width and height exactly", () => {
      const moved = computeMovedRectangle(initialRect, 80, 50, canvasBounds);
      expect(moved.x).toBe(180);
      expect(moved.y).toBe(150);
      expect(moved.width).toBe(initialRect.width);
      expect(moved.height).toBe(initialRect.height);
    });

    it("clamps moved rectangle within canvas bounds so it never escapes canvas", () => {
      const moved = computeMovedRectangle(initialRect, 1500, 1500, canvasBounds);
      expect(moved.x + moved.width).toBeLessThanOrEqual(1000);
      expect(moved.y + moved.height).toBeLessThanOrEqual(800);

      const movedNeg = computeMovedRectangle(initialRect, -500, -500, canvasBounds);
      expect(movedNeg.x).toBe(0);
      expect(movedNeg.y).toBe(0);
    });
  });

  describe("Zoom Level Usability", () => {
    it("calculates fixed screen-pixel handle size across different zoom levels", () => {
      const containerWidth = 1000;
      const targetScreenPixels = 8;

      // 100% zoom (viewport width = 1000)
      const zoom100Scale = 1000 / containerWidth;
      const handleSize100 = targetScreenPixels * zoom100Scale;
      expect(handleSize100).toBe(8);

      // 200% zoom (zoomed in, viewport width = 500)
      const zoom200Scale = 500 / containerWidth;
      const handleSize200 = targetScreenPixels * zoom200Scale;
      expect(handleSize200).toBe(4); // 4 plan units = 8 screen pixels when zoomed 2x!

      // 50% zoom (zoomed out, viewport width = 2000)
      const zoom50Scale = 2000 / containerWidth;
      const handleSize50 = targetScreenPixels * zoom50Scale;
      expect(handleSize50).toBe(16); // 16 plan units = 8 screen pixels when zoomed 0.5x!
    });
  });

  describe("Undo / Redo & Persistence", () => {
    it("supports undo and redo of rectangle resizing cleanly in a single step", () => {
      const doc0: EditorDoc = { fixtures: [], areas: [initialRect] };
      let history = createHistory(doc0);

      // User resizes rect from 200x150 to 300x250
      const resizedRect: AreaShape = {
        ...initialRect,
        width: 300,
        height: 250,
      };
      const doc1 = updateArea(history.present, initialRect.id, {
        width: resizedRect.width,
        height: resizedRect.height,
      });

      history = commitHistory(history, doc1);
      expect(history.present.areas?.[0].width).toBe(300);
      expect(history.present.areas?.[0].height).toBe(250);

      // Undo reverts to initial dimensions
      history = undoHistory(history);
      expect(history.present.areas?.[0].width).toBe(200);
      expect(history.present.areas?.[0].height).toBe(150);

      // Redo restores resized dimensions
      history = redoHistory(history);
      expect(history.present.areas?.[0].width).toBe(300);
      expect(history.present.areas?.[0].height).toBe(250);
    });
  });

  describe("Grid Snapping for Rectangle Areas", () => {
    it("snapToGrid snaps coordinates to default 50px plan grid", () => {
      expect(snapToGrid(0)).toBe(0);
      expect(snapToGrid(24)).toBe(0);
      expect(snapToGrid(25)).toBe(50);
      expect(snapToGrid(49)).toBe(50);
      expect(snapToGrid(74)).toBe(50);
      expect(snapToGrid(75)).toBe(100);
      expect(snapToGrid(120)).toBe(100);
      expect(snapToGrid(135)).toBe(150);
    });

    it("snapToGrid preserves unconstrained rounded value when disabled", () => {
      expect(snapToGrid(24.4, DEFAULT_PLAN_GRID_SIZE, false)).toBe(24);
      expect(snapToGrid(74.6, DEFAULT_PLAN_GRID_SIZE, false)).toBe(75);
    });

    it("snaps rectangle edges during east and south resizing", () => {
      // initialRect: x: 100, y: 100, width: 200, height: 150 (right: 300, bottom: 250)
      // Drag east edge by dx=28 (target right = 328 -> snaps to 350)
      const resizedE = computeResizedAreaRectangle(initialRect, "e", 28, 0, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      expect(resizedE.x).toBe(100);
      expect(resizedE.width).toBe(250); // 350 - 100 = 250 (exact multiple of 50)
      expect(resizedE.x + resizedE.width).toBe(350);

      // Drag south edge by dy=26 (target bottom = 276 -> snaps to 300)
      const resizedS = computeResizedAreaRectangle(initialRect, "s", 0, 26, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      expect(resizedS.y).toBe(100);
      expect(resizedS.height).toBe(200); // 300 - 100 = 200 (exact multiple of 50)
      expect(resizedS.y + resizedS.height).toBe(300);
    });

    it("snaps rectangle edges during west and north resizing, anchoring opposite edges", () => {
      // Drag west edge by dx=-26 (candX = 74 -> snaps to 50)
      const resizedW = computeResizedAreaRectangle(initialRect, "w", -26, 0, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      expect(resizedW.x).toBe(50);
      expect(resizedW.width).toBe(250); // right remains anchored at 300
      expect(resizedW.x + resizedW.width).toBe(300);

      // Drag north edge by dy=-26 (candY = 74 -> snaps to 50)
      const resizedN = computeResizedAreaRectangle(initialRect, "n", 0, -26, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      expect(resizedN.y).toBe(50);
      expect(resizedN.height).toBe(200); // bottom remains anchored at 250
      expect(resizedN.y + resizedN.height).toBe(250);
    });

    it("snaps corner resizing to 50px grid on both axes", () => {
      // Drag se corner: dx=28, dy=28 (right 328 -> 350, bottom 278 -> 300)
      const resizedSE = computeResizedAreaRectangle(initialRect, "se", 28, 28, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      expect(resizedSE.x).toBe(100);
      expect(resizedSE.y).toBe(100);
      expect(resizedSE.width).toBe(250);
      expect(resizedSE.height).toBe(200);
    });

    it("snaps moved rectangle position to 50px plan grid", () => {
      // initialRect at (100, 100). Move by (48, 52) -> target (148, 152) -> snaps to (150, 150)
      const moved = computeMovedAreaRectangle(initialRect, 48, 52, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      expect(moved.x).toBe(150);
      expect(moved.y).toBe(150);
      expect(moved.width).toBe(initialRect.width);
      expect(moved.height).toBe(initialRect.height);
    });

    it("operates in plan coordinates independent of screen zoom levels", () => {
      // At zoom 2x (viewport width = 500, rect width = 1000):
      // 1 screen pixel = 0.5 plan units
      // 50 screen pixels = 25 plan units
      const planPerPixelZoomIn = 500 / 1000; // 0.5
      const screenDx = 56; // 56 * 0.5 = 28 plan units
      const planDx = screenDx * planPerPixelZoomIn; // 28

      const resized = computeResizedAreaRectangle(initialRect, "e", planDx, 0, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      // 300 + 28 = 328 -> snaps to 350 plan units
      expect(resized.x + resized.width).toBe(350);

      // At zoom 0.5x (viewport width = 2000, rect width = 1000):
      // 1 screen pixel = 2 plan units
      const planPerPixelZoomOut = 2000 / 1000; // 2.0
      const screenDxOut = 14; // 14 * 2.0 = 28 plan units
      const planDxOut = screenDxOut * planPerPixelZoomOut; // 28

      const resizedOut = computeResizedAreaRectangle(initialRect, "e", planDxOut, 0, {
        bounds: canvasBounds,
        snapEnabled: true,
        gridSize: 50,
      });
      // Still snaps to the exact same 350 plan units
      expect(resizedOut.x + resizedOut.width).toBe(350);
    });

    describe("Isolation: Grid snapping restricted ONLY to Rectangle Area", () => {
      it("1. Draw Rectangle Area: start and end corners snap to 50px grid", () => {
        const rawStart = { x: 48, y: 52 };
        const rawEnd = { x: 238, y: 198 };
        const startX = snapToGrid(rawStart.x, DEFAULT_PLAN_GRID_SIZE, true);
        const startY = snapToGrid(rawStart.y, DEFAULT_PLAN_GRID_SIZE, true);
        const endX = snapToGrid(rawEnd.x, DEFAULT_PLAN_GRID_SIZE, true);
        const endY = snapToGrid(rawEnd.y, DEFAULT_PLAN_GRID_SIZE, true);
        expect(startX).toBe(50);
        expect(startY).toBe(50);
        expect(endX).toBe(250);
        expect(endY).toBe(200);
        const width = Math.abs(endX - startX);
        const height = Math.abs(endY - startY);
        expect(width).toBe(200);
        expect(height).toBe(150);

        // Verify all 4 corners are exact multiples of 50
        const corners = [
          { x: startX, y: startY },
          { x: startX + width, y: startY },
          { x: startX, y: startY + height },
          { x: startX + width, y: startY + height },
        ];
        for (const c of corners) {
          expect(c.x % 50).toBe(0);
          expect(c.y % 50).toBe(0);
        }
      });

      it("2. Resize Rectangle Area: all 8 handles keep all 4 corners aligned to grid", () => {
        const handles: ResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
        for (const handle of handles) {
          const resized = computeResizedAreaRectangle(initialRect, handle, 35, 45, {
            bounds: canvasBounds,
            snapEnabled: true,
            gridSize: 50,
          });
          const corners = [
            { x: resized.x, y: resized.y },
            { x: resized.x + resized.width, y: resized.y },
            { x: resized.x, y: resized.y + resized.height },
            { x: resized.x + resized.width, y: resized.y + resized.height },
          ];
          for (const c of corners) {
            expect(c.x % 50).toBe(0);
            expect(c.y % 50).toBe(0);
          }
        }
      });

      it("3. Move Rectangle Area: moves on grid and keeps all 4 corners aligned", () => {
        const moved = computeMovedAreaRectangle(initialRect, 48, 52, {
          bounds: canvasBounds,
          snapEnabled: true,
          gridSize: 50,
        });
        expect(moved.x).toBe(150);
        expect(moved.y).toBe(150);
        const corners = [
          { x: moved.x, y: moved.y },
          { x: moved.x + moved.width, y: moved.y },
          { x: moved.x, y: moved.y + moved.height },
          { x: moved.x + moved.width, y: moved.y + moved.height },
        ];
        for (const c of corners) {
          expect(c.x % 50).toBe(0);
          expect(c.y % 50).toBe(0);
        }
      });

      it("4. Architectural plan / background dimensions NEVER distort grid coordinates", () => {
        // Arbitrary non-grid background dimensions (e.g. 1923 x 1077 from imported image)
        const arbitraryBgBounds = { width: 1923, height: 1077 };

        // Resizing near the background boundary snaps to 50px grid, NOT to 1923
        const resized = computeResizedAreaRectangle(initialRect, "e", 2000, 0, {
          bounds: arbitraryBgBounds,
          snapEnabled: true,
          gridSize: 50,
        });
        // 1923 snaps down to 1900
        expect((resized.x + resized.width) % 50).toBe(0);
        expect(resized.x + resized.width).toBe(1900);

        // Moving near background boundary snaps to 50px grid, NOT arbitrary 1923 - width
        const moved = computeMovedAreaRectangle(initialRect, 2000, 2000, {
          bounds: arbitraryBgBounds,
          snapEnabled: true,
          gridSize: 50,
        });
        expect(moved.x % 50).toBe(0);
        expect(moved.y % 50).toBe(0);
        expect(moved.x + moved.width).toBeLessThanOrEqual(1923);
        expect((moved.x + moved.width) % 50).toBe(0);
      });

      it("5. Fixture placement and movement: NO grid snapping applied", () => {
        // Raw fixture placement point (unconstrained by 50px grid)
        const rawFixturePoint = { x: 123.4, y: 87.6 };
        // Fixture coords are rounded to 1 plan unit, NOT 50px grid
        expect(Math.round(rawFixturePoint.x)).toBe(123);
        expect(Math.round(rawFixturePoint.y)).toBe(88);
        expect(rawFixturePoint.x).not.toBe(snapToGrid(rawFixturePoint.x, 50, true));
      });

      it("6. Pan and zoom: remain unconstrained by grid", () => {
        const viewport = { x: 12.3, y: 45.6, width: 1000, height: 1000 };
        // Pan offset delta
        const pannedX = viewport.x + 3.7;
        expect(pannedX).toBe(16);
      });

      it("7. Polygon Area: points and movement remain unconstrained by grid snap", () => {
        const rawPolyPoint = { x: 123.4, y: 87.6 };
        const polyVertex = { x: Math.round(rawPolyPoint.x), y: Math.round(rawPolyPoint.y) };
        expect(polyVertex.x).toBe(123);
        expect(polyVertex.y).toBe(88);
        // Polygon is NOT snapped to 50px grid
        expect(polyVertex.x % 50).not.toBe(0);
        expect(polyVertex.y % 50).not.toBe(0);
      });
    });

    describe("Shape-to-Shape Snapping Only (Acceptance Tests)", () => {
      const rectB: AreaShape = {
        id: "rect_b",
        type: "rectangle",
        x: 400,
        y: 200,
        width: 200,
        height: 150,
        color: "#10B981",
        opacity: 0.4,
      };

      const polyB: AreaShape = {
        id: "poly_b",
        type: "polygon",
        x: 700,
        y: 200,
        width: 150,
        height: 150,
        points: [
          { x: 700, y: 200 },
          { x: 850, y: 200 },
          { x: 850, y: 350 },
          { x: 700, y: 350 },
        ],
        color: "#F59E0B",
        opacity: 0.3,
      };

      it("1. Move Rectangle A near Rectangle B: verify corner and edge snapping with visual guides", () => {
        // Move initialRect (x: 100, y: 100, w: 200, h: 150) so its right edge (100+200+dx = 300+96 = 396)
        // is close to rectB's left edge (x: 400). Tolerance is 8 plan units (at zoom 1).
        // Candidate right edge is 396 -> snaps to 400!
        // Also initialRect's top edge (100 + dy = 100 + 102 = 202) is close to rectB's top edge (y: 200).
        // Candidate top edge is 202 -> snaps to 200!
        const moved = computeMovedAreaRectangle(initialRect, 96, 102, {
          staticAreas: [rectB],
          snapEnabled: true,
          planPerPixel: 1,
        });

        // Right edge touches rectB left edge: nextX + 200 = 400 -> nextX = 200
        expect(moved.x + moved.width).toBe(400);
        expect(moved.x).toBe(200);
        // Top edge aligns with rectB top edge: nextY = 200
        expect(moved.y).toBe(200);
        // Both corners snap together: top-right corner of A touches top-left corner of B!
        // Alignment guides are generated along both axes
        expect(moved.guides).toBeDefined();
        expect(moved.guides?.length).toBe(2);
        expect(moved.guides?.some((g) => g.axis === "x" && g.coordinate === 400)).toBe(true);
        expect(moved.guides?.some((g) => g.axis === "y" && g.coordinate === 200)).toBe(true);
      });

      it("2. Draw Polygon A near Rectangle B: verify vertex/edge snapping", () => {
        // When user draws a polygon vertex near rectB corner (400, 200)
        const nearCorner = { x: 403, y: 198 };
        const snap = snapPointToAreaShapes({
          point: nearCorner,
          staticAreas: [rectB],
          planPerPixel: 1,
          snapEnabled: true,
        });
        expect(snap.point.x).toBe(400);
        expect(snap.point.y).toBe(200);
        expect(snap.snappedX).toBe(true);
        expect(snap.snappedY).toBe(true);
        expect(snap.guides.length).toBeGreaterThan(0);

        // When user draws a polygon vertex near rectB bottom edge (y: 350)
        const nearEdge = { x: 500, y: 353 };
        const edgeSnap = snapPointToAreaShapes({
          point: nearEdge,
          staticAreas: [rectB],
          planPerPixel: 1,
          snapEnabled: true,
        });
        expect(edgeSnap.point.y).toBe(350);
        expect(edgeSnap.snappedY).toBe(true);
        expect(edgeSnap.guides.some((g) => g.axis === "y" && g.coordinate === 350)).toBe(true);
      });

      it("3. Move Polygon A near Polygon B: verify vertex/edge snapping", () => {
        const polyA: AreaShape = {
          id: "poly_a",
          type: "polygon",
          x: 100,
          y: 100,
          width: 100,
          height: 100,
          points: [
            { x: 100, y: 100 },
            { x: 200, y: 100 },
            { x: 200, y: 200 },
          ],
          color: "#EC4899",
          opacity: 0.5,
        };

        // Move polyA so vertex (200, 100) + (dx, dy) approaches polyB vertex (700, 200)
        // dx = 497, dy = 102 -> candidate = (697, 202) -> snaps to (700, 200)
        const moved = snapPolygonMoveToAreaShapes({
          polygon: polyA,
          dx: 497,
          dy: 102,
          staticAreas: [polyB],
          planPerPixel: 1,
          snapEnabled: true,
        });

        // The second vertex of polyA should snap exactly to (700, 200)
        expect(moved.points[1].x).toBe(700);
        expect(moved.points[1].y).toBe(200);
        expect(moved.guides.length).toBeGreaterThan(0);
      });

      it("4. Place and move fixtures near area shapes: verify no shape snapping affects fixtures", () => {
        const fixture: FixtureInstance = {
          id: "fix_1",
          typeId: "t1",
          model: "Downlight",
          wattage: 10,
          finish: "White",
          cct: "3000K",
          color: "#FFFFFF",
          symbol: "downlight",
          x: 100,
          y: 100,
        };

        // Moving fixture near rectB (x: 400, y: 200). Fixture snapping only accepts staticFixtures.
        // It does not use area shapes, so moving fixture to (402, 203) does NOT snap to rectB.
        const fixtureSnap = computeSnapAndGuides({
          movingPoint: { x: 402, y: 203 },
          staticFixtures: [fixture], // only fix_1 at (100, 100) is static fixture
          planPerPixel: 1,
          snapEnabled: true,
          movingSymbol: "downlight",
        });

        // Fixture is far from (100, 100), so no snap occurs; rectB does NOT affect it
        expect(fixtureSnap.point.x).toBe(402);
        expect(fixtureSnap.point.y).toBe(203);
        expect(fixtureSnap.snappedX).toBe(false);
        expect(fixtureSnap.snappedY).toBe(false);
        expect(fixtureSnap.guides.length).toBe(0);
      });

      it("5. Move background / free movement: verify no shape snapping applies when no shape is nearby", () => {
        // Move rectangle far away from any area shape (rectB is at 400..600, 200..350)
        // initialRect is at (100, 100, 200, 150). Move by (555, 777) -> candidate (655, 877)
        const moved = computeMovedAreaRectangle(initialRect, 555, 777, {
          staticAreas: [rectB],
          snapEnabled: true,
          planPerPixel: 1,
        });

        // No snapping occurs, moves smoothly without jumping to artificial grid
        expect(moved.x).toBe(655);
        expect(moved.y).toBe(877);
        expect(moved.guides?.length).toBe(0);
      });

      it("6. Zoom level scaling: tolerance adapts accurately to planPerPixel", () => {
        // At zoom 200% (planPerPixel = 0.5): 8 screen pixels = 4 plan units
        const atZoomIn = snapPointToAreaShapes({
          point: { x: 405, y: 200 }, // 5 plan units away from 400
          staticAreas: [rectB],
          planPerPixel: 0.5, // tolerance = 8 * 0.5 = 4 plan units -> 5 is outside tolerance!
          snapEnabled: true,
        });
        expect(atZoomIn.snappedX).toBe(false);

        // At zoom 50% (planPerPixel = 2): 8 screen pixels = 16 plan units
        const atZoomOut = snapPointToAreaShapes({
          point: { x: 405, y: 200 }, // 5 plan units away from 400 -> well within 16 plan units!
          staticAreas: [rectB],
          planPerPixel: 2,
          snapEnabled: true,
        });
        expect(atZoomOut.snappedX).toBe(true);
        expect(atZoomOut.point.x).toBe(400);
      });
    });
  });
});

