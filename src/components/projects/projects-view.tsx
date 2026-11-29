"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { EditProjectDialog } from "@/components/projects/edit-project-dialog";
import { DeleteProjectDialog } from "@/components/projects/delete-project-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useProjects, updateProject } from "@/hooks/use-projects";
import { buildFloor, type Project } from "@/lib/projects";
import {
  FolderKanbanIcon,
  PencilIcon,
  PencilRulerIcon,
  PlusIcon,
  Share2Icon,
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";

const ExportCenterDialog = dynamic(
  () =>
    import("@/components/export/export-center-dialog").then(
      (mod) => mod.ExportCenterDialog,
    ),
  { ssr: false },
);

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function ProjectActions({ project }: { project: Project }) {
  const router = useRouter();
  const floors = project.floors ?? [];
  const [exportMounted, setExportMounted] = React.useState(false);
  const [exportOpen, setExportOpen] = React.useState(false);
  const [editOpen, setEditOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);

  /** Opens the plan editor, creating a first floor for legacy projects. */
  const openEditor = () => {
    const existing = floors[0];
    if (existing) {
      router.push(`/projects/${project.id}/floors/${existing.id}`);
      return;
    }
    const floor = buildFloor("Ground floor");
    updateProject(project.id, (current) => ({
      ...current,
      floors: [...(current.floors ?? []), floor],
    }));
    router.push(`/projects/${project.id}/floors/${floor.id}`);
  };

  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={openEditor}
          title="Open the lighting plan editor"
          aria-label="Open editor"
        >
          <PencilRulerIcon aria-hidden />
          <span className="hidden sm:inline">Open editor</span>
        </Button>
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => {
            setExportMounted(true);
            setExportOpen(true);
          }}
          title="Export lighting plans and schedules (PPTX / PDF)"
          aria-label={`Export PPTX / PDF for ${project.name}`}
        >
          <Share2Icon aria-hidden />
          <span className="hidden md:inline">Export PPTX / PDF</span>
          <span className="md:hidden">Export</span>
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={() => setEditOpen(true)}
          title="Edit project details"
          aria-label={`Edit ${project.name}`}
        >
          <PencilIcon className="size-3.5" aria-hidden />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={() => setDeleteOpen(true)}
          title="Delete project"
          aria-label={`Delete ${project.name}`}
          className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2Icon className="size-3.5" aria-hidden />
        </Button>
      </div>

      {exportMounted && (
        <ExportCenterDialog
          project={project}
          open={exportOpen}
          onOpenChange={setExportOpen}
        />
      )}
      <EditProjectDialog
        project={project}
        open={editOpen}
        onOpenChange={setEditOpen}
      />
      <DeleteProjectDialog
        project={project}
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </>
  );
}

function ProjectsTable({ projects }: { projects: Project[] }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-5 min-w-[160px] w-full">Project</TableHead>
            <TableHead className="w-24 text-center whitespace-nowrap">Floors</TableHead>
            <TableHead className="hidden sm:table-cell w-36 whitespace-nowrap">Created</TableHead>
            <TableHead className="pr-5 text-right whitespace-nowrap w-[1%]">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.map((project) => (
            <TableRow key={project.id}>
              <TableCell className="pl-5 font-medium">
                <span className="block truncate max-w-[180px] sm:max-w-[320px] md:max-w-[480px] lg:max-w-none">
                  {project.name}
                </span>
              </TableCell>
              <TableCell className="text-center tabular-nums text-muted-foreground whitespace-nowrap">
                {(project.floors ?? []).length}
              </TableCell>
              <TableCell className="hidden text-muted-foreground sm:table-cell whitespace-nowrap">
                {formatDate(project.createdAt)}
              </TableCell>
              <TableCell className="pr-5 whitespace-nowrap">
                <ProjectActions project={project} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ProjectsSkeleton() {
  return (
    <div className="flex flex-col gap-3">
      {[0, 1, 2].map((row) => (
        <div
          key={row}
          className="flex animate-pulse items-center gap-4 rounded-xl border bg-card px-5 py-4"
        >
          <div className="h-4 w-44 rounded bg-muted" />
          <div className="h-4 w-28 rounded bg-muted" />
          <div className="ml-auto h-4 w-20 rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

export function ProjectsView() {
  const { projects, isLoaded, addProject } = useProjects();

  const newProjectButton = (
    <Button size="sm" className="h-8">
      <PlusIcon aria-hidden />
      New project
    </Button>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Projects"
        description="Every lighting plan lives inside a project. Projects, floors and fixture layouts are stored locally in this browser."
        actions={
          <NewProjectDialog addProject={addProject} trigger={newProjectButton} />
        }
      />

      {!isLoaded ? (
        <ProjectsSkeleton />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanbanIcon}
          title="No projects yet"
          description="Create your first project to start planning layouts, placing fixtures and generating schedules."
        >
          <NewProjectDialog
            addProject={addProject}
            trigger={
              <Button size="sm" className="h-8">
                <PlusIcon aria-hidden />
                Create your first project
              </Button>
            }
          />
        </EmptyState>
      ) : (
        <ProjectsTable projects={projects} />
      )}
    </div>
  );
}
