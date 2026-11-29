import { describe, expect, it } from "vitest";
import {
  A3_HEIGHT_MM,
  A3_WIDTH_MM,
  DEFAULT_PLAN_LAYOUT,
  MAX_PLAN_SCALE_PERCENT,
  MIN_PLAN_SCALE_PERCENT,
  PLAN_UNITS_PER_MM,
  a3PrintableRect,
  a3LegendRect,
  a3DrawingAreaRect,
  a3SheetRect,
  a3SheetSize,
  autoPlanRect,
  centerPlan,
  computePlanResizeRect,
  createCalibration,
  describeCalibration,
  distanceToMm,
  formatScale,
  isPlanInsideSheet,
  nudgePlan,
  normalizeSheetOrientation,
  parseCalibration,
  parsePlanLayout,
  planScalePercent,
  resetPlanScale,
  resolveExportDrawing,
  resolvePlanRect,
  transformAreasForPlanRectChange,
  transformFixturesForPlanRectChange,
  withPlanFit,
  withPlanScale,
} from "@/lib/editor/sheet";
import type { AreaShape, FixtureInstance } from "@/lib/editor/types";

describe("A3 drawing sheet", () => {
  it("uses the real A3 millimetre dimensions", () => {
    expect(A3_WIDTH_MM).toBe(420);
    expect(A3_HEIGHT_MM).toBe(297);
    expect(PLAN_UNITS_PER_MM).toBe(4);
  });

  it("has fixed landscape and portrait plan-unit sizes", () => {
    expect(a3SheetSize("landscape")).toEqual({ width: 1680, height: 1188 });
    expect(a3SheetSize("portrait")).toEqual({ width: 1188, height: 1680 });
    // Default is landscape.
    expect(a3SheetSize()).toEqual({ width: 1680, height: 1188 });
  });

  it("anchors the sheet at the world origin", () => {
    expect(a3SheetRect("landscape")).toEqual({
      x: 0,
      y: 0,
      width: 1680,
      height: 1188,
    });
  });

  it("insets the printable area by the margin", () => {
    const area = a3PrintableRect("landscape", 12);
    expect(area).toEqual({ x: 48, y: 48, width: 1584, height: 1092 });
  });

  it("reserves dedicated non-overlapping areas for drawing area and fixture legend", () => {
    const legend = a3LegendRect("landscape");
    const drawing = a3DrawingAreaRect("landscape");
    // Legend is on the right side
    expect(legend.x).toBeGreaterThan(drawing.x + drawing.width);
    // Gap between drawing and legend
    expect(legend.x - (drawing.x + drawing.width)).toBeGreaterThanOrEqual(20); // 5mm * 4 = 20 plan units
    expect(legend.width).toBe(220); // 55mm * 4
  });

  it("fits a plan inside the drawing area preserving aspect ratio and avoiding legend", () => {
    const rect = autoPlanRect({ width: 1600, height: 1280 }, "fit", "landscape");
    const area = a3DrawingAreaRect("landscape");
    const legend = a3LegendRect("landscape");
    const aspect = rect.width / rect.height;
    expect(aspect).toBeCloseTo(1600 / 1280, 6);
    // Whole plan visible inside drawing area.
    expect(rect.width).toBeLessThanOrEqual(area.width + 1e-6);
    expect(rect.height).toBeLessThanOrEqual(area.height + 1e-6);
    // Does not overlap legend.
    expect(rect.x + rect.width).toBeLessThanOrEqual(legend.x);
    // At least one axis touches the drawing area.
    expect(Math.max(rect.width / area.width, rect.height / area.height)).toBeCloseTo(1, 6);
    // Centred in drawing area.
    expect(rect.x + rect.width / 2).toBeCloseTo(area.x + area.width / 2, 6);
    expect(rect.y + rect.height / 2).toBeCloseTo(area.y + area.height / 2, 6);
  });

  it("fills the drawing area for Fill A3 while preserving aspect ratio", () => {
    const rect = autoPlanRect({ width: 1600, height: 1280 }, "fill", "landscape");
    const area = a3DrawingAreaRect("landscape");
    expect(rect.width / rect.height).toBeCloseTo(1600 / 1280, 6);
    expect(Math.min(rect.width / area.width, rect.height / area.height)).toBeCloseTo(1, 6);
  });

  it("fits portrait plans on a portrait sheet inside drawing area", () => {
    const rect = autoPlanRect({ width: 1000, height: 1400 }, "fit", "portrait");
    const area = a3DrawingAreaRect("portrait");
    expect(rect.height).toBeLessThanOrEqual(area.height + 1e-6);
    expect(rect.width).toBeLessThanOrEqual(area.width + 1e-6);
    expect(rect.width / rect.height).toBeCloseTo(1000 / 1400, 6);
  });
});

