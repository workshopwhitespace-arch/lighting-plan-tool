import { Lightbulb } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function SidebarBrand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <Link
      href="/dashboard"
      className={cn(
        "flex items-center rounded-lg outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
        collapsed
          ? "justify-center p-1"
          : "min-w-0 gap-2.5 px-2 py-1.5",
      )}
      title="Lumen Plan — Dashboard"
    >
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-amber-500 shadow-xs shadow-amber-500/40">
        <Lightbulb className="size-4 text-white" aria-hidden="true" />
      </span>
      {!collapsed && (
        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-semibold tracking-tight text-foreground">
            Lumen Plan
          </span>
          <span className="truncate text-[11px] leading-tight text-muted-foreground">
            Lighting automation
          </span>
        </span>
      )}
    </Link>
  );
}
