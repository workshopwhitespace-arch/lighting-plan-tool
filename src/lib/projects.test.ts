import { describe, expect, it } from "vitest";
import { buildFloor, buildProject, findFloor, parseProjects } from "@/lib/projects";

const PHASE1_RECORD = JSON.stringify([
  {
    id: "project_legacy",
    name: "Legacy Office",
    client: "Acme",
    notes: "Phase 1 record without floors",
    createdAt: "2026-01-01T00:00:00.000Z",
  },
]);

const PHASE2_RECORD = JSON.stringify([
  {
    id: "project_new",
    name: "Tower",
    client: "Beta",
    notes: "",
    createdAt: "2026-02-01T00:00:00.000Z",
    floors: [
      {
        id: "floor_1",
        name: "Ground floor",
        background: {
          kind: "image",
          name: "plan.jpg",
          mime: "image/jpeg",
          sizeBytes: 1024,
          width: 1600,
          height: 900,
          importedAt: "2026-02-02T00:00:00.000Z",
        },
        fixtures: [
          {
            id: "fx_1",
            typeId: "dev-downlight-dl7",
            model: "DL-7W",
            wattage: 7,
            finish: "White",
            cct: "3000K",
            color: "#F59E0B",
            symbol: "downlight",
            x: 120,
            y: 80,
          },
          { id: "fx_bad" }, // invalid: no typeId → skipped
        ],
      },
      { id: "", name: "bad floor" }, // invalid: no id → skipped
    ],
  },
]);

describe("parseProjects", () => {
  it("keeps Phase 1 records working (no floors key)", () => {
    const projects = parseProjects(PHASE1_RECORD);
    expect(projects).toHaveLength(1);
    expect(projects[0].name).toBe("Legacy Office");
    expect(projects[0].floors).toBeUndefined();
  });

  it("parses floors, background metadata and fixtures defensively", () => {
    const projects = parseProjects(PHASE2_RECORD);
    expect(projects).toHaveLength(1);
    const floors = projects[0].floors ?? [];
    expect(floors).toHaveLength(1);
    const floor = floors[0];
    expect(floor.name).toBe("Ground floor");
    expect(floor.background).toEqual({
      kind: "image",
      name: "plan.jpg",
      mime: "image/jpeg",
      sizeBytes: 1024,
      width: 1600,
      height: 900,
      importedAt: "2026-02-02T00:00:00.000Z",
    });
    // Invalid fixture skipped, valid one kept with plan-unit coordinates.
    expect(floor.fixtures).toHaveLength(1);
    expect(floor.fixtures[0]).toMatchObject({ id: "fx_1", x: 120, y: 80 });
  });

  it("returns an empty list for null or corrupt payloads", () => {
    expect(parseProjects(null)).toEqual([]);
    expect(parseProjects("not json")).toEqual([]);
    expect(parseProjects("{\"ok\":true}")).toEqual([]);
  });

  it("coerces fixture symbols outside the known set", () => {
    const raw = JSON.stringify([
      {
        id: "p",
        name: "P",
        floors: [
          {
            id: "f",
            name: "F",
            fixtures: [
              {
                id: "fx",
                typeId: "t",
                symbol: "sillouette",
                wattage: "12",
                x: "50",
                y: 75,
              },
            ],
          },
        ],
      },
    ]);
    const floor = parseProjects(raw)[0].floors?.[0];
    const fixture = floor?.fixtures[0];
    expect(fixture?.symbol).toBe("downlight");
    // Non-numeric strings fall back to safe defaults.
    expect(fixture?.wattage).toBe(0);
    expect(fixture?.x).toBe(0);
    expect(fixture?.y).toBe(75); // real numbers pass through
  });
});

describe("floor helpers", () => {
  it("builds a floor with a stable id and empty layout", () => {
    const floor = buildFloor("  First floor  ");
    expect(floor.id).toBeTruthy();
    expect(floor.id).not.toBe(buildFloor("First floor").id);
    expect(floor.name).toBe("First floor");
    expect(floor.fixtures).toEqual([]);
    expect(buildFloor("   ").name).toBe("Untitled floor");
  });

  it("finds floors inside a project", () => {
    const project = { ...buildProject({ name: "P", client: "", notes: "" }), floors: [buildFloor("A")] };
    expect(findFloor(project, project.floors![0].id)?.name).toBe("A");
    expect(findFloor(project, "missing")).toBeUndefined();
    expect(findFloor(buildProject({ name: "P", client: "", notes: "" }), "x")).toBeUndefined();
  });
});
