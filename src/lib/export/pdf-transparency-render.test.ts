import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { createCanvas } from "@napi-rs/canvas";

describe("PDF Transparency Blending Verification (20%, 40%, 70%)", () => {
  it.each([
    {
      percent: 20,
      opacity: 0.20,
      expectedR: 102,
      expectedG: 102,
      minB: 145,
    },
    {
      percent: 40,
      opacity: 0.40,
      expectedR: 77,
      expectedG: 77,
      minB: 170,
    },
    {
      percent: 70,
      opacity: 0.70,
      expectedR: 38,
      expectedG: 38,
      minB: 210,
    },
  ])(
    "renders translucent rectangle at exact configured opacity $percent% ($opacity) over architectural underlay",
    async ({ opacity, expectedR, expectedG, minB }) => {
      const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });

      // 1. Architectural underlay: Grey rectangular background (#808080 = rgb(128, 128, 128))
      doc.setFillColor(128, 128, 128);
      doc.rect(20, 20, 100, 100, "F");

      // 2. Area Zone: Blue translucent rectangle (#0000FF = rgb(0, 0, 255)) at exact configured fill opacity, 100% stroke
      doc.saveGraphicsState();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      doc.setGState(new (doc as any).GState({ opacity, "stroke-opacity": 1.0 }));
      doc.setFillColor(0, 0, 255);
      doc.setDrawColor(0, 0, 255);
      doc.setLineWidth(0.5);
      doc.rect(40, 40, 50, 50, "FD");
      doc.restoreGraphicsState();

      // Reset GState to 1.0 for subsequent layers
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      doc.setGState(new (doc as any).GState({ opacity: 1.0, "stroke-opacity": 1.0 }));

      // 3. Fixture circle on top: Solid green circle (#00FF00 = rgb(0, 255, 0))
      doc.setFillColor(0, 255, 0);
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.3);
      doc.circle(60, 60, 3, "FD");

      // Render generated PDF via PDF.js to a Canvas to inspect exact pixel compositing
      const pdfBytes = new Uint8Array(doc.output("arraybuffer"));
      const loadingTask = pdfjs.getDocument({ data: pdfBytes });
      const pdfDoc = await loadingTask.promise;
      const page = await pdfDoc.getPage(1);
      const viewport = page.getViewport({ scale: 1 });
      const canvas = createCanvas(viewport.width, viewport.height);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = canvas.getContext("2d") as any;

      await page.render({
        canvas: canvas as unknown as HTMLCanvasElement,
        canvasContext: ctx,
        viewport,
      }).promise;

      // A. Sample underlay alone (outside area zone, e.g. at 30mm = ~85pt): pure grey (128, 128, 128)
      const pUnderlay = ctx.getImageData(85, 85, 1, 1).data;
      expect(pUnderlay[0]).toBe(128);
      expect(pUnderlay[1]).toBe(128);
      expect(pUnderlay[2]).toBe(128);

      // B. Sample blended area zone (at 45mm = ~127pt):
      // Underlay remains visible through translucent fill
      const pBlended = ctx.getImageData(127, 127, 1, 1).data;
      expect(pBlended[0]).toBeCloseTo(expectedR, -1);
      expect(pBlended[1]).toBeCloseTo(expectedG, -1);
      expect(pBlended[2]).toBeGreaterThan(minB);

      // C. Sample boundary outline (at 40mm = ~113.38pt): solid blue (0, 0, 255)
      const pStroke = ctx.getImageData(113, 113, 1, 1).data;
      expect(pStroke[2]).toBe(255);

      // D. Sample fixture circle on top (at 60mm = ~170pt): solid green (0, 255, 0)
      const pFixture = ctx.getImageData(170, 170, 1, 1).data;
      expect(pFixture[1]).toBe(255);
    },
  );
});
