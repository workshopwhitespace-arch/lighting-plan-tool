"use client";

import * as React from "react";
import { EditorStatusBar } from "@/components/editor/editor-status-bar";
import { FixturePalette } from "@/components/editor/fixture-palette";
import { PlanCanvas } from "@/components/editor/plan-canvas";
import { PropertiesPanel } from "@/components/editor/properties-panel";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEditor } from "@/hooks/use-editor";
import type { Floor, Project } from "@/lib/projects";
import { getCatalogEntry } from "@/lib/fixtures/catalog";
import { ExportCenterDialog } from "@/components/export/export-center-dialog";
import { ArrowLeftIcon, LayersIcon, Share2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/**
 * Three-panel Lighting Plan Editor: palette (left), SVG workspace (centre),
 * properties inspector (right), with a live-quantity / zoom / save bar on
 * the bottom. Renders full-bleed inside the app shell (opted out of the
 * content-width cap via `data-editor-root` + a `:has()` rule in globals.css).
 */
export function EditorShell({ project, floor }: { project: Project; floor: Floor }) {
  const router = useRouter();
  const editor = useEditor({
    project,
    floorId: floor.id,
    floorName: floor.name,
    initialFixtures: floor.fixtures,
    initialBackground: floor.background,
  });
  const [backgroundOpacity, setBackgroundOpacity] = React.useState(100);

  const activeEntry = editor.activeTypeId
    ? getCatalogEntry(editor.activeTypeId) ?? null
    : null;
  const floors = project.floors ?? [];

  return (
    <div
      data-editor-root
      className="-mx-4 -my-6 flex flex-col overflow-y-auto border bg-background lg:-mx-8 lg:h-[calc(100svh-3.5rem)] lg:overflow-hidden"
    >
      {/* ── Editor header ──────────────────────────────────────────────── */}
      <header className="sticky top-0 z-10 flex h-12 shrink-0 items-center gap-3 border-b bg-background/95 px-3 backdrop-blur lg:static">
        <Button asChild variant="ghost" size="sm" title="Back to projects">
          <Link href="/projects">
            <ArrowLeftIcon />
            Projects
          </Link>
        </Button>

        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className="max-w-40 truncate font-semibold sm:max-w-64">
            {project.name}
          </span>
          <span className="text-muted-foreground">/</span>
          {floors.length > 1 ? (
            <Select
              value={floor.id}
              onValueChange={(value) =>
                router.push(`/projects/${project.id}/floors/${value}`)
              }
            >
              <SelectTrigger
                size="sm"
                className="h-7 min-w-32 gap-1 text-xs"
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
            <span className="text-xs text-muted-foreground">{floor.name}</span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-2">
          <ExportCenterDialog
            project={project}
            defaultFloorId={floor.id}
            trigger={
              <Button size="sm" variant="outline" className="h-7 gap-1 text-xs">
                <Share2Icon className="size-3.5" /> Export PPTX / PDF
              </Button>
            }
          />
        </div>
      </header>

      {/* ── Panels ─────────────────────────────────────────────────────── */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <aside className="w-full shrink-0 border-b bg-card lg:h-full lg:w-64 lg:overflow-y-auto lg:border-r lg:border-b-0">
          <FixturePalette
            editor={editor}
            backgroundOpacity={backgroundOpacity}
            onBackgroundOpacityChange={setBackgroundOpacity}
          />
        </aside>

        <main className="relative h-[55vh] min-h-[320px] w-full min-w-0 lg:h-full lg:flex-1">
          <PlanCanvas
            editor={editor}
            activeEntry={activeEntry}
            backgroundOpacity={backgroundOpacity}
          />
        </main>

        <aside className="w-full shrink-0 border-t bg-card lg:h-full lg:w-72 lg:overflow-y-auto lg:border-t-0 lg:border-l">
          <PropertiesPanel
            editor={editor}
            floorName={floor.name}
            projectName={project.name}
          />
        </aside>
      </div>

      <EditorStatusBar editor={editor} />
    </div>
  );
}
