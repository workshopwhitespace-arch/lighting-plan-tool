import { describe, expect, it, vi } from "vitest";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import PptxGenJS from "pptxgenjs";
import { exportToPdf } from "@/lib/export/pdf-export";
import { exportToPowerPoint } from "@/lib/export/pptx-export";
import { reconcileFinalPageContentWithProject } from "@/lib/export/final-page-types";
import { DEFAULT_LIBRARY_FIXTURES, type FixtureLibraryEntry } from "@/lib/fixtures/library";
import type { Floor, Project } from "@/lib/projects";
import type { ExportOptions } from "@/lib/export/types";

vi.mock("@/lib/editor/idb", () => ({
  getDrawing: vi.fn().mockResolvedValue(null),
  saveDrawing: vi.fn(),
  deleteDrawing: vi.fn(),
}));

const libraryMap = new Map<string, FixtureLibraryEntry>(
  DEFAULT_LIBRARY_FIXTURES.map((f) => [f.id, f]),
);

const dl7 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-downlight-dl7")!;
const sp12 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-spotlight-sp12")!;
const ln18 = DEFAULT_LIBRARY_FIXTURES.find((f) => f.id === "dev-batten-ln18")!;

describe("Multi-Plan Export Scope Filtering (PDF, PPTX & Schedule Sync)", () => {
  const tenFloors: Floor[] = Array.from({ length: 10 }, (_, idx) => {
    const planNum = idx + 1;
    // Plans 3 and 7 contain unique fixtures (SP-12W and LN-18W) not used on the other 8 plans
    const entry = planNum === 3 ? sp12 : planNum === 7 ? ln18 : dl7;
    const modelName =
      planNum === 3 ? "UNIQUE_PLAN3_SPOT" : planNum === 7 ? "UNIQUE_PLAN7_BATTEN" : dl7.model;
    return {
      id: `fl-plan-${planNum}`,
      name: `Floor Plan ${planNum}`,
      fixtures: [
        {
          id: `fx-${planNum}-1`,
          typeId: entry.id,
          model: modelName,
          wattage: entry.wattages[0] ?? 7,
          finish: "White",
          cct: "3000K",
          color: planNum === 3 ? "#EF4444" : planNum === 7 ? "#3B82F6" : "#82A066",
          symbol: entry.symbol,
          x: 200,
          y: 200,
        },
      ],
    };
  });

  const project10: Project = {
    id: "proj-10-plans",
    name: "Ten Floor Tower",
    client: "Tower Client",
    notes: "",
    createdAt: new Date().toISOString(),
    floors: tenFloors,
  };

  // Select 8 of 10 plans (excluding Plan 3 and Plan 7)
  const selected8Ids = tenFloors
    .filter((f) => f.id !== "fl-plan-3" && f.id !== "fl-plan-7")
    .map((f) => f.id);

  const baseOptions: ExportOptions = {
    format: "pdf",
    selectedFloorIds: selected8Ids,
    includeCover: true,
    includeDrawings: true,
    includeSchedules: true,
    paperSize: "A3",
    orientation: "landscape",
    titleBlock: {
      projectName: "Ten Floor Tower",
      client: "Tower Client",
      preparedBy: "Lighting Studio",
      date: "2026-12-18",
      revision: "Rev 1.0",
      notes: "",
    },
  };

  it("exports only the 8 selected plans in PDF and synchronizes the schedule even from an All-Plans draft", async () => {
    // Seed an existing All-Plans finalPageContent (containing Plan 3 and Plan 7 fixtures)
    const allPlansDraft = await reconcileFinalPageContentWithProject(
      project10,
      libraryMap,
      null,
      { selectedFloorIds: tenFloors.map((f) => f.id) },
    );
    expect(allPlansDraft.entries.some((e) => e.title === "UNIQUE_PLAN3_SPOT")).toBe(true);
    expect(allPlansDraft.entries.some((e) => e.title === "UNIQUE_PLAN7_BATTEN")).toBe(true);

    // Reconcile & export with ONLY 8 selected plans
    const scopedContent = await reconcileFinalPageContentWithProject(
      project10,
      libraryMap,
      allPlansDraft,
      { selectedFloorIds: selected8Ids },
    );
    expect(scopedContent.entries.some((e) => e.title === "UNIQUE_PLAN3_SPOT")).toBe(false);
    expect(scopedContent.entries.some((e) => e.title === "UNIQUE_PLAN7_BATTEN")).toBe(false);
    expect(scopedContent.entries).toHaveLength(1);
    expect(scopedContent.entries[0].quantity).toBe(8);

    const pdfRes = await exportToPdf(project10, libraryMap, {
      ...baseOptions,
      finalPageContent: scopedContent,
    });
    expect(pdfRes.success).toBe(true);
    expect(pdfRes.blob).toBeDefined();

    const pdfDoc = await pdfjs.getDocument({
      data: new Uint8Array(await pdfRes.blob!.arrayBuffer()),
    }).promise;

    // 1 Cover + 8 Selected Floor Drawings + 1 Schedule Page = 10 pages (NOT 12)
    expect(pdfDoc.numPages).toBe(10);

    const allPageTexts: string[] = [];
    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      allPageTexts.push(tc.items.map((it) => ("str" in it ? String(it.str) : "")).join(" "));
    }
    const joined = allPageTexts.join("\n");

    expect(joined).toContain("FLOOR PLAN 1");
    expect(joined).toContain("FLOOR PLAN 10");
    expect(joined).not.toContain("FLOOR PLAN 3");
    expect(joined).not.toContain("FLOOR PLAN 7");
    expect(joined).not.toContain("UNIQUE_PLAN3_SPOT");
    expect(joined).not.toContain("UNIQUE_PLAN7_BATTEN");
  });

  it("exports only the 8 selected plans in PPTX slides and schedule", async () => {
    let slideCount = 0;
    const origAddSlide = PptxGenJS.prototype.addSlide;
    const spy = vi.spyOn(PptxGenJS.prototype, "addSlide").mockImplementation(function (this: PptxGenJS) {
      slideCount += 1;
      return origAddSlide.call(this);
    });

    try {
      const pptxRes = await exportToPowerPoint(project10, libraryMap, {
        ...baseOptions,
        format: "pptx",
      });
      expect(pptxRes.success).toBe(true);
      expect(pptxRes.blob).toBeDefined();
      // 1 Cover + 8 Selected Drawings + 1 Schedule = 10 slides
      expect(slideCount).toBe(10);
    } finally {
      spy.mockRestore();
    }
  });
});
