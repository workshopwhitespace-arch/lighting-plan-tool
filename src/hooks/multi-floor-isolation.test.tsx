import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import * as React from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { useEditor, type UseEditorResult } from "@/hooks/use-editor";
import {
  addProject,
  updateProject,
  useProjects,
  resetProjectStoreForTesting,
  getProjectsSnapshotForTesting,
  waitForPendingSync,
  triggerBackgroundCloudSync,
  queueProjectCloudSync,
  getPendingSyncProjectIds,
  getProjectSyncStatus,
  fetchAndAdoptCloudProject,
} from "@/hooks/use-projects";
import { buildFloor, deleteFloor, type Project } from "@/lib/projects";
import { editorHistoryManager } from "@/lib/editor/history-manager";
import { alignFixtures, distributeFixtures } from "@/lib/editor/fixture-ops";
import { FIXTURE_CATALOG, type FixtureCatalogEntry } from "@/lib/fixtures/catalog";
import {
  fetchProjectsFromCloud,
  syncProjectToCloudWithResult,
} from "@/lib/repositories/projects-repository";
import type { AreaShape, EditorDoc } from "@/lib/editor/types";

type DbRow = Record<string, unknown>;

const mockDb = {
  projects: [] as DbRow[],
  floors: [] as DbRow[],
  drawings: [] as DbRow[],
  fixtures: [] as DbRow[],
  failFixtureUpsert: false,
  failFixtureSelect: false,
  syncDelayMs: 0,
};

function createMockSupabase() {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "user_regression_1", email: "qa@example.com" } },
      }),
    },
    getChannels: vi.fn().mockReturnValue([]),
    removeChannel: vi.fn(),
    channel: vi.fn().mockReturnValue({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    }),
    from: vi.fn((table: string) => {
      if (table === "projects") {
        return {
          select: vi.fn().mockReturnValue({
            order: vi.fn().mockImplementation(async () => ({
              data: mockDb.projects.map((p) => ({ ...p })),
              error: null,
            })),
            eq: vi.fn().mockImplementation((col: string, val: unknown) => ({
              maybeSingle: vi.fn().mockImplementation(async () => {
                const found = mockDb.projects.find((p) => p[col] === val);
                return { data: found ? { ...found } : null, error: null };
              }),
            })),
          }),
          upsert: vi.fn().mockImplementation(async (payload: DbRow) => {
            if (mockDb.syncDelayMs > 0) {
              await new Promise((r) => setTimeout(r, mockDb.syncDelayMs));
            }
            const idx = mockDb.projects.findIndex((p) => p.id === payload.id);
            if (idx >= 0) {
              mockDb.projects[idx] = { ...mockDb.projects[idx], ...payload };
            } else {
              mockDb.projects.push({ ...payload });
            }
            return { error: null };
          }),
          delete: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation(async (col: string, val: unknown) => {
              for (let i = mockDb.projects.length - 1; i >= 0; i--) {
                if (mockDb.projects[i][col] === val) mockDb.projects.splice(i, 1);
              }
              return { error: null };
            }),
          }),
        };
      }
      if (table === "floors") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col: string, val: unknown) => {
              const filtered = mockDb.floors.filter((f) => f[col] === val).map((f) => ({ ...f }));
              const res = Promise.resolve({ data: filtered, error: null });
              return Object.assign(res, {
                order: vi.fn().mockResolvedValue({ data: filtered, error: null }),
              });
            }),
            in: vi.fn().mockImplementation((col: string, vals: unknown[]) => ({
              order: vi.fn().mockImplementation(async () => ({
                data: mockDb.floors.filter((f) => vals.includes(f[col])).map((f) => ({ ...f })),
                error: null,
              })),
            })),
          }),
          upsert: vi.fn().mockImplementation(async (payload: DbRow) => {
            const idx = mockDb.floors.findIndex((f) => f.id === payload.id);
            if (idx >= 0) {
              mockDb.floors[idx] = { ...mockDb.floors[idx], ...payload };
            } else {
              mockDb.floors.push({ ...payload });
            }
            return { error: null };
          }),
          delete: vi.fn().mockReturnValue({
            in: vi.fn().mockImplementation(async (col: string, vals: unknown[]) => {
              for (let i = mockDb.floors.length - 1; i >= 0; i--) {
                if (vals.includes(mockDb.floors[i][col])) mockDb.floors.splice(i, 1);
              }
              return { error: null };
            }),
            eq: vi.fn().mockImplementation(async (col: string, val: unknown) => {
              for (let i = mockDb.floors.length - 1; i >= 0; i--) {
                if (mockDb.floors[i][col] === val) mockDb.floors.splice(i, 1);
              }
              return { error: null };
            }),
          }),
        };
      }
      if (table === "drawings") {
        return {
          select: vi.fn().mockReturnValue({
            in: vi.fn().mockImplementation(async (col: string, vals: unknown[]) => ({
              data: mockDb.drawings.filter((d) => vals.includes(d[col])).map((d) => ({ ...d })),
              error: null,
            })),
          }),
          upsert: vi.fn().mockImplementation(async (payload: DbRow) => {
            const idx = mockDb.drawings.findIndex((d) => d.floor_id === payload.floor_id);
            if (idx >= 0) {
              mockDb.drawings[idx] = { ...mockDb.drawings[idx], ...payload };
            } else {
              mockDb.drawings.push({ ...payload });
            }
            return { error: null };
          }),
          delete: vi.fn().mockReturnValue({
            in: vi.fn().mockImplementation(async (col: string, vals: unknown[]) => {
              for (let i = mockDb.drawings.length - 1; i >= 0; i--) {
                if (vals.includes(mockDb.drawings[i][col])) mockDb.drawings.splice(i, 1);
              }
              return { error: null };
            }),
            eq: vi.fn().mockImplementation(async (col: string, val: unknown) => {
              for (let i = mockDb.drawings.length - 1; i >= 0; i--) {
                if (mockDb.drawings[i][col] === val) mockDb.drawings.splice(i, 1);
              }
              return { error: null };
            }),
          }),
        };
      }
      if (table === "fixture_instances") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockImplementation((col: string, val: unknown) => {
              const filtered = mockDb.fixtures.filter((f) => f[col] === val).map((f) => ({ ...f }));
              const res = Promise.resolve({ data: filtered, error: null });
              return Object.assign(res, {
                order: vi.fn().mockResolvedValue({ data: filtered, error: null }),
                range: vi.fn().mockImplementation(async (from: number, to: number) => ({
                  data: filtered.slice(from, to + 1),
                  error: null,
                })),
              });
            }),
            in: vi.fn().mockImplementation((col: string, vals: unknown[]) => ({
              order: vi.fn().mockImplementation(() => {
                const runSelect = (from?: number, to?: number) => {
                  if (mockDb.failFixtureSelect) {
                    return Promise.resolve({
                      data: null,
                      error: { message: "Simulated transient fixture read error" },
                    });
                  }
                  const filtered = mockDb.fixtures
                    .filter((f) => vals.includes(f[col]))
                    .map((f) => ({ ...f }));
                  const sliced =
                    typeof from === "number" && typeof to === "number"
                      ? filtered.slice(from, to + 1)
                      : filtered;
                  return Promise.resolve({ data: sliced, error: null });
                };
                const res = runSelect();
                return Object.assign(res, {
                  range: vi.fn().mockImplementation((from: number, to: number) => runSelect(from, to)),
                });
              }),
            })),
          }),
          upsert: vi.fn().mockImplementation(async (payload: DbRow | DbRow[]) => {
            if (mockDb.failFixtureUpsert) {
              return { error: { message: "Simulated fixture upsert failure" } };
            }
            const rows = Array.isArray(payload) ? payload : [payload];
            for (const row of rows) {
              const idx = mockDb.fixtures.findIndex((f) => f.id === row.id);
              if (idx >= 0) {
                mockDb.fixtures[idx] = { ...mockDb.fixtures[idx], ...row };
              } else {
                mockDb.fixtures.push({ ...row });
              }
            }
            return { error: null };
          }),
          delete: vi.fn().mockReturnValue({
            in: vi.fn().mockImplementation(async (col: string, vals: unknown[]) => {
              for (let i = mockDb.fixtures.length - 1; i >= 0; i--) {
                if (vals.includes(mockDb.fixtures[i][col])) mockDb.fixtures.splice(i, 1);
              }
              return { error: null };
            }),
          }),
        };
      }
      return {
        select: vi.fn().mockReturnThis(),
        upsert: vi.fn().mockResolvedValue({ error: null }),
        delete: vi.fn().mockReturnThis(),
      };
    }),
  };
}

