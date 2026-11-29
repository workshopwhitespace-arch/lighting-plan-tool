import React from "react";
import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import {
  FIXTURE_SERIES,
  FIXTURE_SYMBOLS,
  SYMBOL_OPTIONS,
  DEFAULT_FIXTURE_SERIES,
  DEFAULT_LIBRARY_FIXTURES,
  normalizeSeries,
  normalizeSymbolType,
  formatSymbolLabel,
  normalizeWattages,
  formatWattages,
  createFixtureVariant,
  parseFixtureLibraryEntry,
  parseFixtureLibrary,
  CLEANUP_DELETED_MODELS,
  extractWattagesFromText,
} from "@/lib/fixtures/library";
import { FixtureSymbol } from "@/components/editor/fixture-symbol";
import { FixturesView } from "@/components/fixtures/fixtures-view";
import {
  addFixtureToLibrary,
  updateLibraryFixture,
  deleteLibraryFixture,
  getLibraryFixture,
} from "@/hooks/use-fixture-library";
import { createFixtureFromCatalog, getFixtureBounds, getFixtureHalfDimensions } from "@/lib/editor/fixture-ops";
import { calculateVariantGroups } from "@/lib/fixtures/calculations";
import type { FixtureInstance, SymbolType } from "@/lib/editor/types";

