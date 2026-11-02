import { describe, expect, it } from "vitest";
import {
  analyzeDrawingBackground,
  getDrawingPreviewFilter,
  convertCanvasDarkToWhite,
} from "./drawing-detection";

describe("Drawing Background Detection & White Background Engine", () => {
  it("detects a dark CAD drawing (black background with white lines)", () => {
    const width = 100;
    const height = 100;
    const data = new Uint8ClampedArray(width * height * 4);

    // Background is dark (near black, RGB: 15, 15, 15)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 15;
      data[i + 1] = 15;
      data[i + 2] = 15;
      data[i + 3] = 255;
    }

    // Add some white linework in the center
    for (let y = 40; y <= 60; y++) {
      for (let x = 40; x <= 60; x++) {
        const idx = (y * width + x) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = 255;
      }
    }

    const result = analyzeDrawingBackground({ data, width, height });
    expect(result.isDark).toBe(true);
    expect(result.avgPerimeterLuminance).toBeLessThan(50);
    expect(result.darkRatio).toBeGreaterThan(0.9);
  });

  it("detects a standard architectural drawing (white background with black linework)", () => {
    const width = 100;
    const height = 100;
    const data = new Uint8ClampedArray(width * height * 4);

    // Background is white (RGB: 250, 250, 250)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 250;
      data[i + 1] = 250;
      data[i + 2] = 250;
      data[i + 3] = 255;
    }

    // Add black walls / linework
    for (let y = 30; y <= 70; y++) {
      const idx = (y * width + 50) * 4;
      data[idx] = 0;
      data[idx + 1] = 0;
      data[idx + 2] = 0;
      data[idx + 3] = 255;
    }

    const result = analyzeDrawingBackground({ data, width, height });
    expect(result.isDark).toBe(false);
    expect(result.avgPerimeterLuminance).toBeGreaterThan(200);
    expect(result.darkRatio).toBe(0);
  });

  it("avoids unwanted inversion on colored renderings with light/white backgrounds", () => {
    const width = 100;
    const height = 100;
    const data = new Uint8ClampedArray(width * height * 4);

    // Margins are off-white / blueprint light tint
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 240;
      data[i + 1] = 242;
      data[i + 2] = 245;
      data[i + 3] = 255;
    }

    // Add rich colorful floor zones (red, green, blue interior regions)
    for (let y = 30; y <= 70; y++) {
      for (let x = 30; x <= 70; x++) {
        const idx = (y * width + x) * 4;
        data[idx] = 220; // Red
        data[idx + 1] = 80;  // Green
        data[idx + 2] = 50;  // Blue
      }
    }

    const result = analyzeDrawingBackground({ data, width, height });
    expect(result.isDark).toBe(false);
  });

  it("generates correct CSS preview filter string for Color and B&W modes", () => {
    const filterColor = getDrawingPreviewFilter({
      isBw: false,
    });
    expect(filterColor).toBeUndefined();

    const filterBw = getDrawingPreviewFilter({
      isBw: true,
      grayscaleIntensity: 100,
    });
    expect(filterBw).toBe("grayscale(100%) contrast(1.08)");

    const filterBwPartial = getDrawingPreviewFilter({
      isBw: true,
      grayscaleIntensity: 60,
    });
    expect(filterBwPartial).toBe("grayscale(60%) contrast(1.08)");
  });

  it("converts dark background canvas to clean white and light lines to dark", () => {
    // Create mock canvas
    const width = 10;
    const height = 10;
    const data = new Uint8ClampedArray(width * height * 4);

    // Fill background with black (0, 0, 0)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }

    // Center pixel is white linework (255, 255, 255)
    const centerIdx = (5 * width + 5) * 4;
    data[centerIdx] = 255;
    data[centerIdx + 1] = 255;
    data[centerIdx + 2] = 255;
    data[centerIdx + 3] = 255;

    const mockCtx = {
      getImageData: () => ({ data, width, height }),
      putImageData: () => {},
    } as unknown as CanvasRenderingContext2D;

    convertCanvasDarkToWhite(mockCtx, width, height, false);

    // Background pixel (index 0) should now be converted to clean white (255)
    expect(data[0]).toBe(255);
    expect(data[1]).toBe(255);
    expect(data[2]).toBe(255);

    // Center line pixel should now be converted to dark/black (0)
    expect(data[centerIdx]).toBe(0);
    expect(data[centerIdx + 1]).toBe(0);
    expect(data[centerIdx + 2]).toBe(0);
  });
});

