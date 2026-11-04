import { describe, it, expect } from "vitest";
import {
  normalizeFixtureStoragePath,
} from "@/lib/supabase/storage";
import {
  resolveFixtureImageUrl,
  handleFixtureImageError,
} from "@/hooks/use-fixture-images";

describe("Cross-Device Fixture Image Synchronization & Path Normalization", () => {
  const userId = "b9a69b9d-4fa4-4f82-860a-e89997126365";
  const fixtureId = "fix_mw0bdbth_c86z4t";
  const expectedRelativePath = `${userId}/fixtures/${fixtureId}.webp`;

  describe("1. normalizeFixtureStoragePath", () => {
    it("extracts clean relative storage path from full Supabase Storage signed URLs with tokens", () => {
      const signedUrl = `https://lmjpavcqdcozyamfrpva.supabase.co/storage/v1/object/sign/drawings/${userId}/fixtures/${fixtureId}.webp?token=eyJraWQiOiI5ZjVj...`;
      const normalized = normalizeFixtureStoragePath(signedUrl);
      expect(normalized).toBe(expectedRelativePath);
    });

    it("extracts clean relative storage path from full Supabase Storage public URLs", () => {
      const publicUrl = `https://lmjpavcqdcozyamfrpva.supabase.co/storage/v1/object/public/drawings/${userId}/fixtures/${fixtureId}.webp`;
      const normalized = normalizeFixtureStoragePath(publicUrl);
      expect(normalized).toBe(expectedRelativePath);
    });

    it("strips drawings bucket prefix when already present", () => {
      const bucketPrefixed = `drawings/${userId}/fixtures/${fixtureId}.webp`;
      const normalized = normalizeFixtureStoragePath(bucketPrefixed);
      expect(normalized).toBe(expectedRelativePath);
    });

    it("leaves already normalized relative storage paths untouched", () => {
      const normalized = normalizeFixtureStoragePath(expectedRelativePath);
      expect(normalized).toBe(expectedRelativePath);
    });

    it("returns null for blob: URLs, data: URLs, null, or undefined", () => {
      expect(normalizeFixtureStoragePath(null)).toBeNull();
      expect(normalizeFixtureStoragePath(undefined)).toBeNull();
      expect(normalizeFixtureStoragePath("")).toBeNull();
      expect(normalizeFixtureStoragePath("blob:http://localhost:3000/123-abc")).toBeNull();
      expect(normalizeFixtureStoragePath("data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==")).toBeNull();
      expect(normalizeFixtureStoragePath("null")).toBeNull();
      expect(normalizeFixtureStoragePath("undefined")).toBeNull();
    });

    it("returns null for external non-Supabase URLs", () => {
      expect(normalizeFixtureStoragePath("https://images.unsplash.com/photo-123.jpg")).toBeNull();
    });
  });

  describe("2. resolveFixtureImageUrl Resolution Order", () => {
    it("prioritizes local IndexedDB blob URL for instant and offline performance", () => {
      const localImages = new Map<string, string>([
        [fixtureId, "blob:http://localhost:3000/local-blob-url"],
      ]);

      const entry = {
        id: fixtureId,
        model: "NADA",
        imageUrl: `https://lmjpavcqdcozyamfrpva.supabase.co/storage/v1/object/sign/drawings/${expectedRelativePath}?token=abc`,
      };

      const resolved = resolveFixtureImageUrl(entry, localImages);
      expect(resolved).toBe("blob:http://localhost:3000/local-blob-url");
    });

    it("falls back to model name in local images when fixture id is missing", () => {
      const localImages = new Map<string, string>([
        ["nada", "blob:http://localhost:3000/nada-blob-url"],
      ]);

      const entry = {
        id: "different_id_123",
        model: "NADA",
      };

      const resolved = resolveFixtureImageUrl(entry, localImages);
      expect(resolved).toBe("blob:http://localhost:3000/nada-blob-url");
    });

    it("uses remote HTTPS or signed URL when local IndexedDB does not have the blob (PC B initial state)", () => {
      const emptyLocalImages = new Map<string, string>();
      const signedUrl = `https://lmjpavcqdcozyamfrpva.supabase.co/storage/v1/object/sign/drawings/${expectedRelativePath}?token=abc`;

      const entry = {
        id: fixtureId,
        model: "NADA",
        imageUrl: signedUrl,
      };

      const resolved = resolveFixtureImageUrl(entry, emptyLocalImages);
      expect(resolved).toBe(signedUrl);
    });

    it("ignores dead blob URLs from prior sessions and falls back cleanly", () => {
      const emptyLocalImages = new Map<string, string>();
      const entry = {
        id: fixtureId,
        model: "NADA",
        imageUrl: "blob:http://localhost:3000/dead-session-blob",
      };

      const resolved = resolveFixtureImageUrl(entry, emptyLocalImages);
      expect(resolved).toBeNull();
    });
  });

  describe("3. Error Recovery and Cache Invalidation", () => {
    it("handleFixtureImageError gracefully handles missing or invalid images without throwing", () => {
      expect(() => {
        handleFixtureImageError(fixtureId, expectedRelativePath, "NADA");
      }).not.toThrow();
    });
  });

  describe("4. Backup Export and Import Package Flow (Cross-Device Bridge)", () => {
    it("converts data URLs to Blobs accurately", async () => {
      const { dataUrlToBlob } = await import("@/lib/fixtures/fixture-images");
      const sampleDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
      const blob = dataUrlToBlob(sampleDataUrl);
      expect(blob).toBeInstanceOf(Blob);
      expect(blob.type).toBe("image/png");
      expect(blob.size).toBeGreaterThan(0);
    });

    it("imports backup bundle and restores records in IndexedDB store", async () => {
      const {
        importFixtureImagesPackage,
        getFixtureImage,
        resetFixtureImageStoreForTesting,
      } = await import("@/lib/fixtures/fixture-images");

      resetFixtureImageStoreForTesting();

      const sampleBundle = {
        version: "1.0" as const,
        exportedAt: new Date().toISOString(),
        count: 2,
        items: [
          {
            fixtureId: "fix_zion_1",
            model: "ZION",
            mime: "image/webp",
            size: 100,
            dataUrl: "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==",
          },
          {
            fixtureId: "fix_titan_2",
            model: "TITAN",
            mime: "image/png",
            size: 200,
            dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
          },
        ],
      };

      const result = await importFixtureImagesPackage(sampleBundle);
      expect(result.importedCount).toBe(2);
      expect(result.errors).toHaveLength(0);

      const zionBlob = await getFixtureImage("fix_zion_1");
      expect(zionBlob).not.toBeNull();
      expect(zionBlob?.size).toBeGreaterThan(0);

      const titanBlob = await getFixtureImage("TITAN");
      expect(titanBlob).not.toBeNull();
      expect(titanBlob?.size).toBeGreaterThan(0);
    });

    it("verifies Local Mode resolves restored images without showing empty placeholders", async () => {
      const { resolveFixtureImageUrl } = await import("@/hooks/use-fixture-images");
      const localImagesMap = new Map<string, string>([
        ["fix_zion_1", "blob:http://localhost:3000/restored-zion-blob"],
        ["titan", "blob:http://localhost:3000/restored-titan-blob"],
      ]);

      const zionEntry = { id: "fix_zion_1", model: "ZION" };
      const titanEntry = { id: "fix_other_titan_id", model: "TITAN" };

      expect(resolveFixtureImageUrl(zionEntry, localImagesMap)).toBe("blob:http://localhost:3000/restored-zion-blob");
      expect(resolveFixtureImageUrl(titanEntry, localImagesMap)).toBe("blob:http://localhost:3000/restored-titan-blob");
    });
  });
});
