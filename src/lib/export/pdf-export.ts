import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { Project } from "@/lib/projects";
import type { FixtureLibraryEntry } from "@/lib/fixtures/library";
import {
  calculateProjectMetrics,
} from "@/lib/fixtures/calculations";
import {
  resolveVariantThumbnail,
  type ResolvedFixtureThumbnail,
} from "@/lib/export/fixture-image-resolver";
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
  getProjectExportSettings,
  type ExportOptions,
  type ExportQuality,
  type ExportResult,
  PDF_QUALITY_PRESETS,
} from "@/lib/export/types";
import {
  KRIPTON_LOGO_BASE64,
  KRIPTON_LOGO_ASPECT_RATIO,
} from "./kripton-logo";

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
    paperSize,
    orientation,
    onProgress,
  } = options;

  onProgress?.("Initializing PDF document...", 10);

  const quality: ExportQuality = options.quality ?? "balanced";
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

        // RENDER VECTOR FIXTURE SYMBOLS (Circles only — no internal graphics or text beside circles)
        const fixtures = floor.fixtures ?? [];
        // Reduce circle size by 40% (new size = 60% of original 2.2mm = 1.32mm)
        const symbolRadius = 1.32; // mm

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
          const [r, g, b] = hexToRgb(f.color);

          doc.setFillColor(r, g, b);
          // Removed outer border/stroke from circular fixture symbols (fill only)
          doc.circle(fx, fy, symbolRadius, "F");
        });

        // Side Fixture Legend Card on Drawing Page (Wattage + Model Name with assigned color)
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

        // Distinct fixture entries on this floor: one entry per model+wattage with assigned color
        interface LegendItem {
          label: string;
          model: string;
          color: string;
        }
        const legendItems: LegendItem[] = [];
        const seenLegendKeys = new Set<string>();

        for (const f of floor.fixtures ?? []) {
          const entry = libraryMap?.get(f.typeId);
          const ratedWattage = Number.isFinite(f.wattage) && f.wattage > 0 ? f.wattage : 0;
          const wattageLabel = f.wattageLabel || entry?.wattageLabels?.[ratedWattage];
          const wattageText = wattageLabel ? wattageLabel.trim() : (ratedWattage > 0 ? `${ratedWattage}W` : "");
          const modelName = f.model || entry?.model || "Unknown Fixture";
          const label = !wattageText
            ? modelName
            : modelName.toLowerCase().startsWith(wattageText.toLowerCase() + " ")
            ? modelName
            : `${wattageText} ${modelName}`;

          const key = `${label}__${f.color.toLowerCase().trim()}`;
          if (!seenLegendKeys.has(key)) {
            seenLegendKeys.add(key);
            legendItems.push({ label, model: modelName, color: f.color });
          }
        }

        let legY = legendY + 14;
        const rectW = 10.2; // mm (~29px, increased from 8.5mm to approx 28–30px)
        const rectH = 4.8; // mm
        const circleR = 1.35; // mm solid circle centered inside rectangle

        legendItems.slice(0, 16).forEach((item) => {
          const [r, g, b] = hexToRgb(item.color);
          const rectOpacity = getLegendRectOpacity(floor, item.color, item.model);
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

          // 2. Exactly ONE solid circle centered in the rectangle (100% opacity, same color, no border)
          doc.saveGraphicsState();
          doc.setGState(getGState(1.0));
          doc.setFillColor(r, g, b);
          doc.circle(centerX, centerY, circleR, "F");
          doc.restoreGraphicsState();

          // 3. Fixture wattage + model name immediately to the right of its rectangle
          doc.setFont("helvetica", "bold");
          doc.setFontSize(8);
          doc.setTextColor(17, 24, 39);
          doc.text(item.label, rectX + rectW + 2.5, centerY + 1.1);

          legY += 7.8;
        });

        // Reset GState to 1.0
        doc.setGState(getGState(1.0));
      }
    }

    // ── 3. COMBINED PROJECT LUMINAIRE SCHEDULE ──────────────────────────────────
    if (includeSchedules) {
      onProgress?.("Resolving fixture schedule images...", 80);
      ensurePage();

      const projectMetrics = calculateProjectMetrics(project, libraryMap);

      // Page Heading (White background, left-aligned title, thin divider line across content width)
      doc.setFont("helvetica", "bold");
      doc.setFontSize(11);
      doc.setTextColor(17, 24, 39);
      const scheduleTitle = "LIGHTING FIXTURE DETAIL";
      doc.text(scheduleTitle, 15, 16);

      // Thin horizontal divider line directly below the title extending across available content width
      doc.setDrawColor(229, 231, 235);
      doc.setLineWidth(0.4);
      doc.line(15, 20, pageWidth - 15, 20);

      // Dynamic columns based on export visibility settings
      const { includeFinish, includeCct } = getProjectExportSettings(project, options);

      // Cache thumbnails across variants to avoid duplicate IndexedDB reads and image processing
      const thumbnailCache = new Map<string, Promise<ResolvedFixtureThumbnail | null>>();
      const resolvedThumbnails = await Promise.all(
        projectMetrics.combinedByVariant.map((v) =>
          resolveVariantThumbnail(v, libraryMap, thumbnailCache, quality),
        ),
      );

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
            ...(h === "Model"
              ? { cellPadding: { top: 2.5, bottom: 2.5, left: 5.0, right: 3 } }
              : {}),
          },
        })),
      ];

      const body = projectMetrics.combinedByVariant.map((v, idx) => [
        String(idx + 1),
        "",
        resolvedThumbnails[idx] ? "" : "—",
        v.model,
        v.wattageLabel || `${v.wattage} W`,
        ...(includeFinish ? [v.finish] : []),
        ...(includeCct ? [v.cct] : []),
        String(v.quantity),
      ]);

      const baseColWidths: Record<string, number> = {
        "Sr.": 16,
        "Fixture Legend": 40,
        "Image": 42,
        "Model": 144,
        "Wattage": 36,
        "Body Finish": 42,
        "CCT": 36,
        "Quantity": 28,
      };

      const tableWidth = pageWidth - 30;
      const totalBaseW = headers.reduce((acc, h) => acc + (baseColWidths[h] || 30), 0);
      const scaleFactor = tableWidth / totalBaseW;
      const colWidth = (h: string) => Math.round((baseColWidths[h] || 30) * scaleFactor * 10) / 10;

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

      autoTable(doc, {
        head,
        body,
        startY: 28,
        margin: { left: 15, right: 15 },
        styles: {
          fontSize: 11.5,
          cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 },
          minCellHeight: 18,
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
            const variant = projectMetrics.combinedByVariant[rowIdx];
            if (!variant) return;

            // Column 1: Fixture Legend — light-tinted rectangular background with one solid colored circle centered inside
            if (data.column.index === 1) {
              const [r, g, b] = hexToRgb(variant.color);
              const swatchW = 10.2; // mm (~29px)
              const swatchH = 5.0; // mm
              const swatchX = data.cell.x + (data.cell.width - swatchW) / 2;
              const swatchY = data.cell.y + (data.cell.height - swatchH) / 2;
              const centerX = swatchX + swatchW / 2;
              const centerY = swatchY + swatchH / 2;
              const circleR = 1.35; // mm

              // 1. Light-tinted rectangle with sharp 90-degree corners (0px radius)
              doc.saveGraphicsState();
              doc.setGState(getGState(0.20));
              doc.setFillColor(r, g, b);
              doc.rect(swatchX, swatchY, swatchW, swatchH, "F");
              doc.restoreGraphicsState();

              // 2. Exactly one solid colored circle centered inside (NO border or outline)
              doc.saveGraphicsState();
              doc.setGState(getGState(1.0));
              doc.setFillColor(r, g, b);
              doc.circle(centerX, centerY, circleR, "F");
              doc.restoreGraphicsState();
            }

            // Column 2: Fixture Product Image
            if (data.column.index === 2) {
              const thumb = resolvedThumbnails[rowIdx];
              if (thumb) {
                try {
                  const maxW = Math.max(2, data.cell.width - 6);
                  const maxH = 13.0; // mm slightly reduced
                  let imgW = maxW;
                  let imgH = maxH;
                  if (thumb.width > 0 && thumb.height > 0) {
                    const ratio = thumb.width / thumb.height;
                    if (ratio > maxW / maxH) {
                      imgW = maxW;
                      imgH = maxW / ratio;
                    } else {
                      imgH = maxH;
                      imgW = maxH * ratio;
                    }
                  }
                  const imgX = data.cell.x + (data.cell.width - imgW) / 2;
                  const imgY = data.cell.y + (data.cell.height - imgH) / 2;
                  doc.addImage(
                    thumb.dataUrl,
                    thumb.format,
                    imgX,
                    imgY,
                    imgW,
                    imgH,
                    thumb.alias,
                    streamComp,
                  );
                } catch {
                  // fallback gracefully
                }
              }
            }
          }
        },
      });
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
