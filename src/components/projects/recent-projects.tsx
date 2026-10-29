"use client";

import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useProjects } from "@/hooks/use-projects";
import { FolderKanbanIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import type { Project } from "@/lib/projects";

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

function ProjectRow({ project }: { project: Project }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-amber-200/70">
        <FolderKanbanIcon className="size-4" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{project.name}</span>
        <span className="truncate text-xs text-muted-foreground">
          {project.client || "No client"} · Created {formatDate(project.createdAt)}
        </span>
      </div>
    </li>
  );
}

export function RecentProjects() {
  const { projects, isLoaded, addProject } = useProjects();
  const recent = projects.slice(0, 5);

  return (
    <Card className="gap-0 ring-border">
      <CardHeader>
        <CardTitle>Recent projects</CardTitle>
        <CardDescription>
          The latest projects saved in this browser.
        </CardDescription>
        <CardAction>
          <Button variant="ghost" size="sm" asChild>
            <Link href="/projects">View all</Link>
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
        {!isLoaded ? (
          <div className="flex flex-col gap-3 py-1">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="flex animate-pulse items-center gap-3"
              >
                <div className="size-8 rounded-lg bg-muted" />
                <div className="flex flex-col gap-1.5">
                  <div className="h-3.5 w-40 rounded bg-muted" />
                  <div className="h-3 w-28 rounded bg-muted" />
                </div>
              </div>
            ))}
          </div>
        ) : recent.length === 0 ? (
          <EmptyState
            icon={FolderKanbanIcon}
            title="No projects yet"
            description="Create your first project and it will show up here."
            className="border-0 bg-transparent py-10"
          >
            <NewProjectDialog
              addProject={addProject}
              trigger={
                <Button size="sm" className="h-8">
                  <PlusIcon aria-hidden />
                  New project
                </Button>
              }
            />
          </EmptyState>
        ) : (
          <ul className="divide-y">
            {recent.map((project) => (
              <ProjectRow key={project.id} project={project} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
