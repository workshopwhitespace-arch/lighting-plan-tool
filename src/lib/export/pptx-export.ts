import PptxGenJS from "pptxgenjs";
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
  buildExportFilename,
  getProjectExportSettings,
  type ExportOptions,
  type ExportResult,
} from "@/lib/export/types";
import {
  KRIPTON_LOGO_DATA_URL,
  KRIPTON_LOGO_ASPECT_RATIO,
} from "./kripton-logo";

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
    onProgress,
  } = options;

  const renderContext = createExportRenderContext();

  try {
    onProgress?.("Initializing PowerPoint presentation...", 10);

    const pptx = new PptxGenJS();
    pptx.defineLayout({ name: "WIDESCREEN_16_9", width: 13.333, height: 7.5 });
    pptx.layout = "WIDESCREEN_16_9";

    const floorsToExport = (project.floors ?? []).filter((f) =>
      selectedFloorIds.includes(f.id),
    );

    if (floorsToExport.length === 0 && !includeCover && !includeSchedules) {
      throw new Error("No floors selected for export.");
    }

    // ── 1. COVER SLIDE (KRIPTON REFERENCE DESIGN) ──────────────────────────────
    if (includeCover) {
      onProgress?.("Generating project cover slide...", 20);
      const coverSlide = pptx.addSlide();
      coverSlide.background = { color: "FFFFFF" };

      const slideWidth = 13.333;

      // Centered KRIPTON logo in upper-middle area
      const logoWidth = 3.0;
      const logoHeight = logoWidth / KRIPTON_LOGO_ASPECT_RATIO;
      const logoX = (slideWidth - logoWidth) / 2;
      const logoY = 1.77;
      coverSlide.addImage({
        data: KRIPTON_LOGO_DATA_URL,
        x: logoX,
        y: logoY,
        w: logoWidth,
        h: logoHeight,
      });

      // Project Name automatically from current project saved data
      const displayProjectName = (project.name || "UNTITLED PROJECT").toUpperCase();
      coverSlide.addText(displayProjectName, {
        x: 0,
        y: 4.35,
        w: slideWidth,
        h: 0.5,
        align: "center",
        margin: 0,
        fontSize: 18,
        color: "000000",
        charSpacing: 4,
      });

      // Thin horizontal divider line
      const lineWidth = 6.666;
      const lineX = (slideWidth - lineWidth) / 2;
      coverSlide.addShape(pptx.ShapeType.line, {
        x: lineX,
        y: 4.9,
        w: lineWidth,
        h: 0,
        line: { color: "A5A5A5", width: 1 },
      });

      // LIGHTING DETAIL subtitle
      coverSlide.addText("LIGHTING DETAIL", {
        x: 0,
        y: 5.12,
        w: slideWidth,
        h: 0.35,
        align: "center",
        margin: 0,
        fontSize: 11,
        color: "A6A6A6",
        charSpacing: 6,
      });
    }

    // ── 2. FOR EACH FLOOR: LIGHTING LAYOUT DRAWING SLIDES ───────────────────────
    if (includeDrawings) {
      let floorIndex = 0;
      for (const floor of floorsToExport) {
        floorIndex += 1;
        const progressBase = 30 + (floorIndex / floorsToExport.length) * 45;
        onProgress?.(`Loading plan drawing for floor "${floor.name}"...`, progressBase);
        const drawingSlide = pptx.addSlide();

        // Page Heading (White background, left-aligned title, thin divider line across content width)
        const planName = (floor.name || "Floor Plan").trim().toUpperCase();
        const drawingTitle = `LIGHTING LAYOUT PLAN – ${planName}`;

        drawingSlide.addText(drawingTitle, {
          x: 0.5,
          y: 0.35,
          w: 12.333,
          h: 0.4,
          align: "left",
          fontSize: 13,
          bold: true,
          color: "111827",
        });

        // Thin horizontal divider line directly below the title extending across available content width
        drawingSlide.addShape(pptx.ShapeType.line, {
          x: 0.5,
          y: 0.85,
          w: 12.333,
          h: 0,
          line: { color: "E5E7EB", width: 1 },
        });

        // Drawing Bounding Box (Left side of slide, w = 9.8 inches, h = 5.8 inches)
        const drawBox = { x: 0.5, y: 1.2, width: 9.8, height: 5.8 };

        // Load architectural floor plan raster from IndexedDB
        const raster = await loadFloorDrawingRaster(floor, renderContext);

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

        // ── OVERLAY AREA MARKINGS (Under fixtures, above underlay) ────────
        const crop = floor.background?.crop;
        const cropX = crop ? crop.x : 0;
        const cropY = crop ? crop.y : 0;

        const areas = floor.areas ?? [];
        areas.forEach((area) => {
          const hex = cleanHex(area.color, "2563EB");
          // Use exact user-configured opacity from editor (e.g. 20% -> 0.20, 40% -> 0.40, 70% -> 0.70)
          const fillOpacity =
            typeof area.opacity === "number" && !Number.isNaN(area.opacity)
              ? Math.max(0.01, Math.min(1.0, area.opacity))
              : 0.18;
          const transparency = Math.round((1 - fillOpacity) * 100);

          if (area.type === "rectangle") {
            if (crop) {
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
            const hasRadius = radii.tl > 0 || radii.tr > 0 || radii.br > 0 || radii.bl > 0;
            const shapeType = hasRadius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect;

            drawingSlide.addShape(shapeType, {
              x: ax,
              y: ay,
              w: aw,
              h: ah,
              fill: { color: hex, transparency },
              line: { color: hex, width: 0 },
            });
          } else if (area.type === "line") {
            const p1 = area.points?.[0] ?? { x: area.x, y: area.y };
            const p2 = area.points?.[1] ?? { x: area.x + area.width, y: area.y + area.height };
            const lx1 = fit.x + (p1.x - cropX) * fit.scale;
            const ly1 = fit.y + (p1.y - cropY) * fit.scale;
            const lx2 = fit.x + (p2.x - cropX) * fit.scale;
            const ly2 = fit.y + (p2.y - cropY) * fit.scale;
            const strokePt = Math.max(1, (area.strokeWidth || 3) * 0.75);

            drawingSlide.addShape(pptx.ShapeType.line, {
              x: Math.min(lx1, lx2),
              y: Math.min(ly1, ly2),
              w: Math.max(0.01, Math.abs(lx2 - lx1)),
              h: Math.max(0.01, Math.abs(ly2 - ly1)),
              line: { color: hex, width: strokePt, transparency },
              flipH: lx2 < lx1,
              flipV: ly2 < ly1,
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

            const points = areaPoints.map((p) => ({
              x: (p.x - minX) * fit.scale,
              y: (p.y - minY) * fit.scale,
            }));

            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            drawingSlide.addShape((pptx.ShapeType as any).custGeom ?? "custGeom", {
              x: ax,
              y: ay,
              w: aw,
              h: ah,
              points,
              fill: { color: hex, transparency },
              line: { color: hex, width: 0 },
            });
          }
        });

        // OVERLAY EDITABLE VECTOR FIXTURE SHAPES (Circles only — no internal graphics or text beside circles)
        const fixtures = floor.fixtures ?? [];
        const symbolSize = 0.22; // inches in PowerPoint

        fixtures.forEach((f) => {
          // If crop is present, filter fixtures outside cropped region
          if (crop) {
            if (
              f.x < crop.x ||
              f.x > crop.x + crop.width ||
              f.y < crop.y ||
              f.y > crop.y + crop.height
            ) {
              return;
            }
          }

          const shapeX = fit.x + (f.x - cropX) * fit.scale - symbolSize / 2;
          const shapeY = fit.y + (f.y - cropY) * fit.scale - symbolSize / 2;
          const hex = cleanHex(f.color, "F59E0B");

          // Simple colored circle only with consistent crisp outline
          drawingSlide.addShape(pptx.ShapeType.ellipse, {
            x: shapeX,
            y: shapeY,
            w: symbolSize,
            h: symbolSize,
            fill: { color: hex },
            line: { color: "FFFFFF", width: 1.5 },
          });
        });

        // Side Fixture Legend Card on Drawing Slide (Model Name Only — no wattage, finish or qty)
        drawingSlide.addShape(pptx.ShapeType.rect, {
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

        // Distinct models on this floor: one entry per model with assigned model color
        const legendModels: { model: string; color: string }[] = [];
        const seenModels = new Set<string>();
        for (const f of floor.fixtures ?? []) {
          const modelName = f.model || "Unknown Fixture";
          if (!seenModels.has(modelName)) {
            seenModels.add(modelName);
            legendModels.push({ model: modelName, color: f.color });
          }
        }

        const rectW = 0.40; // inches (~29px, increased from 0.36 to approx 28–30px)
        const rectH = 0.20; // inches
        const circleD = 0.11; // inches: centered solid circle
        const rectX = 10.65;

        legendModels.slice(0, 12).forEach((item, idx) => {
          const itemY = 1.75 + idx * 0.36;
          const hex = cleanHex(item.color, "F59E0B");
          const rectOpacity = getLegendRectOpacity(floor, item.color, item.model);
          const rectTransparency = Math.round((1 - rectOpacity) * 100);
          const rectY = itemY + 0.03;
          const centerX = rectX + rectW / 2;
          const centerY = rectY + rectH / 2;
          const circleX = centerX - circleD / 2;
          const circleY = centerY - circleD / 2;

          // 1. Translucent rectangle with sharp 90-degree corners and no border/outline
          drawingSlide.addShape(pptx.ShapeType.rect, {
            x: rectX,
            y: rectY,
            w: rectW,
            h: rectH,
            fill: { color: hex, transparency: rectTransparency },
          });

          // 2. Exactly ONE solid circle centered in the rectangle (100% opacity, same color)
          drawingSlide.addShape(pptx.ShapeType.ellipse, {
            x: circleX,
            y: circleY,
            w: circleD,
            h: circleD,
            fill: { color: hex },
            line: { color: "FFFFFF", width: 0.8 },
          });

          // 3. Fixture model name immediately to the right of its rectangle
          drawingSlide.addText(item.model, {
            x: rectX + rectW + 0.10,
            y: itemY,
            w: 1.65,
            h: 0.26,
            fontSize: 9,
            bold: true,
            color: "111827",
            valign: "middle",
          });
        });


        // Note: All footer text and page numbers are completely omitted on drawing slides
      }
    }

    // ── 3. COMBINED PROJECT LUMINAIRE SCHEDULE SLIDE ────────────────────────────
    if (includeSchedules) {
      onProgress?.("Generating project luminaire schedule...", 85);

      const projectMetrics = calculateProjectMetrics(project, libraryMap);

      // Dynamic columns based on export visibility settings
      const { includeFinish, includeCct } = getProjectExportSettings(project, options);

      const thumbnailCache = new Map<string, Promise<ResolvedFixtureThumbnail | null>>();
      const resolvedThumbnails = await Promise.all(
        projectMetrics.combinedByVariant.map((v) =>
          resolveVariantThumbnail(v, libraryMap, thumbnailCache),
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

      const baseColWidths: Record<string, number> = {
        "Sr.": 0.6,
        "Fixture Legend": 1.2,
        "Image": 1.5,
        "Model": 4.8,
        "Wattage": 1.2,
        "Body Finish": 1.7,
        "CCT": 1.3,
        "Quantity": 1.1,
      };
      const totalBaseW = headers.reduce((acc, h) => acc + (baseColWidths[h] || 1.0), 0);
      const scaleFactor = 12.333 / totalBaseW;
      const colW = headers.map((h) => Math.round((baseColWidths[h] || 1.0) * scaleFactor * 100) / 100);

      type PptTableCell = PptxGenJS.TableCell;
      const headerRow: PptTableCell[] = headers.map((h) => ({
        text: h,
        options: {
          bold: true,
          fontSize: 12.5,
          color: "FFFFFF",
          fill: { color: "D97706" },
          align: h === "Model" ? ("left" as const) : ("center" as const),
          valign: "middle" as const,
          margin:
            h === "Model"
              ? [0.04, 0.08, 0.04, 0.18]
              : [0.04, 0.08, 0.04, 0.08],
        },
      }));

      const ROWS_PER_SLIDE = 8;
      const totalVariants = projectMetrics.combinedByVariant.length;
      const totalChunks = Math.max(1, Math.ceil(totalVariants / ROWS_PER_SLIDE));

      for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
        const scheduleSlide = pptx.addSlide();

        // Page Heading (White background, left-aligned title, thin divider line across content width)
        const scheduleTitle = "LIGHTING FIXTURE DETAIL";
        scheduleSlide.addText(scheduleTitle, {
          x: 0.5,
          y: 0.35,
          w: 12.333,
          h: 0.4,
          align: "left",
          fontSize: 13,
          bold: true,
          color: "111827",
        });

        // Thin horizontal divider line directly below the title extending across available content width
        scheduleSlide.addShape(pptx.ShapeType.line, {
          x: 0.5,
          y: 0.85,
          w: 12.333,
          h: 0,
          line: { color: "E5E7EB", width: 1 },
        });

        const startIdx = chunkIdx * ROWS_PER_SLIDE;
        const endIdx = Math.min(startIdx + ROWS_PER_SLIDE, totalVariants);
        const chunkVariants = projectMetrics.combinedByVariant.slice(startIdx, endIdx);

        const tableRows: PptTableCell[][] = [headerRow];
        const headerRowH = 0.42;
        const rowHeight = 0.58;
        const rowHeights: number[] = [headerRowH];

        chunkVariants.forEach((v, localIdx) => {
          const globalIdx = startIdx + localIdx;
          const hasImg = Boolean(resolvedThumbnails[globalIdx]);
          rowHeights.push(rowHeight);
          const rowBg = localIdx % 2 === 1 ? "F9FAFB" : "FFFFFF";

          tableRows.push([
            { text: String(globalIdx + 1), options: { align: "center" as const, fontSize: 12, color: "6B7280", valign: "middle" as const, fill: { color: rowBg } } },
            { text: "", options: { align: "center" as const, valign: "middle" as const, fill: { color: rowBg } } },
            { text: hasImg ? "" : "—", options: { align: "center" as const, fontSize: 12, color: "9CA3AF", valign: "middle" as const, fill: { color: rowBg } } },
            { text: v.model, options: { align: "left" as const, bold: true, fontSize: 12, color: "111827", valign: "middle" as const, fill: { color: rowBg }, margin: [0.04, 0.08, 0.04, 0.18] } },
            { text: `${v.wattage} W`, options: { align: "center" as const, fontSize: 12, valign: "middle" as const, fill: { color: rowBg } } },
            ...(includeFinish ? [{ text: v.finish, options: { align: "center" as const, fontSize: 12, valign: "middle" as const, fill: { color: rowBg } } }] : []),
            ...(includeCct ? [{ text: v.cct, options: { align: "center" as const, fontSize: 12, valign: "middle" as const, fill: { color: rowBg } } }] : []),
            { text: String(v.quantity), options: { align: "center" as const, bold: true, fontSize: 12.5, valign: "middle" as const, fill: { color: rowBg } } },
          ]);
        });

        scheduleSlide.addTable(tableRows, {
          x: 0.5,
          y: 1.25,
          w: 12.333,
          colW,
          rowH: rowHeights,
          border: { pt: 0.5, color: "E5E7EB" },
        });

        // Overlay Fixture Legend swatch in Col index 1: light-tinted rectangle with one solid colored circle centered inside
        chunkVariants.forEach((v, localIdx) => {
          const hex = cleanHex(v.color);
          const swatchW = 0.40; // inches (~28-30px)
          const swatchH = 0.20; // inches
          const cellX = 0.5 + colW[0];
          const cellY = 1.25 + headerRowH + localIdx * rowHeight;
          const cellW = colW[1];
          const cellH = rowHeight;
          const swatchX = cellX + (cellW - swatchW) / 2;
          const swatchY = cellY + (cellH - swatchH) / 2;
          const centerX = swatchX + swatchW / 2;
          const centerY = swatchY + swatchH / 2;
          const circleD = 0.11; // inches

          // 1. Light-tinted rectangle with sharp 90-degree corners (0px radius)
          scheduleSlide.addShape(pptx.ShapeType.rect, {
            x: swatchX,
            y: swatchY,
            w: swatchW,
            h: swatchH,
            fill: { color: hex, transparency: 80 },
            line: { type: "none" },
          });

          // 2. Exactly one solid colored circle centered inside (NO border or outline)
          scheduleSlide.addShape(pptx.ShapeType.ellipse, {
            x: centerX - circleD / 2,
            y: centerY - circleD / 2,
            w: circleD,
            h: circleD,
            fill: { color: hex },
            line: { type: "none" },
          });
        });

        // Overlay fixture images in Image column (Col index 2)
        chunkVariants.forEach((_, localIdx) => {
          const globalIdx = startIdx + localIdx;
          const thumb = resolvedThumbnails[globalIdx];
          if (thumb) {
            const cellX = 0.5 + colW[0] + colW[1];
            const cellY = 1.25 + headerRowH + localIdx * rowHeight;
            const cellW = colW[2];
            const cellH = rowHeight;
            const maxW = Math.max(0.1, cellW - 0.10);
            const maxH = Math.max(0.1, cellH - 0.14);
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
            const imgX = cellX + (cellW - imgW) / 2;
            const imgY = cellY + (cellH - imgH) / 2;

            scheduleSlide.addImage({
              data: thumb.dataUrl,
              x: imgX,
              y: imgY,
              w: imgW,
              h: imgH,
              sizing: {
                type: "contain",
                w: imgW,
                h: imgH,
              },
            });
          }
        });
      }

      // Note: All footer text and page numbers are completely omitted per design specification
    }

    onProgress?.("Generating presentation file...", 95);
    const cleanFilename = buildExportFilename(project, options, "pptx");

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
  } finally {
    await renderContext.dispose();
  }
}