describe("plan placement", () => {
  const image = { width: 1600, height: 1280 };

  it("keeps legacy floors at 1:1 so fixtures stay aligned", () => {
    expect(resolvePlanRect(image, undefined)).toEqual({
      x: 0,
      y: 0,
      width: 1600,
      height: 1280,
    });
  });

  it("defaults new imports to Fit to A3 at 100%", () => {
    expect(DEFAULT_PLAN_LAYOUT).toEqual({ fit: "fit", scale: 100, offsetX: 0, offsetY: 0 });
    expect(resolvePlanRect(image, DEFAULT_PLAN_LAYOUT)).toEqual(
      autoPlanRect(image, "fit", "landscape"),
    );
  });

  it("scales around the plan centre, not the world origin", () => {
    const base = autoPlanRect(image, "fit", "landscape");
    const doubled = resolvePlanRect(image, withPlanScale(DEFAULT_PLAN_LAYOUT, 200))!;
    expect(doubled.width).toBeCloseTo(base.width * 2, 6);
    expect(doubled.height).toBeCloseTo(base.height * 2, 6);
    expect(doubled.x + doubled.width / 2).toBeCloseTo(base.x + base.width / 2, 6);
    expect(doubled.y + doubled.height / 2).toBeCloseTo(base.y + base.height / 2, 6);
  });

  it("clamps scale to the supported range", () => {
    expect(planScalePercent(withPlanScale(DEFAULT_PLAN_LAYOUT, 1))).toBe(
      MIN_PLAN_SCALE_PERCENT,
    );
    expect(planScalePercent(withPlanScale(DEFAULT_PLAN_LAYOUT, 9999))).toBe(
      MAX_PLAN_SCALE_PERCENT,
    );
  });

  it("moves the plan by an offset without touching its size", () => {
    const base = resolvePlanRect(image, DEFAULT_PLAN_LAYOUT)!;
    const moved = resolvePlanRect(image, nudgePlan(DEFAULT_PLAN_LAYOUT, 40, -25))!;
    expect(moved.width).toBeCloseTo(base.width, 6);
    expect(moved.height).toBeCloseTo(base.height, 6);
    expect(moved.x).toBeCloseTo(base.x + 40, 6);
    expect(moved.y).toBeCloseTo(base.y - 25, 6);
  });

  it("re-centres and resets the plan", () => {
    const moved = nudgePlan(withPlanScale(DEFAULT_PLAN_LAYOUT, 150), 120, 80);
    const centered = centerPlan(moved);
    expect(centered.offsetX).toBe(0);
    expect(centered.offsetY).toBe(0);

    const reset = resetPlanScale(moved);
    expect(reset.scale).toBe(100);
    expect(reset.offsetX).toBe(0);
    expect(reset.offsetY).toBe(0);
  });

  it("switches between Fit and Fill A3", () => {
    const filled = withPlanFit(DEFAULT_PLAN_LAYOUT, "fill");
    expect(filled.fit).toBe("fill");
    expect(filled.scale).toBe(100);
    const rect = resolvePlanRect(image, filled)!;
    expect(rect).toEqual(autoPlanRect(image, "fill", "landscape"));
  });

  it("detects plans that overflow the sheet", () => {
    expect(isPlanInsideSheet(autoPlanRect(image, "fit"))).toBe(true);
    expect(isPlanInsideSheet({ x: -10, y: 0, width: 100, height: 100 })).toBe(false);
    expect(isPlanInsideSheet({ x: 0, y: 0, width: 1600, height: 1280 })).toBe(false);
    expect(isPlanInsideSheet(null)).toBe(true);
  });

  it("returns null when there is no image", () => {
    expect(resolvePlanRect(null, DEFAULT_PLAN_LAYOUT)).toBeNull();
    expect(resolvePlanRect({ width: 0, height: 0 }, DEFAULT_PLAN_LAYOUT)).toBeNull();
  });
});

