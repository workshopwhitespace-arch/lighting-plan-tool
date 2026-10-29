import PptxGenJS from "pptxgenjs";
import type { Project } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import {
  calculateFloorMetrics,
  calculateProjectMetrics,
  formatPower,
} from "@/lib/fixtures/calculations";
import {
  loadFloorDrawingRaster,
  aspectFit,
} from "@/lib/export/drawing-render";
import type { ExportOptions, ExportResult } from "@/lib/export/types";

function cleanHex(color: string, fallback = "F59E0B"): string {
  if (!color) return fallback;
  const cleaned = color.replace(/^#/, "").trim();
  return /^[0-9A-Fa-f]{6}$/.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

export async function exportToPowerPoint(
  project: Project,
  libraryMap: ReadonlyMap<string, FixtureLibraryEntry>,
  options: ExportOptions,
): Promise<ExportResult> {
  const {
    selectedFloorIds,
    includeCover,
    includeDrawings,
    includeSchedules,
    includeCombinedSummary,
    titleBlock,
    onProgress,
  } = options;

  onProgress?.("Initializing PowerPoint presentation...", 10);

  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "WIDESCREEN_16_9", width: 13.333, height: 7.5 });
  pptx.layout = "WIDESCREEN_16_9";

  const projectMetrics = calculateProjectMetrics(project, libraryMap);
  const floorsToExport = (project.floors ?? []).filter((f) =>
    selectedFloorIds.includes(f.id),
  );

  if (floorsToExport.length === 0 && !includeCover && !includeCombinedSummary) {
    throw new Error("No floors selected for export.");
  }

  // ── 1. COVER SLIDE ──────────────────────────────────────────────────────────
  if (includeCover) {
    onProgress?.("Generating project cover slide...", 20);
    const coverSlide = pptx.addSlide();

    // Amber accent top bar
    coverSlide.addShape(pptx.ShapeType.rect, {
      x: 0,
      y: 0,
      w: 13.333,
      h: 0.25,
      fill: { color: "D97706" },
      line: { color: "D97706" },
    });

    // Project title & category
    coverSlide.addText(
      [
        { text: "LIGHTING PLAN OF RECORD\n", options: { fontSize: 14, color: "D97706", bold: true } },
        { text: project.name || "Untitled Lighting Plan", options: { fontSize: 32, color: "111827", bold: true } },
      ],
      { x: 1.0, y: 1.2, w: 11.3, h: 1.8, valign: "top" },
    );

    coverSlide.addText(
      "Architectural Luminaire Layouts, Specifications and Automated Schedules of Record",
      { x: 1.0, y: 2.8, w: 11.3, h: 0.5, fontSize: 13, color: "4B5563" },
    );

    // Metadata card
    const metaRows: [string, string][] = [
      ["Client:", titleBlock.client || project.client || "Client Not Specified"],
      ["Date:", titleBlock.date || new Date().toLocaleDateString()],
      ["Prepared By:", titleBlock.preparedBy || "Lighting Design Studio"],
      ["Revision:", titleBlock.revision || "Rev 1.0"],
      ["Project Notes:", titleBlock.notes || project.notes || "None"],
    ];

    coverSlide.addShape(pptx.ShapeType.roundRect, {
      x: 1.0,
      y: 3.6,
      w: 5.5,
      h: 2.8,
      fill: { color: "F9FAFB" },
      line: { color: "E5E7EB", width: 1 },
    });

    coverSlide.addText("PROJECT DETAILS", {
      x: 1.3,
      y: 3.8,
      w: 4.9,
      h: 0.35,
      fontSize: 11,
      color: "D97706",
      bold: true,
    });

    const metaTableData = metaRows.map(([label, val]) => [
      { text: label, options: { bold: true, color: "374151", fontSize: 11 } },
      { text: val, options: { color: "111827", fontSize: 11 } },
    ]);

    coverSlide.addTable(metaTableData, {
      x: 1.3,
      y: 4.2,
      w: 4.9,
      h: 2.0,
      colW: [1.4, 3.5],
      border: { pt: 0, color: "FFFFFF" },
    });

    // Metric Summary Stat Boxes on Cover
    const statCards = [
      { label: "TOTAL FIXTURES", value: String(projectMetrics.totalQuantity), sub: `Across ${projectMetrics.floorMetrics.length} floors` },
      { label: "CONNECTED LOAD", value: formatPower(projectMetrics.totalWattage), sub: `${projectMetrics.totalWattage} W total power` },
      { label: "AUTOMATION READY", value: String(projectMetrics.totalAutomationQuantity), sub: "Automated control fixtures" },
      { label: "SPECIFIED VARIANTS", value: String(projectMetrics.combinedByVariant.length), sub: "Unique luminaire types" },
    ];

    statCards.forEach((stat, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const cardX = 7.0 + col * 2.7;
      const cardY = 3.6 + row * 1.45;

      coverSlide.addShape(pptx.ShapeType.roundRect, {
        x: cardX,
        y: cardY,
        w: 2.5,
        h: 1.25,
        fill: { color: "FFFFFF" },
        line: { color: "E5E7EB", width: 1 },
      });

      coverSlide.addText(
        [
          { text: stat.label + "\n", options: { fontSize: 9, color: "6B7280", bold: true } },
          { text: stat.value + "\n", options: { fontSize: 20, color: "D97706", bold: true } },
          { text: stat.sub, options: { fontSize: 8, color: "9CA3AF" } },
        ],
        { x: cardX + 0.15, y: cardY + 0.1, w: 2.2, h: 1.05, valign: "middle", align: "center" },
      );
    });

    // Cover footer
    coverSlide.addText("CONFIDENTIAL · LIGHTING AUTOMATION PLAN", {
      x: 1.0,
      y: 6.9,
      w: 11.3,
      h: 0.3,
      fontSize: 9,
      color: "9CA3AF",
    });
  }

  // ── 2. FOR EACH FLOOR: LIGHTING LAYOUT & SCHEDULE SLIDES ────────────────────
  let floorIndex = 0;
  for (const floor of floorsToExport) {
    floorIndex += 1;
    const progressBase = 30 + (floorIndex / floorsToExport.length) * 50;

    const floorMetric = calculateFloorMetrics(floor, libraryMap);

    // ── 2A. FLOOR PLAN DRAWING SLIDE ──────────────────────────────────────────
    if (includeDrawings) {
      onProgress?.(`Loading plan drawing for floor "${floor.name}"...`, progressBase - 10);
      const drawingSlide = pptx.addSlide();

      // Top Header Title Block
      drawingSlide.addShape(pptx.ShapeType.rect, {
        x: 0.5,
        y: 0.35,
        w: 12.333,
        h: 0.7,
        fill: { color: "F3F4F6" },
        line: { color: "E5E7EB", width: 1 },
      });

      drawingSlide.addText(
        [
          { text: `${project.name} · `, options: { color: "6B7280", fontSize: 11 } },
          { text: `${floor.name} — Lighting Plan Layout\n`, options: { color: "111827", fontSize: 13, bold: true } },
          { text: `Fixtures: ${floorMetric.totalQuantity}  |  Load: ${formatPower(floorMetric.totalWattage)}  |  Automation: ${floorMetric.totalAutomationQuantity}  |  Date: ${titleBlock.date || new Date().toLocaleDateString()}`, options: { color: "4B5563", fontSize: 9 } },
        ],
        { x: 0.7, y: 0.4, w: 9.0, h: 0.6, valign: "middle" },
      );

      // Drawing Bounding Box (Left side of slide, w = 9.8 inches, h = 5.8 inches)
      const drawBox = { x: 0.5, y: 1.2, width: 9.8, height: 5.8 };

      // Load architectural floor plan raster from IndexedDB
      const raster = await loadFloorDrawingRaster(floor);

      const contentSize = raster
        ? { width: raster.width, height: raster.height }
        : { width: 1200, height: 800 };

      const fit = aspectFit(contentSize, drawBox);

      // Render architectural underlay image
      if (raster) {
        drawingSlide.addImage({
          data: raster.dataUrl,
          x: fit.x,
          y: fit.y,
          w: fit.width,
          h: fit.height,
        });
      } else {
        // Plain grid rectangle if no drawing imported
        drawingSlide.addShape(pptx.ShapeType.rect, {
          x: fit.x,
          y: fit.y,
          w: fit.width,
          h: fit.height,
          fill: { color: "FAFAFA" },
          line: { color: "D1D5DB", width: 1, dashType: "dash" },
        });
      }

      // OVERLAY EDITABLE VECTOR FIXTURE SHAPES
      // Each fixture is an independent editable PowerPoint shape located at its exact plan coordinates
      const fixtures = floor.fixtures ?? [];
      const symbolSize = 0.22; // inches in PowerPoint

      fixtures.forEach((f) => {
        const shapeX = fit.x + f.x * fit.scale - symbolSize / 2;
        const shapeY = fit.y + f.y * fit.scale - symbolSize / 2;
        const hex = cleanHex(f.color, "F59E0B");

        if (f.symbol === "downlight") {
          drawingSlide.addShape(pptx.ShapeType.ellipse, {
            x: shapeX,
            y: shapeY,
            w: symbolSize,
            h: symbolSize,
            fill: { color: hex },
            line: { color: "FFFFFF", width: 1.5 },
          });
        } else if (f.symbol === "spot") {
          drawingSlide.addShape(pptx.ShapeType.ellipse, {
            x: shapeX,
            y: shapeY,
            w: symbolSize,
            h: symbolSize,
            fill: { color: hex },
            line: { color: "111827", width: 1.5 },
          });
          // Inner target dot
          drawingSlide.addShape(pptx.ShapeType.ellipse, {
            x: shapeX + symbolSize * 0.3,
            y: shapeY + symbolSize * 0.3,
            w: symbolSize * 0.4,
            h: symbolSize * 0.4,
            fill: { color: "FFFFFF" },
            line: { color: "FFFFFF", width: 0.5 },
          });
        } else if (f.symbol === "batten") {
          // Linear luminaire bar
          drawingSlide.addShape(pptx.ShapeType.roundRect, {
            x: shapeX - 0.05,
            y: shapeY + 0.04,
            w: symbolSize + 0.15,
            h: symbolSize * 0.6,
            fill: { color: hex },
            line: { color: "FFFFFF", width: 1.5 },
          });
        } else if (f.symbol === "emergency") {
          drawingSlide.addShape(pptx.ShapeType.rect, {
            x: shapeX,
            y: shapeY,
            w: symbolSize,
            h: symbolSize,
            fill: { color: "10B981" },
            line: { color: "FFFFFF", width: 1.5 },
          });
          drawingSlide.addText("E", {
            x: shapeX,
            y: shapeY,
            w: symbolSize,
            h: symbolSize,
            fontSize: 7,
            bold: true,
            color: "FFFFFF",
            align: "center",
            valign: "middle",
          });
        } else {
          // Floodlight or default
          drawingSlide.addShape(pptx.ShapeType.trapezoid, {
            x: shapeX,
            y: shapeY,
            w: symbolSize,
            h: symbolSize,
            fill: { color: hex },
            line: { color: "FFFFFF", width: 1.5 },
          });
        }
      });

      // Side Fixture Legend Card on Drawing Slide
      drawingSlide.addShape(pptx.ShapeType.roundRect, {
        x: 10.5,
        y: 1.2,
        w: 2.33,
        h: 5.8,
        fill: { color: "FFFFFF" },
        line: { color: "E5E7EB", width: 1 },
      });

      drawingSlide.addText("FIXTURE LEGEND", {
        x: 10.6,
        y: 1.35,
        w: 2.1,
        h: 0.3,
        fontSize: 10,
        bold: true,
        color: "D97706",
      });

      // Legend items
      const legendItems = floorMetric.byVariant.slice(0, 10);
      legendItems.forEach((variant, idx) => {
        const itemY = 1.75 + idx * 0.48;
        const hex = cleanHex(variant.color, "F59E0B");

        drawingSlide.addShape(pptx.ShapeType.ellipse, {
          x: 10.7,
          y: itemY + 0.05,
          w: 0.22,
          h: 0.22,
          fill: { color: hex },
          line: { color: "FFFFFF", width: 1 },
        });

        drawingSlide.addText(
          [
            { text: variant.model + "\n", options: { bold: true, fontSize: 9, color: "111827" } },
            { text: `${variant.wattage}W · ${variant.finish} (Qty: ${variant.quantity})`, options: { fontSize: 7.5, color: "6B7280" } },
          ],
          { x: 11.0, y: itemY, w: 1.75, h: 0.45, valign: "top" },
        );
      });

      // Footer
      drawingSlide.addText(`Sheet: ${floor.name} Layout  |  ${titleBlock.projectName || project.name}`, {
        x: 0.5,
        y: 7.1,
        w: 12.333,
        h: 0.3,
        fontSize: 8,
        color: "9CA3AF",
      });
    }

    // ── 2B. FLOOR SCHEDULE SLIDE ──────────────────────────────────────────────
    if (includeSchedules) {
      onProgress?.(`Building luminaire schedule for floor "${floor.name}"...`, progressBase);
      const scheduleSlide = pptx.addSlide();

      // Header block
      scheduleSlide.addShape(pptx.ShapeType.rect, {
        x: 0.5,
        y: 0.35,
        w: 12.333,
        h: 0.7,
        fill: { color: "F3F4F6" },
        line: { color: "E5E7EB", width: 1 },
      });

      scheduleSlide.addText(
        [
          { text: `${project.name} · `, options: { color: "6B7280", fontSize: 11 } },
          { text: `${floor.name} — Luminaire Schedule of Record\n`, options: { color: "111827", fontSize: 13, bold: true } },
          { text: "Actual calculated quantities from placed drawings. Automation quantities represent controlled lighting subsets.", options: { color: "4B5563", fontSize: 9 } },
        ],
        { x: 0.7, y: 0.4, w: 11.0, h: 0.6, valign: "middle" },
      );

      // 10-Column Schedule Table
      const headers = [
        "Sr.",
        "Color",
        "Symbol",
        "Model",
        "Wattage",
        "Body Finish",
        "CCT",
        "Quantity",
        "Auto Qty",
        "Total Wattage",
      ];

      type PptTableCell = PptxGenJS.TableCell;
      const tableRows: PptTableCell[][] = [];

      // Header row
      tableRows.push(
        headers.map((h, i) => ({
          text: h,
          options: {
            bold: true,
            fontSize: 9.5,
            color: "FFFFFF",
            fill: { color: "D97706" },
            align: i === 0 || i === 2 ? "center" : i >= 7 ? "right" : "left",
          },
        })),
      );

      // Body rows
      floorMetric.byVariant.forEach((v, idx) => {
        tableRows.push([
          { text: String(idx + 1), options: { align: "center", fontSize: 9, color: "6B7280" } },
          { text: v.color.toUpperCase(), options: { fontSize: 8.5, fontFace: "Courier", color: cleanHex(v.color) } },
          { text: v.symbol, options: { align: "center", fontSize: 8.5 } },
          { text: v.model, options: { bold: true, fontSize: 9, color: "111827" } },
          { text: `${v.wattage} W`, options: { align: "right", fontSize: 9 } },
          { text: v.finish, options: { fontSize: 9 } },
          { text: v.cct, options: { fontSize: 9 } },
          { text: String(v.quantity), options: { align: "right", bold: true, fontSize: 9.5 } },
          { text: String(v.automationQuantity), options: { align: "right", fontSize: 9, color: "D97706" } },
          { text: `${v.totalWattage} W`, options: { align: "right", bold: true, fontSize: 9.5 } },
        ]);
      });

      // Totals footer row
      tableRows.push([
        { text: "TOTALS", options: { bold: true, fontSize: 9.5, fill: { color: "F3F4F6" }, align: "center" } },
        { text: "", options: { fill: { color: "F3F4F6" } } },
        { text: "", options: { fill: { color: "F3F4F6" } } },
        { text: `${floorMetric.byVariant.length} Specified Variants`, options: { bold: true, fontSize: 9, fill: { color: "F3F4F6" } } },
        { text: "", options: { fill: { color: "F3F4F6" } } },
        { text: "", options: { fill: { color: "F3F4F6" } } },
        { text: "", options: { fill: { color: "F3F4F6" } } },
        { text: String(floorMetric.totalQuantity), options: { bold: true, fontSize: 10, align: "right", fill: { color: "F3F4F6" } } },
        { text: String(floorMetric.totalAutomationQuantity), options: { bold: true, fontSize: 10, align: "right", color: "D97706", fill: { color: "F3F4F6" } } },
        { text: formatPower(floorMetric.totalWattage), options: { bold: true, fontSize: 10, align: "right", fill: { color: "F3F4F6" } } },
      ]);

      scheduleSlide.addTable(tableRows, {
        x: 0.5,
        y: 1.25,
        w: 12.333,
        colW: [0.6, 1.1, 1.0, 2.7, 1.0, 1.4, 0.9, 1.0, 1.1, 1.5],
        border: { pt: 0.5, color: "E5E7EB" },
        autoPage: true,
      });

      scheduleSlide.addText(
        `Floor Luminaire Schedule: ${floor.name}  |  Generated: ${new Date().toLocaleDateString()}`,
        { x: 0.5, y: 7.1, w: 12.333, h: 0.3, fontSize: 8, color: "9CA3AF" },
      );
    }
  }

  // ── 3. COMBINED PROJECT SUMMARY SLIDE ───────────────────────────────────────
  if (includeCombinedSummary && floorsToExport.length > 0) {
    onProgress?.("Generating combined project summary...", 85);
    const summarySlide = pptx.addSlide();

    // Header
    summarySlide.addShape(pptx.ShapeType.rect, {
      x: 0.5,
      y: 0.35,
      w: 12.333,
      h: 0.7,
      fill: { color: "F3F4F6" },
      line: { color: "E5E7EB", width: 1 },
    });

    summarySlide.addText(
      [
        { text: `${project.name} · `, options: { color: "6B7280", fontSize: 11 } },
        { text: "Combined Project-Wide Luminaire Summary\n", options: { color: "111827", fontSize: 13, bold: true } },
        { text: "Consolidated load analysis and floor-by-floor comparison of specified luminaires.", options: { color: "4B5563", fontSize: 9 } },
      ],
      { x: 0.7, y: 0.4, w: 11.0, h: 0.6, valign: "middle" },
    );

    // Floor Comparison Table
    const floorTableRows = [
      [
        { text: "Floor Name", options: { bold: true, fill: { color: "D97706" }, color: "FFFFFF", fontSize: 9 } },
        { text: "Fixtures", options: { bold: true, fill: { color: "D97706" }, color: "FFFFFF", fontSize: 9, align: "right" as const } },
        { text: "Automated Fixtures", options: { bold: true, fill: { color: "D97706" }, color: "FFFFFF", fontSize: 9, align: "right" as const } },
        { text: "Connected Load (W)", options: { bold: true, fill: { color: "D97706" }, color: "FFFFFF", fontSize: 9, align: "right" as const } },
        { text: "Power (kW)", options: { bold: true, fill: { color: "D97706" }, color: "FFFFFF", fontSize: 9, align: "right" as const } },
      ],
      ...projectMetrics.floorMetrics.map((fm) => [
        { text: fm.floorName, options: { bold: true, fontSize: 9 } },
        { text: String(fm.totalQuantity), options: { align: "right" as const, fontSize: 9 } },
        { text: String(fm.totalAutomationQuantity), options: { align: "right" as const, fontSize: 9, color: "D97706" } },
        { text: `${fm.totalWattage} W`, options: { align: "right" as const, fontSize: 9 } },
        { text: formatPower(fm.totalWattage), options: { align: "right" as const, fontSize: 9 } },
      ]),
      [
        { text: "PROJECT TOTAL", options: { bold: true, fill: { color: "F3F4F6" }, fontSize: 9.5 } },
        { text: String(projectMetrics.totalQuantity), options: { bold: true, fill: { color: "F3F4F6" }, align: "right" as const, fontSize: 9.5 } },
        { text: String(projectMetrics.totalAutomationQuantity), options: { bold: true, fill: { color: "F3F4F6" }, align: "right" as const, color: "D97706", fontSize: 9.5 } },
        { text: `${projectMetrics.totalWattage} W`, options: { bold: true, fill: { color: "F3F4F6" }, align: "right" as const, fontSize: 9.5 } },
        { text: formatPower(projectMetrics.totalWattage), options: { bold: true, fill: { color: "F3F4F6" }, align: "right" as const, fontSize: 9.5 } },
      ],
    ];

    summarySlide.addTable(floorTableRows, {
      x: 0.5,
      y: 1.3,
      w: 12.333,
      colW: [4.0, 2.0, 2.0, 2.3, 2.033],
      border: { pt: 0.5, color: "E5E7EB" },
    });

    summarySlide.addText(
      `Project Lighting Summary  |  ${project.name}  |  ${new Date().toLocaleDateString()}`,
      { x: 0.5, y: 7.1, w: 12.333, h: 0.3, fontSize: 8, color: "9CA3AF" },
    );
  }

  onProgress?.("Generating presentation file...", 95);
  const cleanFilename = `${(project.name || "Lighting_Plan").replace(/[^a-zA-Z0-9_-]/g, "_")}_Presentation.pptx`;

  // Generate blob for verification or browser download
  const blob = (await pptx.write({ outputType: "blob" })) as Blob;

  // Trigger download in browser if window is present
  if (typeof window !== "undefined") {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = cleanFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  onProgress?.("Export complete!", 100);

  return {
    success: true,
    filename: cleanFilename,
    blob,
  };
}
