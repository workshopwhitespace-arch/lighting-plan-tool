"use client";

import * as React from "react";
import { EditorStatusBar } from "@/components/editor/editor-status-bar";
import { FixturePalette } from "@/components/editor/fixture-palette";
import { PlanCanvas } from "@/components/editor/plan-canvas";
import { PropertiesPanel } from "@/components/editor/properties-panel";
import { DrawingToolsBar } from "@/components/editor/drawing-tools-bar";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEditor } from "@/hooks/use-editor";
import { updateProject, useProjects } from "@/hooks/use-projects";
import dynamic from "next/dynamic";
import { buildFloor, type Floor, type Project } from "@/lib/projects";
import { getCatalogEntry } from "@/lib/fixtures/catalog";
import {
  RenameFloorDialog,
  DeleteFloorDialog,
} from "@/components/editor/floor-dialogs";
import {
  ArrowLeftIcon,
  LayersIcon,
  PanelLeftOpenIcon,
  PencilIcon,
  PlusIcon,
  Share2Icon,
  Trash2Icon,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

const ExportCenterDialog = dynamic(
  () =>
    import("@/components/export/export-center-dialog").then(
      (mod) => mod.ExportCenterDialog,
    ),
  {
    ssr: false,
    loading: () => (
      <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled>
        <Share2Icon className="size-3.5" /> Export PPTX / PDF
      </Button>
    ),
  },
);

/**
 * Three-panel Lighting Plan Editor: palette (left), SVG workspace (centre),
 * properties inspector (right), with a live-quantity / zoom / save bar on
 * the bottom. Renders full-bleed inside the app shell (opted out of the
 * content-width cap via `data-editor-root` + a `:has()` rule in globals.css).
 */
export function EditorShell({ project, floor }: { project: Project; floor: Floor }) {
  const router = useRouter();
  const { projects } = useProjects();
  const currentProject = projects.find((p) => p.id === project.id) ?? project;

  const editor = useEditor({
    project: currentProject,
    floorId: floor.id,
    floorName: floor.name,
    initialFixtures: floor.fixtures,
    initialBackground: floor.background,
    initialAreas: floor.areas ?? [],
    initialModelColors: floor.modelColors,
    initialDeletedFixtureIds: floor.deletedFixtureIds,
  });
  const savedOpacity = floor.background?.opacity ?? floor.backgroundOpacity;
  const initialOpacity =
    typeof savedOpacity === "number" && !Number.isNaN(savedOpacity)
      ? (savedOpacity <= 1 ? Math.round(savedOpacity * 100) : Math.round(savedOpacity))
      : 100;

  const [prevFloorId, setPrevFloorId] = React.useState(floor.id);
  const [backgroundOpacity, setBackgroundOpacity] = React.useState(initialOpacity);

  if (prevFloorId !== floor.id) {
    setPrevFloorId(floor.id);
    setBackgroundOpacity(initialOpacity);
  }

  const handleBackgroundOpacityChange = React.useCallback(
    (newOpacity: number) => {
      setBackgroundOpacity(newOpacity);
      if (editor.setBackgroundOpacity) {
        editor.setBackgroundOpacity(newOpacity);
      }
      const normalized = newOpacity > 1 ? newOpacity / 100 : newOpacity;
      updateProject(project.id, (current) => {
        const floors = current.floors ?? [];
        const index = floors.findIndex((f) => f.id === floor.id);
        if (index < 0) return current;
        const currentFloor = floors[index];
        const nextBg = currentFloor.background
          ? {
            ...currentFloor.background,
            opacity: normalized,
          }
          : undefined;
        const nextFloors = [...floors];
        nextFloors[index] = {
          ...currentFloor,
          background: nextBg,
          backgroundOpacity: normalized,
        };
        return {
          ...current,
          updatedAt: new Date().toISOString(),
          floors: nextFloors,
        };
      });
    },
    [editor, floor.id, project.id],
  );
  const [activeAreaColor, setActiveAreaColor] = React.useState<string>("#2563EB");
  const [activeAreaOpacity, setActiveAreaOpacity] = React.useState<number>(0.18);
  const [leftSidebarOpen, setLeftSidebarOpen] = React.useState(true);
  const [renameFloorOpen, setRenameFloorOpen] = React.useState(false);
  const [deleteFloorOpen, setDeleteFloorOpen] = React.useState(false);

  const activeEntry = editor.activeTypeId
    ? getCatalogEntry(editor.activeTypeId) ?? null
    : null;
  const floors = project.floors ?? [];

  const handleAddFloor = () => {
    const nextNumber = floors.length + 1;
    const newFloor = buildFloor(`Floor ${nextNumber}`);
    updateProject(project.id, (current) => ({
      ...current,
      floors: [...(current.floors ?? []), newFloor],
    }));
    router.push(`/projects/${project.id}/floors/${newFloor.id}`);
  };

  return (
    <div
      data-editor-root
      className="-mx-4 -my-6 flex flex-col overflow-y-auto border bg-background lg:-mx-8 lg:h-[calc(100svh-3.5rem)] lg:overflow-hidden"
    >
      {/* ── Editor header ──────────────────────────────────────────────── */}
      <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between border-b bg-background/95 px-3 backdrop-blur lg:static relative">
        <div className="flex min-w-0 items-center gap-2 text-sm z-10">
          <Button asChild variant="ghost" size="sm" title="Back to projects" className="h-7 px-2 text-xs gap-1">
            <Link href="/projects" onClick={() => editor.flushAutosave()}>
              <ArrowLeftIcon className="size-3.5" />
              <span className="hidden sm:inline">Projects</span>
            </Link>
          </Button>

          <span className="max-w-24 truncate font-semibold sm:max-w-40 md:max-w-52">
            {project.name}
          </span>
          <span className="text-muted-foreground">/</span>
          {floors.length > 1 ? (
            <Select
              value={floor.id}
              onValueChange={(value) => {
                editor.flushAutosave();
                router.push(`/projects/${project.id}/floors/${value}`);
              }}
            >
              <SelectTrigger
                size="sm"
                className="h-7 min-w-24 sm:min-w-28 md:min-w-32 gap-1 text-xs font-medium"
                aria-label="Switch floor"
              >
                <LayersIcon className="size-3.5 text-muted-foreground" />
                <SelectValue placeholder="Floor" />
              </SelectTrigger>
              <SelectContent>
                {floors.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id} className="text-xs">
                    {entry.name}
                    <span className="ml-2 text-[10px] text-muted-foreground">
                      {entry.fixtures.length} fx
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <span className="text-xs font-medium text-foreground">{floor.name}</span>
          )}

          {/* Floor actions: Rename, Add Floor, Delete Floor */}
          <div className="flex items-center gap-0.5 ml-0.5">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => setRenameFloorOpen(true)}
              title="Rename this floor"
              aria-label={`Rename floor ${floor.name}`}
            >
              <PencilIcon className="size-3" aria-hidden />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={handleAddFloor}
              title="Add another floor to this project"
              aria-label="Add floor"
            >
              <PlusIcon className="size-3" aria-hidden />
            </Button>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => setDeleteFloorOpen(true)}
              title={
                floors.length <= 1
                  ? "Cannot delete the only remaining floor"
                  : "Delete this floor"
              }
              aria-label={`Delete floor ${floor.name}`}
              className={
                floors.length <= 1
                  ? "text-muted-foreground/50 hover:bg-transparent cursor-not-allowed"
                  : "text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              }
            >
              <Trash2Icon className="size-3" aria-hidden />
            </Button>
          </div>
        </div>

        {/* Center: Drawing Editor Toolbar horizontally centered across the ENTIRE editor page/header */}
        <div
          data-testid="header-centered-toolbar-container"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex items-center justify-center max-w-[calc(100%-200px)] sm:max-w-[calc(100%-280px)] md:max-w-[calc(100%-380px)]"
        >
          <div className="pointer-events-auto flex items-center">
            <DrawingToolsBar
              editor={editor}
              activeAreaColor={activeAreaColor}
              onActiveAreaColorChange={setActiveAreaColor}
              activeAreaOpacity={activeAreaOpacity}
              onActiveAreaOpacityChange={setActiveAreaOpacity}
              backgroundOpacity={backgroundOpacity}
              onBackgroundOpacityChange={handleBackgroundOpacityChange}
            />
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2 z-10 shrink-0">
          <ExportCenterDialog
            project={currentProject}
            defaultFloorId={floor.id}
            trigger={
              <Button size="sm" variant="outline" className="h-7 gap-1 text-xs">
                <Share2Icon className="size-3.5" /> Export PPTX / PDF
              </Button>
            }
          />
        </div>
      </header>

      {/* Dialogs for Floor Lifecycle */}
      <RenameFloorDialog
        project={currentProject}
        floor={floor}
        open={renameFloorOpen}
        onOpenChange={setRenameFloorOpen}
      />
      <DeleteFloorDialog
        project={currentProject}
        floor={floor}
        open={deleteFloorOpen}
        onOpenChange={setDeleteFloorOpen}
      />

      {/* ── Panels ─────────────────────────────────────────────────────── */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside
          className={`shrink-0 bg-card transition-all duration-300 ease-in-out ${leftSidebarOpen
              ? "w-full border-b opacity-100 lg:h-full lg:w-64 lg:overflow-y-auto lg:border-b-0 lg:border-r"
              : "max-h-0 w-full overflow-hidden border-0 p-0 opacity-0 pointer-events-none lg:max-h-none lg:h-full lg:w-0"
            }`}
        >
          <div className="w-full lg:w-64">
            <FixturePalette
              editor={editor}
              backgroundOpacity={backgroundOpacity}
              onBackgroundOpacityChange={handleBackgroundOpacityChange}
              onCloseSidebar={() => setLeftSidebarOpen(false)}
            />
          </div>
        </aside>

        <main className="relative h-[55vh] min-h-[320px] w-full min-w-0 flex-1 transition-all duration-300 ease-in-out lg:h-full">
          {!leftSidebarOpen && (
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              className="absolute left-2.5 top-2.5 z-20 h-7 w-7 rounded-md border bg-card/95 shadow-sm backdrop-blur hover:bg-muted"
              onClick={(e) => {
                e.stopPropagation();
                setLeftSidebarOpen(true);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title="Show left sidebar"
              aria-label="Show left sidebar"
            >
              <PanelLeftOpenIcon className="size-3.5" />
            </Button>
          )}

          <PlanCanvas
            editor={editor}
            activeEntry={activeEntry}
            backgroundOpacity={backgroundOpacity}
            activeAreaColor={activeAreaColor}
            activeAreaOpacity={activeAreaOpacity}
          />
        </main>

        <aside className="w-full shrink-0 border-t bg-card lg:h-full lg:w-72 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <PropertiesPanel
            editor={editor}
            floorName={floor.name}
            projectName={currentProject.name}
            project={currentProject}
          />
        </aside>
      </div>

      <EditorStatusBar editor={editor} />
    </div>
  );
}