describe("real-world scale calibration", () => {
  it("computes 1:50 from a known 5 m reference", () => {
    // 400 plan units print as 100 mm; 5 m real world over that length = 1:50.
    const calibration = createCalibration({ x: 0, y: 0 }, { x: 400, y: 0 }, 5000, "mm");
    expect(calibration).not.toBeNull();
    expect(formatScale(calibration!.denominator)).toBe("1:50");
  });

  it("calibrates millimetres, centimetres, feet and inches", () => {
    const mm = createCalibration({ x: 0, y: 0 }, { x: 400, y: 0 }, 5000, "mm")!;
    expect(mm.planUnits).toBe(400);
    expect(mm.mmPerPlanUnit).toBeCloseTo(12.5, 6);
    expect(mm.denominator).toBeCloseTo(50, 6);
    expect(formatScale(mm.denominator)).toBe("1:50");

    const cm = createCalibration({ x: 0, y: 0 }, { x: 400, y: 0 }, 500, "cm")!;
    expect(cm.denominator).toBeCloseTo(50, 6);

    const ft = createCalibration({ x: 0, y: 0 }, { x: 400, y: 0 }, 10, "ft")!;
    expect(ft.distanceMm).toBeCloseTo(3048, 6);
    expect(ft.denominator).toBeCloseTo(30.48, 6);

    const inch = createCalibration({ x: 0, y: 0 }, { x: 400, y: 0 }, 120, "in")!;
    expect(inch.distanceMm).toBeCloseTo(3048, 6);
    expect(inch.denominator).toBeCloseTo(30.48, 6);
  });

  it("uses the true diagonal distance between picked points", () => {
    const calibration = createCalibration({ x: 0, y: 0 }, { x: 300, y: 400 }, 5000, "mm")!;
    expect(calibration.planUnits).toBeCloseTo(500, 6);
    expect(calibration.mmPerPlanUnit).toBeCloseTo(10, 6);
    expect(calibration.denominator).toBeCloseTo(40, 6);
  });

  it("rejects degenerate calibrations", () => {
    expect(createCalibration({ x: 5, y: 5 }, { x: 5, y: 5 }, 100, "mm")).toBeNull();
    expect(createCalibration({ x: 0, y: 0 }, { x: 100, y: 0 }, 0, "mm")).toBeNull();
    expect(createCalibration({ x: 0, y: 0 }, { x: 100, y: 0 }, -5, "mm")).toBeNull();
  });

  it("converts distances to millimetres", () => {
    expect(distanceToMm(1, "mm")).toBe(1);
    expect(distanceToMm(1, "cm")).toBe(10);
    expect(distanceToMm(1, "ft")).toBeCloseTo(304.8, 6);
    expect(distanceToMm(1, "in")).toBeCloseTo(25.4, 6);
    expect(distanceToMm(-4, "mm")).toBe(0);
  });

  it("formats and describes the calibration", () => {
    expect(formatScale(0)).toBe("—");
    expect(formatScale(Number.NaN)).toBe("—");
    expect(formatScale(50)).toBe("1:50");
    expect(formatScale(12.5)).toBe("1:12.5");

    const calibration = createCalibration({ x: 0, y: 0 }, { x: 400, y: 0 }, 5000, "mm")!;
    expect(describeCalibration(calibration)).toBe("1:50 · 1 unit = 12.5 mm");
    expect(describeCalibration(undefined)).toBe("Not calibrated");
  });
});

describe("sheet parsing and normalisation", () => {
  it("normalises orientation", () => {
    expect(normalizeSheetOrientation("portrait")).toBe("landscape");
    expect(normalizeSheetOrientation("landscape")).toBe("landscape");
    expect(normalizeSheetOrientation("nonsense")).toBe("landscape");
    expect(normalizeSheetOrientation(undefined)).toBe("landscape");
  });

  it("parses stored plan layouts safely", () => {
    expect(parsePlanLayout({ fit: "fill", scale: 150, offsetX: 10, offsetY: -5 })).toEqual({
      fit: "fill",
      scale: 150,
      offsetX: 10,
      offsetY: -5,
    });
    expect(parsePlanLayout({ scale: 9999 })).toEqual({
      fit: "fit",
      scale: MAX_PLAN_SCALE_PERCENT,
      offsetX: 0,
      offsetY: 0,
    });
    expect(parsePlanLayout(null)).toBeUndefined();
    expect(parsePlanLayout("nope")).toBeUndefined();
  });

  it("round-trips a calibration through storage", () => {
    const calibration = createCalibration({ x: 10, y: 20 }, { x: 410, y: 20 }, 5000, "mm")!;
    const parsed = parseCalibration(JSON.parse(JSON.stringify(calibration)));
    expect(parsed).toEqual(calibration);
    expect(parseCalibration({})).toBeUndefined();
    expect(parseCalibration(null)).toBeUndefined();
  });
});

describe("export drawing geometry", () => {
  const image = { width: 1600, height: 1280 };

  it("exports new floors against the fixed A3 sheet", () => {
    const geometry = resolveExportDrawing(image, DEFAULT_PLAN_LAYOUT, "landscape");
    expect(geometry.usesSheet).toBe(true);
    expect(geometry.worldSize).toEqual(a3SheetSize("landscape"));
    expect(geometry.imageRect).toEqual(autoPlanRect(image, "fit", "landscape"));
  });

  it("uses portrait A3 dimensions for portrait floors", () => {
    const geometry = resolveExportDrawing(image, DEFAULT_PLAN_LAYOUT, "portrait");
    expect(geometry.worldSize).toEqual(a3SheetSize("portrait"));
  });

  it("preserves legacy raster coordinates for floors without plan metadata", () => {
    const geometry = resolveExportDrawing(image, undefined, "landscape");
    expect(geometry.usesSheet).toBe(false);
    expect(geometry.worldSize).toEqual(image);
    expect(geometry.imageRect).toEqual({ x: 0, y: 0, width: 1600, height: 1280 });
  });

  it("returns the A3 sheet even without a raster", () => {
    const geometry = resolveExportDrawing(null, undefined, "landscape");
    expect(geometry.usesSheet).toBe(true);
    expect(geometry.worldSize).toEqual(a3SheetSize("landscape"));
    expect(geometry.imageRect).toBeNull();
  });
});