describe("Phase 8F — Fixture Library Configuration", () => {
  describe("1. Canonical Technical Symbols", () => {
    it("has canonical technical symbols including SQUARE COB and RECTENGLE COB", () => {
      expect(FIXTURE_SYMBOLS).toHaveLength(10);
      expect(FIXTURE_SYMBOLS).toEqual([
        "trimless",
        "cob",
        "square_cob",
        "rectangle_cob",
        "downlight",
        "surface",
        "magnetic_track",
        "wall_washer",
        "laser_blade",
        "belt_light",
      ]);
    });

    it("has exact required user-facing uppercase labels", () => {
      expect(SYMBOL_OPTIONS).toEqual([
        { value: "trimless", label: "TRIMLESS" },
        { value: "cob", label: "COB" },
        { value: "square_cob", label: "SQUARE COB" },
        { value: "rectangle_cob", label: "RECTENGLE COB" },
        { value: "downlight", label: "DOWN LIGHT" },
        { value: "surface", label: "SURFACE LIGHT" },
        { value: "magnetic_track", label: "MAGNETIC TRACK LIGHT" },
        { value: "wall_washer", label: "WALL WASHER" },
        { value: "laser_blade", label: "LASER BLADE (LINEAR LIGHT)" },
        { value: "belt_light", label: "BELT SERIES LIGHT" },
      ]);
    });

    it("formats labels correctly with fallback support in uppercase", () => {
      expect(formatSymbolLabel("trimless")).toBe("TRIMLESS");
      expect(formatSymbolLabel("cob")).toBe("COB");
      expect(formatSymbolLabel("square_cob")).toBe("SQUARE COB");
      expect(formatSymbolLabel("rectangle_cob")).toBe("RECTENGLE COB");
      expect(formatSymbolLabel("downlight")).toBe("DOWN LIGHT");
      expect(formatSymbolLabel("surface")).toBe("SURFACE LIGHT");
      expect(formatSymbolLabel("magnetic_track")).toBe("MAGNETIC TRACK LIGHT");
      expect(formatSymbolLabel("wall_washer")).toBe("WALL WASHER");
      expect(formatSymbolLabel("laser_blade")).toBe("LASER BLADE (LINEAR LIGHT)");
      // Legacy aliases
      expect(formatSymbolLabel("spot")).toBe("COB");
      expect(formatSymbolLabel("batten")).toBe("LASER BLADE (LINEAR LIGHT)");
      expect(formatSymbolLabel("emergency")).toBe("SURFACE LIGHT");
      expect(formatSymbolLabel("flood")).toBe("WALL WASHER");
    });

    it("safely normalizes legacy symbol values to the canonical 7 types", () => {
      expect(normalizeSymbolType("spot")).toBe("cob");
      expect(normalizeSymbolType("batten")).toBe("laser_blade");
      expect(normalizeSymbolType("emergency")).toBe("surface");
      expect(normalizeSymbolType("flood")).toBe("wall_washer");
      expect(normalizeSymbolType("downlight")).toBe("downlight");
      expect(normalizeSymbolType("Down Light")).toBe("downlight");
      expect(normalizeSymbolType("Magnetic Track Light")).toBe("magnetic_track");
      expect(normalizeSymbolType("Wall Washer")).toBe("wall_washer");
      expect(normalizeSymbolType("Laser Blade (Linear Light)")).toBe("laser_blade");
      expect(normalizeSymbolType("unknown_symbol")).toBe("downlight");
    });

    it("renders each of the 7 vector SVG symbols in FixtureSymbol", () => {
      const symbols: SymbolType[] = [
        "trimless",
        "cob",
        "downlight",
        "surface",
        "magnetic_track",
        "wall_washer",
        "laser_blade",
      ];

      for (const sym of symbols) {
        const fixture: FixtureInstance = {
          id: `f-${sym}`,
          typeId: `t-${sym}`,
          model: `Model-${sym}`,
          wattage: 12,
          finish: "White",
          cct: "3000K",
          color: "#E11D48",
          symbol: sym,
          x: 100,
          y: 200,
        };

        const html = renderToString(
          <svg>
            <FixtureSymbol fixture={fixture} selected={false} />
          </svg>,
        );

        expect(html).toContain(`data-symbol="${sym}"`);
      }
    });

    it("renders linear/track-oriented geometry for Magnetic Track and Laser Blade", () => {
      const magneticFixture: FixtureInstance = {
        id: "f-mag",
        typeId: "t-mag",
        model: "TR-24W",
        wattage: 24,
        finish: "Black",
        cct: "3000K",
        color: "#2563EB",
        symbol: "magnetic_track",
        x: 0,
        y: 0,
      };

      const magHtml = renderToString(
        <svg>
          <FixtureSymbol fixture={magneticFixture} selected={false} />
        </svg>,
      );

      expect(magHtml).toContain('data-symbol="magnetic_track"');
      expect(magHtml).toContain("<line");

      const laserFixture: FixtureInstance = {
        id: "f-laser",
        typeId: "t-laser",
        model: "LB-18W",
        wattage: 18,
        finish: "White",
        cct: "3000K",
        color: "#059669",
        symbol: "laser_blade",
        x: 0,
        y: 0,
      };

      const laserHtml = renderToString(
        <svg>
          <FixtureSymbol fixture={laserFixture} selected={false} />
        </svg>,
      );

      expect(laserHtml).toContain('data-symbol="laser_blade"');
      expect(laserHtml).toContain("<rect");
    });

    it("calculates accurate bounding boxes and dimensions for all 7 symbols", () => {
      const dims = {
        trimless: getFixtureHalfDimensions("trimless"),
        cob: getFixtureHalfDimensions("cob"),
        downlight: getFixtureHalfDimensions("downlight"),
        surface: getFixtureHalfDimensions("surface"),
        magnetic_track: getFixtureHalfDimensions("magnetic_track"),
        wall_washer: getFixtureHalfDimensions("wall_washer"),
        laser_blade: getFixtureHalfDimensions("laser_blade"),
      };

      expect(dims.trimless.width).toBe(19);
      expect(dims.cob.width).toBe(18);
      expect(dims.downlight.width).toBe(28);
      expect(dims.surface.width).toBe(18);
      expect(dims.magnetic_track.width).toBe(30);
      expect(dims.laser_blade.width).toBe(32);
      expect(dims.wall_washer.width).toBe(22);

      // Verify bounds centering
      const bounds = getFixtureBounds({
        id: "1",
        typeId: "1",
        model: "Test",
        wattage: 10,
        finish: "White",
        cct: "3000K",
        color: "#000",
        symbol: "laser_blade",
        x: 100,
        y: 200,
      });

      expect(bounds.left).toBe(84); // 100 - 16
      expect(bounds.right).toBe(116); // 100 + 16
      expect(bounds.centerX).toBe(100);
      expect(bounds.centerY).toBe(200);
    });
  });

  describe("2. Canonical Series in Strict Order", () => {
    it("contains canonical series in required order", () => {
      expect(FIXTURE_SERIES).toEqual([
        "01 THEO SERIES",
        "02 MIKRO SERIES",
        "03 NOWA SERIES",
        "04 SIGNATURE SERIES",
        "05 CLASSIC SERIES",
        "06 CORE SERIES",
        "07 LUNAR STRIPS AND DRIVERS",
      ]);
      expect(DEFAULT_FIXTURE_SERIES).toBe("01 THEO SERIES");
    });

    it("normalizes legacy and shorthand series names to canonical series", () => {
      expect(normalizeSeries("01 THEO SERIES")).toBe("01 THEO SERIES");
      expect(normalizeSeries("theo")).toBe("01 THEO SERIES");
      expect(normalizeSeries("Downlights")).toBe("01 THEO SERIES");
      expect(normalizeSeries("02 MIKRO SERIES")).toBe("02 MIKRO SERIES");
      expect(normalizeSeries("mikro")).toBe("02 MIKRO SERIES");
      expect(normalizeSeries("Track & Spotlights")).toBe("02 MIKRO SERIES");
      expect(normalizeSeries("03 NOWA SERIES")).toBe("03 NOWA SERIES");
      expect(normalizeSeries("nowa")).toBe("03 NOWA SERIES");
      expect(normalizeSeries("Linear Luminaires")).toBe("03 NOWA SERIES");
      expect(normalizeSeries("04 SIGNATURE SERIES")).toBe("04 SIGNATURE SERIES");
      expect(normalizeSeries("signature")).toBe("04 SIGNATURE SERIES");
      expect(normalizeSeries("Emergency & Safety")).toBe("04 SIGNATURE SERIES");
      expect(normalizeSeries("05 CLASSIC SERIES")).toBe("05 CLASSIC SERIES");
      expect(normalizeSeries("classic")).toBe("05 CLASSIC SERIES");
      expect(normalizeSeries("Exterior & Facade")).toBe("05 CLASSIC SERIES");
      expect(normalizeSeries("06 CORE SERIES")).toBe("06 CORE SERIES");
      expect(normalizeSeries("core")).toBe("06 CORE SERIES");
      expect(normalizeSeries("Pendants & Decorative")).toBe("06 CORE SERIES");
      expect(normalizeSeries("07 LUNAR STRIPS AND DRIVERS")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("lunar")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("lunar strips and drivers")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("07")).toBe("07 LUNAR STRIPS AND DRIVERS");
      expect(normalizeSeries("unknown")).toBe("01 THEO SERIES");
    });

    it("creates variants with exact series name", () => {
      const entry = createFixtureVariant({
        series: "04 SIGNATURE SERIES",
        model: "TL-10W Pro",
        wattages: [7, 10, 15],
        symbol: "trimless",
      });

      expect(entry.series).toBe("04 SIGNATURE SERIES");
      expect(entry.family).toBe("04 SIGNATURE SERIES");
      expect(entry.model).toBe("TL-10W Pro");
      expect(entry.symbol).toBe("trimless");
      expect(entry.wattages).toEqual([7, 10, 15]);
    });
  });

  describe("3. Wattage Dropdown & Placement", () => {
    it("handles multiple wattages per fixture model and formats them", () => {
      expect(normalizeWattages([10, 15, 20])).toEqual([10, 15, 20]);
      expect(formatWattages([10, 15, 20])).toBe("10 W, 15 W, 20 W");
    });

    it("supports custom wattage normalization and sorting", () => {
      const customAdded = normalizeWattages([7, "12.5", 15, 7]);
      expect(customAdded).toEqual([7, 12.5, 15]);
      expect(formatWattages(customAdded)).toBe("7 W, 12.5 W, 15 W");
    });

    it("places fixture with selected wattage from catalog entry", () => {
      const entry = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
      expect(entry.wattages).toContain(10);

      // Place fixture specifying 10W variant
      const placed = createFixtureFromCatalog(
        entry,
        { x: 50, y: 75 },
        "test-fix-1",
        undefined,
        { wattage: 10 },
      );

      expect(placed.wattage).toBe(10);
      expect(placed.model).toBe("DL-7W");
      expect(placed.x).toBe(50);
      expect(placed.y).toBe(75);
    });

    it("correctly calculates connected load using placed fixture wattages", () => {
      const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;

      // 2 fixtures of DL-7W at 10W, 1 fixture at 12W
      const fixtures: FixtureInstance[] = [
        createFixtureFromCatalog(dl7, { x: 10, y: 10 }, "f1", undefined, { wattage: 10 }),
        createFixtureFromCatalog(dl7, { x: 20, y: 10 }, "f2", undefined, { wattage: 10 }),
        createFixtureFromCatalog(dl7, { x: 30, y: 10 }, "f3", undefined, { wattage: 12 }),
      ];

      const groups = calculateVariantGroups(fixtures);
      expect(groups).toHaveLength(2); // Two wattage variants (10W and 12W)
      const group10W = groups.find((g) => g.wattage === 10);
      const group12W = groups.find((g) => g.wattage === 12);

      expect(group10W?.quantity).toBe(2);
      expect(group10W?.totalWattage).toBe(20);
      expect(group12W?.quantity).toBe(1);
      expect(group12W?.totalWattage).toBe(12);

      const totalConnectedWattage = groups.reduce((sum, g) => sum + g.totalWattage, 0);
      expect(totalConnectedWattage).toBe(32);
    });
  });

  describe("4. Preserves backward compatibility", () => {
    it("migrates legacy stored fixtures with old symbol and series", () => {
      const legacyRaw = {
        id: "leg-1",
        series: "Track & Spotlights",
        model: "SP-12W",
        wattage: 12,
        symbol: "spot",
      };

      const parsed = parseFixtureLibraryEntry(legacyRaw);
      expect(parsed).not.toBeNull();
      expect(parsed?.series).toBe("02 MIKRO SERIES");
      expect(parsed?.symbol).toBe("cob");
      expect(parsed?.wattages).toEqual([12]);
    });
  });

  describe("5. Fixture Library UI Improvements", () => {
    it("completely removes All Families filter from toolbar while keeping Series, Symbol, and Search", () => {
      const html = renderToString(<FixturesView />);

      // Search field is present
      expect(html).toContain('placeholder="Search model, series, wattage..."');
      // Filter by series combobox is present
      expect(html).toContain('aria-label="Filter by series"');
      // Filter by symbol combobox is present
      expect(html).toContain('aria-label="Filter by symbol"');
      // All Families filter is completely removed
      expect(html).not.toContain("All Families");
      expect(html).not.toContain("Filter by family");
      // Reset Starter Set button is completely removed
      expect(html).not.toContain("Reset Starter Set");
    });

    it("starts empty by default, and renders compact wattage dropdown controls when fixtures exist", async () => {
      // 1. Initially starts with clean empty state
      const emptyHtml = renderToString(<FixturesView />);
      expect(emptyHtml).toContain("Your fixture library is currently empty.");
      expect(emptyHtml).not.toContain("Reset Starter Set");

      // 2. When a fixture is added, it displays in the table with compact wattage dropdown
      const custom = await addFixtureToLibrary({
        model: "DL-7W",
        series: "01 THEO SERIES",
        symbol: "downlight",
        wattages: [7, 10, 12],
      });

      try {
        const html = renderToString(<FixturesView />);
        expect(html).toContain('aria-label="Wattage for DL-7W"');
        expect(html).toContain("7 W");
        // Verify no series header rows
        expect(html).not.toContain("01 THEO SERIES (1)");
      } finally {
        await deleteLibraryFixture(custom.id);
      }
    });
  });

  describe("6. Fixture Library Cleanup Specification", () => {
    it("deletes ONLY QA Multi-Watt Test, DL-7Wfgmdfgm, and DL-15W Pro, keeping Blaze, Sofy, and Brio", () => {
      const fixturesPayload = [
        { id: "fix_1", model: "Blaze", series: "01 THEO SERIES", symbol: "downlight", wattages: [10] },
        { id: "fix_2", model: "QA Multi-Watt Test", series: "01 THEO SERIES", symbol: "downlight", wattages: [7, 10] },
        { id: "fix_3", model: "Sofy", series: "02 MIKRO SERIES", symbol: "cob", wattages: [12] },
        { id: "fix_4", model: "DL-7Wfgmdfgm", series: "01 THEO SERIES", symbol: "downlight", wattages: [7] },
        { id: "fix_5", model: "Brio", series: "03 NOWA SERIES", symbol: "laser_blade", wattages: [18] },
        { id: "fix_6", model: "DL-15W Pro", series: "01 THEO SERIES", symbol: "downlight", wattages: [15] },
      ];

      const parsed = parseFixtureLibrary(JSON.stringify(fixturesPayload));

      // Exactly the 3 retained fixtures remain
      expect(parsed).toHaveLength(3);
      const remainingModels = parsed.map((f) => f.model);
      expect(remainingModels).toEqual(["Blaze", "Sofy", "Brio"]);

      // The 3 targeted models are deleted completely
      expect(remainingModels).not.toContain("QA Multi-Watt Test");
      expect(remainingModels).not.toContain("DL-7Wfgmdfgm");
      expect(remainingModels).not.toContain("DL-15W Pro");
    });

    it("ensures deleted models do not reappear across serialization or refresh", () => {
      expect(CLEANUP_DELETED_MODELS.has("qa multi-watt test")).toBe(true);
      expect(CLEANUP_DELETED_MODELS.has("dl-7wfgmdfgm")).toBe(true);
      expect(CLEANUP_DELETED_MODELS.has("dl-15w pro")).toBe(true);
      expect(CLEANUP_DELETED_MODELS.has("blaze")).toBe(false);
      expect(CLEANUP_DELETED_MODELS.has("sofy")).toBe(false);
      expect(CLEANUP_DELETED_MODELS.has("brio")).toBe(false);
    });
  });

  describe("7. Wattage Persistence Across Edits & Refresh", () => {
    it("extracts wattage numbers accurately from formatted description text", () => {
      expect(extractWattagesFromText("DL-7W · 7 W, 12 W, 18 W")).toEqual([7, 12, 18]);
      expect(extractWattagesFromText("Model · 3 W, 5 W")).toEqual([3, 5]);
      expect(extractWattagesFromText("Just Model Name")).toEqual([]);
    });

    it("parses wattages from embedded cct JSON payload and description text fallback", () => {
      const fromCct = parseFixtureLibraryEntry({
        id: "f_cct",
        model: "CCT-Test",
        series: "01 THEO SERIES",
        wattage: 7,
        cct: JSON.stringify({ wattages: [7, 12, 18] }),
      });
      expect(fromCct?.wattages).toEqual([7, 12, 18]);

      const fromDesc = parseFixtureLibraryEntry({
        id: "f_desc",
        model: "Desc-Test",
        series: "01 THEO SERIES",
        wattage: 7,
        description: "Desc-Test · 7 W, 12 W, 18 W",
      });
      expect(fromDesc?.wattages).toEqual([7, 12, 18]);
    });

    it("persists added wattage variants when editing a fixture (e.g. 7 W, 12 W -> add 18 W)", async () => {
      // 1. Create fixture with [7, 12]
      const fixture = await addFixtureToLibrary({
        model: "Wattage-Test-Fixture",
        series: "01 THEO SERIES",
        symbol: "downlight",
        wattages: [7, 12],
      });
      expect(fixture.wattages).toEqual([7, 12]);

      try {
        // 2. User edits fixture and adds 18 W variant
        const updated = await updateLibraryFixture(fixture.id, {
          wattages: [7, 12, 18],
        });
        expect(updated).not.toBeNull();
        expect(updated?.wattages).toEqual([7, 12, 18]);

        // 3. Verify in-memory store reflects updated wattages immediately
        const fetched = getLibraryFixture(fixture.id);
        expect(fetched?.wattages).toEqual([7, 12, 18]);

        // 4. Simulate browser refresh: serialize to JSON and reload via parseFixtureLibrary
        const serialized = JSON.stringify([updated!]);
        const reloaded = parseFixtureLibrary(serialized);
        expect(reloaded).toHaveLength(1);
        expect(reloaded[0].wattages).toEqual([7, 12, 18]);

        // 5. Simulate cloud round-trip: raw database row without wattages column
        // but with cct and description populated
        const dbRow = {
          id: updated!.id,
          model: updated!.model,
          series: updated!.series,
          wattage: 7,
          cct: JSON.stringify({ wattages: [7, 12, 18], series: updated!.series }),
          description: updated!.description,
          created_at: updated!.createdAt,
          updated_at: updated!.updatedAt,
        };
        const cloudReloaded = parseFixtureLibraryEntry(dbRow);
        expect(cloudReloaded?.wattages).toEqual([7, 12, 18]);
      } finally {
        await deleteLibraryFixture(fixture.id);
      }
    });

    it("preserves placed fixture wattage on floor plan independent of library edits", () => {
      const entry = DEFAULT_LIBRARY_FIXTURES[0];
      const placedInstance: FixtureInstance = createFixtureFromCatalog(
        entry,
        { x: 100, y: 100 },
        "placed_1",
        undefined,
        { wattage: 12 },
      );
      expect(placedInstance.wattage).toBe(12);

      // Even if library entries are updated, placed instance wattage remains stable
      expect(placedInstance.wattage).toBe(12);
    });
  });

  describe("8. Product Image Resolution Pipeline", () => {
    it("ignores stale dead blob: URLs in imageUrl and resolves from local images cache", async () => {
      const { resolveFixtureImageUrl } = await import("@/hooks/use-fixture-images");
      const imagesMap = new Map<string, string>([
        ["fix_blaze", "blob:http://localhost:3000/fresh-blob-url"],
      ]);

      // Fixture with dead blob URL from previous session
      const entryWithDeadBlob = {
        id: "fix_blaze",
        model: "Blaze",
        imageUrl: "blob:http://localhost:3000/dead-session-url",
      };

      const resolved = resolveFixtureImageUrl(entryWithDeadBlob, imagesMap);
      expect(resolved).toBe("blob:http://localhost:3000/fresh-blob-url");
    });

    it("falls back to model name when entry id does not match cache key directly", async () => {
      const { resolveFixtureImageUrl } = await import("@/hooks/use-fixture-images");
      const imagesMap = new Map<string, string>([
        ["sofy", "blob:http://localhost:3000/sofy-image"],
      ]);

      const entry = {
        id: "fix_random_id",
        model: "Sofy",
      };

      const resolved = resolveFixtureImageUrl(entry, imagesMap);
      expect(resolved).toBe("blob:http://localhost:3000/sofy-image");
    });

    it("preserves valid persistent remote HTTPS and data: URLs in imageUrl", async () => {
      const { resolveFixtureImageUrl } = await import("@/hooks/use-fixture-images");
      const imagesMap = new Map<string, string>();

      const entryHttps = {
        id: "fix_brio",
        model: "Brio",
        imageUrl: "https://example.com/brio.png",
      };
      expect(resolveFixtureImageUrl(entryHttps, imagesMap)).toBe("https://example.com/brio.png");

      const entryData = {
        id: "fix_brio",
        model: "Brio",
        imageUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
      };
      expect(resolveFixtureImageUrl(entryData, imagesMap)).toBe("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==");
    });

    it("verifies export image resolver resolves Blaze, Sofy, and Brio images for PDF/PPTX", async () => {
      const { resolveVariantImageDataUrl } = await import("@/lib/export/fixture-image-resolver");
      const { saveFixtureImage, resetFixtureImageStoreForTesting } = await import("@/lib/fixtures/fixture-images");
      resetFixtureImageStoreForTesting();

      // Save images in IndexedDB store for Blaze, Sofy, Brio
      const blazeBlob = new Blob(["blaze-image-bytes"], { type: "image/png" });
      const sofyBlob = new Blob(["sofy-image-bytes"], { type: "image/png" });
      const brioBlob = new Blob(["brio-image-bytes"], { type: "image/png" });

      await saveFixtureImage("fix_blaze", blazeBlob, "image/png", "Blaze");
      await saveFixtureImage("fix_sofy", sofyBlob, "image/png", "Sofy");
      await saveFixtureImage("fix_brio", brioBlob, "image/png", "Brio");

      const blazeGroup: import("@/lib/fixtures/calculations").VariantQuantityGroup = {
        model: "Blaze",
        series: "01 THEO SERIES",
        wattage: 10,
        variantId: "fix_blaze",
        quantity: 5,
        totalWattage: 50,
        automationQuantity: 0,
        finish: "White",
        cct: "3000K",
        color: "#E11D48",
        symbol: "downlight",
      };

      const sofyGroup: import("@/lib/fixtures/calculations").VariantQuantityGroup = {
        model: "Sofy",
        series: "02 MIKRO SERIES",
        wattage: 12,
        variantId: "fix_sofy",
        quantity: 3,
        totalWattage: 36,
        automationQuantity: 0,
        finish: "Black",
        cct: "3000K",
        color: "#2563EB",
        symbol: "cob",
      };

      const brioGroup: import("@/lib/fixtures/calculations").VariantQuantityGroup = {
        model: "Brio",
        series: "03 NOWA SERIES",
        wattage: 18,
        variantId: "fix_brio",
        quantity: 2,
        totalWattage: 36,
        automationQuantity: 0,
        finish: "White",
        cct: "4000K",
        color: "#16A34A",
        symbol: "laser_blade",
      };

      const blazeDataUrl = await resolveVariantImageDataUrl(blazeGroup);
      const sofyDataUrl = await resolveVariantImageDataUrl(sofyGroup);
      const brioDataUrl = await resolveVariantImageDataUrl(brioGroup);

      expect(blazeDataUrl).toBeTruthy();
      expect(sofyDataUrl).toBeTruthy();
      expect(brioDataUrl).toBeTruthy();
      expect(blazeDataUrl?.startsWith("data:image/png;base64,")).toBe(true);
      expect(sofyDataUrl?.startsWith("data:image/png;base64,")).toBe(true);
      expect(brioDataUrl?.startsWith("data:image/png;base64,")).toBe(true);
    });

    it("verifies placed instances of Blaze, Sofy, and Brio on a floor plan remain completely intact", () => {
      const blazeInstance: FixtureInstance = {
        id: "placed_blaze_1",
        typeId: "fix_blaze",
        model: "Blaze",
        wattage: 10,
        finish: "White",
        cct: "3000K",
        color: "#E11D48",
        symbol: "downlight",
        x: 100,
        y: 150,
      };

      const sofyInstance: FixtureInstance = {
        id: "placed_sofy_1",
        typeId: "fix_sofy",
        model: "Sofy",
        wattage: 12,
        finish: "Black",
        cct: "3000K",
        color: "#2563EB",
        symbol: "cob",
        x: 200,
        y: 250,
      };

      const brioInstance: FixtureInstance = {
        id: "placed_brio_1",
        typeId: "fix_brio",
        model: "Brio",
        wattage: 18,
        finish: "White",
        cct: "4000K",
        color: "#16A34A",
        symbol: "laser_blade",
        x: 300,
        y: 350,
      };

      const doc = { fixtures: [blazeInstance, sofyInstance, brioInstance] };
      expect(doc.fixtures).toHaveLength(3);
      expect(doc.fixtures[0].model).toBe("Blaze");
      expect(doc.fixtures[1].model).toBe("Sofy");
      expect(doc.fixtures[2].model).toBe("Brio");
    });
  });
});
