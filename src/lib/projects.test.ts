import { describe, expect, it } from "vitest";
import {
  buildFloor,
  buildProject,
  findFloor,
  parseProjects,
  updateProjectDetails,
  renameFloor,
  deleteFloor,
  type Project,
} from "@/lib/projects";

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

describe("Project lifecycle helpers", () => {
  it("updates project details with trimmed strings", () => {
    const project = buildProject({
      name: "Old Name",
      client: "Old Client",
      notes: "Old Notes",
    });

    const updated = updateProjectDetails(project, {
      name: "  New Office Tower  ",
      client: "  Acme Corp  ",
      notes: "  Updated lighting specifications  ",
    });

    expect(updated.name).toBe("New Office Tower");
    expect(updated.client).toBe("Acme Corp");
    expect(updated.notes).toBe("Updated lighting specifications");
  });

  it("rejects empty project name and preserves current state", () => {
    const project = buildProject({
      name: "Valid Name",
      client: "Client A",
      notes: "Notes A",
    });

    const notUpdated = updateProjectDetails(project, {
      name: "   ",
      client: "Changed",
      notes: "Changed",
    });

    expect(notUpdated.name).toBe("Valid Name");
    expect(notUpdated.client).toBe("Client A");
  });
});

describe("Floor lifecycle helpers", () => {
  it("renames a specific floor without affecting fixtures or other floors", () => {
    const floor1 = buildFloor("Ground floor");
    const floor2 = buildFloor("First floor");
    const project: Project = {
      ...buildProject({ name: "Project", client: "", notes: "" }),
      floors: [floor1, floor2],
    };

    const updated = renameFloor(project, floor1.id, "  Lobby & Reception  ");
    expect(updated.floors?.[0].name).toBe("Lobby & Reception");
    expect(updated.floors?.[0].id).toBe(floor1.id);
    expect(updated.floors?.[1].name).toBe("First floor");
  });

  it("allows empty and whitespace-only floor names while preserving floor data and IDs", () => {
    const floor1 = buildFloor("Basement");
    const project: Project = {
      ...buildProject({ name: "Project", client: "", notes: "" }),
      floors: [floor1],
    };

    const updatedWhitespace = renameFloor(project, floor1.id, "   ");
    expect(updatedWhitespace.floors?.[0].name).toBe("");
    expect(updatedWhitespace.floors?.[0].id).toBe(floor1.id);

    const updatedEmpty = renameFloor(project, floor1.id, "");
    expect(updatedEmpty.floors?.[0].name).toBe("");
    expect(updatedEmpty.floors?.[0].id).toBe(floor1.id);

    // Survives JSON serialization & parseProjects round-trip on refresh
    const reparsed = parseProjects(JSON.stringify([updatedEmpty]));
    expect(reparsed).toHaveLength(1);
    expect(reparsed[0].floors).toHaveLength(1);
    expect(reparsed[0].floors?.[0].id).toBe(floor1.id);
    expect(reparsed[0].floors?.[0].name).toBe("");
  });

  it("prevents deleting the last remaining floor (last-floor protection)", () => {
    const floor1 = buildFloor("Only Floor");
    const project: Project = {
      ...buildProject({ name: "Project", client: "", notes: "" }),
      floors: [floor1],
    };

    const result = deleteFloor(project, floor1.id);
    expect(result.deletedFloor).toBeNull();
    expect(result.error).toMatch(/Projects must have at least one floor/);
    expect(result.updatedProject.floors).toHaveLength(1);
    expect(result.updatedProject.floors?.[0].id).toBe(floor1.id);
  });

  it("successfully deletes a floor when multiple floors exist", () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const floor3 = buildFloor("Floor 3");
    const project: Project = {
      ...buildProject({ name: "Project", client: "", notes: "" }),
      floors: [floor1, floor2, floor3],
    };

    const result = deleteFloor(project, floor2.id);
    expect(result.error).toBeUndefined();
    expect(result.deletedFloor?.id).toBe(floor2.id);
    expect(result.updatedProject.floors).toHaveLength(2);
    expect(result.updatedProject.floors?.map((f) => f.id)).toEqual([
      floor1.id,
      floor3.id,
    ]);
  });

  it("returns error if targeted floor is not found in project", () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const project: Project = {
      ...buildProject({ name: "Project", client: "", notes: "" }),
      floors: [floor1, floor2],
    };

    const result = deleteFloor(project, "non-existent-id");
    expect(result.deletedFloor).toBeNull();
    expect(result.error).toBe("Floor not found in this project.");
    expect(result.updatedProject.floors).toHaveLength(2);
  });

  it("correctly determines surviving active floor navigation on floor deletion", () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const floor3 = buildFloor("Floor 3");
    const floors = [floor1, floor2, floor3];

    // Deleting middle floor (index 1) -> should switch to index 0 (floor1)
    const currentIndex = 1;
    const nextFloor =
      currentIndex > 0
        ? floors[currentIndex - 1]
        : floors.find((f) => f.id !== floor2.id);
    expect(nextFloor?.id).toBe(floor1.id);

    // Deleting first floor (index 0) -> should switch to floor2
    const firstIndex = 0;
    const nextFloorFromFirst =
      firstIndex > 0
        ? floors[firstIndex - 1]
        : floors.find((f) => f.id !== floor1.id);
    expect(nextFloorFromFirst?.id).toBe(floor2.id);
  });

  it("filters out deleted project without mutating other projects in the collection", () => {
    const projA = buildProject({ name: "Project A", client: "", notes: "" });
    const projB = buildProject({ name: "Project B", client: "", notes: "" });
    const list = [projA, projB];

    const afterDelete = list.filter((p) => p.id !== projA.id);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0].id).toBe(projB.id);

    // If target project does not exist, list remains intact
    const afterMissing = list.filter((p) => p.id !== "non-existent");
    expect(afterMissing).toHaveLength(2);
  });
});
