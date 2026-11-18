import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { Project, Floor } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import {
  loadFloorDrawingRaster,
  aspectFit,
  getLegendRectOpacity,
  createExportRenderContext,
} from "@/lib/export/drawing-render";
import { getRectangleRadii } from "@/lib/editor/corner-radius";
import {
  normalizeSheetOrientation,
  resolveExportDrawing,
} from "@/lib/editor/sheet";
import {
  buildExportFilename,
  type ExportOptions,
  type ExportQuality,
  type ExportResult,
  PDF_QUALITY_PRESETS,
} from "@/lib/export/types";
import {
  KRIPTON_LOGO_BASE64,
  KRIPTON_LOGO_ASPECT_RATIO,
} from "./kripton-logo";
import { renderPdfFixtureSymbol } from "./pdf-fixture-symbols";
import type { SymbolType } from "@/lib/editor/types";
import {
  resolveLibraryEntryImageDataUrl,
  resolveVariantImageDataUrl,
} from "./fixture-image-resolver";
import {
  buildFinalPageContentFromProject,
  deriveEntryTitle,
  type FinalPageContent,
  buildLegendItemsFromFinalContent,
} from "./final-page-types";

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

export {
  type LegendItem,
  resolveFixtureDrawingColorAndSymbol,
  buildLegendItemsFromFinalContent,
} from "./final-page-types";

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
    paperSize,
    orientation,
    onProgress,
  } = options;

  onProgress?.("Initializing PDF document...", 10);

  const quality: ExportQuality = options.quality ?? "small";
  const qualityConfig = PDF_QUALITY_PRESETS[quality] ?? PDF_QUALITY_PRESETS.balanced;
  const shouldCompress = options.compress ?? (options.quality !== undefined);
  const streamComp = shouldCompress ? qualityConfig.pdfStreamCompression : "NONE";

  const doc = new jsPDF({
    orientation,
    unit: "mm",
    format: paperSize.toLowerCase(),
    compress: shouldCompress,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const floorsToExport = (project.floors ?? []).filter((f) =>
    selectedFloorIds.includes(f.id),
  );

  if (floorsToExport.length === 0 && !includeCover && !includeSchedules) {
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

  const renderContext = createExportRenderContext();

  function getGState(opacity: number) {
    const key = Math.round(opacity * 100) / 100;
    let gs = renderContext.gStateCache.get(key);
    if (!gs) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      gs = new (doc as any).GState({ opacity: key, "stroke-opacity": key });
      renderContext.gStateCache.set(key, gs);
    }
    return gs;
  }

  try {
    // ── 1. COVER PAGE (KRIPTON REFERENCE DESIGN) ────────────────────────────────
    if (includeCover) {
      onProgress?.("Rendering project cover page...", 20);
      ensurePage();

      // Pure white background
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, pageWidth, pageHeight, "F");

      // Centered KRIPTON logo in upper-middle area
      const logoWidth = orientation === "portrait" ? pageWidth * 0.35 : pageWidth * 0.22;
      const logoHeight = logoWidth / KRIPTON_LOGO_ASPECT_RATIO;
      const logoX = (pageWidth - logoWidth) / 2;
      const logoY = pageHeight * 0.24;
      doc.addImage(
        KRIPTON_LOGO_BASE64,
        "PNG",
        logoX,
        logoY,
        logoWidth,
        logoHeight,
        "kripton_logo",
        streamComp,
      );

      // Project Name automatically from current project saved data
      const displayProjectName = (project.name || "UNTITLED PROJECT").toUpperCase();
      const titleFontSize = paperSize === "A3" ? 20 : 15;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(titleFontSize);
      doc.setTextColor(0, 0, 0);
      const titleY = pageHeight * 0.58;
      const titleCharSpace = 1.5;
      const titleSpacingWidth =
        displayProjectName.length > 1 ? (displayProjectName.length - 1) * titleCharSpace : 0;
      const titleTotalWidth = doc.getTextWidth(displayProjectName) + titleSpacingWidth;
      const titleX = (pageWidth - titleTotalWidth) / 2;
      doc.text(displayProjectName, titleX, titleY, {
        charSpace: titleCharSpace,
      });

      // Thin horizontal divider line
      const lineY = pageHeight * 0.63;
      const lineWidth = pageWidth * 0.5;
      const lineX1 = (pageWidth - lineWidth) / 2;
      const lineX2 = lineX1 + lineWidth;
      doc.setDrawColor(165, 165, 165);
      doc.setLineWidth(0.3);
      doc.line(lineX1, lineY, lineX2, lineY);

      // LIGHTING DETAIL subtitle
      const subY = pageHeight * 0.67;
      const subFontSize = paperSize === "A3" ? 11 : 8.5;
      doc.setFontSize(subFontSize);
      doc.setTextColor(166, 166, 166);
      const subText = "LIGHTING DETAIL";
      const subCharSpace = 2.5;
      const subSpacingWidth =
        subText.length > 1 ? (subText.length - 1) * subCharSpace : 0;
      const subTotalWidth = doc.getTextWidth(subText) + subSpacingWidth;
      const subX = (pageWidth - subTotalWidth) / 2;
      doc.text(subText, subX, subY, {
        charSpace: subCharSpace,
      });
    }

    // Resolve Final Page Content (serves as the single source of truth for luminaire specifications & legend)
    const finalContent: FinalPageContent =
      options.finalPageContent ??
      (await buildFinalPageContentFromProject(project, libraryMap, options));

    const legendWidth = 55; // mm on right side

    function renderSideFixtureLegendCard(currentFloor?: Floor) {
      const legendX = pageWidth - 15 - legendWidth;
      const legendY = 28;
      const legendH = pageHeight - 38;

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(229, 231, 235);
      doc.rect(legendX, legendY, legendWidth, legendH, "FD");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(217, 119, 6);
      doc.text("FIXTURE LEGEND", legendX + 4, legendY + 7);

      // finalContent (Final Page Editor content) is the SINGLE SOURCE OF TRUTH.
      const legendItems = buildLegendItemsFromFinalContent(finalContent, project, currentFloor, libraryMap);

      const rectW = 10.2; // mm
      const legendSymbolScale = 0.14;
      const startLegY = legendY + 14;
      const maxLegBottom = legendY + legendH - 4;
      const availH = maxLegBottom - startLegY;
      const itemCount = legendItems.length;

      const baseRowH = itemCount > 25 ? Math.max(5.2, availH / Math.max(1, itemCount)) : 7.8;
      const rectH = baseRowH < 6.4 ? 4.2 : 4.8;
      const symbolScale = baseRowH < 6.4 ? 0.11 : legendSymbolScale;
      const fontSize = itemCount > 28 ? 7.0 : (itemCount > 20 ? 7.5 : 8.0);
      const maxTextW = legendWidth - (4 + rectW + 2.5 + 2.5); // ~35.8 mm

      let legY = startLegY;

      for (const item of legendItems) {
        if (legY + rectH > maxLegBottom) break; // Safeguard bounds

        const [r, g, b] = hexToRgb(item.color);
        const rectOpacity = currentFloor ? getLegendRectOpacity(currentFloor, item.color, item.model) : 0.20;
        const rectX = legendX + 4;
        const rectY = legY;
        const centerX = rectX + rectW / 2;
        const centerY = rectY + rectH / 2;

        // 1. Translucent rectangle with sharp 90-degree corners and no border/outline
        doc.saveGraphicsState();
        doc.setGState(getGState(rectOpacity));
        doc.setFillColor(r, g, b);
        doc.rect(rectX, rectY, rectW, rectH, "F");
        doc.restoreGraphicsState();

        // 2. Corresponding fixture symbol centered in the swatch box
        doc.saveGraphicsState();
        doc.setGState(getGState(1.0));
        renderPdfFixtureSymbol(
          doc,
          { symbol: item.symbol, color: item.color, rotation: 0 },
          centerX,
          centerY,
          symbolScale,
        );
        doc.restoreGraphicsState();

        // 3. Fixture wattage + model name immediately to the right of its rectangle with word wrapping
        doc.setFont("helvetica", "bold");
        doc.setFontSize(fontSize);
        doc.setTextColor(17, 24, 39);

        const lines: string[] = doc.splitTextToSize(item.label, maxTextW);
        const textX = rectX + rectW + 2.5;

        if (lines.length <= 1) {
          doc.text(item.label, textX, centerY + (fontSize * 0.35) / 2.83);
        } else {
          const lineHeight = Math.min(3.0, (fontSize * 1.15) / 2.83 + 0.3);
          const totalTextH = lines.length * lineHeight;
          let lineY = centerY - totalTextH / 2 + lineHeight * 0.75;
          for (const line of lines) {
            doc.text(line, textX, lineY);
            lineY += lineHeight;
          }
        }

        const lineExtra = lines.length > 1 ? (lines.length - 1) * 2.8 : 0;
        legY += Math.max(baseRowH, baseRowH + lineExtra);
      }

      // Reset GState to 1.0
      doc.setGState(getGState(1.0));
    }

    // ── 2. FOR EACH FLOOR: LIGHTING LAYOUT DRAWING PAGES ───────────────────────
    if (includeDrawings) {
      let floorIndex = 0;
      for (const floor of floorsToExport) {
        floorIndex += 1;
        const progressBase = 20 + Math.round((floorIndex / floorsToExport.length) * 55);
        onProgress?.(`Rendering plan layout for floor "${floor.name}"...`, progressBase);
        ensurePage();

        // Page Heading (White background, left-aligned title, thin divider line across content width)
        const planName = (floor.name || "Floor Plan").trim().toUpperCase();
        const drawingTitle = `LIGHTING LAYOUT PLAN – ${planName}`;

        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.setTextColor(17, 24, 39);
        doc.text(drawingTitle, 15, 16);

        // Thin horizontal divider line directly below the title extending across available content width
        doc.setDrawColor(229, 231, 235);
        doc.setLineWidth(0.4);
        doc.line(15, 20, pageWidth - 15, 20);

        // Main drawing container area
        const legendWidth = 55; // mm on right side
        const drawBox = {
          x: 15,
          y: 28,
          width: pageWidth - 30 - legendWidth - 5,
          height: pageHeight - 38,
        };

        // Load raster from IndexedDB with shared caching across floors
        const raster = await loadFloorDrawingRaster(floor, renderContext, quality);

        // The fixed A3 sheet (new floors) or the legacy raster space (old floors)
        // is mapped uniformly into the drawing box, so the sheet layout and the
        // plan's position/scale on it are preserved in the PDF.
        const geometry = resolveExportDrawing(
          raster ? { width: raster.width, height: raster.height } : null,
          floor.background?.plan,
          normalizeSheetOrientation(floor.sheetOrientation),
        );
        const contentSize = geometry.worldSize;
        const fit = aspectFit(contentSize, drawBox);
        const planRect = geometry.imageRect;
        const crop = floor.background?.crop;
        const cropX = geometry.usesSheet || !crop ? 0 : crop.x;
        const cropY = geometry.usesSheet || !crop ? 0 : crop.y;

        // Render architectural underlay image
        if (raster && planRect) {
          const rawOpacity = floor.background?.opacity ?? floor.backgroundOpacity;
          const bgOpacity =
            typeof rawOpacity === "number" && !Number.isNaN(rawOpacity)
              ? (rawOpacity > 1 ? rawOpacity / 100 : rawOpacity)
              : 1.0;
          const clampedOpacity = Math.max(0.0, Math.min(1.0, bgOpacity));

          const imgFormat = raster.dataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
          const rasterAlias = `floor_raster_${floor.id}`;
          const imageX = fit.x + planRect.x * fit.scale;
          const imageY = fit.y + planRect.y * fit.scale;
          const imageW = planRect.width * fit.scale;
          const imageH = planRect.height * fit.scale;

          if (clampedOpacity < 1.0) {
            // White underlay matching the editor's plan canvas white background surface
            doc.setFillColor(255, 255, 255);
            doc.rect(imageX, imageY, imageW, imageH, "F");

            doc.saveGraphicsState();
            doc.setGState(getGState(clampedOpacity));
            doc.addImage(
              raster.dataUrl,
              imgFormat,
              imageX,
              imageY,
              imageW,
              imageH,
              rasterAlias,
              streamComp,
            );
            doc.restoreGraphicsState();
            doc.setGState(getGState(1.0));
          } else {
            doc.addImage(
              raster.dataUrl,
              imgFormat,
              imageX,
              imageY,
              imageW,
              imageH,
              rasterAlias,
              streamComp,
            );
          }
        } else {
          doc.setFillColor(250, 250, 250);
          doc.setDrawColor(209, 213, 219);
          doc.rect(fit.x, fit.y, fit.width, fit.height, "FD");
        }

        // RENDER AREA MARKING OVERLAYS (Above underlay, beneath fixtures — using exact configured opacity)
        const areas = floor.areas ?? [];
        areas.forEach((area) => {
          const [r, g, b] = hexToRgb(area.color);
          const fillOpacity =
            typeof area.opacity === "number" && !Number.isNaN(area.opacity)
              ? Math.max(0.01, Math.min(1.0, area.opacity))
              : 0.18;

          const gState = getGState(fillOpacity);

          if (area.type === "rectangle") {
            if (crop && !geometry.usesSheet) {
              if (
                area.x + area.width < crop.x ||
                area.x > crop.x + crop.width ||
                area.y + area.height < crop.y ||
                area.y > crop.y + crop.height
              ) {
                return;
              }
            }

            const ax = fit.x + (area.x - cropX) * fit.scale;
            const ay = fit.y + (area.y - cropY) * fit.scale;
            const aw = area.width * fit.scale;
            const ah = area.height * fit.scale;

            const radii = getRectangleRadii(area);
            const maxRadius = Math.max(radii.tl, radii.tr, radii.br, radii.bl);

            doc.saveGraphicsState();
            doc.setGState(gState);
            doc.setFillColor(r, g, b);
            if (maxRadius > 0) {
              const scaledR = Math.min(aw / 2, ah / 2, maxRadius * fit.scale);
              doc.roundedRect(ax, ay, aw, ah, scaledR, scaledR, "F");
            } else {
              doc.rect(ax, ay, aw, ah, "F");
            }
            doc.restoreGraphicsState();
          } else if (area.type === "line") {
            const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
            const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
            const lx1 = fit.x + (p1.x - cropX) * fit.scale;
            const ly1 = fit.y + (p1.y - cropY) * fit.scale;
            const lx2 = fit.x + (p2.x - cropX) * fit.scale;
            const ly2 = fit.y + (p2.y - cropY) * fit.scale;
            const strokeW = Math.max(0.5, (area.strokeWidth || 3) * fit.scale);

            doc.saveGraphicsState();
            doc.setGState(gState);
            doc.setDrawColor(r, g, b);
            doc.setLineWidth(strokeW);
            doc.line(lx1, ly1, lx2, ly2);
            doc.restoreGraphicsState();
          } else if (area.type === "polygon" && area.points && area.points.length >= 3) {
            const areaPoints = area.points;
            const pts = areaPoints.map((p) => ({
              x: fit.x + (p.x - cropX) * fit.scale,
              y: fit.y + (p.y - cropY) * fit.scale,
            }));

            const deltas: [number, number][] = [];
            for (let i = 1; i < pts.length; i++) {
              deltas.push([pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y]);
            }

            doc.saveGraphicsState();
            doc.setGState(gState);
            doc.setFillColor(r, g, b);
            doc.lines(deltas, pts[0].x, pts[0].y, [1, 1], "F", true);
            doc.restoreGraphicsState();
          }
        });

        // Ensure graphics state is fully opaque for subsequent fixture symbols and legend
        if (areas.length > 0) {
          doc.setGState(getGState(1.0));
        }

        // RENDER VECTOR FIXTURE SYMBOLS
        // Renders actual vector fixture symbols matching Plan Editor geometry and rotation
        const fixtures = floor.fixtures ?? [];

        fixtures.forEach((f) => {
          if (crop && !geometry.usesSheet) {
            if (
              f.x < crop.x ||
              f.x > crop.x + crop.width ||
              f.y < crop.y ||
              f.y > crop.y + crop.height
            ) {
              return;
            }
          }

          const fx = fit.x + (f.x - cropX) * fit.scale;
          const fy = fit.y + (f.y - cropY) * fit.scale;
          const unitScale = fit.scale * (f.scale ?? 1.0);

          renderPdfFixtureSymbol(doc, f, fx, fy, unitScale);
        });

        // Side Fixture Legend Card on Drawing Page (Wattage + Model Name with assigned color and symbol)
        renderSideFixtureLegendCard(floor);
      }
    }

    // ── 3. COMBINED PROJECT LUMINAIRE SCHEDULE & FINAL PAGE ─────────────────────
    if (includeSchedules) {
      onProgress?.("Resolving fixture schedule images...", 80);
      ensurePage();

      // Pre-resolve any option images that are not yet base64 Data URLs
      for (const entry of finalContent.entries) {
        for (const opt of entry.options ?? []) {
          if (
            !opt.imageDataUrl ||
            (!opt.imageDataUrl.startsWith("data:") &&
              !opt.imageDataUrl.startsWith("blob:"))
          ) {
            const libEntry =
              (opt.libraryFixtureId && libraryMap?.get(opt.libraryFixtureId)) ||
              (opt.name && libraryMap?.get(opt.name)) ||
              (opt.name &&
                Array.from(libraryMap?.values() ?? []).find(
                  (f) => f.model.toLowerCase() === opt.name.toLowerCase(),
                ));

            if (libEntry) {
              const resolvedDataUrl = await resolveLibraryEntryImageDataUrl(
                libEntry,
                libraryMap,
              );
              if (resolvedDataUrl) {
                opt.imageDataUrl = resolvedDataUrl;
                opt.imageFormat = resolvedDataUrl.startsWith("data:image/jpeg")
                  ? "JPEG"
                  : "PNG";
              }
            } else if (opt.name) {
              const resolvedDataUrl = await resolveVariantImageDataUrl(
                {
                  variantId: "",
                  model: opt.name,
                  wattage: 0,
                  wattageLabel: "",
                  color: "#000000",
                  symbol: "downlight",
                  finish: "",
                  cct: "",
                  quantity: 0,
                  automationQuantity: 0,
                  totalWattage: 0,
                },
                libraryMap,
              );
              if (resolvedDataUrl) {
                opt.imageDataUrl = resolvedDataUrl;
                opt.imageFormat = resolvedDataUrl.startsWith("data:image/jpeg")
                  ? "JPEG"
                  : "PNG";
              }
            }
          }
        }
      }

      // Page Heading
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      const scheduleTitle = finalContent.title || "LIGHTING FIXTURE DETAIL";
      doc.text(scheduleTitle, 15, 16);

      // Subtitle if provided
      if (finalContent.subtitle) {
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.5);
        doc.setTextColor(107, 114, 128);
        doc.text(`— ${finalContent.subtitle}`, 15 + doc.getTextWidth(scheduleTitle) + 3, 16);
      }

      // Thin horizontal divider line directly below the title extending across available content width
      doc.setDrawColor(229, 231, 235);
      doc.setLineWidth(0.4);
      doc.line(15, 20, pageWidth - 15, 20);

      const maxOptions = Math.max(1, ...finalContent.entries.map((e) => e.options?.length || 1));
      const hasMultiOptions = maxOptions > 1;

      // Dynamic columns based on export visibility settings
      const includeFinish = finalContent.includeFinish ?? true;
      const includeCct = finalContent.includeCct ?? true;

      const headers = [
        "Sr.",
        "Fixture Legend",
        "Image",
        "Model",
        "Wattage",
        ...(includeFinish ? ["Body Finish"] : []),
        ...(includeCct ? ["CCT"] : []),
        "Quantity",
      ];

      const head = [
        headers.map((h) => ({
          content: h,
          styles: {
            halign: h === "Model" ? ("left" as const) : ("center" as const),
            fontSize: h === "Fixture Legend" ? 10.5 : 12,
            ...(h === "Model"
              ? { cellPadding: { top: 2.5, bottom: 2.5, left: 5.0, right: 3 } }
              : {}),
          },
        })),
      ];

      const body = finalContent.entries.map((entry, idx) => {
        const title = entry.title || deriveEntryTitle(entry.options);
        return [
          String(entry.srNumber ?? idx + 1),
          "",
          "",
          title,
          entry.wattage || "—",
          ...(includeFinish ? [entry.finish || "—"] : []),
          ...(includeCct ? [entry.cct || "—"] : []),
          String(entry.quantity ?? "—"),
        ];
      });

      const baseColWidths: Record<string, number> = {
        "Sr.": 16,
        "Fixture Legend": 45,
        "Image": hasMultiOptions ? Math.min(84, 42 + (maxOptions - 1) * 24) : 42,
        "Model": hasMultiOptions ? Math.max(86, 139 - (maxOptions - 1) * 24) : 139,
        "Wattage": 36,
        "Body Finish": 42,
        "CCT": 36,
        "Quantity": 28,
      };

      const tableWidth = pageWidth - 30 - legendWidth - 5;
      const totalBaseW = headers.reduce((acc, h) => acc + (baseColWidths[h] || 30), 0);
      const scaleFactor = tableWidth / totalBaseW;
      let allocatedW = 0;
      const colWidths: Record<string, number> = {};
      headers.forEach((h, idx) => {
        if (idx === headers.length - 1) {
          colWidths[h] = Math.round((tableWidth - allocatedW) * 10) / 10;
        } else {
          const w = Math.floor((baseColWidths[h] || 30) * scaleFactor * 10) / 10;
          colWidths[h] = w;
          allocatedW += w;
        }
      });
      const colWidth = (h: string) => colWidths[h] || 30;

      const columnStyles: Record<
        number,
        {
          halign?: "left" | "center" | "right";
          valign?: "middle";
          cellWidth?: number;
          fontStyle?: "bold";
          textColor?: [number, number, number];
          cellPadding?: number | { top?: number; right?: number; bottom?: number; left?: number };
        }
      > = {};

      headers.forEach((h, idx) => {
        const w = colWidth(h);
        if (h === "Sr.") {
          columnStyles[idx] = { halign: "center", cellWidth: w };
        } else if (h === "Fixture Legend") {
          columnStyles[idx] = { halign: "center", cellWidth: w };
        } else if (h === "Image") {
          columnStyles[idx] = { halign: "center", cellWidth: w };
        } else if (h === "Model") {
          columnStyles[idx] = {
            halign: "left",
            fontStyle: "bold",
            cellWidth: w,
            cellPadding: { top: 2.5, bottom: 2.5, left: 5.0, right: 3 },
          };
        } else if (h === "Wattage") {
          columnStyles[idx] = { halign: "center", cellWidth: w };
        } else if (h === "Body Finish") {
          columnStyles[idx] = { halign: "center", cellWidth: w };
        } else if (h === "CCT") {
          columnStyles[idx] = { halign: "center", cellWidth: w };
        } else if (h === "Quantity") {
          columnStyles[idx] = { halign: "center", fontStyle: "bold", cellWidth: w };
        }
      });

      onProgress?.("Generating luminaire schedule...", 88);

      // Render side Fixture Legend card on Final Page (matching drawing page and editor preview)
      renderSideFixtureLegendCard();

      autoTable(doc, {
        head,
        body,
        startY: 28,
        margin: { left: 15, right: 15 + legendWidth + 5 },
        tableWidth,
        styles: {
          fontSize: 11.5,
          cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 },
          minCellHeight: hasMultiOptions ? 22 : 18,
          valign: "middle",
          textColor: [17, 24, 39],
          lineColor: [229, 231, 235],
          lineWidth: 0.3,
        },
        headStyles: {
          fillColor: [217, 119, 6],
          textColor: [255, 255, 255],
          fontStyle: "bold",
          fontSize: 12,
          minCellHeight: 11,
          valign: "middle",
          lineColor: [217, 119, 6],
          lineWidth: 0.3,
        },
        alternateRowStyles: {
          fillColor: [249, 250, 251],
        },
        columnStyles,
        didDrawCell: (data) => {
          if (data.section === "body") {
            const rowIdx = data.row.index;
            const entry = finalContent.entries[rowIdx];
            if (!entry) return;

            // Ensure jsPDF draws on the exact page of this table cell
            if (typeof data.pageNumber === "number") {
              doc.setPage(data.pageNumber);
            }

            // Column 1: Fixture Legend swatch & vector symbol (one indicator per parent entry)
            if (data.column.index === 1) {
              const optColor = entry.color || "#F59E0B";
              const optSymbol = (entry.symbol as SymbolType) || "downlight";
              const [r, g, b] = hexToRgb(optColor);

              const swatchW = 10.2; // mm
              const swatchH = 5.0; // mm
              const swatchX = data.cell.x + (data.cell.width - swatchW) / 2;
              const swatchY = data.cell.y + (data.cell.height - swatchH) / 2;
              const centerX = swatchX + swatchW / 2;
              const centerY = swatchY + swatchH / 2;
              const circleR = 1.35; // mm

              // 1. Light-tinted rectangle
              doc.saveGraphicsState();
              doc.setGState(getGState(0.20));
              doc.setFillColor(r, g, b);
              doc.rect(swatchX, swatchY, swatchW, swatchH, "F");
              doc.restoreGraphicsState();

              // 2. Vector Symbol or Solid Circle
              doc.saveGraphicsState();
              doc.setGState(getGState(1.0));
              if (optSymbol) {
                renderPdfFixtureSymbol(
                  doc,
                  { symbol: optSymbol, color: optColor, rotation: 0 },
                  centerX,
                  centerY,
                  0.12,
                );
              } else {
                doc.setFillColor(r, g, b);
                doc.circle(centerX, centerY, circleR, "F");
              }
              doc.restoreGraphicsState();
            }

            // Column 2: Product Image(s) (supports 1, 2, or more side-by-side)
            if (data.column.index === 2) {
              const optionsList = entry.options;
              if (optionsList && optionsList.length > 0) {
                doc.saveGraphicsState();
                if (typeof data.pageNumber === "number") {
                  doc.setPage(data.pageNumber);
                }
                // Strict clipping to cell bounds: product photos NEVER bleed across cells, pages, or background
                doc.rect(data.cell.x, data.cell.y, data.cell.width, data.cell.height);
                doc.clip();

                const count = optionsList.length;
                const totalW = data.cell.width - 4; // 2mm padding on each side
                const slotW = totalW / count;
                const maxH = Math.max(8, data.cell.height - 4);

                optionsList.forEach((opt, optIdx) => {
                  const slotX = data.cell.x + 2 + optIdx * slotW;
                  if (opt.imageDataUrl) {
                    try {
                      const availW = Math.max(4, slotW - 2);
                      let imgW = availW;
                      let imgH = maxH;
                      const naturalW = opt.imageWidth || 100;
                      const naturalH = opt.imageHeight || 100;
                      const ratio = naturalW / naturalH;
                      if (ratio > availW / maxH) {
                        imgW = availW;
                        imgH = availW / ratio;
                      } else {
                        imgH = maxH;
                        imgW = maxH * ratio;
                      }
                      const imgX = slotX + (slotW - imgW) / 2;
                      const imgY = data.cell.y + (data.cell.height - imgH) / 2;
                      const isJpeg =
                        opt.imageDataUrl.startsWith("data:image/jpeg") ||
                        opt.imageDataUrl.startsWith("data:image/jpg");
                      const isWebp = opt.imageDataUrl.startsWith("data:image/webp");
                      const imgFormat = isJpeg
                        ? "JPEG"
                        : isWebp
                          ? "WEBP"
                          : opt.imageFormat || "PNG";
                      const optImageAlias = `prod_img_${entry.id}_${opt.id}_${optIdx}`;
                      doc.addImage(
                        opt.imageDataUrl,
                        imgFormat,
                        imgX,
                        imgY,
                        imgW,
                        imgH,
                        optImageAlias,
                        streamComp,
                      );
                    } catch {
                      // fallback
                    }
                  } else {
                    doc.setFont("helvetica", "normal");
                    doc.setFontSize(8);
                    doc.setTextColor(156, 163, 175);
                    const label = count > 1 ? (opt.name ? opt.name.slice(0, 10) : "—") : "—";
                    doc.text(label, slotX + slotW / 2, data.cell.y + data.cell.height / 2 + 1, { align: "center" });
                  }

                  // Vertical divider line between multiple side-by-side options
                  if (count > 1 && optIdx < count - 1) {
                    doc.setDrawColor(229, 231, 235);
                    doc.setLineWidth(0.2);
                    const divX = slotX + slotW;
                    doc.line(divX, data.cell.y + 2, divX, data.cell.y + data.cell.height - 2);
                  }
                });

                doc.restoreGraphicsState();
              }
            }
          }
        },
      });

      // Custom Texts / Notes below table
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lastTable = (doc as any).lastAutoTable;
      const finalY = lastTable ? lastTable.finalY : pageHeight - 30;

      if (finalContent.notes || (finalContent.customTexts && finalContent.customTexts.length > 0)) {
        let textY = finalY + 8;
        if (textY + 15 > pageHeight - 15) {
          doc.addPage(paperSize.toLowerCase(), orientation);
          textY = 20;
        }

        const notesWidth = tableWidth;

        if (finalContent.notes) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.setTextColor(107, 114, 128);
          const splitNotes = doc.splitTextToSize(finalContent.notes, notesWidth);
          doc.text(splitNotes, 15, textY);
          textY += splitNotes.length * 4.5 + 4;
        }

        for (const ct of finalContent.customTexts || []) {
          if (!ct.text?.trim()) continue;
          if (textY + 10 > pageHeight - 15) {
            doc.addPage(paperSize.toLowerCase(), orientation);
            textY = 20;
          }
          doc.setFont("helvetica", ct.fontWeight === "bold" ? "bold" : "normal");
          doc.setFontSize(ct.fontSize || 9.5);
          const [r, g, b] = ct.color ? hexToRgb(ct.color) : [55, 65, 81];
          doc.setTextColor(r, g, b);
          const split = doc.splitTextToSize(ct.text, notesWidth);
          const align = ct.align ?? "left";
          const xPos = align === "center" ? 15 + notesWidth / 2 : align === "right" ? 15 + notesWidth : 15;
          doc.text(split, xPos, textY, { align });
          textY += split.length * ((ct.fontSize || 9.5) * 0.45) + 3;
        }
      }
    }

    onProgress?.("Compiling PDF file...", 95);
    const cleanFilename = buildExportFilename(project, options, "pdf");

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
  } finally {
    // Release temporary raster caches and parsed PDF documents
    await renderContext.dispose();
  }
}
