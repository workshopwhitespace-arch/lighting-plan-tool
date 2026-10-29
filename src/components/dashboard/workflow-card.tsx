import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  CalendarClockIcon,
  FolderKanbanIcon,
  LightbulbIcon,
  PenToolIcon,
} from "lucide-react";
import type { ComponentType } from "react";

interface WorkflowStep {
  title: string;
  description: string;
  icon: ComponentType<{ className?: string }>;
  status: "available" | "planned";
}

const WORKFLOW_STEPS: WorkflowStep[] = [
  {
    title: "Projects & workspace",
    description: "Create projects and keep planning data organised.",
    icon: FolderKanbanIcon,
    status: "available",
  },
  {
    title: "Fixture library",
    description: "Define the luminaire catalogue used across plans.",
    icon: LightbulbIcon,
    status: "planned",
  },
  {
    title: "Drawing editor",
    description: "Place fixtures on floor plans and run calculations.",
    icon: PenToolIcon,
    status: "planned",
  },
  {
    title: "Schedules & exports",
    description: "Generate schedules of record and drawing sets.",
    icon: CalendarClockIcon,
    status: "planned",
  },
];

export function WorkflowCard() {
  return (
    <Card className="gap-3 ring-border">
      <CardHeader>
        <CardTitle>How Lumen Plan works</CardTitle>
        <CardDescription>
          What is usable today and what arrives in later phases.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col">
          {WORKFLOW_STEPS.map((step, index) => (
            <li key={step.title} className="relative flex gap-3 pb-4 last:pb-0">
              {index < WORKFLOW_STEPS.length - 1 ? (
                <span
                  className="absolute top-8 left-4 h-[calc(100%-2rem)] w-px bg-border"
                  aria-hidden
                />
              ) : null}
              <span className="z-10 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <step.icon className="size-4" aria-hidden />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 pt-0.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-sm font-medium">{step.title}</p>
                  {step.status === "available" ? (
                    <Badge
                      variant="outline"
                      className="border-amber-300 bg-amber-50 text-[10px] text-amber-700"
                    >
                      Available
                    </Badge>
                  ) : (
                    <Badge
                      variant="secondary"
                      className="text-[10px] text-muted-foreground"
                    >
                      Later phase
                    </Badge>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {step.description}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}
