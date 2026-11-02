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
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateProject } from "@/hooks/use-projects";
import { deleteFloor, renameFloor, type Floor, type Project } from "@/lib/projects";
import { deleteFloorFromCloud } from "@/lib/repositories/projects-repository";
import { removeFloorDrawing } from "@/lib/editor/drawing-loader";
import { isCloudConfigured } from "@/lib/supabase/client";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckIcon,
  Loader2Icon,
  Trash2Icon,
} from "lucide-react";
import { useRouter } from "next/navigation";

interface RenameFloorDialogProps {
  project: Project;
  floor: Floor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRenamed?: (newName: string) => void;
}

function RenameFloorForm({
  project,
  floor,
  onCancel,
  onRenamed,
}: {
  project: Project;
  floor: Floor;
  onCancel: () => void;
  onRenamed?: (newName: string) => void;
}) {
  const [name, setName] = React.useState(floor.name);
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const canSubmit = name.trim().length > 0;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      setError("Floor name cannot be empty.");
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const trimmed = name.trim();
      const updated = updateProject(project.id, (curr) =>
        renameFloor(curr, floor.id, trimmed),
      );

      if (updated) {
        onRenamed?.(trimmed);
        onCancel();
      } else {
        setError("Could not update floor name. Project not found.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rename floor.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {error && (
        <div className="rounded-md border border-destructive/20 bg-destructive/10 p-2.5 text-xs text-destructive">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`rename-floor-${floor.id}`}>Floor name</Label>
        <Input
          id={`rename-floor-${floor.id}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Mezzanine, Level 2, Terrace"
          autoFocus
          required
        />
      </div>

      <DialogFooter className="gap-2 sm:gap-0">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={!canSubmit || isSaving}>
          {isSaving ? (
            <>
              <Loader2Icon className="size-4 animate-spin" />
              Renaming…
            </>
          ) : (
            <>
              <CheckIcon className="size-4" />
              Save name
            </>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function RenameFloorDialog({
  project,
  floor,
  open,
  onOpenChange,
  onRenamed,
}: RenameFloorDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Rename floor</DialogTitle>
          <DialogDescription>
            Change the name of this floor. All drawings, fixtures, and schedules will be preserved.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <RenameFloorForm
            project={project}
            floor={floor}
            onCancel={() => onOpenChange(false)}
            onRenamed={onRenamed}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface DeleteFloorDialogProps {
  project: Project;
  floor: Floor;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DeleteFloorDialog({
  project,
  floor,
  open,
  onOpenChange,
}: DeleteFloorDialogProps) {
  const router = useRouter();
  const [isDeleting, setIsDeleting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const floors = project.floors ?? [];
  const isLastFloor = floors.length <= 1;
  const fixtureCount = floor.fixtures?.length ?? 0;
  const hasDrawing = Boolean(floor.background);

  // Determine fallback floor to navigate to after deletion
  const currentIndex = floors.findIndex((f) => f.id === floor.id);
  const nextFloor =
    currentIndex > 0
      ? floors[currentIndex - 1]
      : floors.find((f) => f.id !== floor.id);

  async function handleDelete() {
    if (isLastFloor) {
      return;
    }

    setIsDeleting(true);
    setError(null);

    try {
      // 1. If Supabase Cloud is configured, delete from cloud first
      if (isCloudConfigured()) {
        const cloudRes = await deleteFloorFromCloud(floor.id);
        if (!cloudRes.success) {
          throw new Error(cloudRes.error || "Failed to delete floor from cloud.");
        }
      }

      // 2. Cloud deletion succeeded (or offline mode) -> clean up local drawing & store
      await removeFloorDrawing(floor.id, floor.background?.storagePath);

      // 3. Update project in local store
      const result = deleteFloor(project, floor.id);
      if (result.error || !result.deletedFloor) {
        throw new Error(result.error || "Failed to remove floor.");
      }

      updateProject(project.id, () => result.updatedProject);

      // 4. Navigate to surviving floor
      if (nextFloor) {
        onOpenChange(false);
        router.push(`/projects/${project.id}/floors/${nextFloor.id}`);
      } else {
        router.push("/projects");
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred while deleting the floor.",
      );
      setIsDeleting(false);
    }
  }

  if (isLastFloor) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-500">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-500/10">
                <AlertCircleIcon className="size-5" />
              </span>
              <DialogTitle>Cannot delete floor</DialogTitle>
            </div>
            <DialogDescription className="pt-2">
              A lighting plan project must contain at least one floor. You cannot delete{" "}
              <strong className="text-foreground font-semibold">&ldquo;{floor.name}&rdquo;</strong> because it is the only remaining floor in this project.
            </DialogDescription>
          </DialogHeader>

          <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-muted-foreground">
            If you wish to remove or replace this floor, please add a new floor first using the{" "}
            <strong>&ldquo;+ Floor&rdquo;</strong> button, switch to it, and then delete this one.
          </div>

          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              Understood
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 text-destructive">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-destructive/10 text-destructive">
              <AlertTriangleIcon className="size-5" />
            </span>
            <DialogTitle>Delete floor</DialogTitle>
          </div>
          <DialogDescription className="pt-2 text-foreground/90">
            Are you sure you want to permanently delete floor{" "}
            <strong className="text-foreground font-semibold">&ldquo;{floor.name}&rdquo;</strong>?
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-3.5 text-xs text-muted-foreground flex flex-col gap-2">
          <p className="font-medium text-destructive">
            Warning: This action cannot be undone.
          </p>
          <ul className="list-disc pl-4 space-y-1">
            <li>
              <strong className="text-foreground">{fixtureCount}</strong> placed lighting{" "}
              {fixtureCount === 1 ? "fixture" : "fixtures"} will be removed from calculations and schedules.
            </li>
            {hasDrawing && (
              <li>
                The imported architectural drawing for this floor will be permanently deleted from browser and cloud storage.
              </li>
            )}
            {nextFloor && (
              <li>
                You will be automatically switched to <strong className="text-foreground font-semibold">{nextFloor.name}</strong>.
              </li>
            )}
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
            onClick={() => onOpenChange(false)}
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
                Delete floor
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
