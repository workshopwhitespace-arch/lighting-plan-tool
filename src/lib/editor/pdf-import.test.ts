import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  inspectPdf,
  renderPdfPage,
  renderThumbnail,
  renderPdfThumbnails,
} from "@/lib/editor/pdf-import";

// Mock pdfjs-dist
const mockRenderPromise = vi.fn().mockResolvedValue(undefined);
const mockGetViewport = vi.fn().mockReturnValue({ width: 1000, height: 750 });
const mockDestroy = vi.fn().mockResolvedValue(undefined);

let mockNumPages = 3;
let shouldFailGetDocument = false;
let shouldFailPageRender = false;

const mockGetPage = vi.fn().mockImplementation(async (pageNum: number) => {
  if (pageNum < 1 || pageNum > mockNumPages) {
    throw new Error(`Page ${pageNum} out of range`);
  }
  return {
    getViewport: mockGetViewport,
    render: () => {
      if (shouldFailPageRender) {
        return { promise: Promise.reject(new Error("Render pipeline error")) };
      }
      return { promise: mockRenderPromise() };
    },
  };
});

vi.mock("pdfjs-dist", () => ({
  default: {
    GlobalWorkerOptions: { workerSrc: "" },
    getDocument: vi.fn().mockImplementation(() => {
      if (shouldFailGetDocument) {
        return {
          promise: Promise.reject(new Error("Corrupt or password-protected PDF")),
          destroy: mockDestroy,
        };
      }
      return {
        promise: Promise.resolve({
          numPages: mockNumPages,
          getPage: mockGetPage,
        }),
        destroy: mockDestroy,
      };
    }),
  },
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn().mockImplementation(() => {
    if (shouldFailGetDocument) {
      return {
        promise: Promise.reject(new Error("Corrupt or password-protected PDF")),
        destroy: mockDestroy,
      };
    }
    return {
      promise: Promise.resolve({
        numPages: mockNumPages,
        getPage: mockGetPage,
      }),
      destroy: mockDestroy,
    };
  }),
}));

interface MockCanvas {
  width: number;
  height: number;
  getContext: (type: string) => Record<string, unknown> | null;
  toBlob: (cb: (blob: Blob | null) => void) => void;
  toDataURL: () => string;
}

