"use client";

import * as React from "react";
import { SidebarBrand } from "@/components/layout/sidebar-brand";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useNavSidebar } from "@/hooks/use-nav-sidebar";
import { cn } from "@/lib/utils";

export function DesktopSidebar() {
  const { isCollapsed, toggle } = useNavSidebar();

  // Keyboard shortcut Ctrl+B or Cmd+B to toggle navigation sidebar
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [toggle]);

  return (
    <TooltipProvider delayDuration={150}>
      <aside
        className={cn(
          "sticky top-0 hidden h-svh shrink-0 flex-col border-r bg-card transition-[width] duration-300 ease-in-out lg:flex",
          isCollapsed ? "w-16" : "w-60",
        )}
      >
        <div
          className={cn(
            "flex items-center border-b transition-all duration-300",
            isCollapsed
              ? "flex-col gap-2 px-2 py-3"
              : "justify-between px-3 py-3",
          )}
        >
          <SidebarBrand collapsed={isCollapsed} />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={toggle}
                aria-label={isCollapsed ? "Expand navigation (Ctrl+B)" : "Collapse navigation (Ctrl+B)"}
                className={cn(
                  "h-7 w-7 text-muted-foreground hover:text-foreground shrink-0",
                  isCollapsed && "mx-auto",
                )}
              >
                {isCollapsed ? (
                  <PanelLeftOpen className="size-4" />
                ) : (
                  <PanelLeftClose className="size-4" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={10}>
              {isCollapsed ? "Expand navigation (Ctrl+B)" : "Collapse navigation (Ctrl+B)"}
            </TooltipContent>
          </Tooltip>
        </div>

        <SidebarNav collapsed={isCollapsed} />

        <div
          className={cn(
            "flex border-t transition-all duration-300",
            isCollapsed
              ? "flex-col items-center justify-center px-1 py-3"
              : "items-center justify-between px-5 py-3",
          )}
        >
          {isCollapsed ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge
                  variant="outline"
                  className="cursor-default px-1 py-0 text-[9px] text-muted-foreground"
                >
                  v0.1
                </Badge>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>
                Lighting Layout Tool v0.1.0 (Phase 1 · Local)
              </TooltipContent>
            </Tooltip>
          ) : (
            <>
              <p className="text-[11px] text-muted-foreground">Phase 1 · Local</p>
              <Badge variant="outline" className="text-[10px] text-muted-foreground">
                v0.1.0
              </Badge>
            </>
          )}
        </div>
      </aside>
    </TooltipProvider>
  );
}
