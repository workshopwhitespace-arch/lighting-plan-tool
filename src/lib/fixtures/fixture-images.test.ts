import { beforeEach, describe, expect, it } from "vitest";
import {
  ALLOWED_FIXTURE_IMAGE_MIMES,
  deleteFixtureImage,
  getFixtureImage,
  listFixtureImages,
  MAX_FIXTURE_IMAGE_BYTES,
  resetFixtureImageStoreForTesting,
  saveFixtureImage,
  validateFixtureImageFile,
} from "@/lib/fixtures/fixture-images";

function fileOf(
  name: string,
  type: string,
  size: number,
): { name: string; type: string; size: number } {
  return { name, type, size };
}

describe("fixture product image validation", () => {
  it("accepts PNG and WebP images", () => {
    expect(ALLOWED_FIXTURE_IMAGE_MIMES).toEqual(["image/png", "image/webp"]);
    expect(validateFixtureImageFile(fileOf("a.png", "image/png", 1024))).toEqual({
      ok: true,
      mime: "image/png",
    });
    expect(validateFixtureImageFile(fileOf("a.webp", "image/webp", 1024))).toEqual({
      ok: true,
      mime: "image/webp",
    });
  });

  it("falls back to the file extension when the MIME type is empty", () => {
    expect(validateFixtureImageFile(fileOf("a.PNG", "", 1024))).toEqual({
      ok: true,
      mime: "image/png",
    });
    expect(validateFixtureImageFile(fileOf("a.webp", "", 1024))).toEqual({
      ok: true,
      mime: "image/webp",
    });
  });

  it("rejects non-PNG/WebP formats", () => {
    const jpg = validateFixtureImageFile(fileOf("a.jpg", "image/jpeg", 1024));
    expect(jpg.ok).toBe(false);
    const gif = validateFixtureImageFile(fileOf("a.gif", "image/gif", 1024));
    expect(gif.ok).toBe(false);
    const svg = validateFixtureImageFile(fileOf("a.svg", "image/svg+xml", 1024));
    expect(svg.ok).toBe(false);
  });

  it("rejects empty and oversized images", () => {
    const empty = validateFixtureImageFile(fileOf("a.png", "image/png", 0));
    expect(empty.ok).toBe(false);
    const huge = validateFixtureImageFile(
      fileOf("a.png", "image/png", MAX_FIXTURE_IMAGE_BYTES + 1),
    );
    expect(huge.ok).toBe(false);
  });

  it("rejects a missing file", () => {
    expect(validateFixtureImageFile(null).ok).toBe(false);
    expect(validateFixtureImageFile(undefined).ok).toBe(false);
  });
});

describe("fixture product image persistence", () => {
  beforeEach(() => {
    resetFixtureImageStoreForTesting();
  });

  it("saves, reads and deletes a product image", async () => {
    const blob = new Blob(["fixture-image"], { type: "image/png" });
    await saveFixtureImage("fix-1", blob, "image/png");

    const stored = await getFixtureImage("fix-1");
    expect(stored).not.toBeNull();
    expect(stored?.type).toBe("image/png");

    const listed = await listFixtureImages();
    expect(listed.map((record) => record.fixtureId)).toEqual(["fix-1"]);

    await deleteFixtureImage("fix-1");
    expect(await getFixtureImage("fix-1")).toBeNull();
    expect(await listFixtureImages()).toEqual([]);
  });

  it("replaces an existing image for the same fixture", async () => {
    await saveFixtureImage(
      "fix-2",
      new Blob(["first"], { type: "image/png" }),
      "image/png",
    );
    await saveFixtureImage(
      "fix-2",
      new Blob(["second"], { type: "image/webp" }),
      "image/webp",
    );

    const stored = await getFixtureImage("fix-2");
    expect(stored?.type).toBe("image/webp");
    expect(await listFixtureImages()).toHaveLength(1);
  });

  it("returns null for an unknown fixture", async () => {
    expect(await getFixtureImage("missing")).toBeNull();
  });

  it("saves with model name and retrieves by model name case-insensitively", async () => {
    const blob = new Blob(["blaze-png"], { type: "image/png" });
    await saveFixtureImage("fix-blaze-1", blob, "image/png", "Blaze");

    // Read by fixtureId
    const byId = await getFixtureImage("fix-blaze-1");
    expect(byId).not.toBeNull();

    // Read by model name
    const byModel = await getFixtureImage("Blaze");
    expect(byModel).not.toBeNull();

    // Read by lowercase model name
    const byLower = await getFixtureImage("blaze");
    expect(byLower).not.toBeNull();
  });
});