describe("Multi-page PDF Drawing Import (Phase 8B)", () => {
  let mockCanvas: MockCanvas;
  let mockContext: Record<string, unknown>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockNumPages = 3;
    shouldFailGetDocument = false;
    shouldFailPageRender = false;

    mockContext = {
      fillRect: vi.fn(),
    };
    mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn().mockImplementation((type: string) => {
        if (type === "2d") return mockContext;
        return null;
      }),
      toBlob: vi.fn().mockImplementation((cb: (blob: Blob | null) => void) => {
        cb(new Blob(["mock-image-bytes"], { type: "image/png" }));
      }),
      toDataURL: vi.fn().mockReturnValue("data:image/jpeg;base64,mockthumbdata"),
    };

    // Polyfill document for Node test environment
    (globalThis as unknown as { document: unknown }).document = {
      createElement: vi.fn().mockImplementation((tag: string) => {
        if (tag === "canvas") return mockCanvas;
        return {};
      }),
    };
  });

  describe("inspectPdf", () => {
    it("returns correct page count for single-page PDF", async () => {
      mockNumPages = 1;
      const file = new File(["dummy pdf content"], "single-floor.pdf", {
        type: "application/pdf",
      });

      const result = await inspectPdf(file);
      expect(result.numPages).toBe(1);
      expect(result.arrayBuffer).toBeInstanceOf(ArrayBuffer);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("returns correct page count for multi-page PDF", async () => {
      mockNumPages = 8;
      const file = new File(["architectural set"], "building-plan-sheets.pdf", {
        type: "application/pdf",
      });

      const result = await inspectPdf(file);
      expect(result.numPages).toBe(8);
      expect(result.arrayBuffer.byteLength).toBeGreaterThan(0);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("throws a clear error on corrupt or invalid PDF", async () => {
      shouldFailGetDocument = true;
      const file = new File(["corrupted content"], "broken.pdf", {
        type: "application/pdf",
      });

      await expect(inspectPdf(file)).rejects.toThrow(
        /Failed to parse PDF document|Corrupt or password-protected/,
      );
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("throws when PDF contains 0 readable pages", async () => {
      mockNumPages = 0;
      const file = new File(["empty pdf"], "empty.pdf", {
        type: "application/pdf",
      });

      await expect(inspectPdf(file)).rejects.toThrow(/PDF contains no readable pages/);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });
  });

  describe("renderPdfPage", () => {
    it("renders requested page 1 with accurate dimensions and blob", async () => {
      mockNumPages = 4;
      const file = new File(["dummy pdf"], "set.pdf", { type: "application/pdf" });

      const result = await renderPdfPage(file, 1);
      expect(result.page).toBe(1);
      expect(result.pageCount).toBe(4);
      expect(result.blob).toBeInstanceOf(Blob);
      expect(mockGetPage).toHaveBeenCalledWith(1);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("renders a specific selected page (e.g. Page 3)", async () => {
      mockNumPages = 5;
      const file = new File(["dummy pdf"], "set.pdf", { type: "application/pdf" });

      const result = await renderPdfPage(file, 3);
      expect(result.page).toBe(3);
      expect(result.pageCount).toBe(5);
      expect(mockGetPage).toHaveBeenCalledWith(3);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("rejects out-of-range page requests (e.g. page 0 or page 10 of 3)", async () => {
      mockNumPages = 3;
      const file = new File(["dummy pdf"], "set.pdf", { type: "application/pdf" });

      await expect(renderPdfPage(file, 0)).rejects.toThrow(/Selected page 0 is out of range/);
      await expect(renderPdfPage(file, 10)).rejects.toThrow(/Selected page 10 is out of range/);
      expect(mockDestroy).toHaveBeenCalledTimes(2);
    });

    it("handles canvas context unavailability error", async () => {
      mockCanvas.getContext = vi.fn().mockReturnValue(null);
      const file = new File(["dummy pdf"], "set.pdf", { type: "application/pdf" });

      await expect(renderPdfPage(file, 1)).rejects.toThrow(/Canvas is unavailable/);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("handles rendering pipeline failure gracefully", async () => {
      shouldFailPageRender = true;
      const file = new File(["dummy pdf"], "set.pdf", { type: "application/pdf" });

      await expect(renderPdfPage(file, 1)).rejects.toThrow(/Render pipeline error/);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });
  });

  describe("renderThumbnail", () => {
    it("renders a thumbnail data URL and aspect ratio", async () => {
      mockNumPages = 3;
      const buffer = new ArrayBuffer(16);

      const thumb = await renderThumbnail(buffer, 2);
      expect(thumb.pageNumber).toBe(2);
      expect(thumb.dataUrl).toContain("data:image/");
      expect(thumb.aspectRatio).toBeCloseTo(1000 / 750, 2);
      expect(mockGetPage).toHaveBeenCalledWith(2);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("throws when thumbnail page number is out of bounds", async () => {
      mockNumPages = 2;
      const buffer = new ArrayBuffer(16);

      await expect(renderThumbnail(buffer, 5)).rejects.toThrow(/Page 5 is out of bounds/);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });
  });

  describe("renderPdfThumbnails (batch / streaming)", () => {
    it("progressively renders thumbnails for all pages", async () => {
      mockNumPages = 3;
      const buffer = new ArrayBuffer(32);
      const collected: Record<number, string> = {};

      await renderPdfThumbnails(buffer, (pageNum, dataUrl) => {
        collected[pageNum] = dataUrl;
      });

      expect(Object.keys(collected)).toEqual(["1", "2", "3"]);
      expect(collected[1]).toContain("data:image/");
      expect(collected[2]).toContain("data:image/");
      expect(collected[3]).toContain("data:image/");
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });

    it("stops rendering when cancellation signal is aborted", async () => {
      mockNumPages = 10;
      const buffer = new ArrayBuffer(32);
      const abortController = new AbortController();
      const collected: number[] = [];

      await renderPdfThumbnails(
        buffer,
        (pageNum) => {
          collected.push(pageNum);
          if (pageNum === 2) {
            abortController.abort();
          }
        },
        { signal: abortController.signal },
      );

      // Should have stopped around page 2 or 3 and not rendered up to page 10
      expect(collected.length).toBeLessThan(10);
      expect(mockDestroy).toHaveBeenCalledTimes(1);
    });
  });
});
