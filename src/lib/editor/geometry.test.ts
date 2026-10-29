import { describe, expect, it } from "vitest";
import {
  DEFAULT_WORLD,
  clientToPlan,
  fitViewport,
  panBy,
  planToClient,
  resetViewport,
  roundPlanCoord,
  zoomAt,
  zoomCenter,
  zoomPercent,
} from "@/lib/editor/geometry";

const rect = { left: 100, top: 50, width: 800, height: 600 };

describe("clientToPlan / planToClient", () => {
  it("maps the viewport corners exactly", () => {
    const view = { x: 0, y: 0, width: 1600, height: 1200 };
    expect(clientToPlan(100, 50, rect, view)).toEqual({ x: 0, y: 0 });
    expect(clientToPlan(900, 650, rect, view)).toEqual({ x: 1600, y: 1200 });
  });

  it("round-trips through planToClient", () => {
    const view = { x: -120, y: 40, width: 900, height: 675 };
    const point = { x: 250, y: -33 };
    const client = planToClient(point, rect, view);
    expect(clientToPlan(client.x, client.y, rect, view)).toEqual(point);
  });

  it("is independent of zoom level", () => {
    const zoomed = { x: -400, y: -300, width: 400, height: 300 };
    const fit = { x: -100, y: -75, width: 1000, height: 750 };
    // The same plan point sits at a different screen pixel when zoomed…
    const atFit = planToClient({ x: 0, y: 0 }, rect, fit);
    const atZoom = planToClient({ x: 0, y: 0 }, rect, zoomed);
    expect(atFit).not.toEqual(atZoom);
    // …but converting either back yields the same plan coordinate.
    expect(clientToPlan(atFit.x, atFit.y, rect, fit)).toEqual({ x: 0, y: 0 });
    expect(clientToPlan(atZoom.x, atZoom.y, rect, zoomed)).toEqual({ x: 0, y: 0 });
  });

  it("degrades gracefully for a zero-sized rect", () => {
    const view = { x: 5, y: 5, width: 100, height: 100 };
    expect(clientToPlan(123, 456, { ...rect, width: 0, height: 0 }, view)).toEqual({
      x: 5,
      y: 5,
    });
  });
});

describe("fitViewport", () => {
  it("contains the whole content with padding and matches the container aspect", () => {
    const view = fitViewport({ width: 2000, height: 1000 }, { width: 800, height: 600 }, {
      padding: 40,
    });
    // Entire content visible around the content centre.
    expect(view.x).toBeLessThanOrEqual(0);
    expect(view.y).toBeLessThanOrEqual(0);
    expect(view.x + view.width).toBeGreaterThanOrEqual(2000);
    expect(view.y + view.height).toBeGreaterThanOrEqual(1000);
    // Aspect matches the container so the SVG maps 1:1.
    expect(view.width / view.height).toBeCloseTo(800 / 600, 5);
  });

  it("centres on the content", () => {
    const view = fitViewport({ width: 1000, height: 500 }, { width: 600, height: 600 });
    expect(view.x + view.width / 2).toBeCloseTo(500, 6);
    expect(view.y + view.height / 2).toBeCloseTo(250, 6);
  });

  it("fits tall content inside a wide container", () => {
    const view = fitViewport({ width: 400, height: 4000 }, { width: 1200, height: 500 });
    expect(view.height).toBeGreaterThanOrEqual(4000);
    expect(view.width / view.height).toBeCloseTo(1200 / 500, 5);
  });
});

describe("resetViewport", () => {
  it("shows 100% (1 plan unit = 1 CSS pixel)", () => {
    const view = resetViewport(DEFAULT_WORLD, { width: 900, height: 700 });
    expect(view.width).toBe(900);
    expect(view.height).toBe(700);
    expect(zoomPercent(view, 900)).toBe(100);
    expect(zoomPercent(view, 450)).toBe(50);
    // Centred on the world.
    expect(view.x + view.width / 2).toBe(DEFAULT_WORLD.width / 2);
    expect(view.y + view.height / 2).toBe(DEFAULT_WORLD.height / 2);
  });
});

describe("zoom", () => {
  it("keeps the anchor point stationary while zooming", () => {
    const view = { x: 0, y: 0, width: 1000, height: 750 };
    const anchor = { x: 250, y: 150 };
    const zoomed = zoomAt(view, 0.5, anchor);

    // The anchor maps to the same screen position before and after.
    const before = planToClient(anchor, rect, view);
    const after = planToClient(anchor, rect, zoomed);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    expect(zoomed.width).toBe(500);
  });

  it("respects the zoom limits", () => {
    const view = { x: 0, y: 0, width: 1000, height: 750 };
    expect(zoomAt(view, 0.001, { x: 0, y: 0 }).width).toBeLessThanOrEqual(20000);
    expect(zoomAt(view, 1000, { x: 0, y: 0 }).width).toBeGreaterThanOrEqual(40);
  });

  it("zooms around the centre for toolbar buttons", () => {
    const view = { x: 0, y: 0, width: 1000, height: 750 };
    // factor < 1 zooms in (narrower view), > 1 zooms out.
    const zoomedIn = zoomCenter(view, 1 / 1.25);
    expect(zoomedIn.x + zoomedIn.width / 2).toBeCloseTo(view.x + view.width / 2, 6);
    expect(zoomedIn.y + zoomedIn.height / 2).toBeCloseTo(view.y + view.height / 2, 6);
    expect(zoomedIn.width).toBe(800);
    expect(zoomCenter(view, 1.25).width).toBe(1250);
  });
});

describe("panBy", () => {
  it("moves the view opposite to the drag in plan units", () => {
    const view = { x: 0, y: 0, width: 1000, height: 500 };
    const container = { width: 500, height: 250 };
    const panned = panBy(view, 100, 50, container);
    // 100 px horizontal drag = 200 plan units, 50 px vertical = 100 units.
    expect(panned.x).toBe(-200);
    expect(panned.y).toBe(-100);
    expect(panned.width).toBe(view.width);
  });

  it("ignores zero-sized containers", () => {
    const view = { x: 10, y: 10, width: 100, height: 100 };
    expect(panBy(view, 5, 5, { width: 0, height: 0 })).toBe(view);
  });
});

describe("roundPlanCoord", () => {
  it("rounds to two decimals", () => {
    expect(roundPlanCoord(1.239)).toBe(1.24);
    expect(roundPlanCoord(1.234)).toBe(1.23);
    expect(roundPlanCoord(-7.777)).toBe(-7.78);
  });
});
