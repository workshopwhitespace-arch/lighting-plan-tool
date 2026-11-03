"use client";

import * as React from "react";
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
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";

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

  /** Adds the next floor and opens it in the editor. */
  const addFloor = () => {
    const floor = buildFloor(
      floors.length === 0 ? "Ground floor" : `Floor ${floors.length + 1}`,
    );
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
          variant="ghost"
          onClick={addFloor}
          title="Add another floor and edit it"
          aria-label="Add floor"
        >
          <PlusIcon aria-hidden />
          <span className="hidden sm:inline">Floor</span>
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
            <TableHead className="pl-5">Project</TableHead>
            <TableHead className="hidden md:table-cell">Client</TableHead>
            <TableHead className="hidden lg:table-cell">Notes</TableHead>
            <TableHead className="text-center">Floors</TableHead>
            <TableHead className="hidden sm:table-cell">Created</TableHead>
            <TableHead className="pr-5 text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {projects.map((project) => (
            <TableRow key={project.id}>
              <TableCell className="pl-5 font-medium">
                <span className="truncate">{project.name}</span>
              </TableCell>
              <TableCell className="hidden text-muted-foreground md:table-cell">
                {project.client || "—"}
              </TableCell>
              <TableCell className="hidden max-w-56 truncate text-muted-foreground lg:table-cell">
                {project.notes || "—"}
              </TableCell>
              <TableCell className="text-center tabular-nums text-muted-foreground">
                {(project.floors ?? []).length}
              </TableCell>
              <TableCell className="hidden text-muted-foreground sm:table-cell">
                {formatDate(project.createdAt)}
              </TableCell>
              <TableCell className="pr-5">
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
