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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { updateProject } from "@/hooks/use-projects";
import { updateProjectDetails, type Project } from "@/lib/projects";
import { CheckIcon, Loader2Icon } from "lucide-react";

interface EditProjectDialogProps {
  project: Project;
  trigger?: React.ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onUpdated?: (project: Project) => void;
}

function EditProjectForm({
  project,
  onCancel,
  onUpdated,
}: {
  project: Project;
  onCancel: () => void;
  onUpdated?: (project: Project) => void;
}) {
  const [name, setName] = React.useState(project.name);
  const [client, setClient] = React.useState(project.client || "");
  const [notes, setNotes] = React.useState(project.notes || "");
  const [isSaving, setIsSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const canSubmit = name.trim().length > 0;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      setError("Project name cannot be empty.");
      return;
    }

    setIsSaving(true);
    setError(null);

    try {
      const updated = updateProject(project.id, (curr) =>
        updateProjectDetails(curr, {
          name: name.trim(),
          client: client.trim(),
          notes: notes.trim(),
        }),
      );

      if (updated) {
        onUpdated?.(updated);
        onCancel();
      } else {
        setError("Could not find this project to update.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update project.");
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
        <Label htmlFor={`edit-proj-name-${project.id}`}>
          Project name <span className="text-destructive">*</span>
        </Label>
        <Input
          id={`edit-proj-name-${project.id}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Commercial Office — Floor 3"
          required
          autoFocus
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-proj-client-${project.id}`}>Client</Label>
        <Input
          id={`edit-proj-client-${project.id}`}
          value={client}
          onChange={(e) => setClient(e.target.value)}
          placeholder="Client / Company name"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-proj-notes-${project.id}`}>Notes</Label>
        <Textarea
          id={`edit-proj-notes-${project.id}`}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Specification requirements, revision history..."
          rows={3}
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
              Saving…
            </>
          ) : (
            <>
              <CheckIcon className="size-4" />
              Save changes
            </>
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function EditProjectDialog({
  project,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  onUpdated,
}: EditProjectDialogProps) {
  const [internalOpen, setInternalOpen] = React.useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? controlledOnOpenChange! : setInternalOpen;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit project details</DialogTitle>
          <DialogDescription>
            Update project name, client, and notes. Changes will be saved across all floors.
          </DialogDescription>
        </DialogHeader>

        {open && (
          <EditProjectForm
            project={project}
            onCancel={() => setOpen(false)}
            onUpdated={onUpdated}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
