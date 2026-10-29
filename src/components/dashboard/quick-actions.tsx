"use client";

import { NewProjectDialog } from "@/components/projects/new-project-dialog";
import { Button } from "@/components/ui/button";
import { useProjects } from "@/hooks/use-projects";
import { CalendarClockIcon, LightbulbIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";

interface QuickActionLinkProps {
  href: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  description: string;
}

function QuickActionLink({
  href,
  icon: Icon,
  title,
  description,
}: QuickActionLinkProps) {
  return (
    <Link
      href={href}
      className="group flex items-center gap-3 rounded-lg border bg-background px-3 py-2.5 transition-colors hover:border-amber-300 hover:bg-amber-50/60"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground transition-colors group-hover:bg-amber-100 group-hover:text-amber-700">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">{title}</span>
        <span className="truncate text-xs text-muted-foreground">
          {description}
        </span>
      </span>
      <span
        className="text-xs text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden
      >
        →
      </span>
    </Link>
  );
}

export function QuickActions() {
  const { addProject } = useProjects();

  return (
    <div className="flex flex-col gap-3">
      <NewProjectDialog
        addProject={addProject}
        trigger={
          <Button className="h-auto w-full flex-col items-start gap-0.5 py-2.5">
            <span className="flex w-full items-center gap-2.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-white/20">
                <PlusIcon className="size-4" aria-hidden />
              </span>
              <span className="text-sm font-semibold">New project</span>
            </span>
            <span className="pl-[38px] text-xs font-normal text-primary-foreground/85">
              Start a new lighting plan
            </span>
          </Button>
        }
      />
      <QuickActionLink
        href="/fixtures"
        icon={LightbulbIcon}
        title="Browse fixture library"
        description="Luminaires and accessories"
      />
      <QuickActionLink
        href="/schedules"
        icon={CalendarClockIcon}
        title="Schedules & exports"
        description="Schedules of record and drawing sets"
      />
    </div>
  );
}
