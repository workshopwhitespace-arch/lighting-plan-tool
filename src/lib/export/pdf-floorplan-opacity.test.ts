import { describe, expect, it, vi } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";
import { exportToPdf } from "./pdf-export";
import { exportToPowerPoint } from "./pptx-export";
import type { Floor, Project } from "@/lib/projects";
import { parseProjects } from "@/lib/projects";

// Mock drawing raster loader to return a solid black test image
vi.mock("@/lib/export/drawing-render", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/export/drawing-render")>();
  const c = createCanvas(100, 100);
  const cctx = c.getContext("2d");
  cctx.fillStyle = "#000000";
  cctx.fillRect(0, 0, 100, 100);
  const blackDataUrl = c.toDataURL("image/png");

  return {
    ...actual,
    loadFloorDrawingRaster: vi.fn().mockImplementation(async () => {
      return {
        dataUrl: blackDataUrl,
        width: 1000,
        height: 800,
      };
    }),
  };
});

function createTestProject(id: string, name: string, floors: Floor[]): Project {
  return {
    id,
    name,
    client: "Test Client",
    notes: "Test Notes",
    floors,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

describe("PDF Floor Plan Opacity Verification", () => {
  it.each([
    { opacity: 1.0, expectedR: 0, expectedG: 0, expectedB: 0 },
    { opacity: 0.5, expectedR: 127, expectedG: 127, expectedB: 127 },
    { opacity: 0.25, expectedR: 191, expectedG: 191, expectedB: 191 },
  ])(
    "renders exported PDF with floor plan opacity at $opacity (visibly matches configured opacity)",
    async ({ opacity, expectedR, expectedG, expectedB }) => {
      const floor: Floor = {
        id: "fl_test",
        name: `Level ${Math.round(opacity * 100)}%`,
        fixtures: [
          {
            id: "fx_green",
            typeId: "typ_1",
            model: "Solid Green Spotlight",
            wattage: 12,
            finish: "White",
            cct: "3000K",
            color: "#00FF00",
            symbol: "spot",
            x: 500,
            y: 400,
          },
        ],
        background: {
          kind: "image",
          name: "test-plan.png",
          mime: "image/png",
          sizeBytes: 1024,
          width: 1000,
          height: 800,
          storagePath: "drawings/test-plan.png",
          importedAt: new Date().toISOString(),
          opacity,
        },
      };

      const project = createTestProject("prj_opacity_test", "Opacity Verification Project", [floor]);

      const result = await exportToPdf(project, new Map(), {
        format: "pdf",
        selectedFloorIds: ["fl_test"],
        includeCover: false,
        includeDrawings: true,
        includeSchedules: false,
        includeCombinedSummary: false,
        paperSize: "A4",
        orientation: "landscape",
        titleBlock: {
          projectName: "Opacity Verification",
          client: "Test Client",
          preparedBy: "Lighting Designer",
          date: "2026-11-03",
          revision: "Rev 1",
          notes: "Testing",
        },
      });

      expect(result.blob).toBeDefined();

      // Render the exported PDF via PDF.js to inspect actual blended pixels
      const arrayBuffer = await result.blob!.arrayBuffer();
      const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
      const page = await pdfDoc.getPage(1);
      const viewport = page.getViewport({ scale: 1.5 });
      const canvas = createCanvas(Math.floor(viewport.width), Math.floor(viewport.height));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = canvas.getContext("2d") as any;

      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: ctx,
        viewport,
      }).promise;

      // Sample floor plan underlay in an area away from the fixture
      const sampleX = Math.round(50 * (72 / 25.4) * 1.5);
      const sampleY = Math.round(50 * (72 / 25.4) * 1.5);
      const underlayPixel = ctx.getImageData(sampleX, sampleY, 1, 1).data;

      // Verify that the underlay pixel matches the expected blended color over white
      expect(underlayPixel[0]).toBeCloseTo(expectedR, -1);
      expect(underlayPixel[1]).toBeCloseTo(expectedG, -1);
      expect(underlayPixel[2]).toBeCloseTo(expectedB, -1);
    },
  );

  it("verifies fixture symbols and drawing elements remain fully opaque (100% opacity)", async () => {
    // Floor plan opacity is low (25%), but the fixture circle must be solid #00FF00 (green=255, red=0)
    const floor: Floor = {
      id: "fl_fixtures",
      name: "Fixtures Layer Test",
      fixtures: [
        {
          id: "fx_1",
          typeId: "typ_1",
          model: "LED Downlight",
          wattage: 15,
          finish: "White",
          cct: "3000K",
          color: "#00FF00",
          symbol: "downlight",
          x: 500,
          y: 400,
        },
      ],
      background: {
        kind: "image",
        name: "test-plan.png",
        mime: "image/png",
        sizeBytes: 1024,
        width: 1000,
        height: 800,
        storagePath: "drawings/test-plan.png",
        importedAt: new Date().toISOString(),
        opacity: 0.25, // 25% background opacity
      },
    };

    const project = createTestProject("prj_fixture_opacity", "Fixture Opacity Check", [floor]);

    const result = await exportToPdf(project, new Map(), {
      format: "pdf",
      selectedFloorIds: ["fl_fixtures"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      includeCombinedSummary: false,
      paperSize: "A4",
      orientation: "landscape",
      titleBlock: {
        projectName: "Fixture Check",
        client: "Client",
        preparedBy: "Designer",
        date: "2026-11-03",
        revision: "Rev 1",
        notes: "",
      },
    });

    const arrayBuffer = await result.blob!.arrayBuffer();
    const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
    const page = await pdfDoc.getPage(1);
    const viewport = page.getViewport({ scale: 2.0 });
    const canvas = createCanvas(Math.floor(viewport.width), Math.floor(viewport.height));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = canvas.getContext("2d") as any;

    await page.render({
      canvas: canvas as unknown as HTMLCanvasElement,
      canvasContext: ctx,
      viewport,
    }).promise;

    // In the fixture legend, circle centered inside rectangle has solid #00FF00
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let foundSolidGreen = false;
    for (let i = 0; i < imgData.length; i += 4) {
      if (imgData[i + 1] >= 240 && imgData[i] <= 20 && imgData[i + 2] <= 20) {
        foundSolidGreen = true;
        break;
      }
    }

    expect(foundSolidGreen).toBe(true);
  });

  it("ensures opacity works for every floor and every exported drawing page independently", async () => {
    const floor1: Floor = {
      id: "fl_1",
      name: "Floor 1 (50% Opacity)",
      fixtures: [],
      background: {
        kind: "image",
        name: "f1.png",
        mime: "image/png",
        sizeBytes: 1024,
        width: 1000,
        height: 800,
        storagePath: "drawings/f1.png",
        importedAt: new Date().toISOString(),
        opacity: 0.5,
      },
    };

    const floor2: Floor = {
      id: "fl_2",
      name: "Floor 2 (25% Opacity)",
      fixtures: [],
      background: {
        kind: "image",
        name: "f2.png",
        mime: "image/png",
        sizeBytes: 1024,
        width: 1000,
        height: 800,
        storagePath: "drawings/f2.png",
        importedAt: new Date().toISOString(),
        opacity: 0.25,
      },
    };

    const floor3: Floor = {
      id: "fl_3",
      name: "Floor 3 (100% Opacity)",
      fixtures: [],
      background: {
        kind: "image",
        name: "f3.png",
        mime: "image/png",
        sizeBytes: 1024,
        width: 1000,
        height: 800,
        storagePath: "drawings/f3.png",
        importedAt: new Date().toISOString(),
        opacity: 1.0,
      },
    };

    const project = createTestProject("prj_multi_floor", "Multi Floor Opacity", [floor1, floor2, floor3]);

    const result = await exportToPdf(project, new Map(), {
      format: "pdf",
      selectedFloorIds: ["fl_1", "fl_2", "fl_3"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      includeCombinedSummary: false,
      paperSize: "A4",
      orientation: "landscape",
      titleBlock: {
        projectName: "Multi Floor",
        client: "Client",
        preparedBy: "Designer",
        date: "2026-11-03",
        revision: "Rev 1",
        notes: "",
      },
    });

    const arrayBuffer = await result.blob!.arrayBuffer();
    const pdfDoc = await pdfjs.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;
    expect(pdfDoc.numPages).toBe(3);

    // Page 1: 50% opacity -> pixel approx 127
    const p1 = await pdfDoc.getPage(1);
    const v1 = p1.getViewport({ scale: 1 });
    const c1 = createCanvas(Math.floor(v1.width), Math.floor(v1.height));
    await p1.render({
      canvas: c1 as unknown as HTMLCanvasElement,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      canvasContext: c1.getContext("2d") as any,
      viewport: v1,
    }).promise;
    const px1 = c1.getContext("2d").getImageData(Math.round(50 * (72 / 25.4)), Math.round(50 * (72 / 25.4)), 1, 1).data;
    expect(px1[0]).toBeCloseTo(127, -1);

    // Page 2: 25% opacity -> pixel approx 191
    const p2 = await pdfDoc.getPage(2);
    const v2 = p2.getViewport({ scale: 1 });
    const c2 = createCanvas(Math.floor(v2.width), Math.floor(v2.height));
    await p2.render({
      canvas: c2 as unknown as HTMLCanvasElement,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      canvasContext: c2.getContext("2d") as any,
      viewport: v2,
    }).promise;
    const px2 = c2.getContext("2d").getImageData(Math.round(50 * (72 / 25.4)), Math.round(50 * (72 / 25.4)), 1, 1).data;
    expect(px2[0]).toBeCloseTo(191, -1);

    // Page 3: 100% opacity -> pixel approx 0
    const p3 = await pdfDoc.getPage(3);
    const v3 = p3.getViewport({ scale: 1 });
    const c3 = createCanvas(Math.floor(v3.width), Math.floor(v3.height));
    await p3.render({
      canvas: c3 as unknown as HTMLCanvasElement,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      canvasContext: c3.getContext("2d") as any,
      viewport: v3,
    }).promise;
    const px3 = c3.getContext("2d").getImageData(Math.round(50 * (72 / 25.4)), Math.round(50 * (72 / 25.4)), 1, 1).data;
    expect(px3[0]).toBeCloseTo(0, -1);
  });

  it("verifies that parseProject preserves background opacity across save/load", () => {
    const rawProject = {
      id: "prj_parse_test",
      name: "Parse Test",
      floors: [
        {
          id: "fl_1",
          name: "Floor 1",
          fixtures: [],
          background: {
            kind: "image",
            name: "plan.png",
            mime: "image/png",
            sizeBytes: 100,
            width: 1000,
            height: 800,
            opacity: 0.5,
          },
        },
        {
          id: "fl_2",
          name: "Floor 2",
          fixtures: [],
          background: {
            kind: "image",
            name: "plan2.png",
            mime: "image/png",
            sizeBytes: 100,
            width: 1000,
            height: 800,
            opacity: 25, // Percentage format (25 -> 0.25)
          },
        },
      ],
    };

    const parsed = parseProjects(JSON.stringify([rawProject]))[0];
    expect(parsed).toBeDefined();
    expect(parsed?.floors?.[0].background?.opacity).toBe(0.5);
    expect(parsed?.floors?.[1].background?.opacity).toBe(0.25);
  });

  it("verifies PPTX export behavior is unchanged", async () => {
    const floor: Floor = {
      id: "fl_pptx",
      name: "PPTX Check",
      fixtures: [],
      background: {
        kind: "image",
        name: "test.png",
        mime: "image/png",
        sizeBytes: 1024,
        width: 1000,
        height: 800,
        storagePath: "drawings/test.png",
        importedAt: new Date().toISOString(),
        opacity: 0.5,
      },
    };

    const project = createTestProject("prj_pptx", "PPTX Project", [floor]);

    const pptxResult = await exportToPowerPoint(project, new Map(), {
      format: "pptx",
      selectedFloorIds: ["fl_pptx"],
      includeCover: false,
      includeDrawings: true,
      includeSchedules: false,
      includeCombinedSummary: false,
      paperSize: "A4",
      orientation: "landscape",
      titleBlock: {
        projectName: "PPTX Check",
        client: "Client",
        preparedBy: "Designer",
        date: "2026-11-03",
        revision: "Rev 1",
        notes: "",
      },
    });

    expect(pptxResult.blob).toBeDefined();
    expect(pptxResult.blob!.size).toBeGreaterThan(100);
  });
});
