import PptxGenJS from "pptxgenjs";
import type { Project } from "@/lib/projects";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import {
  loadFloorDrawingRaster,
  aspectFit,
  getLegendRectOpacity,
  createExportRenderContext,
} from "@/lib/export/drawing-render";
import { getRectangleRadii, getPolygonRadii, getPolygonSegments } from "@/lib/editor/corner-radius";
import {
  DEFAULT_PLAN_LAYOUT,
  MM_PER_PLAN_UNIT,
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
  type ExportResult,
  type Orientation,
} from "@/lib/export/types";
import {
  KRIPTON_LOGO_DATA_URL,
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
  deriveEntryWattage,
  matchesFixtureWattage,
  formatWattage,
  type FinalPageContent,
  buildLegendItemsFromFinalContent,
} from "./final-page-types";

/** A3 sheet size in inches (420 × 297 mm). */
export const A3_INCHES = { width: 420 / 25.4, height: 297 / 25.4 };

/** Legacy 16:9 design canvas that the established slide layouts were drawn on. */
export const PPTX_DESIGN = { width: 13.333, height: 7.5 };

export interface PptxLayout {
  width: number;
  height: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

export function getPptxLayout(orientation: Orientation): PptxLayout {
  const width = orientation === "portrait" ? A3_INCHES.height : A3_INCHES.width;
  const height = orientation === "portrait" ? A3_INCHES.width : A3_INCHES.height;
  const scale = Math.min(width / PPTX_DESIGN.width, height / PPTX_DESIGN.height);
  return {
    width,
    height,
    scale,
    offsetX: (width - PPTX_DESIGN.width * scale) / 2,
    offsetY: (height - PPTX_DESIGN.height * scale) / 2,
  };
}

const MM_TO_INCH = 1 / 25.4;
export const mmToIn = (mm: number) => mm * MM_TO_INCH;

function cleanHex(color?: string, fallback = "F59E0B"): string {
  if (!color) return fallback;
  const cleaned = color.replace(/^#/, "").trim();
  return /^[0-9A-Fa-f]{6}$/.test(cleaned) ? cleaned.toUpperCase() : fallback;
}

function safeText(val: unknown, fallback = "-"): string {
  if (val === undefined || val === null) return fallback;
  const cleaned = String(val).trim();
  return cleaned === "" ? fallback : cleaned;
}

// Applies opacity to a raster data URL using off-screen canvas if supported
async function applyOpacityToImage(dataUrl: string, opacity: number): Promise<string> {
  if (opacity >= 0.99 || typeof document === "undefined" || typeof Image === "undefined") {
    return dataUrl;
  }
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.naturalWidth || 100;
          canvas.height = img.naturalHeight || 100;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(dataUrl);
          ctx.globalAlpha = opacity;
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch {
      resolve(dataUrl);
    }
  });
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
    onProgress,
  } = options;
  const paperSize = (options.paperSize || "a4").toLowerCase();
  const orientation = options.orientation || "landscape";

  // Base dimensions in millimeters matching PDF export exactly
  const normPaperSize = (paperSize || "a3").toLowerCase();
  let pageWidth = normPaperSize === "a3" ? 420 : 297;
  let pageHeight = normPaperSize === "a3" ? 297 : 210;
  if (orientation === "portrait") {
    const tmp = pageWidth;
    pageWidth = pageHeight;
    pageHeight = tmp;
  }

  const slideW = mmToIn(pageWidth);
  const slideH = mmToIn(pageHeight);

  onProgress?.("Initializing PowerPoint presentation...", 10);

  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: "PDF_MATCH_LAYOUT", width: slideW, height: slideH });
  pptx.layout = "PDF_MATCH_LAYOUT";

  const floorsToExport = (project.floors ?? []).filter((f) =>
    selectedFloorIds.includes(f.id),
  );

  if (floorsToExport.length === 0 && !includeCover && !includeSchedules) {
    throw new Error("No floors selected for export.");
  }

  const renderContext = createExportRenderContext();

  try {
    // Reconcile final page content against actual project fixture instances (identical to PDF)
    const finalContent: FinalPageContent = await reconcileFinalPageContentWithProject(
      project,
      libraryMap,
      options.finalPageContent,
      {
        ...options,
        selectedFloorIds: floorsToExport.map((f) => f.id),
      },
    );

    // Pre-resolve all option images and wattages identically to PDF
    finalContent.entries.forEach((e, idx) => {
      e.srNumber = idx + 1;
    });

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

    // ── 1. COVER SLIDE (KRIPTON REFERENCE DESIGN) ──────────────────────────────
    if (includeCover) {
      onProgress?.("Generating project cover slide...", 20);
      const coverSlide = pptx.addSlide();
      coverSlide.background = { color: "FFFFFF" };

      // Logo
      const logoWidth = orientation === "portrait" ? pageWidth * 0.35 : pageWidth * 0.22;
      const logoHeight = logoWidth / KRIPTON_LOGO_ASPECT_RATIO;
      const logoX = (pageWidth - logoWidth) / 2;
      const logoY = pageHeight * 0.24;
      coverSlide.addImage({
        data: KRIPTON_LOGO_DATA_URL,
        x: mmToIn(logoX),
        y: mmToIn(logoY),
        w: mmToIn(logoWidth),
        h: mmToIn(logoHeight),
      });

      // Project Name
      const displayProjectName = safeText(project.name, "UNTITLED PROJECT").toUpperCase();
      const titleFontSize = normPaperSize === "a3" ? 20 : 15;
      const titleY = pageHeight * 0.58;
      coverSlide.addText(displayProjectName, {
        x: 0,
        y: mmToIn(titleY - 8),
        w: mmToIn(pageWidth),
        h: mmToIn(16),
        align: "center",
        valign: "middle",
        margin: 0,
        fontSize: titleFontSize,
        color: "000000",
        charSpacing: 4,
      });

      // Divider line
      const lineY = pageHeight * 0.63;
      const lineWidth = pageWidth * 0.5;
      const lineX = (pageWidth - lineWidth) / 2;
      coverSlide.addShape(pptx.ShapeType.line, {
        x: mmToIn(lineX),
        y: mmToIn(lineY),
        w: mmToIn(lineWidth),
        h: 0,
        line: { color: "A5A5A5", width: 1 },
      });

      // Subtitle
      const subY = pageHeight * 0.67;
      const subFontSize = normPaperSize === "a3" ? 11 : 8.5;
      coverSlide.addText("LIGHTING DETAIL", {
        x: 0,
        y: mmToIn(subY - 6),
        w: mmToIn(pageWidth),
        h: mmToIn(12),
        align: "center",
        valign: "middle",
        margin: 0,
        fontSize: subFontSize,
        color: "A6A6A6",
        charSpacing: 6,
      });
    }

    // ── 2. DRAWING SLIDES ───────────────────────────────────────────────────────
    const legendWidth = 55; // mm on right side
    const legendH = pageHeight - 38;
    const legendX = pageWidth - 15 - legendWidth;
    const legendY = 28;

    if (includeDrawings) {
      let floorIndex = 0;
      for (const floor of floorsToExport) {
        floorIndex += 1;
        const progressBase = 20 + Math.round((floorIndex / floorsToExport.length) * 55);
        onProgress?.(`Loading plan drawing for floor "${floor.name}"...`, progressBase);
        const drawingSlide = pptx.addSlide();
        drawingSlide.background = { color: "FFFFFF" };

        const planName = safeText(floor.name, "Floor Plan").toUpperCase();
        const drawingTitle = `LIGHTING LAYOUT PLAN – ${planName}`;

        drawingSlide.addText(drawingTitle, {
          x: mmToIn(15),
          y: mmToIn(10),
          w: mmToIn(pageWidth - 30),
          h: mmToIn(8),
          align: "left",
          fontSize: 11,
          bold: true,
          color: "111827",
          margin: 0,
        });

        drawingSlide.addShape(pptx.ShapeType.line, {
          x: mmToIn(15),
          y: mmToIn(20),
          w: mmToIn(pageWidth - 30),
          h: 0,
          line: { color: "E5E7EB", width: 1 },
        });

        const drawBox = {
          x: 15,
          y: 28,
          width: pageWidth - 30 - legendWidth - 5,
          height: pageHeight - 38,
        };

        const floorOrientation = normalizeSheetOrientation(floor.sheetOrientation);
        const floorRotation = normalizePlanRotation(floor.rotation ?? floor.background?.rotation);
        const raster = await loadFloorDrawingRaster(floor, renderContext);
        const geometry = resolveExportDrawing(
          raster ? { width: raster.width, height: raster.height } : null,
          floor.background?.plan ?? DEFAULT_PLAN_LAYOUT,
          floorOrientation,
        );
        const contentSize = geometry.worldSize;

        let fit: { x: number; y: number; width: number; height: number; scale: number };
        let sheetOriginX = 0;
        let sheetOriginY = 0;
        let overflowFitted = false;
        if (geometry.usesSheet) {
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
            fit = aspectFit(
              { width: completeBounds.width, height: completeBounds.height },
              { x: 0, y: 0, width: pageWidth, height: pageHeight },
            );
            sheetOriginX = completeBounds.x;
            sheetOriginY = completeBounds.y;
            overflowFitted = true;
          } else {
            const sheetScale = Math.min(
              pageWidth / geometry.worldSize.width,
              pageHeight / geometry.worldSize.height,
            );
            fit = {
              scale: sheetScale,
              x: (pageWidth - geometry.worldSize.width * sheetScale) / 2,
              y: (pageHeight - geometry.worldSize.height * sheetScale) / 2,
              width: geometry.worldSize.width * sheetScale,
              height: geometry.worldSize.height * sheetScale,
            };
          }
        } else {
          fit = aspectFit(contentSize, drawBox);
        }

        const planRect = geometry.imageRect;
        const crop = floor.background?.crop;
        const cropX = geometry.usesSheet ? sheetOriginX : crop ? crop.x : 0;
        const cropY = geometry.usesSheet ? sheetOriginY : crop ? crop.y : 0;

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

          let underlayDataUrl = raster.dataUrl;
          if (clampedOpacity < 0.99) {
            underlayDataUrl = await applyOpacityToImage(raster.dataUrl, clampedOpacity);
          }

          const imageX = fit.x + (planRect.x - cropX) * fit.scale;
          const imageY = fit.y + (planRect.y - cropY) * fit.scale;
          const imageW = planRect.width * fit.scale;
          const imageH = planRect.height * fit.scale;

          drawingSlide.addImage({
            data: underlayDataUrl,
            x: mmToIn(imageX),
            y: mmToIn(imageY),
            w: mmToIn(imageW),
            h: mmToIn(imageH),
          });
        } else {
          drawingSlide.addShape(pptx.ShapeType.rect, {
            x: mmToIn(geometry.usesSheet ? drawBox.x : fit.x),
            y: mmToIn(geometry.usesSheet ? drawBox.y : fit.y),
            w: mmToIn(geometry.usesSheet ? drawBox.width : fit.width),
            h: mmToIn(geometry.usesSheet ? drawBox.height : fit.height),
            fill: { color: "FAFAFA" },
            line: { color: "D1D5DB", width: 1, dashType: "dash" },
          });
        }

        // Overlay area markings
        const areas = floor.areas ?? [];
        areas.forEach((area) => {
          const hex = cleanHex(area.color, "2563EB");
          const fillOpacity =
            typeof area.opacity === "number" && !Number.isNaN(area.opacity)
              ? Math.max(0.01, Math.min(1.0, area.opacity))
              : 0.18;
          const transparency = Math.round((1 - fillOpacity) * 100);

          const isOutline = area.fillStyle === "outline";
          const isBoth = area.fillStyle === "both";
          const hasBorder = isOutline || isBoth;
          const hasFill = area.fillStyle !== "outline";

          const borderPt = Math.max(
            0.5,
            (area.strokeWidth && area.strokeWidth > 0 ? area.strokeWidth : hasBorder ? 2 : 0) *
              0.75,
          );
          const effectiveStrokeOpacity =
            area.strokeOpacity && area.strokeOpacity > 0 ? area.strokeOpacity : 1;
          const borderTrans = Math.round((1 - effectiveStrokeOpacity) * 100);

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
            const hasRadius = radii.tl > 0 || radii.tr > 0 || radii.br > 0 || radii.bl > 0;

            if (hasRadius && !isUniform) {
              const relPts = [
                { x: 0, y: 0 },
                { x: aw, y: 0 },
                { x: aw, y: ah },
                { x: 0, y: ah },
              ];
              const rList = [radii.tl * fit.scale, radii.tr * fit.scale, radii.br * fit.scale, radii.bl * fit.scale];
              const segments = getPolygonSegments(relPts, rList);
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              const points: any[] = [];
              for (const seg of segments) {
                if (seg.type === "move" || seg.type === "line") {
                  points.push({ x: mmToIn(seg.x), y: mmToIn(seg.y) });
                } else if (seg.type === "curve") {
                  points.push({
                    x: mmToIn(seg.endX),
                    y: mmToIn(seg.endY),
                    curve: {
                      type: "quadratic",
                      x1: mmToIn(seg.cpX),
                      y1: mmToIn(seg.cpY),
                    },
                  });
                } else if (seg.type === "close") {
                  points.push({ close: true });
                }
              }
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              drawingSlide.addShape((pptx.ShapeType as any).custGeom ?? "custGeom", {
                x: mmToIn(ax),
                y: mmToIn(ay),
                w: mmToIn(aw),
                h: mmToIn(ah),
                points,
                fill: hasFill ? { color: hex, transparency } : { type: "none" },
                line: hasBorder
                  ? { color: hex, width: borderPt, transparency: borderTrans }
                  : { type: "none" },
              });
            } else {
              const shapeType = hasRadius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect;
              drawingSlide.addShape(shapeType, {
                x: mmToIn(ax),
                y: mmToIn(ay),
                w: mmToIn(aw),
                h: mmToIn(ah),
                fill: hasFill ? { color: hex, transparency } : { type: "none" },
                line: hasBorder
                  ? { color: hex, width: borderPt, transparency: borderTrans }
                  : { type: "none" },
              });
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

            drawingSlide.addShape(pptx.ShapeType.ellipse, {
              x: mmToIn(ax),
              y: mmToIn(ay),
              w: mmToIn(aw),
              h: mmToIn(ah),
              fill: hasFill ? { color: hex, transparency } : { type: "none" },
              line: hasBorder
                ? { color: hex, width: borderPt, transparency: borderTrans }
                : { type: "none" },
            });
          } else if (area.type === "line") {
            const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
            const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
            const lx1 = fit.x + (p1.x - cropX) * fit.scale;
            const ly1 = fit.y + (p1.y - cropY) * fit.scale;
            const lx2 = fit.x + (p2.x - cropX) * fit.scale;
            const ly2 = fit.y + (p2.y - cropY) * fit.scale;
            const strokePt = Math.max(0.5, (area.strokeWidth || 3) * fit.scale * (72 / 25.4));

            drawingSlide.addShape(pptx.ShapeType.line, {
              x: mmToIn(Math.min(lx1, lx2)),
              y: mmToIn(Math.min(ly1, ly2)),
              w: mmToIn(Math.max(0.01, Math.abs(lx2 - lx1))),
              h: mmToIn(Math.max(0.01, Math.abs(ly2 - ly1))),
              line: { color: hex, width: strokePt, transparency },
              flipH: lx2 < lx1,
              flipV: ly2 < ly1,
            });
          } else if (area.type === "arrow") {
            const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
            const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
            const lx1 = fit.x + (p1.x - cropX) * fit.scale;
            const ly1 = fit.y + (p1.y - cropY) * fit.scale;
            const lx2 = fit.x + (p2.x - cropX) * fit.scale;
            const ly2 = fit.y + (p2.y - cropY) * fit.scale;
            const strokePt = Math.max(0.5, (area.strokeWidth || 3) * fit.scale * (72 / 25.4));

            const arrowOpacity = typeof area.opacity === "number" ? area.opacity : 0.6;
            const transparency = Math.max(0, Math.min(100, Math.round((1 - arrowOpacity) * 100)));

            drawingSlide.addShape(pptx.ShapeType.line, {
              x: mmToIn(Math.min(lx1, lx2)),
              y: mmToIn(Math.min(ly1, ly2)),
              w: mmToIn(Math.max(0.01, Math.abs(lx2 - lx1))),
              h: mmToIn(Math.max(0.01, Math.abs(ly2 - ly1))),
              line: { color: "000000", width: strokePt, transparency, endArrowType: "arrow" },
              flipH: lx2 < lx1,
              flipV: ly2 < ly1,
            });
          } else if (area.type === "text" && area.text) {
            const tx = fit.x + (area.x - cropX) * fit.scale;
            const ty = fit.y + (area.y - cropY) * fit.scale;
            const fontSizePt = Math.max(6, (area.fontSize || 16) * 0.75);
            const align = area.textAlign === "center" ? "center" : area.textAlign === "right" ? "right" : "left";

            drawingSlide.addText(area.text, {
              x: mmToIn(tx),
              y: mmToIn(ty),
              w: mmToIn(Math.max(20, (area.width || 80) * fit.scale)),
              h: mmToIn(Math.max(10, (area.height || 40) * fit.scale)),
              fontSize: fontSizePt,
              color: hex,
              align,
              valign: "top",
              margin: 0,
              ...(area.rotation
                ? { rotate: ((area.rotation % 360) + 360) % 360 }
                : {}),
            });
          } else if (area.type === "polygon" && area.points && area.points.length >= 3) {
            const areaPoints = area.points;
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            areaPoints.forEach((p) => {
              if (p.x < minX) minX = p.x;
              if (p.y < minY) minY = p.y;
              if (p.x > maxX) maxX = p.x;
              if (p.y > maxY) maxY = p.y;
            });
            const ax = fit.x + (minX - cropX) * fit.scale;
            const ay = fit.y + (minY - cropY) * fit.scale;
            const aw = Math.max(0.1, (maxX - minX) * fit.scale);
            const ah = Math.max(0.1, (maxY - minY) * fit.scale);

            const relPts = areaPoints.map((p) => ({
              x: (p.x - minX) * fit.scale,
              y: (p.y - minY) * fit.scale,
            }));
            const radii = getPolygonRadii(area).map((r) => r * fit.scale);
            const segments = getPolygonSegments(relPts, radii);

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const points: any[] = [];
            for (const seg of segments) {
              if (seg.type === "move" || seg.type === "line") {
                points.push({ x: mmToIn(seg.x), y: mmToIn(seg.y) });
              } else if (seg.type === "curve") {
                points.push({
                  x: mmToIn(seg.endX),
                  y: mmToIn(seg.endY),
                  curve: {
                    type: "quadratic",
                    x1: mmToIn(seg.cpX),
                    y1: mmToIn(seg.cpY),
                  },
                });
              } else if (seg.type === "close") {
                points.push({ close: true });
              }
            }

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            drawingSlide.addShape((pptx.ShapeType as any).custGeom ?? "custGeom", {
              x: mmToIn(ax),
              y: mmToIn(ay),
              w: mmToIn(aw),
              h: mmToIn(ah),
              points,
              fill: hasFill ? { color: hex, transparency } : { type: "none" },
              line: hasBorder
                ? { color: hex, width: borderPt, transparency: borderTrans }
                : { type: "none" },
            });
          }
        });

        // Fixture Dots (exact circle radius: 1.4 mm = 2.8 mm diameter, scaled by fixture scale)
        const fixtures = floor.fixtures ?? [];
        const baseDotRadius = 1.4; // mm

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
          const hex = cleanHex(f.color, "F59E0B");
          const pageScaleFactor = overflowFitted ? fit.scale / MM_PER_PLAN_UNIT : 1.0;
          const dotRadius = baseDotRadius * pageScaleFactor * (f.scale ?? 1.0);
          const dotDiameter = dotRadius * 2;

          drawingSlide.addShape(pptx.ShapeType.ellipse, {
            x: mmToIn(fx - dotRadius),
            y: mmToIn(fy - dotRadius),
            w: mmToIn(dotDiameter),
            h: mmToIn(dotDiameter),
            fill: { color: hex },
            line: { type: "none" },
          });
        });

        // Side Fixture Legend Card on Drawing Slide
        drawingSlide.addShape(pptx.ShapeType.rect, {
          x: mmToIn(legendX),
          y: mmToIn(legendY),
          w: mmToIn(legendWidth),
          h: mmToIn(legendH),
          fill: { color: "FFFFFF" },
          line: { color: "E5E7EB", width: 1 },
        });

        drawingSlide.addText("FIXTURE LEGEND", {
          x: mmToIn(legendX + 4),
          y: mmToIn(legendY + 4),
          w: mmToIn(legendWidth - 8),
          h: mmToIn(6),
          fontSize: 8.5,
          bold: true,
          color: "D97706",
          margin: 0,
        });

        const legendItems = buildLegendItemsFromFinalContent(finalContent, project, floor, libraryMap);

        const rectW = 10.2; // mm
        const startLegY = legendY + 14;
        const maxLegBottom = legendY + legendH - 4;
        const availH = maxLegBottom - startLegY;
        const itemCount = legendItems.length;

        const baseRowH = itemCount > 25 ? Math.max(5.2, availH / Math.max(1, itemCount)) : 7.8;
        const rectH = baseRowH < 6.4 ? 4.2 : 4.8;
        const fontSize = itemCount > 28 ? 7.0 : (itemCount > 20 ? 7.5 : 8.0);
        const maxTextW = legendWidth - (4 + rectW + 2.5 + 2.5);
        const circleR = 1.35; // mm (2.7 mm diameter)

        let legY = startLegY;
        for (const item of legendItems) {
          if (legY + rectH > maxLegBottom) break;

          const hex = cleanHex(item.color, "F59E0B");
          const rectOpacity = floor ? getLegendRectOpacity(floor, item.color, item.model) : 0.20;
          const rectTransparency = Math.round((1 - rectOpacity) * 100);
          const rectX = legendX + 4;
          const rectY = legY;
          const centerX = rectX + rectW / 2;
          const centerY = rectY + rectH / 2;

          if (item.isLineOnly) {
            // Show ONLY a short horizontal line using exact specified color (no background, no icons/symbols)
            const lineW = 7.5; // mm
            const lineX = rectX + (rectW - lineW) / 2;
            const lineThickness = 0.75; // mm
            drawingSlide.addShape(pptx.ShapeType.rect, {
              x: mmToIn(lineX),
              y: mmToIn(centerY - lineThickness / 2),
              w: mmToIn(lineW),
              h: mmToIn(lineThickness),
              fill: { color: hex },
              line: { type: "none" },
            });
          } else {
            // 1. Translucent rectangle swatch
            drawingSlide.addShape(pptx.ShapeType.rect, {
              x: mmToIn(rectX),
              y: mmToIn(rectY),
              w: mmToIn(rectW),
              h: mmToIn(rectH),
              fill: { color: hex, transparency: rectTransparency },
              line: { type: "none" },
            });

            // 2. Exactly one solid circle centered inside
            drawingSlide.addShape(pptx.ShapeType.ellipse, {
              x: mmToIn(centerX - circleR),
              y: mmToIn(centerY - circleR),
              w: mmToIn(circleR * 2),
              h: mmToIn(circleR * 2),
              fill: { color: hex },
              line: { type: "none" },
            });
          }

          // 3. Fixture model name to the right
          const safeLabel = safeText(item.label, "Fixture");
          drawingSlide.addText(safeLabel, {
            x: mmToIn(rectX + rectW + 2.5),
            y: mmToIn(rectY - 0.5),
            w: mmToIn(maxTextW),
            h: mmToIn(rectH + 1),
            fontSize,
            bold: true,
            color: "111827",
            valign: "middle",
            margin: 0,
          });

          legY += baseRowH;
        }
      }
    }

    // ── 3. COMBINED LUMINAIRE SCHEDULE SLIDES ───────────────────────────────────
    if (includeSchedules) {
      onProgress?.("Generating luminaire schedule...", 85);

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

      const colWInches = colLayouts.map((col) => mmToIn(col.w));

      const fontScale = paperSize === "a3" ? getPptxLayout(orientation).scale : 1;

      type PptTableCell = PptxGenJS.TableCell;
      const headerRow: PptTableCell[] = colLayouts.map((col) => ({
        text: col.label,
        options: {
          bold: true,
          fontSize: (col.key === "legend" ? 10.5 : 12.5) * fontScale,
          color: "FFFFFF",
          fill: { color: "D97706" },
          align: col.align,
          valign: "middle",
          margin: col.align === "left" ? [0.04, 0.08, 0.04, 0.18] : [0.04, 0.08, 0.04, 0.08],
        },
      }));

      // Calculate how many rows fit per slide
      const availTableH = pageHeight - 28 - headerH - bottomMargin;
      const ROWS_PER_SLIDE = Math.max(1, Math.floor(availTableH / rowH));
      const totalEntries = finalContent.entries.length;
      const totalChunks = Math.max(1, Math.ceil(totalEntries / ROWS_PER_SLIDE));

      for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
        const scheduleSlide = pptx.addSlide();
        scheduleSlide.background = { color: "FFFFFF" };

        const isContinuation = chunkIdx > 0;
        const baseTitle = safeText(finalContent.title, "LIGHTING FIXTURE DETAIL");
        const scheduleTitle = isContinuation ? `${baseTitle} (Cont.)` : baseTitle;

        scheduleSlide.addText(scheduleTitle, {
          x: mmToIn(15),
          y: mmToIn(10),
          w: mmToIn(pageWidth - 30),
          h: mmToIn(8),
          align: "left",
          fontSize: 11,
          bold: true,
          color: "111827",
          margin: 0,
        });

        if (!isContinuation && finalContent.subtitle) {
          scheduleSlide.addText(`- ${safeText(finalContent.subtitle, "")}`, {
            x: mmToIn(15 + 75),
            y: mmToIn(10),
            w: mmToIn(pageWidth - 30 - 75),
            h: mmToIn(8),
            align: "left",
            fontSize: 8.5,
            color: "6B7280",
            margin: 0,
          });
        }

        scheduleSlide.addShape(pptx.ShapeType.line, {
          x: mmToIn(15),
          y: mmToIn(20),
          w: mmToIn(pageWidth - 30),
          h: 0,
          line: { color: "E5E7EB", width: 1 },
        });

        const startIdx = chunkIdx * ROWS_PER_SLIDE;
        const endIdx = Math.min(startIdx + ROWS_PER_SLIDE, totalEntries);
        const chunkEntries = finalContent.entries.slice(startIdx, endIdx);

        const tableRows: PptTableCell[][] = [headerRow];
        const rowHeights: number[] = [mmToIn(headerH)];

        chunkEntries.forEach((entry, localIdx) => {
          rowHeights.push(mmToIn(rowH));
          const rowBg = localIdx % 2 === 1 ? "F9FAFB" : "FFFFFF";

          // Calculate wattage & quantity identically to PDF
          let displayWattage = entry.wattage ? formatWattage(entry.wattage) : "";
          if (!displayWattage || displayWattage === "—" || displayWattage === "-") {
            displayWattage = deriveEntryWattage(entry.options, entry.wattage);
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
          const safeWattage = safeText(displayWattage, "—");

          const displayQuantity = (() => {
            if (
              entry.quantity != null &&
              String(entry.quantity).trim() !== "" &&
              String(entry.quantity).trim() !== "0" &&
              String(entry.quantity).trim() !== "—" &&
              String(entry.quantity).trim() !== "-"
            ) {
              return safeText(entry.quantity, "-");
            }
            if (
              entry.customQuantity &&
              entry.quantity != null &&
              String(entry.quantity).trim() !== ""
            ) {
              return safeText(entry.quantity, "-");
            }
            if (
              entry.options?.[0]?.quantity != null &&
              String(entry.options[0].quantity).trim() !== "" &&
              String(entry.options[0].quantity).trim() !== "0" &&
              String(entry.options[0].quantity).trim() !== "—" &&
              String(entry.options[0].quantity).trim() !== "-"
            ) {
              return safeText(entry.options[0].quantity, "-");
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
            if (count > 0) return String(count);
            return "-";
          })();

          const title =
            entry.title ||
            ((entry.options && entry.options.length > 0)
              ? entry.options.map((o) => o.name).filter(Boolean).join(" / ")
              : "Fixture");

          const hasImages = (entry.options || []).some((o) => Boolean(o.imageDataUrl));

          const rowCells: PptTableCell[] = [];
          for (const col of colLayouts) {
            if (col.key === "sr") {
              rowCells.push({
                text: String(entry.srNumber ?? startIdx + localIdx + 1),
                options: { align: "center", fontSize: 12 * fontScale, color: "111827", valign: "middle", fill: { color: rowBg } },
              });
            } else if (col.key === "legend") {
              rowCells.push({
                text: "",
                options: { align: "center", valign: "middle", fill: { color: rowBg } },
              });
            } else if (col.key === "image") {
              rowCells.push({
                text: hasImages ? "" : "—",
                options: { align: "center", fontSize: 12 * fontScale, color: "9CA3AF", valign: "middle", fill: { color: rowBg } },
              });
            } else if (col.key === "model") {
              rowCells.push({
                text: title,
                options: {
                  align: "left",
                  bold: true,
                  fontSize: 12 * fontScale,
                  color: "111827",
                  valign: "middle",
                  fill: { color: rowBg },
                  margin: [0.04, 0.08, 0.04, 0.18],
                },
              });
            } else if (col.key === "wattage") {
              rowCells.push({
                text: safeWattage,
                options: { align: "center", fontSize: 12 * fontScale, color: "111827", valign: "middle", fill: { color: rowBg } },
              });
            } else if (col.key === "finish") {
              rowCells.push({
                text: safeText(entry.finish, "-"),
                options: { align: "center", fontSize: 12 * fontScale, color: "111827", valign: "middle", fill: { color: rowBg } },
              });
            } else if (col.key === "cct") {
              rowCells.push({
                text: safeText(entry.cct, "-"),
                options: { align: "center", fontSize: 12 * fontScale, color: "111827", valign: "middle", fill: { color: rowBg } },
              });
            } else if (col.key === "quantity") {
              rowCells.push({
                text: displayQuantity,
                options: { align: "center", bold: true, fontSize: 12.5 * fontScale, color: "111827", valign: "middle", fill: { color: rowBg } },
              });
            }
          }
          tableRows.push(rowCells);
        });

        const tableY = 28;
        scheduleSlide.addTable(tableRows, {
          x: mmToIn(tableLeft),
          y: mmToIn(tableY),
          w: mmToIn(tableWidth),
          colW: colWInches,
          rowH: rowHeights,
          border: { pt: 0.5, color: "E5E7EB" },
        });

        // Overlay Fixture Legend swatches and Images in table cells
        const legendColIdx = colLayouts.findIndex((c) => c.key === "legend");
        const imageColIdx = colLayouts.findIndex((c) => c.key === "image");

        chunkEntries.forEach((entry, localIdx) => {
          const cellY = tableY + headerH + localIdx * rowH;

          // 1. Fixture Legend Swatch
          if (legendColIdx >= 0) {
            const legCol = colLayouts[legendColIdx];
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
            const hex = cleanHex(optColor, "F59E0B");

            const swatchW = 0.40 * fontScale;
            const swatchH = 0.20 * fontScale;
            const circleD = 0.11 * fontScale;
            const cellWIn = mmToIn(legCol.w);
            const cellHIn = mmToIn(rowH);
            const cellXIn = mmToIn(legCol.x);
            const cellYIn = mmToIn(cellY);
            const swatchXIn = cellXIn + (cellWIn - swatchW) / 2;
            const swatchYIn = cellYIn + (cellHIn - swatchH) / 2;
            const centerXIn = swatchXIn + swatchW / 2;
            const centerYIn = swatchYIn + swatchH / 2;

            // Translucent rectangle
            scheduleSlide.addShape(pptx.ShapeType.rect, {
              x: swatchXIn,
              y: swatchYIn,
              w: swatchW,
              h: swatchH,
              fill: { color: hex, transparency: 80 },
              line: { type: "none" },
            });

            // Solid circle inside
            scheduleSlide.addShape(pptx.ShapeType.ellipse, {
              x: centerXIn - circleD / 2,
              y: centerYIn - circleD / 2,
              w: circleD,
              h: circleD,
              fill: { color: hex },
              line: { type: "none" },
            });
          }

          // 2. Fixture Image(s)
          if (imageColIdx >= 0) {
            const imgCol = colLayouts[imageColIdx];
            const optionsList = entry.options ?? [];
            if (optionsList.length > 0) {
              const count = optionsList.length;
              const totalW = Math.max(6, imgCol.w - 4);
              const slotW = totalW / count;
              const maxH = Math.max(8, rowH - 4);

              optionsList.forEach((opt, optIdx) => {
                const slotX = imgCol.x + 2 + optIdx * slotW;
                if (opt.imageDataUrl && opt.imageDataUrl.startsWith("data:image/")) {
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
                  const imgY = cellY + (rowH - imgH) / 2;

                  scheduleSlide.addImage({
                    data: opt.imageDataUrl,
                    x: mmToIn(imgX),
                    y: mmToIn(imgY),
                    w: mmToIn(imgW),
                    h: mmToIn(imgH),
                    sizing: {
                      type: "contain",
                      w: mmToIn(imgW),
                      h: mmToIn(imgH),
                    },
                  });
                }

                if (count > 1 && optIdx < count - 1) {
                  const divX = slotX + slotW;
                  scheduleSlide.addShape(pptx.ShapeType.line, {
                    x: mmToIn(divX),
                    y: mmToIn(cellY + 2),
                    w: 0,
                    h: mmToIn(rowH - 4),
                    line: { color: "E5E7EB", width: 0.5 },
                  });
                }
              });
            }
          }
        });

        // 3. Notes & Custom Texts below table on final slide
        if (chunkIdx === totalChunks - 1) {
          let textY = tableY + headerH + chunkEntries.length * rowH + 8;
          if (finalContent.notes) {
            scheduleSlide.addText(safeText(finalContent.notes, ""), {
              x: mmToIn(15),
              y: mmToIn(textY),
              w: mmToIn(tableWidth),
              h: mmToIn(10),
              fontSize: 9,
              color: "6B7280",
              align: "left",
              margin: 0,
            });
            textY += 12;
          }

          if (finalContent.customTexts && finalContent.customTexts.length > 0) {
            for (const ct of finalContent.customTexts) {
              if (!ct.text || !ct.text.trim()) continue;
              scheduleSlide.addText(safeText(ct.text, ""), {
                x: mmToIn(15),
                y: mmToIn(textY),
                w: mmToIn(tableWidth),
                h: mmToIn(10),
                fontSize: ct.fontSize || 9.5,
                bold: ct.fontWeight === "bold" || Boolean((ct as { bold?: boolean }).bold),
                color: cleanHex(ct.color, "374151"),
                align: ct.align ?? "left",
                margin: 0,
              });
              textY += 10;
            }
          }
        }
      }
    }

    onProgress?.("Generating presentation file...", 95);
    const cleanFilename = buildExportFilename(project, options, "pptx");

    const blob = (await pptx.write({ outputType: "blob" })) as Blob;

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
