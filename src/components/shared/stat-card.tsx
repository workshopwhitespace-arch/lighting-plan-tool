import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  /** Rendered value — pass a skeleton while data is loading. */
  value: ReactNode;
  hint: string;
  className?: string;
}

export function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  className,
}: StatCardProps) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border bg-card p-4",
        className,
      )}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600 ring-1 ring-amber-200/70">
        <Icon className="size-4.5" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <div className="text-xl leading-tight font-semibold tracking-tight text-foreground">
          {value}
        </div>
        <p className="truncate text-[11px] text-muted-foreground/90">{hint}</p>
      </div>
    </div>
  );
}
