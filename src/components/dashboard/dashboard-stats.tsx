"use client";

import * as React from "react";
import { StatCard } from "@/components/shared/stat-card";
import { Skeleton } from "@/components/ui/skeleton";
import { useProjects } from "@/hooks/use-projects";
import { useFixtureLibrary } from "@/hooks/use-fixture-library";
import { CalendarClockIcon, FolderKanbanIcon, LightbulbIcon } from "lucide-react";

export function DashboardStats() {
  const { projects, isLoaded: projectsLoaded } = useProjects();
  const { activeFixtures, isLoaded: fixturesLoaded } = useFixtureLibrary();

  const totalPlacedFixtures = React.useMemo(() => {
    let count = 0;
    for (const p of projects) {
      for (const fl of p.floors ?? []) {
        count += fl.fixtures?.length ?? 0;
      }
    }
    return count;
  }, [projects]);

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatCard
        icon={FolderKanbanIcon}
        label="Projects"
        value={
          projectsLoaded ? String(projects.length) : <Skeleton className="h-6 w-10" />
        }
        hint="Saved in this browser"
      />
      <StatCard
        icon={LightbulbIcon}
        label="Fixtures in library"
        value={
          fixturesLoaded ? String(activeFixtures.length) : <Skeleton className="h-6 w-10" />
        }
        hint="Active luminaire specifications"
      />
      <StatCard
        icon={CalendarClockIcon}
        label="Placed fixtures"
        value={
          projectsLoaded ? String(totalPlacedFixtures) : <Skeleton className="h-6 w-10" />
        }
        hint="Calculated across all floor plans"
      />
    </div>
  );
}