let cloudEnabled = true;
const mockSupabase = createMockSupabase();

vi.mock("@/lib/supabase/client", () => ({
  isCloudConfigured: () => cloudEnabled,
  getBrowserSupabase: () => (cloudEnabled ? mockSupabase : null),
}));

vi.mock("@/lib/editor/drawing-loader", () => ({
  persistFloorDrawing: vi.fn().mockResolvedValue({ cloudResult: null }),
  loadFloorDrawing: vi.fn().mockResolvedValue(null),
  removeFloorDrawing: vi.fn().mockResolvedValue(undefined),
}));

/** Minimal DOM + Window harness for mounting React 19 hooks in Node Vitest. */
function installMinimalDom() {
  const storage = new Map<string, string>();
  const windowListeners = new Map<string, Set<EventListener>>();
  const docListeners = new Map<string, Set<EventListener>>();

  class FakeNode {}
  class FakeElement extends FakeNode {}
  class FakeHTMLElement extends FakeElement {}
  class FakeHTMLIFrameElement extends FakeHTMLElement {}

  function makeNode(tagName: string) {
    const children: unknown[] = [];
    const el: Record<string, unknown> = Object.assign(new FakeHTMLElement() as unknown as Record<string, unknown>, {
      nodeType: 1,
      tagName: tagName.toUpperCase(),
      nodeName: tagName.toUpperCase(),
      children,
      childNodes: children,
      ownerDocument: null as unknown,
      style: {},
      appendChild(child: Record<string, unknown>) {
        child.parentNode = el;
        children.push(child);
        return child;
      },
      removeChild(child: Record<string, unknown>) {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
        return child;
      },
      insertBefore(child: Record<string, unknown>, ref: Record<string, unknown> | null) {
        const idx = ref ? children.indexOf(ref) : -1;
        if (idx >= 0) children.splice(idx, 0, child);
        else children.push(child);
        child.parentNode = el;
        return child;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      setAttribute: () => {},
      removeAttribute: () => {},
    });
    return el;
  }

  const fakeWindow: Record<string, unknown> = {
    Node: FakeNode,
    Element: FakeElement,
    HTMLElement: FakeHTMLElement,
    HTMLIFrameElement: FakeHTMLIFrameElement,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, String(v));
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear(),
    },
    addEventListener: (type: string, fn: EventListener) => {
      const set = windowListeners.get(type) ?? new Set();
      set.add(fn);
      windowListeners.set(type, set);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      windowListeners.get(type)?.delete(fn);
    },
  };

  const fakeDocument: Record<string, unknown> = {
    nodeType: 9,
    visibilityState: "visible",
    activeElement: null,
    defaultView: fakeWindow,
    createElement: (tag: string) => {
      const n = makeNode(tag);
      n.ownerDocument = fakeDocument;
      return n;
    },
    createElementNS: (_ns: string, tag: string) => {
      const n = makeNode(tag);
      n.ownerDocument = fakeDocument;
      return n;
    },
    createTextNode: (text: string) => ({
      nodeType: 3,
      textContent: text,
      nodeValue: text,
      ownerDocument: fakeDocument,
    }),
    createComment: (text: string) => ({
      nodeType: 8,
      textContent: text,
      ownerDocument: fakeDocument,
    }),
    addEventListener: (type: string, fn: EventListener) => {
      const set = docListeners.get(type) ?? new Set();
      set.add(fn);
      docListeners.set(type, set);
    },
    removeEventListener: (type: string, fn: EventListener) => {
      docListeners.get(type)?.delete(fn);
    },
    body: makeNode("body"),
  };
  fakeWindow.document = fakeDocument;

  (globalThis as unknown as { window: unknown }).window = fakeWindow;
  (globalThis as unknown as { document: unknown }).document = fakeDocument;
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

  return {
    storage,
    fakeDocument,
    createContainer: () => makeNode("div") as unknown as Element,
  };
}

interface HarnessControls {
  getEditor: () => UseEditorResult;
  getProject: () => Project | undefined;
  switchFloor: (nextFloorId: string) => Promise<void>;
  createAndSwitchFloor: (name: string) => Promise<string>;
  switchProjectAndFloor: (nextProjectId: string, nextFloorId: string) => Promise<void>;
  unmount: () => Promise<void>;
}

function EditorProbe({
  projectId,
  floorId,
  onEditor,
  onProject,
}: {
  projectId: string;
  floorId: string;
  onEditor: (ed: UseEditorResult) => void;
  onProject: (proj: Project | undefined) => void;
}) {
  const { projects } = useProjects();
  const currentProject = projects.find((p) => p.id === projectId);
  const currentFloor = currentProject?.floors?.find((f) => f.id === floorId);

  React.useEffect(() => {
    onProject(currentProject);
  }, [currentProject, onProject]);

  if (!currentProject || !currentFloor) {
    return null;
  }

  return (
    <InnerEditorProbe
      key={`${currentProject.id}::${currentFloor.id}`}
      project={currentProject}
      floorId={currentFloor.id}
      floorName={currentFloor.name}
      onEditor={onEditor}
    />
  );
}

function InnerEditorProbe({
  project,
  floorId,
  floorName,
  onEditor,
}: {
  project: Project;
  floorId: string;
  floorName: string;
  onEditor: (ed: UseEditorResult) => void;
}) {
  const floor = project.floors!.find((f) => f.id === floorId)!;
  const editor = useEditor({
    project,
    floorId: floor.id,
    floorName,
    initialFixtures: floor.fixtures,
    initialBackground: floor.background,
    initialSheetOrientation: floor.sheetOrientation,
    initialPlanRotation: floor.rotation,
    initialAreas: floor.areas ?? [],
    initialModelColors: floor.modelColors,
    initialDeletedFixtureIds: floor.deletedFixtureIds,
  });

  React.useEffect(() => {
    onEditor(editor);
  });

  return null;
}

