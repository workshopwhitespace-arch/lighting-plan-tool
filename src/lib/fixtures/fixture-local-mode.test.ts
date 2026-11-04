import { describe, expect, it, beforeEach } from "vitest";
import {
  addFixtureToLibrary,
  updateLibraryFixture,
  deleteLibraryFixture,
  getLibraryFixture,
} from "@/hooks/use-fixture-library";
import { parseWattageInput } from "@/lib/fixtures/wattage";

describe("Local Mode Fixture Management & Resilience", () => {
  beforeEach(() => {
    // Clear localStorage for fixtures
    if (typeof window !== "undefined") {
      window.localStorage.clear();
    }
  });

  it("saves a new fixture locally when offline / unauthenticated without throwing", async () => {
    const input = {
      series: "01 THEO SERIES" as const,
      model: "LOCAL-FIXTURE-1",
      wattages: [7, 14],
      wattageLabels: { 14: "7 × 2W" },
      symbol: "downlight" as const,
    };

    const created = await addFixtureToLibrary(input);
    expect(created).toBeDefined();
    expect(created.model).toBe("LOCAL-FIXTURE-1");
    expect(created.wattages).toEqual([7, 14]);
    expect(created.wattageLabels).toEqual({ 14: "7 × 2W" });

    // Verify found in library
    const found = getLibraryFixture(created.id);
    expect(found).toBeDefined();
    expect(found?.model).toBe("LOCAL-FIXTURE-1");
    expect(found?.wattageLabels).toEqual({ 14: "7 × 2W" });
  });

  it("updates an existing fixture locally when offline without throwing database errors", async () => {
    const created = await addFixtureToLibrary({
      series: "02 MIKRO SERIES",
      model: "LOCAL-FIXTURE-2",
      wattages: [9],
      symbol: "cob",
    });

    const updated = await updateLibraryFixture(created.id, {
      model: "LOCAL-FIXTURE-2-EDITED",
      wattages: [9, 18],
      wattageLabels: { 18: "9 × 2W" },
    });

    expect(updated).not.toBeNull();
    expect(updated?.model).toBe("LOCAL-FIXTURE-2-EDITED");
    expect(updated?.wattages).toEqual([9, 18]);
    expect(updated?.wattageLabels).toEqual({ 18: "9 × 2W" });

    // Verify localStorage has the update
    const reloaded = getLibraryFixture(created.id);
    expect(reloaded?.model).toBe("LOCAL-FIXTURE-2-EDITED");
    expect(reloaded?.wattages).toEqual([9, 18]);
  });

  it("deletes a fixture locally when offline without throwing database errors", async () => {
    const created = await addFixtureToLibrary({
      series: "03 NOWA SERIES",
      model: "LOCAL-FIXTURE-TO-DELETE",
      wattages: [12],
      symbol: "laser_blade",
    });

    const success = await deleteLibraryFixture(created.id);
    expect(success).toBe(true);

    const check = getLibraryFixture(created.id);
    expect(check).toBeUndefined();
  });

  it("safely handles 7x2W custom wattage parsing into 14W", () => {
    const parsed = parseWattageInput("7x2W");
    expect(parsed?.total).toBe(14);
    expect(parsed?.label).toBe("7 × 2W");
    expect(parsed?.isMultiplication).toBe(true);
  });
});
