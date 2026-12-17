"use client";

import * as React from "react";
import { EditorShell } from "@/components/editor/editor-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjects, updateProject, triggerBackgroundCloudSync, fetchAndAdoptCloudProject } from "@/hooks/use-projects";
import { isCloudConfigured } from "@/lib/supabase/client";
import { EmptyState } from "@/components/shared/empty-state";
import { buildFloor, findFloor, type Project } from "@/lib/projects";
import { FolderKanbanIcon, LayersIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
/** Loading skeleton shown while the local project store hydrates. */
function EditorLoading() {
  return (
    <div
      data-editor-root
      className="flex h-[calc(100svh-3.5rem)] w-full flex-col overflow-hidden bg-background"
    >
      <div className="flex h-12 shrink-0 items-center gap-3 border-b px-3">
        <Skeleton className="h-7 w-24" />
        <Skeleton className="h-7 w-40" />
        <Skeleton className="ml-auto h-5 w-28" />
      </div>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="hidden lg:block w-64 space-y-3 border-r p-4">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-24 w-full" />
        </div>
        <div className="flex min-h-[320px] flex-1 items-center justify-center p-6">
          <Skeleton className="h-full w-full" />
        </div>
        <div className="hidden lg:block w-72 space-y-3 border-l p-4">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-8 w-full" />
        </div>
      </div>
      <div className="flex h-10 shrink-0 items-center gap-3 border-t bg-card px-3">
        <Skeleton className="h-4 w-32" />
        <Skeleton className="ml-auto h-4 w-40" />
      </div>
    </div>
  );
}

/**
 * Route wrapper: resolves the project + floor from the shared store and
 * renders loading / not-found / recovery states before mounting the editor.
 * The workspace is keyed by floor id so switching floors re-initialises it.
 *
 * Route params are read client-side only (after mount). Reading them during
 * server rendering suspends the prerender, and under Next 16.4.x +
 * cacheComponents the postponed boundary it creates never swaps in on full
 * document loads (vercel/next.js#94170). The store is browser-local anyway,
 * so the server can only meaningfully render the loading skeleton.
 */
export function EditorRoute() {
  // `false` during SSR + the hydration render, `true` afterwards; the
  // snapshot pair keeps the first client render identical to the server HTML.
  const isMounted = React.useSyncExternalStore(
    () => () => { },
    () => true,
    () => false,
  );

  if (!isMounted) {
    return <EditorLoading />;
  }

  return <EditorRouteClient />;
}

function EditorRouteClient() {
  const { projectId = "", floorId = "" } = useParams<{
    projectId: string;
    floorId: string;
  }>();
  const { projects, isLoaded } = useProjects();
  const [isCloudFetching, setIsCloudFetching] = React.useState(false);
  const cloudCheckedRef = React.useRef(false);

  React.useEffect(() => {
    void triggerBackgroundCloudSync();
  }, []);

  const project = projects.find((entry) => entry.id === projectId);

  React.useEffect(() => {
    let cancelled = false;
    if (!project && isLoaded && !cloudCheckedRef.current && isCloudConfigured()) {
      cloudCheckedRef.current = true;
      void (async () => {
        await Promise.resolve();
        if (cancelled) return;
        setIsCloudFetching(true);
        try {
          await fetchAndAdoptCloudProject(projectId);
        } finally {
          if (!cancelled) {
            setIsCloudFetching(false);
          }
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [project, isLoaded, projectId]);

  if (!isLoaded || (isCloudFetching && !project)) {
    return <EditorLoading />;
  }

  if (!project) {
    return (
      <div className="-mx-4 -my-6 flex min-h-[60vh] items-center justify-center p-6 lg:-mx-8">
        <EmptyState
          icon={FolderKanbanIcon}
          title="Project not found"
          description="This project does not exist or may have been deleted."
        >
          <Button asChild variant="outline">
            <Link href="/projects">Back to projects</Link>
          </Button>
        </EmptyState>
      </div>
    );
  }

  const floor = findFloor(project, floorId);
  if (!floor) {
    return <FloorMissing project={project} requestedFloorId={floorId} />;
  }

  return <EditorShell key={`${project.id}::${floor.id}`} project={project} floor={floor} />;
}

/** Recovery UI when the requested floor id is missing from the project. */
function FloorMissing({
  project,
  requestedFloorId,
}: {
  project: Project;
  requestedFloorId: string;
}) {
  const router = useRouter();
  const floors = project.floors ?? [];

  const addFloor = () => {
    const floor = buildFloor(`Floor ${floors.length + 1}`);
    const updated = updateProject(project.id, (current) => ({
      ...current,
      floors: [...(current.floors ?? []), floor],
    }));
    if (updated) {
      router.replace(`/projects/${project.id}/floors/${floor.id}`);
    }
  };

  return (
    <div className="-mx-4 -my-6 flex min-h-[60vh] items-center justify-center p-6 lg:-mx-8">
      <EmptyState
        icon={LayersIcon}
        title="Floor not found"
        description={`Floor “${requestedFloorId.slice(0, 12)}…” does not exist in “${project.name}”. Pick one of its floors below, or create a new one.`}
      >
        <div className="flex flex-wrap items-center justify-center gap-2">
          {floors.map((floor) => (
            <Button
              key={floor.id}
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                router.replace(`/projects/${project.id}/floors/${floor.id}`)
              }
            >
              {floor.name}
            </Button>
          ))}
          <Button type="button" size="sm" onClick={addFloor}>
            <PlusIcon /> New floor
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/projects">Back to projects</Link>
          </Button>
        </div>
      </EmptyState>
    </div>
  );
}
