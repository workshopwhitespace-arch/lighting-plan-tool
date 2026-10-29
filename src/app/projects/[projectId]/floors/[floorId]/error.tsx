"use client";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/empty-state";
import { TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

/** Route-level error boundary for the plan editor. */
export default function FloorEditorError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="-mx-4 -my-6 flex min-h-[60vh] items-center justify-center p-6 lg:-mx-8">
      <EmptyState
        icon={TriangleAlertIcon}
        title="The editor failed to load"
        description={
          error.message ||
          "Something went wrong while opening the lighting plan editor. Your saved project data in local storage has not been changed."
        }
      >
        <div className="flex items-center justify-center gap-2">
          <Button type="button" onClick={reset}>
            Try again
          </Button>
          <Button asChild variant="outline">
            <Link href="/projects">Back to projects</Link>
          </Button>
        </div>
      </EmptyState>
    </div>
  );
}
