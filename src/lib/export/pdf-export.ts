import jsPDF from "jspdf";
import type { Project, Floor } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import {
  loadFloorDrawingRaster,
  aspectFit,
  getLegendRectOpacity,
  createExportRenderContext,
} from "@/lib/export/drawing-render";
import { getRectangleRadii, getPolygonRadii, getPolygonSegments, type CornerRadii } from "@/lib/editor/corner-radius";
import { computeOpenArrowGeometry } from "@/lib/editor/arrow";
import type { AreaPoint } from "@/lib/editor/types";
import {
  DEFAULT_PLAN_LAYOUT,
  MM_PER_PLAN_UNIT,
  PLAN_UNITS_PER_MM,
  normalizeSheetOrientation,
  resolveExportDrawing,
  isPlanInsideSheet,
} from "@/lib/editor/sheet";
import {
  getCompletePlanBounds,
  normalizePlanRotation,
} from "@/lib/editor/plan-rotation";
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
import {
  blobToDataUrl,
  resolveLibraryEntryImageDataUrl,
  resolveVariantImageDataUrl,
} from "./fixture-image-resolver";
import { getFixtureImage } from "@/lib/fixtures/fixture-images";
import {
  reconcileFinalPageContentWithProject,
  deriveEntryTitle,
  deriveEntryWattage,
  matchesFixtureWattage,
  formatWattage,
  type FinalPageContent,
  buildLegendItemsFromFinalContent,
} from "./final-page-types";

function drawNonUniformRoundedRect(
  doc: jsPDF,
  x: number,
  y: number,
  width: number,
  height: number,
  radii: CornerRadii,
  scale: number,
  style: "F" | "D" | "FD",
): void {
  const points: AreaPoint[] = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
  const rList = [radii.tl * scale, radii.tr * scale, radii.br * scale, radii.bl * scale];
  const segments = getPolygonSegments(points, rList);
  if (segments.length === 0) return;

  const startMove = segments[0] as { type: "move"; x: number; y: number };
  let currX = startMove.x;
  let currY = startMove.y;
  const deltas: (number[] | [number, number] | [number, number, number, number, number, number])[] = [];

  for (let i = 1; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.type === "line") {
      deltas.push([seg.x - currX, seg.y - currY]);
      currX = seg.x;
      currY = seg.y;
    } else if (seg.type === "curve") {
      const c1x = currX + (2 / 3) * (seg.cpX - currX);
      const c1y = currY + (2 / 3) * (seg.cpY - currY);
      const c2x = seg.endX + (2 / 3) * (seg.cpX - seg.endX);
      const c2y = seg.endY + (2 / 3) * (seg.cpY - seg.endY);
      deltas.push([
        c1x - currX,
        c1y - currY,
        c2x - currX,
        c2y - currY,
        seg.endX - currX,
        seg.endY - currY,
      ]);
      currX = seg.endX;
      currY = seg.endY;
    }
  }

  doc.lines(deltas, startMove.x, startMove.y, [1, 1], style, true);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || "").replace(/^#/, "");
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) {
    return [245, 158, 11]; // Amber fallback
  }
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

// Sanitize text for jsPDF
function safePdfText(val: unknown, fallback = "-"): string {
  if (val === undefined || val === null) return fallback;
  const cleaned = String(val).trim();
  return cleaned === "" ? fallback : cleaned;
}

// Normalize any browser-decodable image (WEBP, transparent PNG, etc.) into a clean opaque JPEG/PNG data URL safe for jsPDF
async function normalizeImageForPdf(dataUrl: string): Promise<{
  dataUrl: string;
  format: "JPEG" | "PNG";
  width: number;
  height: number;
} | null> {
  if (!dataUrl || !dataUrl.startsWith("data:image/")) return null;
  if (typeof document === "undefined" || typeof Image === "undefined") {
    const isJpeg = dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg");
    return { dataUrl, format: isJpeg ? "JPEG" : "PNG", width: 100, height: 100 };
  }
  try {
    return await new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || 120;
          const h = img.naturalHeight || 120;
          const maxDim = 320;
          const scale = Math.min(1, maxDim / Math.max(w, h));
          const cw = Math.max(1, Math.round(w * scale));
          const ch = Math.max(1, Math.round(h * scale));
          const canvas = document.createElement("canvas");
          canvas.width = cw;
          canvas.height = ch;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve({ dataUrl, format: "PNG", width: w, height: h });
            return;
          }
          // Fill white background so transparent PNGs/WEBPs never corrupt jsPDF alpha stream
          ctx.fillStyle = "#FFFFFF";
          ctx.fillRect(0, 0, cw, ch);
          ctx.drawImage(img, 0, 0, cw, ch);
          const jpegUrl = canvas.toDataURL("image/jpeg", 0.9);
          resolve({ dataUrl: jpegUrl, format: "JPEG", width: cw, height: ch });
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  } catch {
    return null;
  }
}

export {
  type LegendItem,
  type CustomLegendDefinition,
  type CustomLegendSelections,
  CUSTOM_LEGEND_DEFINITIONS,
  isCustomLegendItemEnabled,
  resolveFixtureDrawingColorAndSymbol,
  buildLegendItemsFromFinalContent,
} from "./final-page-types";

/**
 * Base fixture dot radius on an A3 sheet (1.4 mm = 5.6 plan units at 0.25 mm/plan-unit),
 * matching PPTX export's `baseDotRadius = 1.4` mm and scaling with `fit.scale` and `fixture.scale`.
 */
const PLAN_FIXTURE_DOT_RADIUS_MM = 1.4;
const PLAN_FIXTURE_DOT_RADIUS_PLAN_UNITS =
  PLAN_FIXTURE_DOT_RADIUS_MM * PLAN_UNITS_PER_MM;

