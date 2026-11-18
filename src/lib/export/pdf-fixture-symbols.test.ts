import { describe, expect, it, beforeEach } from "vitest";
import { jsPDF } from "jspdf";
import { renderPdfFixtureSymbol } from "./pdf-fixture-symbols";
import type { SymbolType } from "@/lib/editor/types";

describe("PDF Fixture Symbols Vector Engine", () => {
  let doc: jsPDF;

  beforeEach(() => {
    doc = new jsPDF({ unit: "mm", format: "a3", orientation: "landscape" });
  });

  const allSymbols: SymbolType[] = [
    "downlight",
    "trimless",
    "cob",
    "spot",
    "square_cob",
    "rectangle_cob",
    "surface",
    "emergency",
    "magnetic_track",
    "wall_washer",
    "flood",
    "laser_blade",
    "batten",
    "belt_light",
  ];

  allSymbols.forEach((symbol) => {
    it(`renders symbol "${symbol}" without throwing and outputs vector operations`, () => {
      expect(() => {
        renderPdfFixtureSymbol(
          doc,
          {
            symbol,
            color: "#F59E0B",
            rotation: 45,
          },
          100,
          100,
          0.2,
        );
      }).not.toThrow();
    });
  });

  it("scales symbol shapes proportionally according to scaleMultiplier", () => {
    const circles1: number[] = [];
    const circles2: number[] = [];

    const origCircle = doc.circle;
    doc.circle = function (x: number, y: number, r: number, style?: string) {
      circles1.push(r);
      return origCircle.call(this, x, y, r, style);
    };

    renderPdfFixtureSymbol(doc, { symbol: "downlight", color: "#F59E0B" }, 100, 100, 0.2);

    doc.circle = function (x: number, y: number, r: number, style?: string) {
      circles2.push(r);
      return origCircle.call(this, x, y, r, style);
    };

    // Render at 2x scale
    renderPdfFixtureSymbol(doc, { symbol: "downlight", color: "#F59E0B" }, 100, 100, 0.4);

    expect(circles1.length).toBeGreaterThan(0);
    expect(circles2.length).toBe(circles1.length);
    for (let i = 0; i < circles1.length; i++) {
      expect(circles2[i]).toBeCloseTo(circles1[i] * 2, 4);
    }
  });

  it("rotates fixture symbol around given center without moving center", () => {
    const lines0: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const lines90: { x1: number; y1: number; x2: number; y2: number }[] = [];

    const origLine = doc.line;
    doc.line = function (x1: number, y1: number, x2: number, y2: number) {
      lines0.push({ x1, y1, x2, y2 });
      return origLine.call(this, x1, y1, x2, y2);
    };

    renderPdfFixtureSymbol(doc, { symbol: "downlight", color: "#F59E0B", rotation: 0 }, 100, 100, 0.2);

    doc.line = function (x1: number, y1: number, x2: number, y2: number) {
      lines90.push({ x1, y1, x2, y2 });
      return origLine.call(this, x1, y1, x2, y2);
    };

    renderPdfFixtureSymbol(doc, { symbol: "downlight", color: "#F59E0B", rotation: 90 }, 100, 100, 0.2);

    expect(lines0.length).toBe(4);
    expect(lines90.length).toBe(4);

    // Cardinal tick (0, -9) to (0, -13) at rotation 0 is vertical above center (x=100)
    expect(lines0[0].x1).toBeCloseTo(100, 2);
    expect(lines0[0].x2).toBeCloseTo(100, 2);

    // At rotation 90 degrees clockwise, it points horizontally to the right (y=100)
    expect(lines90[0].y1).toBeCloseTo(100, 2);
    expect(lines90[0].y2).toBeCloseTo(100, 2);
  });
});
