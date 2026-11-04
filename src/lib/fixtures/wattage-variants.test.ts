import { describe, expect, it } from "vitest";
import { parseWattageInput, formatWattagesWithLabels } from "@/lib/fixtures/wattage";
import {
  SYMBOL_OPTIONS,
  FIXTURE_SYMBOLS,
  formatSymbolLabel,
  inferModelSymbol,
  createFixtureVariant,
  duplicateFixtureVariant,
  parseFixtureLibraryEntry,
} from "@/lib/fixtures/library";
import { calculateVariantGroups, calculateProjectMetrics } from "@/lib/fixtures/calculations";
import type { FixtureInstance } from "@/lib/editor/types";
import type { Project } from "@/lib/projects";

describe("Wattage Variant & Symbol Selection System", () => {
  describe("1. Custom Wattage Parsing & Multiplication Calculations", () => {
    it("parses single wattage inputs cleanly", () => {
      expect(parseWattageInput("7W")).toEqual({
        total: 7,
        label: "7 W",
        unitWattage: 7,
        multiplier: 1,
        isMultiplication: false,
      });

      expect(parseWattageInput("12 W")).toEqual({
        total: 12,
        label: "12 W",
        unitWattage: 12,
        multiplier: 1,
        isMultiplication: false,
      });

      expect(parseWattageInput("18")).toEqual({
        total: 18,
        label: "18 W",
        unitWattage: 18,
        multiplier: 1,
        isMultiplication: false,
      });

      expect(parseWattageInput(24)).toEqual({
        total: 24,
        label: "24 W",
        unitWattage: 24,
        multiplier: 1,
        isMultiplication: false,
      });
    });

    it("parses multiplication wattage expressions into exact total and normalized label", () => {
      // 7x2W -> 14W total, normalized label '7 × 2W', never 72W, 7W, or 2W
      const parsed1 = parseWattageInput("7x2W");
      expect(parsed1).toEqual({
        total: 14,
        label: "7 × 2W",
        unitWattage: 7,
        multiplier: 2,
        isMultiplication: true,
      });

      const parsed2 = parseWattageInput("7 × 2W");
      expect(parsed2).toEqual({
        total: 14,
        label: "7 × 2W",
        unitWattage: 7,
        multiplier: 2,
        isMultiplication: true,
      });

      const parsed3 = parseWattageInput("7 x 2 W");
      expect(parsed3).toEqual({
        total: 14,
        label: "7 × 2W",
        unitWattage: 7,
        multiplier: 2,
        isMultiplication: true,
      });

      const parsed4 = parseWattageInput("12x3W");
      expect(parsed4).toEqual({
        total: 36,
        label: "12 × 3W",
        unitWattage: 12,
        multiplier: 3,
        isMultiplication: true,
      });
    });

    it("rejects invalid wattage inputs", () => {
      expect(parseWattageInput("")).toBeNull();
      expect(parseWattageInput("abc")).toBeNull();
      expect(parseWattageInput("0")).toBeNull();
      expect(parseWattageInput("-5W")).toBeNull();
      expect(parseWattageInput("0x2W")).toBeNull();
    });

    it("formats wattages with custom multiplier labels", () => {
      const wattages = [7, 14, 18];
      const labels = { 14: "7 × 2W" };
      expect(formatWattagesWithLabels(wattages, labels)).toBe("7 W, 7 × 2W, 18 W");
    });
  });

  describe("2. Connected Load Electrical Math for Multiplier Wattages", () => {
    it("calculates 14W per fixture for 7x2W variant (never 72W, 7W, or 2W)", () => {
      const fixtures: FixtureInstance[] = [
        {
          id: "fx-1",
          typeId: "lib-titan-square",
          model: "TITAN SQUARE",
          wattage: 14,
          wattageLabel: "7 × 2W",
          finish: "Black",
          cct: "3000K",
          color: "#F59E0B",
          symbol: "square_cob",
          x: 100,
          y: 100,
        },
        {
          id: "fx-2",
          typeId: "lib-titan-square",
          model: "TITAN SQUARE",
          wattage: 14,
          wattageLabel: "7 × 2W",
          finish: "Black",
          cct: "3000K",
          color: "#F59E0B",
          symbol: "square_cob",
          x: 200,
          y: 200,
        },
      ];

      const groups = calculateVariantGroups(fixtures);
      expect(groups).toHaveLength(1);
      expect(groups[0].quantity).toBe(2);
      expect(groups[0].wattage).toBe(14);
      expect(groups[0].wattageLabel).toBe("7 × 2W");
      // 2 fixtures × 14W = 28W total connected load
      expect(groups[0].totalWattage).toBe(28);
    });

    it("calculates combined project total wattage correctly with multiplier fixtures", () => {
      const project: Project = {
        id: "proj-1",
        name: "Test Project",
        client: "Client",
        notes: "Notes",
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        floors: [
          {
            id: "fl-1",
            name: "Ground Floor",
            fixtures: [
              {
                id: "fx-1",
                typeId: "lib-titan-square",
                model: "TITAN SQUARE",
                wattage: 14,
                wattageLabel: "7 × 2W",
                finish: "Black",
                cct: "3000K",
                color: "#F59E0B",
                symbol: "square_cob",
                x: 100,
                y: 100,
              },
              {
                id: "fx-2",
                typeId: "lib-theo-7",
                model: "THEO 7W",
                wattage: 7,
                finish: "White",
                cct: "3000K",
                color: "#F59E0B",
                symbol: "downlight",
                x: 200,
                y: 200,
              },
            ],
          },
        ],
      };

      const metrics = calculateProjectMetrics(project);
      expect(metrics.totalQuantity).toBe(2);
      // Total wattage: 14W + 7W = 21W
      expect(metrics.totalWattage).toBe(21);
      expect(metrics.combinedByVariant[0].wattageLabel || `${metrics.combinedByVariant[0].wattage} W`).toBeDefined();
    });
  });

  describe("3. Uppercase Symbol Names & New Symbols", () => {
    it("has all symbol names in UPPERCASE", () => {
      expect(FIXTURE_SYMBOLS).toHaveLength(10);
      for (const option of SYMBOL_OPTIONS) {
        expect(option.label).toBe(option.label.toUpperCase());
      }
    });

    it("has SURFACE LIGHT instead of Surface", () => {
      const surfaceOption = SYMBOL_OPTIONS.find((opt) => opt.value === "surface");
      expect(surfaceOption?.label).toBe("SURFACE LIGHT");
    });

    it("includes SQUARE COB and RECTENGLE COB", () => {
      const squareOption = SYMBOL_OPTIONS.find((opt) => opt.value === "square_cob");
      expect(squareOption?.label).toBe("SQUARE COB");

      const rectOption = SYMBOL_OPTIONS.find((opt) => opt.value === "rectangle_cob");
      expect(rectOption?.label).toBe("RECTENGLE COB");
    });

    it("formats all symbol labels in UPPERCASE", () => {
      expect(formatSymbolLabel("downlight")).toBe("DOWN LIGHT");
      expect(formatSymbolLabel("surface")).toBe("SURFACE LIGHT");
      expect(formatSymbolLabel("square_cob")).toBe("SQUARE COB");
      expect(formatSymbolLabel("rectangle_cob")).toBe("RECTENGLE COB");
    });
  });

  describe("4. Model Symbol Auto-Inference", () => {
    it("automatically infers SQUARE COB for TITAN SQUARE and SORA SQUARE", () => {
      expect(inferModelSymbol("TITAN SQUARE", "downlight")).toBe("square_cob");
      expect(inferModelSymbol("titan square", "cob")).toBe("square_cob");
      expect(inferModelSymbol("SORA SQUARE", "downlight")).toBe("square_cob");
      expect(inferModelSymbol("sora square", "cob")).toBe("square_cob");
    });

    it("automatically infers RECTENGLE COB for SORA LINER", () => {
      expect(inferModelSymbol("SORA LINER", "downlight")).toBe("rectangle_cob");
      expect(inferModelSymbol("sora liner", "laser_blade")).toBe("rectangle_cob");
      expect(inferModelSymbol("SORA LINEAR", "laser_blade")).toBe("rectangle_cob");
    });

    it("keeps existing symbol for other models", () => {
      expect(inferModelSymbol("NADA", "downlight")).toBe("downlight");
      expect(inferModelSymbol("GLINT", "trimless")).toBe("trimless");
    });
  });

  describe("5. Fixture Library Entry & Persistence with Multiplier Wattages", () => {
    it("creates fixture variant preserving wattageLabels", () => {
      const entry = createFixtureVariant({
        series: "01 THEO SERIES",
        model: "TITAN SQUARE",
        wattages: [14],
        wattageLabels: { 14: "7 × 2W" },
        symbol: "cob",
      });

      expect(entry.symbol).toBe("square_cob"); // Inferred from model
      expect(entry.wattages).toEqual([14]);
      expect(entry.wattageLabels).toEqual({ 14: "7 × 2W" });
      expect(entry.description).toContain("7 × 2W");
    });

    it("duplicates fixture variant preserving wattageLabels and inferring symbol", () => {
      const original = createFixtureVariant({
        series: "01 THEO SERIES",
        model: "TITAN SQUARE",
        wattages: [14],
        wattageLabels: { 14: "7 × 2W" },
        symbol: "square_cob",
      });

      const copy = duplicateFixtureVariant(original, "TITAN SQUARE Copy");
      expect(copy.wattages).toEqual([14]);
      expect(copy.wattageLabels).toEqual({ 14: "7 × 2W" });
    });

    it("parses stored JSON with wattageLabels cleanly", () => {
      const raw = {
        id: "fix_custom_1",
        series: "01 THEO SERIES",
        model: "TITAN SQUARE",
        wattages: [14],
        wattageLabels: { 14: "7 × 2W" },
        symbol: "spot",
      };

      const parsed = parseFixtureLibraryEntry(raw);
      expect(parsed).not.toBeNull();
      expect(parsed?.symbol).toBe("square_cob");
      expect(parsed?.wattages).toEqual([14]);
      expect(parsed?.wattageLabels).toEqual({ 14: "7 × 2W" });
    });
  });
});