describe("plan scaling coordinate transformations", () => {
  const fromRect = { x: 100, y: 100, width: 800, height: 600 };
  // Scaled 1.5x and moved by +50 in x and y
  const toRect = { x: 150, y: 150, width: 1200, height: 900 };

  it("transforms fixture positions proportionally when plan scales or moves", () => {
    const fixtures: FixtureInstance[] = [
      {
        id: "fix-1",
        typeId: "blaze",
        model: "Blaze",
        wattage: 12,
        finish: "White",
        cct: "3000K",
        color: "#2563EB",
        symbol: "trimless",
        // Center of fromRect (100 + 400 = 500, 100 + 300 = 400)
        x: 500,
        y: 400,
      },
      {
        id: "fix-2",
        typeId: "sofy",
        model: "Sofy",
        wattage: 8,
        finish: "Black",
        cct: "4000K",
        color: "#DC2626",
        symbol: "cob",
        // Top-left of fromRect (100, 100)
        x: 100,
        y: 100,
      },
    ];

    const transformed = transformFixturesForPlanRectChange(fixtures, fromRect, toRect);

    // fix-1 was centered in fromRect (0.5, 0.5), should be centered in toRect (150 + 600 = 750, 150 + 450 = 600)
    expect(transformed[0].x).toBe(750);
    expect(transformed[0].y).toBe(600);
    // Visual symbol properties remain untouched
    expect(transformed[0].model).toBe("Blaze");
    expect(transformed[0].symbol).toBe("trimless");

    // fix-2 was at top-left of fromRect, should be at top-left of toRect (150, 150)
    expect(transformed[1].x).toBe(150);
    expect(transformed[1].y).toBe(150);
  });

  it("transforms rectangle areas proportionally", () => {
    const areas: AreaShape[] = [
      {
        id: "area-1",
        type: "rectangle",
        name: "Living Room",
        color: "#10B981",
        opacity: 0.2,
        x: 200, // 100px inside fromRect (relative 100/800 = 0.125)
        y: 200, // 100px inside fromRect (relative 100/600 = 0.166667)
        width: 400,
        height: 300,
      },
    ];

    const transformed = transformAreasForPlanRectChange(areas, fromRect, toRect);

    // Origin: 150 + 0.125 * 1200 = 300; 150 + 0.166667 * 900 = 300
    expect(transformed[0].type).toBe("rectangle");
    expect(transformed[0].x).toBe(300);
    expect(transformed[0].y).toBe(300);
    expect(transformed[0].width).toBe(600); // 400 * 1.5
    expect(transformed[0].height).toBe(450); // 300 * 1.5
  });

  it("transforms polygon points proportionally", () => {
    const areas: AreaShape[] = [
      {
        id: "area-poly",
        type: "polygon",
        name: "Kitchen Zone",
        color: "#F59E0B",
        opacity: 0.2,
        x: 100,
        y: 100,
        width: 400,
        height: 300,
        points: [
          { x: 100, y: 100 },
          { x: 500, y: 100 },
          { x: 500, y: 400 },
        ],
      },
    ];

    const transformed = transformAreasForPlanRectChange(areas, fromRect, toRect);
    expect(transformed[0].type).toBe("polygon");
    expect(transformed[0].points?.[0]).toEqual({ x: 150, y: 150 });
    expect(transformed[0].points?.[1]).toEqual({ x: 750, y: 150 });
    expect(transformed[0].points?.[2]).toEqual({ x: 750, y: 600 });
  });

  it("resizes plan rect via corner and side handles preserving aspect ratio", () => {
    const init = { x: 100, y: 100, width: 400, height: 200 }; // 2:1 aspect
    // Drag 'se' handle by +50 in X
    const se = computePlanResizeRect(init, "se", 50, 0);
    expect(se.width).toBe(450);
    expect(se.height).toBe(225); // preserved 2:1 aspect
    expect(se.x).toBe(100);
    expect(se.y).toBe(100);

    // Drag 'nw' handle by -50 in X (expanding left and up)
    const nw = computePlanResizeRect(init, "nw", -50, 0);
    expect(nw.width).toBe(450);
    expect(nw.height).toBe(225);
    expect(nw.x + nw.width).toBe(init.x + init.width); // anchored at se
    expect(nw.y + nw.height).toBe(init.y + init.height);
  });
});