async function mountEditorHarness(
  createContainer: () => Element,
  initialProjectId: string,
  initialFloorId: string,
): Promise<HarnessControls> {
  const container = createContainer();
  const root: Root = createRoot(container);
  let latestEditor: UseEditorResult | null = null;
  let latestProject: Project | undefined;
  let activeProjectId = initialProjectId;
  let activeFloorId = initialFloorId;

  const renderTree = async () => {
    await act(async () => {
      root.render(
        <EditorProbe
          projectId={activeProjectId}
          floorId={activeFloorId}
          onEditor={(ed) => {
            latestEditor = ed;
          }}
          onProject={(proj) => {
            latestProject = proj;
          }}
        />,
      );
    });
  };

  await renderTree();

  return {
    getEditor: () => {
      if (!latestEditor) throw new Error("Editor not mounted");
      return latestEditor;
    },
    getProject: () => latestProject,
    switchFloor: async (nextFloorId: string) => {
      if (latestEditor && nextFloorId !== activeFloorId) {
        await act(async () => {
          latestEditor!.flushAutosave();
        });
      }
      activeFloorId = nextFloorId;
      await renderTree();
    },
    createAndSwitchFloor: async (name: string) => {
      const newFloor = buildFloor(name);
      await act(async () => {
        latestEditor?.flushAutosave();
        updateProject(activeProjectId, (current) => ({
          ...current,
          floors: [...(current.floors ?? []), newFloor],
        }));
      });
      activeFloorId = newFloor.id;
      await renderTree();
      return newFloor.id;
    },
    switchProjectAndFloor: async (nextProjectId: string, nextFloorId: string) => {
      await act(async () => {
        latestEditor?.flushAutosave();
      });
      activeProjectId = nextProjectId;
      activeFloorId = nextFloorId;
      await renderTree();
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

function getTestCatalogEntries(): FixtureCatalogEntry[] {
  return FIXTURE_CATALOG.slice(0, 4);
}

describe("Multi-Floor Fixture Data Isolation & Persistence Regression Suite", () => {
  let dom: ReturnType<typeof installMinimalDom>;
  const origWindow = (globalThis as unknown as { window?: unknown }).window;
  const origDocument = (globalThis as unknown as { document?: unknown }).document;

  beforeEach(() => {
    vi.useFakeTimers();
    cloudEnabled = true;
    mockDb.projects.length = 0;
    mockDb.floors.length = 0;
    mockDb.drawings.length = 0;
    mockDb.fixtures.length = 0;
    mockDb.failFixtureUpsert = false;
    mockDb.failFixtureSelect = false;
    mockDb.syncDelayMs = 0;
    dom = installMinimalDom();
    editorHistoryManager.clearAll();
    resetProjectStoreForTesting();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    editorHistoryManager.clearAll();
    resetProjectStoreForTesting();
    (globalThis as unknown as { window?: unknown }).window = origWindow;
    (globalThis as unknown as { document?: unknown }).document = origDocument;
  });

  async function placeFixturesOnActiveFloor(
    harness: HarnessControls,
    count: number,
    entryIndex = 0,
    xStart = 100,
  ): Promise<string[]> {
    const entries = getTestCatalogEntries();
    const entry = entries[entryIndex % entries.length];
    const ids: string[] = [];
    for (let i = 0; i < count; i++) {
      await act(async () => {
        const id = harness.getEditor().placeFixture(entry, {
          x: xStart + i * 25,
          y: 120 + (i % 4) * 30,
        });
        ids.push(id);
      });
    }
    return ids;
  }

  it("Tests A, B, C: preserves 20 / 15 / 12 fixtures across Floor 1, 2, 3 creation and repeated switching", async () => {
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Tower A", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);

    // ── Test A: Floor 1 -> 20 fixtures -> autosave -> create Floor 2 ──
    await placeFixturesOnActiveFloor(harness, 20, 0, 100);
    // Also add an annotation on Floor 1 to verify all floor content stays isolated
    const floor1Text: AreaShape = {
      id: "area_f1_text",
      type: "text",
      x: 50,
      y: 50,
      width: 120,
      height: 30,
      text: "Floor 1 Lobby",
      fontSize: 16,
      color: "#000000",
      opacity: 1,
    };
    await act(async () => {
      harness.getEditor().addArea(floor1Text, "Add Floor 1 Text");
    });

    // Allow autosave debounce to flush
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    await waitForPendingSync(project.id);

    const floor2Id = await harness.createAndSwitchFloor("Floor 2");
    expect(harness.getEditor().doc.fixtures).toHaveLength(0);

    // Confirm Floor 1 still has 20 fixtures + its text annotation in active store, and zero localStorage write
    expect(dom.storage.get("lumen.plan.projects.v1")).toBeUndefined();
    const afterFloor2 = getProjectsSnapshotForTesting();
    const savedF1AfterF2 = afterFloor2[0].floors?.find((f) => f.id === floor1.id);
    expect(savedF1AfterF2?.fixtures).toHaveLength(20);
    expect(savedF1AfterF2?.areas).toHaveLength(1);
    expect(savedF1AfterF2?.areas?.[0].text).toBe("Floor 1 Lobby");

    // ── Test B: Add 15 fixtures to Floor 2 -> create Floor 3 ──
    await placeFixturesOnActiveFloor(harness, 15, 1, 200);
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    await waitForPendingSync(project.id);

    const floor3Id = await harness.createAndSwitchFloor("Floor 3");
    expect(harness.getEditor().doc.fixtures).toHaveLength(0);

    const afterFloor3 = getProjectsSnapshotForTesting();
    expect(afterFloor3[0].floors?.find((f) => f.id === floor1.id)?.fixtures).toHaveLength(20);
    expect(afterFloor3[0].floors?.find((f) => f.id === floor2Id)?.fixtures).toHaveLength(15);

    // ── Test C: Add 12 fixtures to Floor 3 -> switch between all 3 floors multiple times ──
    await placeFixturesOnActiveFloor(harness, 12, 2, 300);
    await act(async () => {
      vi.advanceTimersByTime(700);
    });
    await waitForPendingSync(project.id);

    const sequence = [floor1.id, floor2Id, floor3Id, floor2Id, floor1.id, floor3Id, floor1.id];
    const expectedCounts: Record<string, number> = {
      [floor1.id]: 20,
      [floor2Id]: 15,
      [floor3Id]: 12,
    };

    for (const targetFloorId of sequence) {
      await harness.switchFloor(targetFloorId);
      expect(harness.getEditor().doc.fixtures).toHaveLength(expectedCounts[targetFloorId]);
    }

    // Verify Floor 1 annotation remained only on Floor 1
    await harness.switchFloor(floor1.id);
    expect(harness.getEditor().doc.areas).toHaveLength(1);
    await harness.switchFloor(floor2Id);
    expect(harness.getEditor().doc.areas).toHaveLength(0);
    await harness.switchFloor(floor3Id);
    expect(harness.getEditor().doc.areas).toHaveLength(0);

    await harness.unmount();
  });

  it("Test D: persists all 3 floors across simulated browser refresh and cloud reload", async () => {
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Refresh Villa", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);

    const f1Ids = await placeFixturesOnActiveFloor(harness, 20, 0, 100);
    await act(async () => {
      harness.getEditor().updateFixtureProps(f1Ids[0], { rotation: 45, scale: 1.4 });
    });

    const floor2Id = await harness.createAndSwitchFloor("Floor 2");
    await placeFixturesOnActiveFloor(harness, 15, 1, 200);

    const floor3Id = await harness.createAndSwitchFloor("Floor 3");
    await placeFixturesOnActiveFloor(harness, 12, 2, 300);

    await act(async () => {
      harness.getEditor().flushAutosave();
    });
    await waitForPendingSync(project.id);
    await harness.unmount();

    // Verify Supabase mock tables have all 3 floors and 47 fixture instances properly keyed by floor_id
    expect(mockDb.floors).toHaveLength(3);
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor1.id)).toHaveLength(20);
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor2Id)).toHaveLength(15);
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor3Id)).toHaveLength(12);

    // Simulate full browser refresh: clear in-memory caches while preserving localStorage & cloud DB
    const persistedJson = dom.storage.get("lumen.plan.projects.v1")!;
    editorHistoryManager.clearAll();
    resetProjectStoreForTesting();
    dom.storage.set("lumen.plan.projects.v1", persistedJson);

    const reopenedHarness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    expect(reopenedHarness.getEditor().doc.fixtures).toHaveLength(20);
    const editedF1 = reopenedHarness.getEditor().doc.fixtures.find((f) => f.id === f1Ids[0]);
    expect(editedF1?.rotation).toBe(45);
    expect(editedF1?.scale).toBe(1.4);

    await reopenedHarness.switchFloor(floor2Id);
    expect(reopenedHarness.getEditor().doc.fixtures).toHaveLength(15);

    await reopenedHarness.switchFloor(floor3Id);
    expect(reopenedHarness.getEditor().doc.fixtures).toHaveLength(12);

    // Also verify direct cloud fetch returns the exact same per-floor fixture counts
    const cloudProjects = await fetchProjectsFromCloud();
    expect(cloudProjects).toHaveLength(1);
    expect(cloudProjects![0].floors?.find((f) => f.id === floor1.id)?.fixtures).toHaveLength(20);
    expect(cloudProjects![0].floors?.find((f) => f.id === floor2Id)?.fixtures).toHaveLength(15);
    expect(cloudProjects![0].floors?.find((f) => f.id === floor3Id)?.fixtures).toHaveLength(12);

    await reopenedHarness.unmount();
  });

  it("Test E & F: editing a fixture on Floor 2 and deleting a fixture on Floor 1 leaves other floors unchanged", async () => {
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Isolation Check", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);

    const f1Ids = await placeFixturesOnActiveFloor(harness, 20, 0, 100);
    const floor2Id = await harness.createAndSwitchFloor("Floor 2");
    const f2Ids = await placeFixturesOnActiveFloor(harness, 15, 1, 200);
    const floor3Id = await harness.createAndSwitchFloor("Floor 3");
    const f3Ids = await placeFixturesOnActiveFloor(harness, 12, 2, 300);

    // Snapshot Floor 1 & Floor 3 before editing Floor 2
    await harness.switchFloor(floor1.id);
    const f1Before = JSON.stringify(harness.getEditor().doc.fixtures);
    await harness.switchFloor(floor3Id);
    const f3Before = JSON.stringify(harness.getEditor().doc.fixtures);

    // ── Test E: Edit one fixture on Floor 2 ──
    await harness.switchFloor(floor2Id);
    const targetF2Id = f2Ids[3];
    await act(async () => {
      harness.getEditor().updateFixtureProps(targetF2Id, {
        x: 777,
        y: 888,
        rotation: 90,
        scale: 1.75,
        finish: "Black",
      });
    });
    await act(async () => {
      harness.getEditor().flushAutosave();
    });
    await waitForPendingSync(project.id);

    await harness.switchFloor(floor1.id);
    expect(JSON.stringify(harness.getEditor().doc.fixtures)).toBe(f1Before);
    await harness.switchFloor(floor3Id);
    expect(JSON.stringify(harness.getEditor().doc.fixtures)).toBe(f3Before);
    await harness.switchFloor(floor2Id);
    const editedF2 = harness.getEditor().doc.fixtures.find((f) => f.id === targetF2Id);
    expect(editedF2).toMatchObject({ x: 777, y: 888, rotation: 90, scale: 1.75, finish: "Black" });

    // ── Test F: Delete one fixture from Floor 1 ──
    await harness.switchFloor(floor1.id);
    await act(async () => {
      harness.getEditor().setSelection([f1Ids[0]]);
    });
    await act(async () => {
      harness.getEditor().deleteSelection();
    });
    await waitForPendingSync(project.id);

    expect(harness.getEditor().doc.fixtures).toHaveLength(19);
    expect(harness.getEditor().doc.fixtures.some((f) => f.id === f1Ids[0])).toBe(false);

    await harness.switchFloor(floor2Id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(15);
    expect(harness.getEditor().doc.fixtures.find((f) => f.id === targetF2Id)?.x).toBe(777);

    await harness.switchFloor(floor3Id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(12);
    expect(harness.getEditor().doc.fixtures.map((f) => f.id)).toEqual(f3Ids);

    await harness.unmount();
  });

  it("Test G: rapid floor switching while autosave & cloud sync are pending causes zero cross-floor overwrites", async () => {
    mockDb.syncDelayMs = 25;
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Rapid Switch Project", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);

    // Place 20 fixtures on Floor 1 WITHOUT waiting for the 600ms autosave timer
    await placeFixturesOnActiveFloor(harness, 20, 0, 100);
    // Immediately create Floor 2 while autosave timer is still pending!
    const floor2Id = await harness.createAndSwitchFloor("Floor 2");

    // Place 15 fixtures on Floor 2 and immediately create Floor 3 without waiting!
    await placeFixturesOnActiveFloor(harness, 15, 1, 200);
    const floor3Id = await harness.createAndSwitchFloor("Floor 3");

    // Place 12 fixtures on Floor 3 and immediately rapid-switch back and forth
    await placeFixturesOnActiveFloor(harness, 12, 2, 300);

    // Trigger an overlapping background cloud fetch while switching rapidly
    const bgSyncPromise = triggerBackgroundCloudSync();

    await harness.switchFloor(floor1.id);
    // Add 1 more edit on Floor 1 then immediately switch before autosave timer fires
    await act(async () => {
      harness.getEditor().updateFixtureProps(harness.getEditor().doc.fixtures[0].id, {
        cct: "4000K",
      });
    });
    await harness.switchFloor(floor2Id);
    await harness.switchFloor(floor3Id);
    await harness.switchFloor(floor1.id);

    // Advance timers & flush async cloud syncs
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });
    await vi.runAllTimersAsync();
    await waitForPendingSync(project.id);
    await bgSyncPromise;

    await harness.switchFloor(floor1.id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(20);
    expect(harness.getEditor().doc.fixtures[0].cct).toBe("4000K");

    await harness.switchFloor(floor2Id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(15);

    await harness.switchFloor(floor3Id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(12);

    await harness.unmount();
  });

  it("Test H: maintains strict isolation across multiple projects without cross-project fixture leakage", async () => {
    const fA1 = buildFloor("Alpha F1");
    const projA = addProject({ name: "Project Alpha", client: "A", notes: "" });
    updateProject(projA.id, (p) => ({ ...p, floors: [fA1] }));

    const fB1 = buildFloor("Beta F1");
    const projB = addProject({ name: "Project Beta", client: "B", notes: "" });
    updateProject(projB.id, (p) => ({ ...p, floors: [fB1] }));

    const harness = await mountEditorHarness(dom.createContainer, projA.id, fA1.id);
    await placeFixturesOnActiveFloor(harness, 7, 0, 50);
    const fA2Id = await harness.createAndSwitchFloor("Alpha F2");
    await placeFixturesOnActiveFloor(harness, 5, 1, 150);

    // Switch to Project Beta Floor 1 and add 9 fixtures
    await harness.switchProjectAndFloor(projB.id, fB1.id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(0);
    await placeFixturesOnActiveFloor(harness, 9, 2, 250);
    const fB2Id = await harness.createAndSwitchFloor("Beta F2");
    await placeFixturesOnActiveFloor(harness, 3, 3, 350);

    await act(async () => {
      harness.getEditor().flushAutosave();
    });
    await waitForPendingSync();

    // Switch back and verify both projects retained exact isolated counts
    await harness.switchProjectAndFloor(projA.id, fA1.id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(7);
    await harness.switchFloor(fA2Id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(5);

    await harness.switchProjectAndFloor(projB.id, fB1.id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(9);
    await harness.switchFloor(fB2Id);
    expect(harness.getEditor().doc.fixtures).toHaveLength(3);

    await harness.unmount();
  });

  it("Test I: Supabase partial failure & transient fixture read error never overwrite local fixtures with empty arrays", async () => {
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Resilience Project", client: "Client", notes: "" });
    const updated1 = updateProject(project.id, (p) => ({
      ...p,
      floors: [
        {
          ...floor1,
          areas: [
            {
              id: "zone_1",
              type: "rectangle",
              x: 10,
              y: 10,
              width: 100,
              height: 100,
              color: "#82A066",
              opacity: 0.2,
            },
          ],
          fixtures: [
            {
              id: "fx_res_1",
              typeId: FIXTURE_CATALOG[0].id,
              model: FIXTURE_CATALOG[0].model,
              wattage: 7,
              finish: "White",
              cct: "3000K",
              color: "#82A066",
              symbol: "downlight",
              x: 100,
              y: 100,
            },
          ],
        },
      ],
    }))!;

    // 1. Simulate fixture_instances upsert failure during syncProjectToCloudWithResult
    mockDb.failFixtureUpsert = true;
    const failedSync = await syncProjectToCloudWithResult(updated1);
    expect(failedSync.success).toBe(false);

    // Even if projects row was pre-created for FK, cloud revision MUST NOT exceed local revision
    const storedNotes = JSON.parse(String(mockDb.projects[0].notes));
    expect(storedNotes.revision).toBeLessThanOrEqual(updated1.revision ?? 0);

    // Background cloud sync must NOT overwrite active fixtures when cloud failed partway
    queueProjectCloudSync(updated1);
    await triggerBackgroundCloudSync();
    const afterBg = getProjectsSnapshotForTesting();
    expect(afterBg[0].floors?.[0].fixtures).toHaveLength(1);
    expect(afterBg[0].floors?.[0].areas).toHaveLength(1);

    // 2. Now succeed sync, then simulate a transient fixture_instances SELECT error during fetchProjectsFromCloud
    mockDb.failFixtureUpsert = false;
    await waitForPendingSync(project.id);

    mockDb.failFixtureSelect = true;
    const failedFetch = await fetchProjectsFromCloud();
    expect(failedFetch).toBeNull();

    await triggerBackgroundCloudSync();
    const afterFailedFetch = getProjectsSnapshotForTesting();
    expect(afterFailedFetch[0].floors?.[0].fixtures).toHaveLength(1);
  });

  it("Test J: alignFixtures and distributeFixtures preserve areas, modelColors, and planRotation", () => {
    const doc: EditorDoc = {
      fixtures: [
        {
          id: "fx_1",
          typeId: "dl",
          model: "DL",
          wattage: 7,
          finish: "White",
          cct: "3000K",
          color: "#82A066",
          symbol: "downlight",
          x: 100,
          y: 120,
        },
        {
          id: "fx_2",
          typeId: "dl",
          model: "DL",
          wattage: 7,
          finish: "White",
          cct: "3000K",
          color: "#82A066",
          symbol: "downlight",
          x: 200,
          y: 180,
        },
        {
          id: "fx_3",
          typeId: "dl",
          model: "DL",
          wattage: 7,
          finish: "White",
          cct: "3000K",
          color: "#82A066",
          symbol: "downlight",
          x: 260,
          y: 220,
        },
      ],
      areas: [
        {
          id: "txt_1",
          type: "text",
          x: 40,
          y: 40,
          width: 100,
          height: 24,
          text: "Dining",
          fontSize: 16,
          color: "#000000",
          opacity: 1,
        },
      ],
      modelColors: { "dl::7": { hex: "#82A066", paletteIndex: 1 } },
      planRotation: 90,
      deletedFixtureIds: ["fx_old"],
    };

    const aligned = alignFixtures(doc, ["fx_1", "fx_2"], "top");
    expect(aligned.areas).toHaveLength(1);
    expect(aligned.modelColors).toEqual(doc.modelColors);
    expect(aligned.planRotation).toBe(90);
    expect(aligned.deletedFixtureIds).toEqual(["fx_old"]);

    const distributed = distributeFixtures(aligned, ["fx_1", "fx_2", "fx_3"], "horizontal");
    expect(distributed.areas).toHaveLength(1);
    expect(distributed.modelColors).toEqual(doc.modelColors);
    expect(distributed.planRotation).toBe(90);
    expect(distributed.deletedFixtureIds).toEqual(["fx_old"]);
  });

  it("Test K: isolates floor state even when useEditor floorId changes without a React key remount", async () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const project = addProject({ name: "No-Key Scope Test", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1, floor2] }));

    function DirectScopeProbe({
      activeFloorId,
      onEditor,
    }: {
      activeFloorId: string;
      onEditor: (ed: UseEditorResult) => void;
    }) {
      const { projects } = useProjects();
      const proj = projects.find((p) => p.id === project.id)!;
      const fl = proj.floors!.find((f) => f.id === activeFloorId)!;
      // Intentionally NO key={fl.id} here to test useEditor's internal scope isolation
      const ed = useEditor({
        project: proj,
        floorId: fl.id,
        floorName: fl.name,
        initialFixtures: fl.fixtures,
        initialAreas: fl.areas ?? [],
      });
      React.useEffect(() => {
        onEditor(ed);
      });
      return null;
    }

    const container = dom.createContainer();
    const root = createRoot(container);
    let latestEd: UseEditorResult | null = null;

    await act(async () => {
      root.render(
        <DirectScopeProbe
          activeFloorId={floor1.id}
          onEditor={(ed) => {
            latestEd = ed;
          }}
        />,
      );
    });

    for (let i = 0; i < 4; i++) {
      await act(async () => {
        latestEd!.placeFixture(FIXTURE_CATALOG[0], { x: 100 + i * 20, y: 100 });
      });
    }
    expect(latestEd!.doc.fixtures).toHaveLength(4);

    // Switch floorId directly without unmounting
    await act(async () => {
      root.render(
        <DirectScopeProbe
          activeFloorId={floor2.id}
          onEditor={(ed) => {
            latestEd = ed;
          }}
        />,
      );
    });

    expect(latestEd!.doc.fixtures).toHaveLength(0);
    await act(async () => {
      latestEd!.placeFixture(FIXTURE_CATALOG[1], { x: 300, y: 300 });
    });
    expect(latestEd!.doc.fixtures).toHaveLength(1);

    // Switch back to Floor 1
    await act(async () => {
      root.render(
        <DirectScopeProbe
          activeFloorId={floor1.id}
          onEditor={(ed) => {
            latestEd = ed;
          }}
        />,
      );
    });
    expect(latestEd!.doc.fixtures).toHaveLength(4);

    await act(async () => {
      root.unmount();
    });
  });

  it("Test L: deleting a floor does not allow unmount flushSave to resurrect the deleted floor", async () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const project = addProject({ name: "Delete Safety", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1, floor2] }));

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor2.id);
    await placeFixturesOnActiveFloor(harness, 3, 0, 100);

    // Delete Floor 2 while it has unsaved fixtures, then unmount
    await act(async () => {
      const current = harness.getProject()!;
      const res = deleteFloor(current, floor2.id);
      updateProject(project.id, () => res.updatedProject);
    });

    await harness.unmount();

    const stored = getProjectsSnapshotForTesting();
    expect(stored[0].floors).toHaveLength(1);
    expect(stored[0].floors?.[0].id).toBe(floor1.id);
    expect(dom.storage.get("lumen.plan.projects.v1")).toBeUndefined();
  });

  it("Test M: preserves exact fixture coordinates & counts when returning to Floor 1 after Floor 2 edits and background cloud sync", async () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const project = addProject({ name: "Return Floor Coords", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1, floor2] }));
    await waitForPendingSync(project.id);

    // 1. Place fixtures at exact coordinates on Floor 1
    let harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    const id1 = await act(async () =>
      harness.getEditor()!.placeFixture(FIXTURE_CATALOG[0], { x: 123.45, y: 456.78 }),
    );
    const id2 = await act(async () =>
      harness.getEditor()!.placeFixture(FIXTURE_CATALOG[1], { x: 789.12, y: 234.56 }),
    );
    await act(async () => {
      harness.getEditor()!.flushAutosave();
    });
    await harness.unmount();

    // 2. Switch to Floor 2, place fixtures, and run background cloud sync (simulating focus/realtime)
    harness = await mountEditorHarness(dom.createContainer, project.id, floor2.id);
    await placeFixturesOnActiveFloor(harness, 4, 200, 300);
    await act(async () => {
      harness.getEditor()!.flushAutosave();
    });
    await waitForPendingSync(project.id);
    await triggerBackgroundCloudSync();
    await harness.unmount();

    // 3. Return to Floor 1 and confirm exact fixtures & coordinates remain unchanged
    harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    const restored = harness.getEditor()!.doc.fixtures;
    expect(restored).toHaveLength(2);
    const f1 = restored.find((f) => f.id === id1);
    const f2 = restored.find((f) => f.id === id2);
    expect(f1).toBeDefined();
    expect(f2).toBeDefined();
    expect(f1!.x).toBe(123.45);
    expect(f1!.y).toBe(456.78);
    expect(f2!.x).toBe(789.12);
    expect(f2!.y).toBe(234.56);
    await harness.unmount();
  });

  it("Test N: stale cloud sync with server clock ahead never overwrites pending local fixtures", async () => {
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Delayed Cloud Sync", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));
    await waitForPendingSync(project.id);

    // 1. Place 3 fixtures and sync to cloud
    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    await placeFixturesOnActiveFloor(harness, 3, 100, 100);
    await act(async () => {
      harness.getEditor()!.flushAutosave();
    });
    await waitForPendingSync(project.id);

    // 2. Simulate subsequent local edit whose cloud write fails (offline / transient error)
    //    while cloud still holds older 3 fixtures at the SAME revision and a FUTURE server timestamp.
    const currentRev = harness.getProject()!.revision ?? 1;
    if (mockDb.projects[0]) {
      const notesObj = JSON.parse(String(mockDb.projects[0].notes));
      notesObj.revision = currentRev + 1;
      mockDb.projects[0].notes = JSON.stringify(notesObj);
      mockDb.projects[0].updated_at = "2099-01-01T00:00:00.000Z";
    }
    mockDb.failFixtureUpsert = true;

    await act(async () => {
      harness.getEditor()!.placeFixture(FIXTURE_CATALOG[0], { x: 555, y: 666 });
    });
    await act(async () => {
      harness.getEditor()!.flushAutosave();
    });
    await waitForPendingSync(project.id);
    expect(harness.getEditor()!.doc.fixtures).toHaveLength(4);

    // 3. Background cloud sync fires ("after some time") while cloud has future updated_at & same revision
    await act(async () => {
      await triggerBackgroundCloudSync();
    });

    // All 4 fixtures MUST remain intact on Floor 1!
    expect(harness.getEditor()!.doc.fixtures).toHaveLength(4);
    expect(harness.getProject()!.floors![0].fixtures).toHaveLength(4);

    mockDb.failFixtureUpsert = false;
    await harness.unmount();
  });

  it("Test O: changing a fixture or updating its wattage shifts through the 20 predefined colors sequentially", async () => {
    const { FIXED_20_PALETTE } = await import("@/lib/editor/palette");
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Sequential Color Shift", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    const entryA = FIXTURE_CATALOG[0];
    const entryB = FIXTURE_CATALOG[1];

    let fxId = "";
    await act(async () => {
      fxId = harness.getEditor()!.placeFixture(entryA, { x: 100, y: 100 }, { wattage: 7 });
    });

    // Starts at Color 1
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(1);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);

    // 1. Update wattage 7W -> 10W -> shifts to Color 2
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxId, { wattage: 10 });
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(2);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[1].hex);

    // 2. Update wattage 10W -> 14W -> shifts to Color 3
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxId, { wattage: 14 });
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(3);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[2].hex);

    // 3. Update wattage back 14W -> 7W -> continues shifting sequentially to Color 4 (never backward to 1)
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxId, { wattage: 7 });
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(4);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[3].hex);

    // 4. Change fixture model/typeId without changing wattage -> shifts to Color 5
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxId, {
        typeId: entryB.id,
        model: entryB.model,
        symbol: entryB.symbol,
      });
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(5);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[4].hex);

    // 5. Unrelated property updates (finish, cct, rotation) must NOT shift the color
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxId, { finish: "Black", cct: "4000K", rotation: 45 });
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(5);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[4].hex);

    // 6. Place a second fixture and verify batch selection update skips active colors and advances sequentially
    let fxId2 = "";
    await act(async () => {
      fxId2 = harness.getEditor()!.placeFixture(entryA, { x: 200, y: 200 }, { wattage: 7 });
      harness.getEditor()!.setSelection([fxId, fxId2]);
    });
    const colorBeforeBatch = harness.getEditor()!.doc.fixtures[0].paletteIndex!;
    const color2BeforeBatch = harness.getEditor()!.doc.fixtures[1].paletteIndex!;
    await act(async () => {
      harness.getEditor()!.updateSelectionProps({ wattage: 18 });
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).not.toBe(colorBeforeBatch);
    expect(harness.getEditor()!.doc.fixtures[1].paletteIndex).not.toBe(color2BeforeBatch);

    await harness.unmount();
  });

  it("Test P: paginated cloud fetch and batched fixture upserts preserve >1000 fixtures across floors without truncation", async () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const entry = FIXTURE_CATALOG[0];

    const makeBulkFixtures = (count: number, prefix: string) =>
      Array.from({ length: count }, (_, idx) => ({
        id: `${prefix}-fx-${idx + 1}`,
        typeId: entry.id,
        model: entry.model,
        wattage: entry.wattages?.[0] ?? 7,
        finish: "White",
        cct: "3000K",
        color: "#E06D85",
        symbol: entry.symbol,
        x: 50 + (idx % 25) * 20,
        y: 50 + Math.floor(idx / 25) * 20,
        rotation: 0,
        scale: 1,
        isAutomated: false,
      }));

    const project = addProject({ name: "Large Project >1000", client: "Client", notes: "" });
    await waitForPendingSync(project.id);
    const bulkProject: Project = {
      ...project,
      floors: [
        { ...floor1, fixtures: makeBulkFixtures(600, "f1") },
        { ...floor2, fixtures: makeBulkFixtures(550, "f2") },
      ],
    };

    const syncRes = await syncProjectToCloudWithResult(bulkProject);
    expect(syncRes.success).toBe(true);
    expect(mockDb.fixtures).toHaveLength(1150);

    // Fetch back via fetchProjectsFromCloud which must paginate beyond PostgREST's 1000-row cap
    const fetched = await fetchProjectsFromCloud();
    expect(fetched).not.toBeNull();
    const fetchedProj = fetched!.find((p) => p.id === project.id);
    expect(fetchedProj).toBeDefined();
    expect(fetchedProj!.floors).toHaveLength(2);
    expect(fetchedProj!.floors![0].fixtures).toHaveLength(600);
    expect(fetchedProj!.floors![1].fixtures).toHaveLength(550);
  });

  it("Test Q: transient cloud sync error never deletes existing rows, resists stale overwrite, and recovers automatically on backoff retry", async () => {
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Transient Failure Safety", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));
    await waitForPendingSync(project.id);

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    const fxIds = await placeFixturesOnActiveFloor(harness, 3, 120, 140);
    await act(async () => {
      await harness.getEditor()!.flushAndWaitForSave!();
    });
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor1.id)).toHaveLength(3);

    // Simulate network failure while user deletes 1 fixture and places a 4th fixture
    mockDb.failFixtureUpsert = true;
    await act(async () => {
      harness.getEditor()!.setSelection([fxIds[0]]);
    });
    await act(async () => {
      harness.getEditor()!.deleteSelection();
      harness.getEditor()!.placeFixture(FIXTURE_CATALOG[0], { x: 420, y: 520 });
    });
    await waitForPendingSync(project.id);

    // Sync failed -> existing cloud rows were NOT prematurely deleted & pendingSync remains active
    expect(getPendingSyncProjectIds().has(project.id)).toBe(true);
    expect(getProjectSyncStatus(project.id).status).toBe("error");
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor1.id)).toHaveLength(3);
    expect(harness.getEditor()!.doc.fixtures).toHaveLength(3);

    // Direct cloud fetch / background sync while pending MUST NOT discard local unsynced fixtures
    await act(async () => {
      await fetchAndAdoptCloudProject(project.id);
      await triggerBackgroundCloudSync();
    });
    expect(harness.getEditor()!.doc.fixtures).toHaveLength(3);
    expect(getPendingSyncProjectIds().has(project.id)).toBe(true);

    // Cloud recovers -> automatic 2s exponential backoff timer fires without manual action and saves all 3 fixtures
    mockDb.failFixtureUpsert = false;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    await waitForPendingSync(project.id);
    expect(getProjectSyncStatus(project.id).status).toBe("synced");
    expect(getPendingSyncProjectIds().has(project.id)).toBe(false);
    const cloudAfter = mockDb.fixtures.filter((f) => f.floor_id === floor1.id);
    expect(cloudAfter).toHaveLength(3);
    expect(cloudAfter.some((f) => f.id === fxIds[0])).toBe(false);

    await harness.unmount();
  });

  it("Test R: flushAndWaitForSave completes delayed Supabase writes before floor switch and blocks/recovers on failure", async () => {
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const project = addProject({ name: "Coordinated Floor Switch", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1, floor2] }));
    await waitForPendingSync(project.id);

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);

    // Introduce network latency (delay before project row commits under fake timers)
    mockDb.syncDelayMs = 30;
    await placeFixturesOnActiveFloor(harness, 5, 100, 100);

    let saveOk: { saved: boolean; error?: string } | undefined;
    await act(async () => {
      const savePromise = harness.getEditor()!.flushAndWaitForSave!();
      await vi.advanceTimersByTimeAsync(200);
      saveOk = await savePromise;
    });
    expect(saveOk?.saved).toBe(true);

    // Immediately after flushAndWaitForSave resolves, all 5 Floor 1 fixtures MUST already exist in cloud DB
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor1.id)).toHaveLength(5);

    // Now switch to Floor 2 and simulate cloud failure before switching back
    mockDb.syncDelayMs = 0;
    await harness.switchFloor(floor2.id);
    expect(harness.getEditor()!.doc.fixtures).toHaveLength(0);

    mockDb.failFixtureUpsert = true;
    await placeFixturesOnActiveFloor(harness, 4, 200, 200);
    const failRes = await act(async () => harness.getEditor()!.flushAndWaitForSave!());
    expect(failRes.saved).toBe(false);
    expect(failRes.error).toBeDefined();

    // All 4 Floor 2 fixtures stay intact in session RAM and all 5 Floor 1 fixtures stay intact in DB
    expect(harness.getEditor()!.doc.fixtures).toHaveLength(4);
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor1.id)).toHaveLength(5);

    // Retry succeeds -> Floor 2 fixtures persist cleanly and Floor 1 remains untouched
    mockDb.failFixtureUpsert = false;
    const retryRes = await act(async () => harness.getEditor()!.flushAndWaitForSave!());
    expect(retryRes.saved).toBe(true);
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor1.id)).toHaveLength(5);
    expect(mockDb.fixtures.filter((f) => f.floor_id === floor2.id)).toHaveLength(4);

    // Switch back to Floor 1 and confirm all 5 fixtures match exact count
    await harness.switchFloor(floor1.id);
    expect(harness.getEditor()!.doc.fixtures).toHaveLength(5);

    await harness.unmount();
  });

  it("Test S: cycles through all 20 predefined colors sequentially (1 -> 20 -> 1) across wattage, label, symbol, and delayed model updates", async () => {
    const { FIXED_20_PALETTE } = await import("@/lib/editor/palette");
    const floor1 = buildFloor("Floor 1");
    const project = addProject({ name: "Full 20-Color Sequence", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1] }));
    await waitForPendingSync(project.id);

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    const entryA = FIXTURE_CATALOG[0];

    let fxId = "";
    await act(async () => {
      fxId = harness.getEditor()!.placeFixture(entryA, { x: 100, y: 100 }, { wattage: 7 });
    });

    // Starts at Color 1
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(1);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[0].hex);

    // Step through 2..20 and wrap back to 1 one color after another
    for (let step = 2; step <= 21; step++) {
      const expectedIndex = ((step - 1) % FIXED_20_PALETTE.length) + 1;
      await act(async () => {
        harness.getEditor()!.updateFixtureProps(fxId, { wattage: step * 5 });
      });
      const current = harness.getEditor()!.doc.fixtures[0];
      expect(current.paletteIndex).toBe(expectedIndex);
      expect(current.color).toBe(FIXED_20_PALETTE[expectedIndex - 1].hex);
      expect(current.wattageLabel).toBeUndefined();
    }

    // Changing fixture symbol shifts from Color 1 -> Color 2
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxId, { symbol: "magnetic_track" });
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(2);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[1].hex);

    // Rapid coalesced Model typing shifts once (Color 2 -> Color 3)
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxId, { model: "CUSTOM A" }, `props:${fxId}:model`);
      harness.getEditor()!.updateFixtureProps(fxId, { model: "CUSTOM AB" }, `props:${fxId}:model`);
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(3);

    // After coalesce window expires, a new Model rename advances to Color 4
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
      harness.getEditor()!.updateFixtureProps(fxId, { model: "CUSTOM XYZ" }, `props:${fxId}:model`);
    });
    expect(harness.getEditor()!.doc.fixtures[0].paletteIndex).toBe(4);
    expect(harness.getEditor()!.doc.fixtures[0].color).toBe(FIXED_20_PALETTE[3].hex);

    await harness.unmount();
  });

  it("Test T: preserves fixture drawing colours across floor switches, project switches, unrelated edits, Supabase reload, and exports", async () => {
    const {
      buildFinalPageContentFromProject,
      buildLegendItemsFromFinalContent,
      reconcileFinalPageContentWithProject,
    } = await import("@/lib/export/final-page-types");
    const { DEFAULT_LIBRARY_FIXTURES } = await import("@/lib/fixtures/library");

    const entries = getTestCatalogEntries();
    const p1f1 = buildFloor("Floor 1");
    const p1f2 = buildFloor("Floor 2");
    const p1 = addProject({ name: "Color Stability P1", client: "Client", notes: "" });
    updateProject(p1.id, (p) => ({ ...p, floors: [p1f1, p1f2] }));
    await waitForPendingSync(p1.id);

    const p2f1 = buildFloor("P2 Floor 1");
    const p2 = addProject({ name: "Color Stability P2", client: "Client", notes: "" });
    updateProject(p2.id, (p) => ({ ...p, floors: [p2f1] }));
    await waitForPendingSync(p2.id);

    const harness = await mountEditorHarness(dom.createContainer, p1.id, p1f1.id);

    let fx1Id = "";
    let fx2Id = "";
    await act(async () => {
      fx1Id = harness.getEditor()!.placeFixture(entries[0], { x: 100, y: 100 }, { wattage: 7 });
      fx2Id = harness.getEditor()!.placeFixture(entries[1], { x: 200, y: 100 }, { wattage: 10 });
    });

    const c1Before = harness.getEditor()!.doc.fixtures.find((f) => f.id === fx1Id)!.color;
    const c2Before = harness.getEditor()!.doc.fixtures.find((f) => f.id === fx2Id)!.color;

    // Unrelated edits (position, finish, cct, rotation, scale) MUST NEVER change drawing color
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fx1Id, {
        x: 350,
        y: 280,
        finish: "Black",
        cct: "4000K",
        rotation: 90,
        scale: 1.5,
      });
    });
    expect(harness.getEditor()!.doc.fixtures.find((f) => f.id === fx1Id)!.color).toBe(c1Before);
    expect(harness.getEditor()!.doc.fixtures.find((f) => f.id === fx2Id)!.color).toBe(c2Before);

    // Switch to Floor 2 and place another fixture
    await harness.switchFloor(p1f2.id);
    let f2FxId = "";
    await act(async () => {
      f2FxId = harness.getEditor()!.placeFixture(entries[2], { x: 150, y: 150 });
    });
    const c3Before = harness.getEditor()!.doc.fixtures.find((f) => f.id === f2FxId)!.color;

    // Switch to Project 2 and back -> colors must stay identical
    await harness.switchProjectAndFloor(p2.id, p2f1.id);
    await act(async () => {
      harness.getEditor()!.placeFixture(entries[0], { x: 120, y: 120 });
    });
    await harness.switchProjectAndFloor(p1.id, p1f1.id);
    expect(harness.getEditor()!.doc.fixtures.find((f) => f.id === fx1Id)!.color).toBe(c1Before);
    expect(harness.getEditor()!.doc.fixtures.find((f) => f.id === fx2Id)!.color).toBe(c2Before);

    await act(async () => {
      await harness.getEditor()!.flushAndWaitForSave!();
    });
    await harness.unmount();

    // Simulate reload from Supabase Cloud
    const reloaded = await fetchProjectsFromCloud();
    const reloadedP1 = reloaded!.find((p) => p.id === p1.id)!;
    expect(reloadedP1.floors![0].fixtures.find((f) => f.id === fx1Id)!.color).toBe(c1Before);
    expect(reloadedP1.floors![0].fixtures.find((f) => f.id === fx2Id)!.color).toBe(c2Before);
    expect(reloadedP1.floors![1].fixtures.find((f) => f.id === f2FxId)!.color).toBe(c3Before);

    // Verify Fixture Legend & Final Page Schedule match editor colors identically
    const libMap = new Map(DEFAULT_LIBRARY_FIXTURES.map((f) => [f.id, f]));
    const finalContent = await buildFinalPageContentFromProject(reloadedP1, libMap);
    const legendF1 = buildLegendItemsFromFinalContent(
      finalContent,
      reloadedP1,
      reloadedP1.floors![0],
      libMap,
    );
    expect(legendF1.find((item) => item.model === entries[0].model)?.color).toBe(c1Before);
    expect(legendF1.find((item) => item.model === entries[1].model)?.color).toBe(c2Before);

    // Mutate wattage of fx1 -> only fx1 shifts color; fx2 unchanged; export reconciliation syncs new color
    const harnessReloaded = await mountEditorHarness(dom.createContainer, p1.id, p1f1.id);
    await act(async () => {
      harnessReloaded.getEditor()!.updateFixtureProps(fx1Id, { wattage: 14 });
    });
    const c1AfterWattage = harnessReloaded.getEditor()!.doc.fixtures.find((f) => f.id === fx1Id)!.color;
    expect(c1AfterWattage).not.toBe(c1Before);
    expect(harnessReloaded.getEditor()!.doc.fixtures.find((f) => f.id === fx2Id)!.color).toBe(c2Before);

    const projectAfterEdit: Project = {
      ...reloadedP1,
      floors: [
        {
          ...reloadedP1.floors![0],
          fixtures: harnessReloaded.getEditor()!.doc.fixtures,
        },
        reloadedP1.floors![1],
      ],
      finalPageContent: finalContent,
    };
    const reconciledFinal = await reconcileFinalPageContentWithProject(
      projectAfterEdit,
      libMap,
      finalContent,
    );
    const updatedLegend = buildLegendItemsFromFinalContent(
      reconciledFinal,
      projectAfterEdit,
      projectAfterEdit.floors![0],
      libMap,
    );
    expect(updatedLegend.find((item) => item.model === entries[0].model)?.color).toBe(c1AfterWattage);
    expect(updatedLegend.find((item) => item.model === entries[1].model)?.color).toBe(c2Before);

    await harnessReloaded.unmount();
  });

  it("Test U: follows strict last-assigned sequence across add, wattage edit, replace, floor switches, and cloud reload (A->1, B->2, C->3, B watt->4, D->5, A watt->6)", async () => {
    const { FIXED_20_PALETTE } = await import("@/lib/editor/palette");
    const entries = getTestCatalogEntries();
    const entryD = FIXTURE_CATALOG[4];
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const project = addProject({ name: "Strict Sequence Spec", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1, floor2] }));
    await waitForPendingSync(project.id);

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);

    let fxA = "";
    let fxB = "";
    let fxC = "";
    await act(async () => {
      // 1. Fixture A added -> Colour 1
      fxA = harness.getEditor()!.placeFixture(entries[0], { x: 100, y: 100 }, { wattage: 7 });
      // 2. Fixture B added -> Colour 2
      fxB = harness.getEditor()!.placeFixture(entries[1], { x: 200, y: 100 }, { wattage: 10 });
      // 3. Fixture C added -> Colour 3
      fxC = harness.getEditor()!.placeFixture(entries[2], { x: 300, y: 100 }, { wattage: 12 });
    });

    const getColorIdx = (id: string) =>
      harness.getEditor()!.doc.fixtures.find((f) => f.id === id)?.paletteIndex;

    expect(getColorIdx(fxA)).toBe(1);
    expect(getColorIdx(fxB)).toBe(2);
    expect(getColorIdx(fxC)).toBe(3);

    // 4. Fixture B wattage changed -> Colour 4 (unrelated A=1, C=3 unchanged)
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxB, { wattage: 18 });
    });
    expect(getColorIdx(fxB)).toBe(4);
    expect(getColorIdx(fxA)).toBe(1);
    expect(getColorIdx(fxC)).toBe(3);

    // 5. Fixture D added -> Colour 5 (NEVER falls back to freed Colour 2!)
    let fxD = "";
    await act(async () => {
      fxD = harness.getEditor()!.placeFixture(entryD, { x: 400, y: 100 });
    });
    expect(getColorIdx(fxD)).toBe(5);
    expect(harness.getEditor()!.doc.fixtures.find((f) => f.id === fxD)?.color).toBe(
      FIXED_20_PALETTE[4].hex,
    );

    // 6. Fixture A wattage changed -> Colour 6 (advances past D=5 to 6, NOT backward to 2!)
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxA, { wattage: 15 });
    });
    expect(getColorIdx(fxA)).toBe(6);
    expect(harness.getEditor()!.doc.fixtures.find((f) => f.id === fxA)?.color).toBe(
      FIXED_20_PALETTE[5].hex,
    );

    // 7. Fixture C replaced with another model -> Colour 7
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxC, {
        typeId: entries[3].id,
        model: entries[3].model,
        symbol: entries[3].symbol,
      });
    });
    expect(getColorIdx(fxC)).toBe(7);

    // 8. Switch to Floor 2 and place a brand new fixture -> Colour 8 (preserving Floor 1 colors!)
    await harness.switchFloor(floor2.id);
    let fxF2 = "";
    await act(async () => {
      fxF2 = harness.getEditor()!.placeFixture(FIXTURE_CATALOG[5], { x: 150, y: 150 });
    });
    expect(getColorIdx(fxF2)).toBe(8);

    await act(async () => {
      await harness.getEditor()!.flushAndWaitForSave!();
    });
    await harness.unmount();

    // 9. Reopen after Supabase reload -> all saved colors & colorSequence persist identically
    const cloudProjects = await fetchProjectsFromCloud();
    const cloudProj = cloudProjects!.find((p) => p.id === project.id)!;
    const cloudF1 = cloudProj.floors!.find((f) => f.id === floor1.id)!;
    const cloudF2 = cloudProj.floors!.find((f) => f.id === floor2.id)!;
    expect(cloudF1.fixtures.find((f) => f.id === fxA)!.paletteIndex).toBe(6);
    expect(cloudF1.fixtures.find((f) => f.id === fxB)!.paletteIndex).toBe(4);
    expect(cloudF1.fixtures.find((f) => f.id === fxC)!.paletteIndex).toBe(7);
    expect(cloudF1.fixtures.find((f) => f.id === fxD)!.paletteIndex).toBe(5);
    expect(cloudF2.fixtures.find((f) => f.id === fxF2)!.paletteIndex).toBe(8);
    expect(cloudProj.colorSequence).toBe(8);
  });

  it("Test V: prevents stale modelColors reuse, manual-swatch sequence jump, and deleted-floor sequence regression through Supabase reload", async () => {
    const { FIXED_20_PALETTE } = await import("@/lib/editor/palette");
    const entries = getTestCatalogEntries();
    const entryD = FIXTURE_CATALOG[4];
    const floor1 = buildFloor("Floor 1");
    const floor2 = buildFloor("Floor 2");
    const project = addProject({ name: "Central Sequence Hardening", client: "Client", notes: "" });
    updateProject(project.id, (p) => ({ ...p, floors: [floor1, floor2] }));
    await waitForPendingSync(project.id);

    const harness = await mountEditorHarness(dom.createContainer, project.id, floor1.id);
    const getColorIdx = (id: string) =>
      harness.getEditor()!.doc.fixtures.find((f) => f.id === id)?.paletteIndex;

    // 1. Place Fixture A (7W) -> Colour 1
    let fxA = "";
    await act(async () => {
      fxA = harness.getEditor()!.placeFixture(entries[0], { x: 100, y: 100 }, { wattage: 7 });
    });
    expect(getColorIdx(fxA)).toBe(1);

    // 2. Apply manual Swatch 18 to Fixture A -> must NOT corrupt automatic sequence beyond 1
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxA, { color: FIXED_20_PALETTE[17].hex });
    });
    expect(getColorIdx(fxA)).toBe(18);
    expect(harness.getEditor()!.doc.colorSequence).toBe(1);

    // 3. Place Fixture B (10W) -> Colour 2 (NOT 19!)
    let fxB = "";
    await act(async () => {
      fxB = harness.getEditor()!.placeFixture(entries[1], { x: 200, y: 100 }, { wattage: 10 });
    });
    expect(getColorIdx(fxB)).toBe(2);

    // 4. Change Fixture B wattage 10W -> 18W -> Colour 3 (pruning abandoned 10W key)
    await act(async () => {
      harness.getEditor()!.updateFixtureProps(fxB, { wattage: 18 });
    });
    expect(getColorIdx(fxB)).toBe(3);

    // 5. Add a new Fixture B at previously abandoned 10W -> advances to Colour 4 (never backward to 2!)
    let fxB10Again = "";
    await act(async () => {
      fxB10Again = harness.getEditor()!.placeFixture(entries[1], { x: 250, y: 100 }, { wattage: 10 });
    });
    expect(getColorIdx(fxB10Again)).toBe(4);

    // 6. Delete Fixture A completely, then add Fixture A again -> advances to Colour 5 (never backward to 1!)
    await act(async () => {
      harness.getEditor()!.setSelection([fxA]);
    });
    await act(async () => {
      harness.getEditor()!.deleteSelection();
    });
    let fxAAgain = "";
    await act(async () => {
      fxAAgain = harness.getEditor()!.placeFixture(entries[0], { x: 120, y: 120 }, { wattage: 7 });
    });
    expect(getColorIdx(fxAAgain)).toBe(5);

    // 7. Switch to Floor 2, add Fixture C -> Colour 6, flush, delete Floor 2, return to Floor 1
    await harness.switchFloor(floor2.id);
    let fxC = "";
    await act(async () => {
      fxC = harness.getEditor()!.placeFixture(entries[2], { x: 150, y: 150 }, { wattage: 12 });
    });
    expect(getColorIdx(fxC)).toBe(6);

    await act(async () => {
      await harness.getEditor()!.flushAndWaitForSave!();
    });

    await harness.switchFloor(floor1.id);
    await act(async () => {
      updateProject(project.id, (p) => ({
        ...p,
        floors: (p.floors ?? []).filter((fl) => fl.id !== floor2.id),
      }));
      await waitForPendingSync(project.id);
    });

    // Placing Fixture D on Floor 1 MUST advance to Colour 7 using central Project.colorSequence (not Floor 1's old 5!)
    let fxD = "";
    await act(async () => {
      fxD = harness.getEditor()!.placeFixture(entryD, { x: 300, y: 300 });
    });
    expect(getColorIdx(fxD)).toBe(7);

    await act(async () => {
      await harness.getEditor()!.flushAndWaitForSave!();
    });
    await harness.unmount();

    // 8. Reload directly from Supabase Cloud and reopen editor -> continues strictly at Colour 8
    const cloudProjects = await fetchProjectsFromCloud();
    const reloaded = cloudProjects!.find((p) => p.id === project.id)!;
    expect(reloaded.colorSequence).toBe(7);

    resetProjectStoreForTesting();
    const adopted = await fetchAndAdoptCloudProject(project.id);
    expect(adopted?.colorSequence).toBe(7);
    const harness2 = await mountEditorHarness(dom.createContainer, reloaded.id, floor1.id);
    let fxNext = "";
    await act(async () => {
      fxNext = harness2.getEditor()!.placeFixture(FIXTURE_CATALOG[5], { x: 400, y: 400 });
    });
    expect(harness2.getEditor()!.doc.fixtures.find((f) => f.id === fxNext)?.paletteIndex).toBe(8);
    await harness2.unmount();
  });
});
