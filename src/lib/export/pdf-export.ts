import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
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

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
    return [245, 158, 11]; // Amber fallback
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export async function exportToPdf(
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
    paperSize,
    orientation,
    titleBlock,
    onProgress,
  } = options;

  onProgress?.("Initializing PDF document...", 10);

  const doc = new jsPDF({
    orientation,
    unit: "mm",
    format: paperSize.toLowerCase(),
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const projectMetrics = calculateProjectMetrics(project, libraryMap);
  const floorsToExport = (project.floors ?? []).filter((f) =>
    selectedFloorIds.includes(f.id),
  );

  if (floorsToExport.length === 0 && !includeCover && !includeCombinedSummary) {
    throw new Error("No floors selected for export.");
  }

  let isFirstPage = true;

  function ensurePage() {
    if (isFirstPage) {
      isFirstPage = false;
    } else {
      doc.addPage(paperSize.toLowerCase(), orientation);
    }
  }

  // ── 1. COVER PAGE ───────────────────────────────────────────────────────────
  if (includeCover) {
    onProgress?.("Rendering project cover page...", 20);
    ensurePage();

    // Top amber accent bar
    doc.setFillColor(217, 119, 6);
    doc.rect(0, 0, pageWidth, 6, "F");

    // Title & subtitle
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(217, 119, 6);
    doc.text("LIGHTING PLAN OF RECORD", 20, 25);

    doc.setFontSize(24);
    doc.setTextColor(17, 24, 39);
    doc.text(project.name || "Untitled Lighting Plan", 20, 36);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(75, 85, 99);
    doc.text(
      "Architectural Luminaire Layouts, Specifications and Automated Schedules of Record",
      20,
      44,
    );

    // Decorative divider line
    doc.setDrawColor(229, 231, 235);
    doc.setLineWidth(0.5);
    doc.line(20, 48, pageWidth - 20, 48);

    // Metadata card
    const cardX = 20;
    const cardY = 56;
    const cardW = (pageWidth - 50) * 0.45;
    const cardH = 65;

    doc.setFillColor(249, 250, 251);
    doc.roundedRect(cardX, cardY, cardW, cardH, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(217, 119, 6);
    doc.text("PROJECT DETAILS", cardX + 6, cardY + 9);

    const metaFields: [string, string][] = [
      ["Client:", titleBlock.client || project.client || "Not Specified"],
      ["Date:", titleBlock.date || new Date().toLocaleDateString()],
      ["Prepared By:", titleBlock.preparedBy || "Lighting Design Studio"],
      ["Revision:", titleBlock.revision || "Rev 1.0"],
      ["Project Notes:", titleBlock.notes || project.notes || "None"],
    ];

    let rowY = cardY + 18;
    doc.setFontSize(9);
    for (const [lbl, val] of metaFields) {
      doc.setFont("helvetica", "bold");
      doc.setTextColor(55, 65, 81);
      doc.text(lbl, cardX + 6, rowY);

      doc.setFont("helvetica", "normal");
      doc.setTextColor(17, 24, 39);
      doc.text(val, cardX + 32, rowY);
      rowY += 9;
    }

    // Summary Stat Boxes
    const statBoxX = cardX + cardW + 10;
    const statBoxW = (pageWidth - 50) * 0.55;
    const boxGridW = (statBoxW - 6) / 2;
    const boxGridH = 30;

    const stats = [
      { label: "TOTAL FIXTURES", value: String(projectMetrics.totalQuantity), hint: `Across ${projectMetrics.floorMetrics.length} floors` },
      { label: "CONNECTED LOAD", value: formatPower(projectMetrics.totalWattage), hint: `${projectMetrics.totalWattage} W total power` },
      { label: "AUTOMATION FIXTURES", value: String(projectMetrics.totalAutomationQuantity), hint: "Controlled channels" },
      { label: "SPECIFIED VARIANTS", value: String(projectMetrics.combinedByVariant.length), hint: "Unique luminaire types" },
    ];

    stats.forEach((st, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const bx = statBoxX + col * (boxGridW + 6);
      const by = cardY + row * (boxGridH + 5);

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(229, 231, 235);
      doc.roundedRect(bx, by, boxGridW, boxGridH, 2, 2, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(107, 114, 128);
      doc.text(st.label, bx + boxGridW / 2, by + 8, { align: "center" });

      doc.setFontSize(14);
      doc.setTextColor(217, 119, 6);
      doc.text(st.value, bx + boxGridW / 2, by + 18, { align: "center" });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(156, 163, 175);
      doc.text(st.hint, bx + boxGridW / 2, by + 24, { align: "center" });
    });

    // Cover footer
    doc.setFontSize(8);
    doc.setTextColor(156, 163, 175);
    doc.text("CONFIDENTIAL · ARCHITECTURAL LIGHTING PLAN OF RECORD", 20, pageHeight - 15);
  }

  // ── 2. FOR EACH FLOOR: LIGHTING LAYOUT & SCHEDULE PAGES ─────────────────────
  let floorIndex = 0;
  for (const floor of floorsToExport) {
    floorIndex += 1;
    const progressBase = 30 + (floorIndex / floorsToExport.length) * 50;

    const floorMetric = calculateFloorMetrics(floor, libraryMap);

    // ── 2A. FLOOR LIGHTING PLAN DRAWING PAGE ──────────────────────────────────
    if (includeDrawings) {
      onProgress?.(`Rendering plan layout for floor "${floor.name}"...`, progressBase - 10);
      ensurePage();

      // Header Title Block
      doc.setFillColor(243, 244, 246);
      doc.setDrawColor(229, 231, 235);
      doc.rect(15, 10, pageWidth - 30, 16, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      doc.text(`${project.name} · ${floor.name} — Lighting Plan Layout`, 19, 17);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(75, 85, 99);
      doc.text(
        `Fixtures: ${floorMetric.totalQuantity}  |  Connected Load: ${formatPower(floorMetric.totalWattage)}  |  Automated: ${floorMetric.totalAutomationQuantity}  |  Date: ${titleBlock.date || new Date().toLocaleDateString()}`,
        19,
        22,
      );

      // Main drawing container area
      const legendWidth = 55; // mm on right side
      const drawBox = {
        x: 15,
        y: 29,
        width: pageWidth - 30 - legendWidth - 5,
        height: pageHeight - 45,
      };

      // Load raster from IndexedDB
      const raster = await loadFloorDrawingRaster(floor);

      const contentSize = raster
        ? { width: raster.width, height: raster.height }
        : { width: 1200, height: 800 };

      const fit = aspectFit(contentSize, drawBox);

      // Render architectural underlay image
      if (raster) {
        doc.addImage(raster.dataUrl, "PNG", fit.x, fit.y, fit.width, fit.height);
      } else {
        doc.setFillColor(250, 250, 250);
        doc.setDrawColor(209, 213, 219);
        doc.rect(fit.x, fit.y, fit.width, fit.height, "FD");
      }

      // RENDER VECTOR FIXTURE SYMBOLS
      const fixtures = floor.fixtures ?? [];
      const symbolRadius = 2.2; // mm

      fixtures.forEach((f) => {
        const fx = fit.x + f.x * fit.scale;
        const fy = fit.y + f.y * fit.scale;
        const [r, g, b] = hexToRgb(f.color);

        doc.setFillColor(r, g, b);
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.4);

        if (f.symbol === "downlight") {
          doc.circle(fx, fy, symbolRadius, "FD");
        } else if (f.symbol === "spot") {
          doc.setDrawColor(17, 24, 39);
          doc.circle(fx, fy, symbolRadius, "FD");
          doc.setFillColor(255, 255, 255);
          doc.circle(fx, fy, symbolRadius * 0.4, "FD");
        } else if (f.symbol === "batten") {
          doc.roundedRect(
            fx - symbolRadius * 1.5,
            fy - symbolRadius * 0.6,
            symbolRadius * 3,
            symbolRadius * 1.2,
            0.5,
            0.5,
            "FD",
          );
        } else if (f.symbol === "emergency") {
          doc.setFillColor(16, 185, 129);
          doc.rect(
            fx - symbolRadius,
            fy - symbolRadius,
            symbolRadius * 2,
            symbolRadius * 2,
            "FD",
          );
          doc.setFont("helvetica", "bold");
          doc.setFontSize(5);
          doc.setTextColor(255, 255, 255);
          doc.text("E", fx, fy + 1.2, { align: "center" });
        } else {
          // Flood / default
          doc.circle(fx, fy, symbolRadius, "FD");
        }
      });

      // Side Fixture Legend Card on Drawing Page
      const legendX = pageWidth - 15 - legendWidth;
      const legendY = 29;
      const legendH = pageHeight - 45;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(229, 231, 235);
      doc.roundedRect(legendX, legendY, legendWidth, legendH, 1.5, 1.5, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(217, 119, 6);
      doc.text("FIXTURE LEGEND", legendX + 4, legendY + 7);

      const legendVariants = floorMetric.byVariant.slice(0, 12);
      let legY = legendY + 14;

      legendVariants.forEach((v) => {
        const [r, g, b] = hexToRgb(v.color);
        doc.setFillColor(r, g, b);
        doc.setDrawColor(255, 255, 255);
        doc.circle(legendX + 6, legY + 2, 1.8, "FD");

        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.5);
        doc.setTextColor(17, 24, 39);
        doc.text(v.model, legendX + 11, legY + 1.5);

        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
        doc.setTextColor(107, 114, 128);
        doc.text(`${v.wattage}W · ${v.finish} (Qty: ${v.quantity})`, legendX + 11, legY + 5);

        legY += 8.5;
      });

      // Page footer
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(156, 163, 175);
      doc.text(
        `Lighting Plan Layout — ${floor.name}  |  ${titleBlock.projectName || project.name}`,
        15,
        pageHeight - 6,
      );
    }

    // ── 2B. FLOOR FIXTURE SCHEDULE PAGE ───────────────────────────────────────
    if (includeSchedules) {
      onProgress?.(`Building luminaire schedule for floor "${floor.name}"...`, progressBase);
      ensurePage();

      // Header block
      doc.setFillColor(243, 244, 246);
      doc.setDrawColor(229, 231, 235);
      doc.rect(15, 10, pageWidth - 30, 16, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      doc.text(`${project.name} · ${floor.name} — Luminaire Schedule of Record`, 19, 17);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(75, 85, 99);
      doc.text(
        "Calculated directly from placed fixtures. Automation quantities represent controlled lighting subsets.",
        19,
        22,
      );

      // 10-column table
      const head = [
        [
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
        ],
      ];

      const body = floorMetric.byVariant.map((v, idx) => [
        String(idx + 1),
        v.color.toUpperCase(),
        v.symbol,
        v.model,
        `${v.wattage} W`,
        v.finish,
        v.cct,
        String(v.quantity),
        String(v.automationQuantity),
        `${v.totalWattage} W`,
      ]);

      const foot = [
        [
          "Total",
          "",
          "",
          `${floorMetric.byVariant.length} Specified Types`,
          "",
          "",
          "",
          String(floorMetric.totalQuantity),
          String(floorMetric.totalAutomationQuantity),
          formatPower(floorMetric.totalWattage),
        ],
      ];

      autoTable(doc, {
        head,
        body,
        foot,
        startY: 30,
        margin: { left: 15, right: 15 },
        styles: {
          fontSize: 8,
          cellPadding: 2,
        },
        headStyles: {
          fillColor: [217, 119, 6],
          textColor: [255, 255, 255],
          fontStyle: "bold",
        },
        footStyles: {
          fillColor: [243, 244, 246],
          textColor: [17, 24, 39],
          fontStyle: "bold",
        },
        columnStyles: {
          0: { halign: "center", cellWidth: 10 },
          1: { cellWidth: 20 },
          2: { halign: "center", cellWidth: 20 },
          4: { halign: "right", cellWidth: 20 },
          7: { halign: "right", fontStyle: "bold", cellWidth: 20 },
          8: { halign: "right", textColor: [217, 119, 6], cellWidth: 20 },
          9: { halign: "right", fontStyle: "bold", cellWidth: 25 },
        },
      });

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(156, 163, 175);
      doc.text(
        `Luminaire Schedule — ${floor.name}  |  Generated: ${new Date().toLocaleDateString()}`,
        15,
        pageHeight - 6,
      );
    }
  }

  // ── 3. COMBINED PROJECT SUMMARY PAGE ────────────────────────────────────────
  if (includeCombinedSummary && floorsToExport.length > 0) {
    onProgress?.("Rendering combined project summary...", 85);
    ensurePage();

    // Header block
    doc.setFillColor(243, 244, 246);
    doc.setDrawColor(229, 231, 235);
    doc.rect(15, 10, pageWidth - 30, 16, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(17, 24, 39);
    doc.text(`${project.name} — Combined Project-Wide Luminaire Summary`, 19, 17);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(75, 85, 99);
    doc.text(
      "Consolidated multi-floor load analysis and total luminaire counts.",
      19,
      22,
    );

    // Floor Comparison Table
    const floorHead = [
      ["Floor Name", "Physical Fixtures", "Automated Fixtures", "Connected Load (W)", "Power (kW)"],
    ];

    const floorBody = projectMetrics.floorMetrics.map((fm) => [
      fm.floorName,
      String(fm.totalQuantity),
      String(fm.totalAutomationQuantity),
      `${fm.totalWattage} W`,
      formatPower(fm.totalWattage),
    ]);

    const floorFoot = [
      [
        "All Floors Total",
        String(projectMetrics.totalQuantity),
        String(projectMetrics.totalAutomationQuantity),
        `${projectMetrics.totalWattage} W`,
        formatPower(projectMetrics.totalWattage),
      ],
    ];

    autoTable(doc, {
      head: floorHead,
      body: floorBody,
      foot: floorFoot,
      startY: 30,
      margin: { left: 15, right: 15 },
      styles: {
        fontSize: 8.5,
        cellPadding: 2.5,
      },
      headStyles: {
        fillColor: [217, 119, 6],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      footStyles: {
        fillColor: [243, 244, 246],
        textColor: [17, 24, 39],
        fontStyle: "bold",
      },
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right", textColor: [217, 119, 6] },
        3: { halign: "right" },
        4: { halign: "right", fontStyle: "bold" },
      },
    });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(156, 163, 175);
    doc.text(
      `Project Lighting Summary  |  ${project.name}  |  ${new Date().toLocaleDateString()}`,
      15,
      pageHeight - 6,
    );
  }

  // ── 4. ADD PAGE NUMBERS TO ALL PAGES ────────────────────────────────────────
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i += 1) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(156, 163, 175);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 15, pageHeight - 6, {
      align: "right",
    });
  }

  onProgress?.("Generating PDF file...", 95);
  const cleanFilename = `${(project.name || "Lighting_Plan").replace(/[^a-zA-Z0-9_-]/g, "_")}_Export.pdf`;

  const blob = doc.output("blob");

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