/**
 * Renders a placed fixture marker on the PDF lighting plan as a small solid circular color dot
 * with no border, stroke, outline, inner ring, icon details, or shadow.
 */
function renderPdfPlanFixtureDot(
  doc: jsPDF,
  color: string,
  cx: number,
  cy: number,
  radiusMm: number,
): void {
  const [r, g, b] = hexToRgb(color);
  doc.saveGraphicsState();
  doc.setFillColor(r, g, b);
  doc.circle(cx, cy, radiusMm, "F");
  doc.restoreGraphicsState();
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
    onProgress,
  } = options;
  const paperSize = options.paperSize || "a4";
  const orientation = options.orientation || "landscape";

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

  let floorsToExport = (project.floors ?? []).filter((f) =>
    selectedFloorIds && !selectedFloorIds.includes("combined")
      ? selectedFloorIds.includes(f.id)
      : true,
  );
  if (floorsToExport.length === 0 && (project.floors ?? []).length > 0) {
    floorsToExport = project.floors ?? [];
  }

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

      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, pageWidth, pageHeight, "F");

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

      const displayProjectName = safePdfText(project.name, "UNTITLED PROJECT").toUpperCase();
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

      const lineY = pageHeight * 0.63;
      const lineWidth = pageWidth * 0.5;
      const lineX1 = (pageWidth - lineWidth) / 2;
      const lineX2 = lineX1 + lineWidth;
      doc.setDrawColor(165, 165, 165);
      doc.setLineWidth(0.3);
      doc.line(lineX1, lineY, lineX2, lineY);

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

    // Resolve Final Page Content reconciled against actual project fixture placements
    const finalContent: FinalPageContent = await reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      options.finalPageContent,
      {
        ...options,
        selectedFloorIds: floorsToExport.map((f) => f.id),
      },
    );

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

      const legendItems = buildLegendItemsFromFinalContent(finalContent, project, currentFloor, libraryMap);

      const rectW = 10.2;
      const startLegY = legendY + 14;
      const maxLegBottom = legendY + legendH - 4;
      const availH = maxLegBottom - startLegY;
      const itemCount = legendItems.length;

      const baseRowH = itemCount > 25 ? Math.max(5.2, availH / Math.max(1, itemCount)) : 7.8;
      const rectH = baseRowH < 6.4 ? 4.2 : 4.8;
      const fontSize = itemCount > 28 ? 7.0 : (itemCount > 20 ? 7.5 : 8.0);
      const maxTextW = legendWidth - (4 + rectW + 2.5 + 2.5);
      const circleR = 1.35;

      let legY = startLegY;

      for (const item of legendItems) {
        if (legY + rectH > maxLegBottom) break;

        const [r, g, b] = hexToRgb(item.color);
        const rectOpacity = currentFloor ? getLegendRectOpacity(currentFloor, item.color, item.model) : 0.20;
        const rectX = legendX + 4;
        const rectY = legY;
        const centerX = rectX + rectW / 2;
        const centerY = rectY + rectH / 2;

        if (item.isLineOnly) {
          // Show ONLY a short horizontal line using exact specified color (no background, no icons/symbols)
          const lineW = 7.5;
          const lineX1 = rectX + (rectW - lineW) / 2;
          const lineX2 = lineX1 + lineW;

          doc.saveGraphicsState();
          doc.setGState(getGState(1.0));
          doc.setDrawColor(r, g, b);
          doc.setLineWidth(0.75);
          doc.line(lineX1, centerY, lineX2, centerY);
          doc.restoreGraphicsState();
        } else {
          // 1. Translucent rectangular row swatch with sharp 90-degree corners and no border
          doc.saveGraphicsState();
          doc.setGState(getGState(rectOpacity));
          doc.setFillColor(r, g, b);
          doc.rect(rectX, rectY, rectW, rectH, "F");
          doc.restoreGraphicsState();

          // 2. Centered solid circular color dot (no border/outline, no icon)
          doc.saveGraphicsState();
          doc.setGState(getGState(1.0));
          doc.setFillColor(r, g, b);
          doc.circle(centerX, centerY, circleR, "F");
          doc.restoreGraphicsState();
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(fontSize);
        doc.setTextColor(17, 24, 39);

        const safeLabel = safePdfText(item.label, "Fixture");
        const lines: string[] = doc.splitTextToSize(safeLabel, maxTextW);
        const textX = rectX + rectW + 2.5;

        if (lines.length <= 1) {
          doc.text(safeLabel, textX, centerY + (fontSize * 0.35) / 2.83);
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

        const planName = safePdfText(floor.name, "Floor Plan").toUpperCase();
        const drawingTitle = `LIGHTING LAYOUT PLAN – ${planName}`;

        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.setTextColor(17, 24, 39);
        doc.text(drawingTitle, 15, 16);

        doc.setDrawColor(229, 231, 235);
        doc.setLineWidth(0.4);
        doc.line(15, 20, pageWidth - 15, 20);

        const drawBox = {
          x: 15,
          y: 28,
          width: pageWidth - 30 - legendWidth - 5,
          height: pageHeight - 38,
        };

        const raster = await loadFloorDrawingRaster(floor, renderContext, quality);

        const floorOrientation = normalizeSheetOrientation(floor.sheetOrientation);
        const floorRotation = normalizePlanRotation(floor.rotation ?? floor.background?.rotation);
        const geometry = resolveExportDrawing(
          raster ? { width: raster.width, height: raster.height } : null,
          floor.background?.plan ?? DEFAULT_PLAN_LAYOUT,
          floorOrientation,
        );
        const contentSize = geometry.worldSize;

        let fit: { x: number; y: number; width: number; height: number; scale: number };
        let sheetOriginX = 0;
        let sheetOriginY = 0;
        if (geometry.usesSheet) {
          // In sheet mode, the editor coordinate system is the full drawing sheet (1 plan unit = 0.25 mm).
          // Map the sheet directly onto the physical export page so plan dimensions, aspect ratio,
          // and exact (X, Y) positions configured in the Plan Editor are preserved 1:1 on paper.
          const curPageW = doc.internal.pageSize.getWidth();
          const curPageH = doc.internal.pageSize.getHeight();
          const completeBounds =
            floorRotation !== 0
              ? getCompletePlanBounds(
                {
                  fixtures: floor.fixtures ?? [],
                  areas: floor.areas ?? [],
                  background: floor.background ?? null,
                  planRotation: floorRotation,
                  sheetOrientation: floorOrientation,
                },
                floorOrientation,
              )
              : null;
          const rotatedOverflowsSheet =
            completeBounds !== null &&
            (completeBounds.x < -0.5 ||
              completeBounds.y < -0.5 ||
              completeBounds.x + completeBounds.width > geometry.worldSize.width + 0.5 ||
              completeBounds.y + completeBounds.height > geometry.worldSize.height + 0.5);

          if (rotatedOverflowsSheet && completeBounds) {
            // Keep rotated content completely inside the exported page without cropping/clipping
            fit = aspectFit(
              { width: completeBounds.width, height: completeBounds.height },
              { x: 0, y: 0, width: curPageW, height: curPageH },
            );
            sheetOriginX = completeBounds.x;
            sheetOriginY = completeBounds.y;
          } else {
            const sheetScale = Math.min(
              curPageW / geometry.worldSize.width,
              curPageH / geometry.worldSize.height,
            );
            fit = {
              scale: sheetScale,
              x: (curPageW - geometry.worldSize.width * sheetScale) / 2,
              y: (curPageH - geometry.worldSize.height * sheetScale) / 2,
              width: geometry.worldSize.width * sheetScale,
              height: geometry.worldSize.height * sheetScale,
            };
          }
        } else {
          // Legacy floors (no plan metadata): fit raw image within drawBox
          fit = aspectFit(contentSize, drawBox);
        }

        const planRect = geometry.imageRect;
        const crop = floor.background?.crop;
        const cropX = geometry.usesSheet ? sheetOriginX : crop ? crop.x : 0;
        const cropY = geometry.usesSheet ? sheetOriginY : crop ? crop.y : 0;

        // Verify if plan fits within sheet boundaries; warn appropriately instead of altering geometry
        if (
          planRect &&
          !isPlanInsideSheet(planRect, normalizeSheetOrientation(floor.sheetOrientation))
        ) {
          console.warn(
            `Floor plan on floor "${floor.name}" extends beyond the sheet boundary. Editor plan size and placement are preserved.`,
          );
        }

        if (raster && planRect) {
          const rawOpacity = floor.background?.opacity ?? floor.backgroundOpacity;
          const bgOpacity =
            typeof rawOpacity === "number" && !Number.isNaN(rawOpacity)
              ? (rawOpacity > 1 ? rawOpacity / 100 : rawOpacity)
              : 1.0;
          const clampedOpacity = Math.max(0.0, Math.min(1.0, bgOpacity));

          const imgFormat = raster.dataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG";
          const rasterAlias = `floor_raster_${floor.id}`;
          const imageX = fit.x + (planRect.x - cropX) * fit.scale;
          const imageY = fit.y + (planRect.y - cropY) * fit.scale;
          const imageW = planRect.width * fit.scale;
          const imageH = planRect.height * fit.scale;

          if (clampedOpacity < 1.0) {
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
          if (geometry.usesSheet) {
            doc.rect(drawBox.x, drawBox.y, drawBox.width, drawBox.height, "FD");
          } else {
            doc.rect(fit.x, fit.y, fit.width, fit.height, "FD");
          }
        }

        const areas = floor.areas ?? [];
        areas.forEach((area) => {
          const [r, g, b] = hexToRgb(area.color);
          const fillOpacity =
            typeof area.opacity === "number" && !Number.isNaN(area.opacity)
              ? Math.max(0.01, Math.min(1.0, area.opacity))
              : 0.18;

          const isOutline = area.fillStyle === "outline";
          const isBoth = area.fillStyle === "both";
          const hasBorder = isOutline || isBoth;
          const hasFill = area.fillStyle !== "outline";

          const borderThickness = Math.max(
            0.3,
            (area.strokeWidth && area.strokeWidth > 0 ? area.strokeWidth : hasBorder ? 2 : 0) *
            fit.scale,
          );
          const borderOpacity =
            typeof area.strokeOpacity === "number" &&
              !Number.isNaN(area.strokeOpacity) &&
              area.strokeOpacity > 0
              ? Math.max(0.01, Math.min(1.0, area.strokeOpacity))
              : 1.0;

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
            const isUniform =
              radii.tl === radii.tr && radii.tr === radii.br && radii.br === radii.bl;
            const scaledUniformR = Math.min(aw / 2, ah / 2, radii.tl * fit.scale);

            if (hasFill) {
              doc.saveGraphicsState();
              doc.setGState(getGState(fillOpacity));
              doc.setFillColor(r, g, b);
              if (isUniform) {
                if (scaledUniformR > 0) {
                  doc.roundedRect(ax, ay, aw, ah, scaledUniformR, scaledUniformR, "F");
                } else {
                  doc.rect(ax, ay, aw, ah, "F");
                }
              } else {
                drawNonUniformRoundedRect(doc, ax, ay, aw, ah, radii, fit.scale, "F");
              }
              doc.restoreGraphicsState();
            }

            if (hasBorder) {
              doc.saveGraphicsState();
              doc.setGState(getGState(borderOpacity));
              doc.setDrawColor(r, g, b);
              doc.setLineWidth(borderThickness);
              if (isUniform) {
                if (scaledUniformR > 0) {
                  doc.roundedRect(ax, ay, aw, ah, scaledUniformR, scaledUniformR, "D");
                } else {
                  doc.rect(ax, ay, aw, ah, "D");
                }
              } else {
                drawNonUniformRoundedRect(doc, ax, ay, aw, ah, radii, fit.scale, "D");
              }
              doc.restoreGraphicsState();
            }
          } else if (area.type === "circle") {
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
            const cx = ax + aw / 2;
            const cy = ay + ah / 2;
            const rx = aw / 2;
            const ry = ah / 2;

            if (hasFill) {
              doc.saveGraphicsState();
              doc.setGState(getGState(fillOpacity));
              doc.setFillColor(r, g, b);
              doc.ellipse(cx, cy, rx, ry, "F");
              doc.restoreGraphicsState();
            }

            if (hasBorder) {
              doc.saveGraphicsState();
              doc.setGState(getGState(borderOpacity));
              doc.setDrawColor(r, g, b);
              doc.setLineWidth(borderThickness);
              doc.ellipse(cx, cy, rx, ry, "D");
              doc.restoreGraphicsState();
            }
          } else if (area.type === "line") {
            const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
            const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
            const lx1 = fit.x + (p1.x - cropX) * fit.scale;
            const ly1 = fit.y + (p1.y - cropY) * fit.scale;
            const lx2 = fit.x + (p2.x - cropX) * fit.scale;
            const ly2 = fit.y + (p2.y - cropY) * fit.scale;
            const strokeW = Math.max(0.3, (area.strokeWidth || 3) * fit.scale);

            doc.saveGraphicsState();
            doc.setGState(getGState(fillOpacity));
            doc.setDrawColor(r, g, b);
            doc.setLineWidth(strokeW);
            doc.setLineCap("round");
            doc.line(lx1, ly1, lx2, ly2);
            doc.restoreGraphicsState();
          } else if (area.type === "arrow") {
            const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
            const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
            const rawStrokeW = area.strokeWidth || 3;
            const planGeom = computeOpenArrowGeometry(p1, p2, rawStrokeW);
            const lx1 = fit.x + (planGeom.shaftStart.x - cropX) * fit.scale;
            const ly1 = fit.y + (planGeom.shaftStart.y - cropY) * fit.scale;
            const lx2 = fit.x + (planGeom.shaftEnd.x - cropX) * fit.scale;
            const ly2 = fit.y + (planGeom.shaftEnd.y - cropY) * fit.scale;
            const a1x = fit.x + (planGeom.arm1.x - cropX) * fit.scale;
            const a1y = fit.y + (planGeom.arm1.y - cropY) * fit.scale;
            const a2x = fit.x + (planGeom.arm2.x - cropX) * fit.scale;
            const a2y = fit.y + (planGeom.arm2.y - cropY) * fit.scale;
            const strokeW = Math.max(0.3, rawStrokeW * fit.scale);
            const arrowOpacity = typeof area.opacity === "number" ? area.opacity : 0.6;

            doc.saveGraphicsState();
            doc.setGState(getGState(arrowOpacity));
            doc.setDrawColor(0, 0, 0);
            doc.setLineWidth(strokeW);
            doc.setLineCap("round");
            doc.setLineJoin("round");

            // Open arrowhead arrow: three connected strokes, transparent interior
            doc.line(lx1, ly1, lx2, ly2);
            doc.line(lx2, ly2, a1x, a1y);
            doc.line(lx2, ly2, a2x, a2y);
            doc.restoreGraphicsState();
          } else if (area.type === "text" && area.text) {
            const tx = fit.x + (area.x - cropX) * fit.scale;
            const ty = fit.y + (area.y - cropY) * fit.scale;
            const fontSizePt = Math.max(4, (area.fontSize || 16) * fit.scale * 0.75);
            const align = area.textAlign === "center" ? "center" : area.textAlign === "right" ? "right" : "left";

            doc.saveGraphicsState();
            doc.setGState(getGState(fillOpacity));
            doc.setTextColor(r, g, b);
            doc.setFontSize(fontSizePt);
            doc.text(
              area.text,
              tx,
              ty,
              area.rotation
                ? { align, angle: ((-area.rotation % 360) + 360) % 360 }
                : { align },
            );
            doc.restoreGraphicsState();
          } else if (area.type === "polygon" && area.points && area.points.length >= 3) {
            const areaPoints = area.points;
            const pts = areaPoints.map((p) => ({
              x: fit.x + (p.x - cropX) * fit.scale,
              y: fit.y + (p.y - cropY) * fit.scale,
            }));
            const radii = getPolygonRadii(area).map((r) => r * fit.scale);
            const segments = getPolygonSegments(pts, radii);

            if (segments.length > 0) {
              const startMove = segments[0] as { type: "move"; x: number; y: number };
              let currX = startMove.x;
              let currY = startMove.y;
              const deltas: (number[] | [number, number] | [number, number, number, number, number, number])[] = [];

              for (let i = 1; i < segments.length; i++) {
                const seg = segments[i];
                if (seg.type === "line") {
                  deltas.push([seg.x - currX, seg.y - currY]);
                  currX = seg.x;
                  currY = seg.y;
                } else if (seg.type === "curve") {
                  const c1x = currX + (2 / 3) * (seg.cpX - currX);
                  const c1y = currY + (2 / 3) * (seg.cpY - currY);
                  const c2x = seg.endX + (2 / 3) * (seg.cpX - seg.endX);
                  const c2y = seg.endY + (2 / 3) * (seg.cpY - seg.endY);
                  deltas.push([
                    c1x - currX,
                    c1y - currY,
                    c2x - currX,
                    c2y - currY,
                    seg.endX - currX,
                    seg.endY - currY,
                  ]);
                  currX = seg.endX;
                  currY = seg.endY;
                }
              }

              if (hasFill) {
                doc.saveGraphicsState();
                doc.setGState(getGState(fillOpacity));
                doc.setFillColor(r, g, b);
                doc.lines(deltas, startMove.x, startMove.y, [1, 1], "F", true);
                doc.restoreGraphicsState();
              }

              if (hasBorder) {
                doc.saveGraphicsState();
                doc.setGState(getGState(borderOpacity));
                doc.setDrawColor(r, g, b);
                doc.setLineWidth(borderThickness);
                doc.lines(deltas, startMove.x, startMove.y, [1, 1], "D", true);
                doc.restoreGraphicsState();
              }
            }
          }
        });

        if (areas.length > 0) {
          doc.setGState(getGState(1.0));
        }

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
          const fixtureScale = typeof f.scale === "number" && Number.isFinite(f.scale) && f.scale > 0 ? f.scale : 1.0;
          const dotRadiusMm = geometry.usesSheet
            ? PLAN_FIXTURE_DOT_RADIUS_PLAN_UNITS * fit.scale * fixtureScale
            : PLAN_FIXTURE_DOT_RADIUS_MM * fixtureScale;
          // Ensure MM_PER_PLAN_UNIT symmetry check remains consistent
          void MM_PER_PLAN_UNIT;

          doc.setGState(getGState(1.0));
          renderPdfPlanFixtureDot(doc, f.color || "#F59E0B", fx, fy, dotRadiusMm);
        });

        renderSideFixtureLegendCard(floor);
      }
    }

    // ── 3. COMBINED PROJECT LUMINAIRE SCHEDULE & FINAL PAGE (NATIVE VECTOR TABLE) ──
    if (includeSchedules) {
      onProgress?.("Resolving fixture schedule images...", 80);
      ensurePage();

      finalContent.entries.forEach((e, idx) => {
        e.srNumber = idx + 1;
      });

      // Pre-resolve and normalize all option images into clean, jsPDF-safe JPEG/PNG data URLs
      for (const entry of finalContent.entries) {
        if (!entry.options || entry.options.length === 0) {
          entry.options = [
            {
              id: `${entry.id}-opt-0`,
              name: entry.title || "Fixture",
              wattage: entry.wattage,
              color: entry.color,
              symbol: entry.symbol,
              imageDataUrl: null,
            },
          ];
        }

        for (let optIdx = 0; optIdx < (entry.options ?? []).length; optIdx++) {
          const opt = entry.options[optIdx];
          const parentOpt = entry.options[0];
          const isParentDuplicate =
            optIdx > 0 &&
            opt.imageDataUrl &&
            parentOpt?.imageDataUrl &&
            opt.imageDataUrl === parentOpt.imageDataUrl &&
            opt.name?.trim().toLowerCase() !== parentOpt.name?.trim().toLowerCase();

          if (isParentDuplicate) {
            opt.imageDataUrl = null;
          }

          if (opt.imageDataUrl && opt.imageDataUrl.startsWith("blob:")) {
            try {
              const resp = await fetch(opt.imageDataUrl);
              if (resp.ok) {
                const blob = await resp.blob();
                opt.imageDataUrl = await blobToDataUrl(blob);
              } else {
                opt.imageDataUrl = null;
              }
            } catch {
              opt.imageDataUrl = null;
            }
          }

          if (!opt.imageDataUrl || !opt.imageDataUrl.startsWith("data:")) {
            let resolvedDataUrl: string | null = null;

            const idCandidates = [opt.libraryFixtureId, opt.id, opt.name].filter(Boolean) as string[];
            for (const idCandidate of idCandidates) {
              try {
                const blob = await getFixtureImage(idCandidate);
                if (blob && blob.size > 0) {
                  resolvedDataUrl = await blobToDataUrl(blob);
                  break;
                }
              } catch { }
            }

            if (!resolvedDataUrl) {
              const libEntry =
                (opt.libraryFixtureId && libraryMap?.get(opt.libraryFixtureId)) ||
                (opt.name && libraryMap?.get(opt.name)) ||
                (opt.name &&
                  Array.from(libraryMap?.values() ?? []).find(
                    (f) => f.model.toLowerCase() === opt.name.toLowerCase(),
                  )) ||
                DEFAULT_LIBRARY_FIXTURES.find(
                  (f) =>
                    (opt.libraryFixtureId && f.id === opt.libraryFixtureId) ||
                    (opt.name && f.model.toLowerCase() === opt.name.toLowerCase()),
                );

              if (libEntry) {
                try {
                  resolvedDataUrl = await resolveLibraryEntryImageDataUrl(
                    libEntry,
                    libraryMap,
                  );
                } catch { }
              }
            }

            if (!resolvedDataUrl && opt.name) {
              try {
                resolvedDataUrl = await resolveVariantImageDataUrl(
                  {
                    variantId: opt.libraryFixtureId || opt.id || "",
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
              } catch { }
            }

            opt.imageDataUrl = resolvedDataUrl;
          }

          // Normalize image via canvas so WEBP / transparent PNG never breaks jsPDF stream
          if (opt.imageDataUrl && opt.imageDataUrl.startsWith("data:image/")) {
            const normalized = await normalizeImageForPdf(opt.imageDataUrl);
            if (normalized) {
              opt.imageDataUrl = normalized.dataUrl;
              opt.imageFormat = normalized.format;
              opt.imageWidth = normalized.width;
              opt.imageHeight = normalized.height;
            } else {
              opt.imageDataUrl = null;
            }
          } else {
            opt.imageDataUrl = null;
          }

          // Resolve option wattage
          if (!opt.wattage || opt.wattage === "—" || opt.wattage === "-") {
            const lib =
              (opt.libraryFixtureId && libraryMap?.get(opt.libraryFixtureId)) ||
              (opt.name && libraryMap?.get(opt.name)) ||
              (opt.name &&
                Array.from(libraryMap?.values() ?? []).find(
                  (f) => f.model.toLowerCase() === opt.name.toLowerCase(),
                )) ||
              DEFAULT_LIBRARY_FIXTURES.find(
                (f) =>
                  (opt.libraryFixtureId && f.id === opt.libraryFixtureId) ||
                  (opt.name && f.model.toLowerCase() === opt.name.toLowerCase()),
              );
            if (lib?.wattages?.[0]) {
              opt.wattage = `${lib.wattages[0]}W`;
            }
          }

          if (!opt.wattage || opt.wattage === "—" || opt.wattage === "-") {
            for (const fl of floorsToExport) {
              const match = fl.fixtures?.find(
                (f) =>
                  (opt.libraryFixtureId && f.typeId === opt.libraryFixtureId) ||
                  (opt.name && f.model?.trim().toLowerCase() === opt.name.trim().toLowerCase()),
              );
              if (match?.wattage && match.wattage > 0) {
                opt.wattage = match.wattageLabel || `${match.wattage}W`;
                break;
              }
            }
          }

          if (
            (!opt.wattage || opt.wattage === "—" || opt.wattage === "-") &&
            (entry.options ?? []).length === 1 &&
            entry.wattage &&
            entry.wattage !== "—" &&
            entry.wattage !== "-"
          ) {
            opt.wattage = formatWattage(entry.wattage);
          }
        }
      }

      const drawScheduleHeader = (isContinuation = false) => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.setTextColor(17, 24, 39);
        const baseTitle = safePdfText(finalContent.title, "LIGHTING FIXTURE DETAIL");
        const scheduleTitle = isContinuation ? `${baseTitle} (Cont.)` : baseTitle;
        doc.text(scheduleTitle, 15, 16);
        const scheduleTitleWidth = doc.getTextWidth(scheduleTitle);

        if (!isContinuation && finalContent.subtitle) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8.5);
          doc.setTextColor(107, 114, 128);
          doc.text(`- ${safePdfText(finalContent.subtitle, "")}`, 15 + scheduleTitleWidth + 3, 16);
        }

        doc.setDrawColor(229, 231, 235);
        doc.setLineWidth(0.4);
        doc.line(15, 20, pageWidth - 15, 20);
      };

      drawScheduleHeader(false);

      const maxOptions = Math.max(1, ...finalContent.entries.map((e) => e.options?.length || 1));
      const hasMultiOptions = maxOptions > 1;
      const includeFinish = finalContent.includeFinish === true;
      const includeCct = finalContent.includeCct === true;

      type ColKey = "sr" | "legend" | "image" | "model" | "wattage" | "finish" | "cct" | "quantity";
      const columns: Array<{ key: ColKey; label: string; baseW: number; align: "left" | "center" }> = [
        { key: "sr", label: "Sr.", baseW: 16, align: "center" },
        { key: "legend", label: "Fixture Legend", baseW: 45, align: "center" },
        {
          key: "image",
          label: "Image",
          baseW: hasMultiOptions ? Math.min(84, 42 + (maxOptions - 1) * 24) : 42,
          align: "center",
        },
        {
          key: "model",
          label: "Model",
          baseW: hasMultiOptions ? Math.max(86, 139 - (maxOptions - 1) * 24) : 139,
          align: "left",
        },
        { key: "wattage", label: "Wattage", baseW: 36, align: "center" },
        ...(includeFinish ? [{ key: "finish" as ColKey, label: "Body Finish", baseW: 42, align: "center" as const }] : []),
        ...(includeCct ? [{ key: "cct" as ColKey, label: "CCT", baseW: 36, align: "center" as const }] : []),
        { key: "quantity", label: "Quantity", baseW: 28, align: "center" },
      ];

      const tableLeft = 15;
      const tableWidth = pageWidth - 30;
      const totalBaseW = columns.reduce((acc, c) => acc + c.baseW, 0);
      const scaleFactor = tableWidth / totalBaseW;

      let allocatedW = 0;
      const colLayouts = columns.map((col, idx) => {
        const w =
          idx === columns.length - 1
            ? Math.round((tableWidth - allocatedW) * 10) / 10
            : Math.floor(col.baseW * scaleFactor * 10) / 10;
        const x = tableLeft + allocatedW;
        allocatedW += w;
        return { ...col, x, w };
      });

      const headerH = 11;
      const rowH = hasMultiOptions ? 22 : 18;
      const bottomMargin = 15;

      const drawTableHeaderRow = (y: number) => {
        doc.setGState(getGState(1.0));
        // Header background
        doc.setFillColor(217, 119, 6);
        doc.rect(tableLeft, y, tableWidth, headerH, "F");

        doc.setFont("helvetica", "bold");
        doc.setTextColor(255, 255, 255);

        for (const col of colLayouts) {
          doc.setFontSize(col.key === "legend" ? 10.5 : 12);
          const textY = y + headerH / 2 + 1.4;
          if (col.align === "left") {
            doc.text(col.label, col.x + 5, textY);
          } else {
            doc.text(col.label, col.x + col.w / 2, textY, { align: "center" });
          }
        }
      };

      onProgress?.("Generating luminaire schedule...", 88);

      let cursorY = 28;
      drawTableHeaderRow(cursorY);
      cursorY += headerH;

      for (let idx = 0; idx < finalContent.entries.length; idx++) {
        const entry = finalContent.entries[idx];

        // Page break check if next row won't fit
        if (cursorY + rowH > pageHeight - bottomMargin) {
          doc.addPage(paperSize.toLowerCase(), orientation);
          drawScheduleHeader(true);
          cursorY = 28;
          drawTableHeaderRow(cursorY);
          cursorY += headerH;
        }

        // Resolve values for this row
        const title = safePdfText(entry.title || deriveEntryTitle(entry.options), "Fixture");
        let displayWattage =
          entry.customWattage && entry.wattage && String(entry.wattage).trim() !== ""
            ? String(entry.wattage).trim()
            : deriveEntryWattage(entry.options, entry.wattage);

        if (!displayWattage || displayWattage === "—" || displayWattage === "-") {
          for (const opt of entry.options || []) {
            if (
              opt.wattage &&
              String(opt.wattage).trim() &&
              String(opt.wattage).trim() !== "—" &&
              String(opt.wattage).trim() !== "-"
            ) {
              displayWattage = formatWattage(opt.wattage);
              break;
            }
          }
        }

        if (!displayWattage || displayWattage === "—" || displayWattage === "-") {
          const lib =
            (entry.options?.[0]?.libraryFixtureId && libraryMap?.get(entry.options[0].libraryFixtureId)) ||
            (entry.title && libraryMap?.get(entry.title)) ||
            (entry.title &&
              Array.from(libraryMap?.values() ?? []).find(
                (f) => f.model.toLowerCase() === entry.title.toLowerCase(),
              )) ||
            DEFAULT_LIBRARY_FIXTURES.find(
              (f) =>
                (entry.options?.[0]?.libraryFixtureId && f.id === entry.options[0].libraryFixtureId) ||
                f.model.toLowerCase() === (entry.title || "").toLowerCase(),
            );
          if (lib?.wattages?.[0]) {
            displayWattage = `${lib.wattages[0]}W`;
          }
        }

        if (!displayWattage || displayWattage === "—" || displayWattage === "-") {
          for (const fl of project.floors ?? []) {
            const match = fl.fixtures?.find(
              (f) =>
                f.model?.toLowerCase() === (entry.title || "").toLowerCase() ||
                (entry.options?.[0]?.libraryFixtureId && f.typeId === entry.options[0].libraryFixtureId),
            );
            if (match?.wattage && match.wattage > 0) {
              displayWattage = match.wattageLabel || `${match.wattage}W`;
              break;
            }
          }
        }

        const safeWattage = safePdfText(displayWattage, "—");

        const displayQuantity = (() => {
          if (
            entry.quantity != null &&
            String(entry.quantity).trim() !== "" &&
            String(entry.quantity).trim() !== "0" &&
            String(entry.quantity).trim() !== "—" &&
            String(entry.quantity).trim() !== "-"
          ) {
            return safePdfText(entry.quantity, "-");
          }
          if (
            entry.customQuantity &&
            entry.quantity != null &&
            String(entry.quantity).trim() !== ""
          ) {
            return safePdfText(entry.quantity, "-");
          }
          if (
            entry.options?.[0]?.quantity != null &&
            String(entry.options[0].quantity).trim() !== "" &&
            String(entry.options[0].quantity).trim() !== "0" &&
            String(entry.options[0].quantity).trim() !== "—" &&
            String(entry.options[0].quantity).trim() !== "-"
          ) {
            return safePdfText(entry.options[0].quantity, "-");
          }

          const normTitle = (entry.title || "").trim().toLowerCase();
          const optNames = (entry.options || []).map((o) => (o.name || "").trim().toLowerCase()).filter(Boolean);
          const libIds = (entry.options || []).map((o) => (o.libraryFixtureId || "").trim().toLowerCase()).filter(Boolean);
          let count = 0;
          for (const fl of floorsToExport) {
            for (const f of fl.fixtures ?? []) {
              const fModel = (f.model || "").trim().toLowerCase();
              const fTypeId = (f.typeId || "").trim().toLowerCase();
              const modelMatches =
                fModel === normTitle || optNames.includes(fModel) || (fTypeId && libIds.includes(fTypeId));
              if (modelMatches && matchesFixtureWattage(f, safeWattage)) {
                count++;
              }
            }
          }
          if (count > 0) {
            return String(count);
          }

          return "-";
        })();

        // 1. Row background & cell borders
        doc.setGState(getGState(1.0));
        if (idx % 2 === 1) {
          doc.setFillColor(249, 250, 251);
        } else {
          doc.setFillColor(255, 255, 255);
        }
        doc.setDrawColor(229, 231, 235);
        doc.setLineWidth(0.3);

        for (const col of colLayouts) {
          doc.rect(col.x, cursorY, col.w, rowH, "FD");
        }

        // 2. Render each cell content
        for (const col of colLayouts) {
          const midY = cursorY + rowH / 2 + 1.3;

          if (col.key === "sr") {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(11.5);
            doc.setTextColor(17, 24, 39);
            doc.text(String(entry.srNumber ?? idx + 1), col.x + col.w / 2, midY, { align: "center" });
          } else if (col.key === "legend") {
            let optColor = entry.options?.[0]?.color || entry.color;
            if (!optColor || optColor === "#F59E0B") {
              for (const fl of floorsToExport) {
                if (entry.title && fl.modelColors?.[entry.title]?.hex) {
                  optColor = fl.modelColors[entry.title].hex;
                  break;
                }
                const match = fl.fixtures?.find(
                  (f) =>
                    f.model?.toLowerCase() === (entry.title || "").toLowerCase() ||
                    (entry.options?.[0]?.name &&
                      f.model?.toLowerCase() === entry.options[0].name.toLowerCase()),
                );
                if (match?.color) {
                  optColor = match.color;
                  break;
                }
              }
            }
            optColor = optColor || "#F59E0B";
            const [r, g, b] = hexToRgb(optColor);

            const swatchW = 10.2;
            const swatchH = 5.0;
            const swatchX = col.x + (col.w - swatchW) / 2;
            const swatchY = cursorY + (rowH - swatchH) / 2;
            const centerX = swatchX + swatchW / 2;
            const centerY = swatchY + swatchH / 2;
            const circleR = 1.35;

            doc.saveGraphicsState();
            doc.setGState(getGState(0.20));
            doc.setFillColor(r, g, b);
            doc.rect(swatchX, swatchY, swatchW, swatchH, "F");
            doc.restoreGraphicsState();

            doc.saveGraphicsState();
            doc.setGState(getGState(1.0));
            doc.setFillColor(r, g, b);
            doc.circle(centerX, centerY, circleR, "F");
            doc.restoreGraphicsState();
            doc.setGState(getGState(1.0));
          } else if (col.key === "image") {
            const optionsList = entry.options ?? [];
            if (optionsList.length > 0) {
              const count = optionsList.length;
              const totalW = Math.max(6, col.w - 4);
              const slotW = totalW / count;
              const maxH = Math.max(8, rowH - 4);

              optionsList.forEach((opt, optIdx) => {
                const slotX = col.x + 2 + optIdx * slotW;

                const drawPlaceholder = () => {
                  const availW = Math.max(6, Math.min(16, slotW - 4));
                  const availH = Math.max(6, Math.min(13.5, maxH));
                  const placeX = slotX + (slotW - availW) / 2;
                  const placeY = cursorY + (rowH - availH) / 2;

                  doc.setFillColor(243, 244, 246);
                  doc.setDrawColor(229, 231, 235);
                  doc.setLineWidth(0.2);
                  doc.rect(placeX, placeY, availW, availH, "FD");

                  doc.setFont("helvetica", "normal");
                  doc.setFontSize(7.5);
                  doc.setTextColor(156, 163, 175);
                  const label = count > 1 ? (opt.name ? safePdfText(opt.name, "-").slice(0, 8) : "-") : "-";
                  doc.text(label, slotX + slotW / 2, cursorY + rowH / 2 + 1, { align: "center" });
                };

                if (opt.imageDataUrl && opt.imageDataUrl.startsWith("data:image/")) {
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
                    const imgY = cursorY + (rowH - imgH) / 2;
                    const imgFormat =
                      opt.imageDataUrl.startsWith("data:image/jpeg") ||
                        opt.imageDataUrl.startsWith("data:image/jpg")
                        ? "JPEG"
                        : "PNG";
                    const optImageAlias = `prod_img_${idx}_${optIdx}_${Date.now()}`;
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
                    drawPlaceholder();
                  }
                } else {
                  drawPlaceholder();
                }

                if (count > 1 && optIdx < count - 1) {
                  doc.setDrawColor(229, 231, 235);
                  doc.setLineWidth(0.2);
                  const divX = slotX + slotW;
                  doc.line(divX, cursorY + 2, divX, cursorY + rowH - 2);
                }
              });
            }
          } else if (col.key === "model") {
            doc.setFont("helvetica", "bold");
            doc.setFontSize(11.5);
            doc.setTextColor(17, 24, 39);
            const maxModelW = Math.max(20, col.w - 8);
            const modelLines: string[] = doc.splitTextToSize(title, maxModelW);
            if (modelLines.length <= 1) {
              doc.text(title, col.x + 5, midY);
            } else {
              const lineH = 4.2;
              const startTextY = cursorY + rowH / 2 - ((modelLines.length - 1) * lineH) / 2 + 1.2;
              modelLines.forEach((line, lIdx) => {
                doc.text(line, col.x + 5, startTextY + lIdx * lineH);
              });
            }
          } else if (col.key === "wattage") {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(11.5);
            doc.setTextColor(17, 24, 39);
            doc.text(safeWattage, col.x + col.w / 2, midY, { align: "center" });
          } else if (col.key === "finish") {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(11.5);
            doc.setTextColor(17, 24, 39);
            doc.text(safePdfText(entry.finish, "-"), col.x + col.w / 2, midY, { align: "center" });
          } else if (col.key === "cct") {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(11.5);
            doc.setTextColor(17, 24, 39);
            doc.text(safePdfText(entry.cct, "-"), col.x + col.w / 2, midY, { align: "center" });
          } else if (col.key === "quantity") {
            doc.setFont("helvetica", "bold");
            doc.setFontSize(11.5);
            doc.setTextColor(17, 24, 39);
            doc.text(safePdfText(displayQuantity, "-"), col.x + col.w / 2, midY, { align: "center" });
          }
        }

        cursorY += rowH;
      }

      // Custom Texts / Notes below table
      if (finalContent.notes || (finalContent.customTexts && finalContent.customTexts.length > 0)) {
        let textY = cursorY + 8;
        if (textY + 15 > pageHeight - 15) {
          doc.addPage(paperSize.toLowerCase(), orientation);
          textY = 20;
        }

        const notesWidth = tableWidth;

        if (finalContent.notes) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.setTextColor(107, 114, 128);
          const splitNotes = doc.splitTextToSize(safePdfText(finalContent.notes, ""), notesWidth);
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
          const split = doc.splitTextToSize(safePdfText(ct.text, ""), notesWidth);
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
    await renderContext.dispose();
  }
}
