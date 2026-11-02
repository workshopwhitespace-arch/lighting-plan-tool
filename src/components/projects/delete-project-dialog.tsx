"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { deleteProject } from "@/hooks/use-projects";
import type { Project } from "@/lib/projects";
import { AlertTriangleIcon, Loader2Icon, Trash2Icon } from "lucide-react";

interface DeleteProjectDialogProps {
  project: Project;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onDeleted?: (projectId: string) => void;
}

export function DeleteProjectDialog({
  project,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onDeleted,
}: DeleteProjectDialogProps) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? controlledOnOpenChange! : setInternalOpen;

  const [isDeleting, setIsDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const floors = project.floors ?? [];
  const floorCount = floors.length;
  const totalFixtures = floors.reduce(
    (acc, floor) => acc + (floor.fixtures?.length ?? 0),
    0,
  );
  const drawingCount = floors.filter((f) => Boolean(f.background)).length;

  async function handleDelete() {
    setIsDeleting(true);
    setError(null);

    try {
      const result = await deleteProject(project.id);
      if (result.success) {
        onDeleted?.(project.id);
        setOpen(false);
      } else {
        setError(result.error || "Could not delete project.");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred during deletion.",
      );
    } finally {
      setIsDeleting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 text-destructive">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangleIcon className="size-5" />
            </span>
            <DialogTitle>Delete project</DialogTitle>
          </div>
          <DialogDescription className="pt-2 text-foreground/90">
            Are you sure you want to permanently delete{" "}
            <strong className="text-foreground font-semibold">&ldquo;{project.name}&rdquo;</strong>?
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3.5 text-xs text-muted-foreground flex flex-col gap-2">
          <p className="font-medium text-destructive">
            Warning: This action cannot be undone.
          </p>
          <ul className="list-disc pl-4 space-y-1">
            <li>
              <strong className="text-foreground">{floorCount}</strong>{" "}
              {floorCount === 1 ? "floor" : "floors"} will be deleted.
            </li>
            <li>
              <strong className="text-foreground">{totalFixtures}</strong> placed lighting{" "}
              {totalFixtures === 1 ? "fixture" : "fixtures"} will be removed.
            </li>
            {drawingCount > 0 && (
              <li>
                <strong className="text-foreground">{drawingCount}</strong> imported architectural{" "}
                {drawingCount === 1 ? "drawing" : "drawings"} will be deleted from browser storage.
              </li>
            )}
            <li>All associated schedules and cloud records will be permanently erased.</li>
          </ul>
        </div>

        {error && (
          <div className="rounded-md border border-destructive/20 bg-destructive/10 p-2.5 text-xs text-destructive">
            {error}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen(false)}
            disabled={isDeleting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleDelete}
            disabled={isDeleting}
          >
            {isDeleting ? (
              <>
                <Loader2Icon className="size-4 animate-spin" />
                Deleting…
              </>
            ) : (
              <>
                <Trash2Icon className="size-4" />
                Delete project
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
