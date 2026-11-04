import { describe, expect, it } from "vitest";
import { A3_INCHES, PPTX_DESIGN, getPptxLayout } from "@/lib/export/pptx-export";

describe("A3 PowerPoint slide layout", () => {
  it("uses exact A3 landscape dimensions", () => {
    const layout = getPptxLayout("landscape");
    expect(layout.width).toBeCloseTo(420 / 25.4, 6);
    expect(layout.height).toBeCloseTo(297 / 25.4, 6);
    expect(layout.width).toBeCloseTo(A3_INCHES.width, 6);
    expect(layout.height).toBeCloseTo(A3_INCHES.height, 6);
  });

  it("uses exact A3 portrait dimensions", () => {
    const layout = getPptxLayout("portrait");
    expect(layout.width).toBeCloseTo(297 / 25.4, 6);
    expect(layout.height).toBeCloseTo(420 / 25.4, 6);
  });

  it("scales the established design canvas uniformly and centres it", () => {
    const layout = getPptxLayout("landscape");
    const scaledWidth = PPTX_DESIGN.width * layout.scale;
    const scaledHeight = PPTX_DESIGN.height * layout.scale;
    expect(scaledWidth).toBeLessThanOrEqual(layout.width + 1e-6);
    expect(scaledHeight).toBeLessThanOrEqual(layout.height + 1e-6);
    expect(layout.offsetX * 2 + scaledWidth).toBeCloseTo(layout.width, 6);
    expect(layout.offsetY * 2 + scaledHeight).toBeCloseTo(layout.height, 6);
    // The design keeps its 16:9 aspect ratio.
    expect(scaledWidth / scaledHeight).toBeCloseTo(PPTX_DESIGN.width / PPTX_DESIGN.height, 6);
  });
});
