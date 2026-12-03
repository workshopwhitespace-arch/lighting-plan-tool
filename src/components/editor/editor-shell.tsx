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
import { DEFAULT_PALETTE_COLOR } from "@/lib/editor/palette";
import { getCatalogEntry } from "@/lib/fixtures/catalog";
import {
  RenameFloorDialog,
  DeleteFloorDialog,
} from "@/components/editor/floor-dialogs";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ArrowLeftIcon,
  LayersIcon,
  LightbulbIcon,
  MagnetIcon,
  MaximizeIcon,
  PanelLeftOpenIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
  PencilIcon,
  PlusIcon,
  Share2Icon,
  SlidersHorizontalIcon,
  Trash2Icon,
  XIcon,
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
  const currentFloor = currentProject.floors?.find((f) => f.id === floor.id) ?? floor;

  const editor = useEditor({
    project: currentProject,
    floorId: currentFloor.id,
    floorName: currentFloor.name,
    initialFixtures: currentFloor.fixtures,
    initialBackground: currentFloor.background,
    initialSheetOrientation: currentFloor.sheetOrientation,
    initialPlanRotation: currentFloor.rotation,
    initialAreas: currentFloor.areas ?? [],
    initialModelColors: currentFloor.modelColors,
    initialDeletedFixtureIds: currentFloor.deletedFixtureIds,
  });

  // Always supply the real-time live fixture state to the export dialog
  const liveProject = React.useMemo(() => {
    const baseFloors = currentProject.floors ?? [];
    const activeFixtures = editor.doc?.fixtures ?? currentFloor.fixtures ?? [];
    const activeAreas = editor.doc?.areas ?? currentFloor.areas ?? [];
    const activeModelColors = editor.doc?.modelColors ?? currentFloor.modelColors;
    const activeBackground =
      editor.doc?.background ?? editor.backgroundMeta ?? currentFloor.background;
    const activeRotation =
      editor.doc?.planRotation ??
      editor.planRotation ??
      currentFloor.rotation;
    const activeSheetOrientation =
      editor.doc?.sheetOrientation ?? currentFloor.sheetOrientation;
    const nextFloors = baseFloors.map((fl) => {
      if (fl.id === currentFloor.id) {
        return {
          ...fl,
          fixtures: activeFixtures,
          areas: activeAreas,
          modelColors: activeModelColors,
          background: activeBackground,
          rotation: activeRotation,
          sheetOrientation: activeSheetOrientation,
        };
      }
      return fl;
    });
    return {
      ...currentProject,
      floors: nextFloors,
    };
  }, [
    currentProject,
    currentFloor.id,
    currentFloor.fixtures,
    currentFloor.areas,
    currentFloor.modelColors,
    currentFloor.background,
    currentFloor.rotation,
    currentFloor.sheetOrientation,
    editor.doc,
    editor.backgroundMeta,
    editor.planRotation,
  ]);
  const savedOpacity = currentFloor.background?.opacity ?? currentFloor.backgroundOpacity;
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
  const [activeAreaColor, setActiveAreaColor] = React.useState<string>(
    DEFAULT_PALETTE_COLOR.hex,
  );
  const [activeAreaOpacity, setActiveAreaOpacity] = React.useState<number>(0.18);
  const [leftSidebarOpen, setLeftSidebarOpen] = React.useState(true);
  const [rightSidebarOpen, setRightSidebarOpen] = React.useState(true);
  const [mobilePaletteOpen, setMobilePaletteOpen] = React.useState(false);
  const [mobilePropertiesOpen, setMobilePropertiesOpen] = React.useState(false);
  const [renameFloorOpen, setRenameFloorOpen] = React.useState(false);
  const [deleteFloorOpen, setDeleteFloorOpen] = React.useState(false);

  // Automatically close mobile palette drawer when a fixture is selected for placement
  React.useEffect(() => {
    if (editor.activeTypeId && editor.tool === "place") {
      queueMicrotask(() => {
        setMobilePaletteOpen(false);
      });
    }
  }, [editor.activeTypeId, editor.tool]);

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
      className="flex h-[calc(100svh-3.5rem)] w-full flex-col overflow-hidden bg-background"
    >
      {/* ── Editor header ──────────────────────────────────────────────── */}
      <header className="relative z-20 flex h-12 shrink-0 items-center justify-between gap-2 border-b bg-background/95 px-3 backdrop-blur">
        <div className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2 text-sm z-10">
          <Button asChild variant="ghost" size="sm" title="Back to projects" className="h-7 px-1.5 sm:px-2 text-xs gap-1">
            <Link href="/projects" onClick={() => editor.flushAutosave()}>
              <ArrowLeftIcon className="size-3.5" />
              <span className="hidden sm:inline">Projects</span>
            </Link>
          </Button>

          <span className="max-w-20 sm:max-w-32 lg:max-w-36 xl:max-w-48 truncate font-semibold">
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
                className="h-7 min-w-20 sm:min-w-28 md:min-w-32 gap-1 text-xs font-medium"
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
            <span className="text-xs font-medium text-foreground truncate max-w-20 sm:max-w-none">{floor.name}</span>
          )}

          {/* Floor actions: Rename, Add Floor, Delete Floor */}
          <div className="flex items-center gap-0.5 ml-0.5">
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              onClick={() => setRenameFloorOpen(true)}
              title="Rename this floor"
              aria-label={floor.name ? `Rename floor ${floor.name}` : "Rename floor"}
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
              aria-label={floor.name ? `Delete floor ${floor.name}` : "Delete floor"}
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

        {/* Center: Drawing Editor Toolbar centered between project breadcrumb and export controls */}
        <div
          data-testid="header-centered-toolbar-container"
          className="z-10 hidden lg:flex flex-1 min-w-0 items-center overflow-x-auto scrollbar-none px-1"
        >
          <div className="mx-auto flex items-center shrink-0">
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

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2 z-10 shrink-0">
          {/* Tablet right sidebar toggle */}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onClick={() => setRightSidebarOpen((v) => !v)}
            title={rightSidebarOpen ? "Collapse properties panel" : "Expand properties panel"}
            className="hidden md:inline-flex lg:hidden text-muted-foreground"
          >
            {rightSidebarOpen ? (
              <PanelRightCloseIcon className="size-3.5" />
            ) : (
              <PanelRightOpenIcon className="size-3.5" />
            )}
          </Button>

          <ExportCenterDialog
            project={liveProject}
            defaultFloorId={floor.id}
            trigger={
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1 text-xs px-2 sm:px-2.5"
                onClick={() => editor.flushAutosave()}
              >
                <Share2Icon className="size-3.5" />
                <span className="hidden sm:inline">Export PPTX / PDF</span>
                <span className="sm:hidden">Export</span>
              </Button>
            }
          />
        </div>
      </header>

      {/* ── Responsive Subheader Toolbar for Tablet & Mobile (< lg) ───────── */}
      <div
        data-testid="responsive-sub-toolbar"
        className="flex lg:hidden w-full border-b bg-card/95 backdrop-blur px-2 py-1 overflow-x-auto scrollbar-none items-center justify-start sm:justify-center gap-1 shrink-0 z-10"
      >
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

      {/* ── Main Workspace & Panels ─────────────────────────────────────── */}
      <div className="flex min-h-0 flex-1 flex-col md:flex-row relative overflow-hidden">
        {/* Left Side Panel (Desktop & Tablet) */}
        <aside
          className={`hidden md:block shrink-0 bg-card transition-all duration-300 ease-in-out ${
            leftSidebarOpen
              ? "h-full w-56 lg:w-64 overflow-y-auto border-r opacity-100"
              : "h-full w-0 overflow-hidden border-0 p-0 opacity-0 pointer-events-none"
          }`}
        >
          <div className="w-56 lg:w-64">
            <FixturePalette
              editor={editor}
              backgroundOpacity={backgroundOpacity}
              onBackgroundOpacityChange={handleBackgroundOpacityChange}
              onCloseSidebar={() => setLeftSidebarOpen(false)}
            />
          </div>
        </aside>

        {/* Center Drawing Canvas */}
        <main className="relative flex-1 min-w-0 h-full overflow-hidden">
          {/* Tablet & Desktop left sidebar toggle when closed */}
          {!leftSidebarOpen && (
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              className="hidden md:flex absolute left-2.5 top-2.5 z-20 h-7 w-7 rounded-md border bg-card/95 shadow-sm backdrop-blur hover:bg-muted"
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

          {/* Tablet & Desktop right sidebar toggle when closed */}
          {!rightSidebarOpen && (
            <Button
              type="button"
              variant="outline"
              size="icon-xs"
              className="hidden md:flex absolute right-2.5 top-2.5 z-20 h-7 w-7 rounded-md border bg-card/95 shadow-sm backdrop-blur hover:bg-muted"
              onClick={(e) => {
                e.stopPropagation();
                setRightSidebarOpen(true);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title="Show right sidebar"
              aria-label="Show right sidebar"
            >
              <PanelRightOpenIcon className="size-3.5" />
            </Button>
          )}

          {/* Floating placement guidance pill on mobile/tablet */}
          {editor.tool === "place" && activeEntry && (
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 rounded-full border bg-amber-500/95 px-3 py-1 text-xs font-medium text-white shadow-md backdrop-blur pointer-events-auto">
              <span>Tap canvas to place {activeEntry.model}</span>
              <button
                type="button"
                onClick={() => editor.setTool("select")}
                className="rounded-full bg-black/20 p-0.5 hover:bg-black/30"
                aria-label="Cancel placement"
              >
                <XIcon className="size-3" />
              </button>
            </div>
          )}

          <PlanCanvas
            editor={editor}
            floorName={floor.name}
            activeEntry={activeEntry}
            backgroundOpacity={backgroundOpacity}
            activeAreaColor={activeAreaColor}
            activeAreaOpacity={activeAreaOpacity}
          />
        </main>

        {/* Right Side Panel (Desktop & Tablet) */}
        <aside
          className={`hidden md:block shrink-0 bg-card transition-all duration-300 ease-in-out ${
            rightSidebarOpen
              ? "h-full w-60 lg:w-72 overflow-y-auto border-l opacity-100"
              : "h-full w-0 overflow-hidden border-0 p-0 opacity-0 pointer-events-none"
          }`}
        >
          <div className="w-60 lg:w-72">
            <PropertiesPanel
              editor={editor}
              floorName={floor.name}
              projectName={currentProject.name}
              project={currentProject}
              onClose={() => setRightSidebarOpen(false)}
            />
          </div>
        </aside>
      </div>

      {/* ── Mobile Drawers (Bottom Sheets on < md screens) ──────────────── */}
      <Sheet open={mobilePaletteOpen} onOpenChange={setMobilePaletteOpen}>
        <SheetContent side="bottom" className="h-[75vh] max-h-[550px] p-0 flex flex-col rounded-t-xl z-50">
          <SheetHeader className="px-4 py-2.5 border-b shrink-0">
            <SheetTitle className="text-sm font-semibold flex items-center gap-2">
              <LightbulbIcon className="size-4 text-amber-500" />
              Fixture Library & Floor Plan
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-2">
            <FixturePalette
              editor={editor}
              backgroundOpacity={backgroundOpacity}
              onBackgroundOpacityChange={handleBackgroundOpacityChange}
              onCloseSidebar={() => setMobilePaletteOpen(false)}
            />
          </div>
        </SheetContent>
      </Sheet>

      <Sheet open={mobilePropertiesOpen} onOpenChange={setMobilePropertiesOpen}>
        <SheetContent side="bottom" className="h-[75vh] max-h-[550px] p-0 flex flex-col rounded-t-xl z-50">
          <SheetHeader className="px-4 py-2.5 border-b shrink-0">
            <SheetTitle className="text-sm font-semibold flex items-center gap-2">
              <SlidersHorizontalIcon className="size-4 text-blue-500" />
              Properties & Alignment
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto p-2">
            <PropertiesPanel
              editor={editor}
              floorName={floor.name}
              projectName={currentProject.name}
              project={currentProject}
              onClose={() => setMobilePropertiesOpen(false)}
            />
          </div>
        </SheetContent>
      </Sheet>

      {/* ── Mobile Bottom Navigation Bar (< md screens) ─────────────────── */}
      <div className="flex md:hidden h-11 shrink-0 items-center justify-between border-t bg-card px-2 gap-1 z-20">
        <Button
          type="button"
          variant={editor.tool === "place" ? "secondary" : "outline"}
          size="sm"
          onClick={() => setMobilePaletteOpen(true)}
          className="h-7 gap-1 text-[11px] px-2 flex-1 relative border-amber-500/30"
        >
          <LightbulbIcon className="size-3.5 text-amber-500" />
          <span>Fixtures</span>
          {editor.tool === "place" && (
            <span className="size-2 rounded-full bg-amber-500 absolute top-1 right-1" />
          )}
        </Button>

        <Button
          type="button"
          variant={(editor.selection.length > 0 || editor.selectedAreaId) ? "secondary" : "outline"}
          size="sm"
          onClick={() => setMobilePropertiesOpen(true)}
          className="h-7 gap-1 text-[11px] px-2 flex-1 relative border-blue-500/30"
        >
          <SlidersHorizontalIcon className="size-3.5 text-blue-500" />
          <span>Properties</span>
          {editor.selection.length > 0 && (
            <span className="rounded-full bg-primary text-[9px] px-1 text-white font-mono leading-tight">
              {editor.selection.length}
            </span>
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={editor.toggleSnap}
          title="Toggle magnetic snapping"
          className={`h-7 w-7 ${editor.snapEnabled ? "text-amber-600 bg-amber-500/10" : "text-muted-foreground"}`}
        >
          <MagnetIcon className="size-3" />
        </Button>

        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          onClick={editor.fitToScreen}
          title="Fit plan to screen"
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
        >
          <MaximizeIcon className="size-3" />
        </Button>
      </div>

      <EditorStatusBar editor={editor} />
    </div>
  );
}
