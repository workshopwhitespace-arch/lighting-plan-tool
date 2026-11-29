"use client";

import { cn } from "@/lib/utils";
import { NAV_SECTIONS, SETTINGS_NAV_ITEM } from "@/lib/navigation";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Suspense, useId, type ComponentType } from "react";
import { SPRING_SNAPPY } from "@/lib/animations";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface SidebarLinkProps {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  onNavigate?: () => void;
  collapsed?: boolean;
  dotLayoutId?: string;
}

function SidebarLink({
  href,
  label,
  icon: Icon,
  onNavigate,
  collapsed = false,
  dotLayoutId = "sidebar-active-dot",
}: SidebarLinkProps) {
  const pathname = usePathname();
  const isActive =
    pathname === href ||
    (href !== "/dashboard" && pathname.startsWith(`${href}/`));

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Link
            href={href}
            onClick={onNavigate}
            aria-label={label}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "flex size-9 items-center justify-center rounded-lg transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
              isActive
                ? "bg-amber-50 text-amber-700 font-medium shadow-xs ring-1 ring-amber-500/20"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icon className="size-4 shrink-0" aria-hidden />
            <span className="sr-only">{label}</span>
          </Link>
        </TooltipTrigger>
        <TooltipContent side="right" sideOffset={12}>
          {label}
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={isActive ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2 rounded-lg px-2 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        isActive
          ? "bg-amber-50 font-medium text-amber-700"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
      {isActive ? (
        <motion.span
          layoutId={dotLayoutId}
          transition={SPRING_SNAPPY}
          className="ml-auto size-1.5 shrink-0 rounded-full bg-amber-500"
          aria-hidden
        />
      ) : null}
    </Link>
  );
}

export interface SidebarNavProps {
  /** Closes the mobile sheet after navigating. */
  onNavigate?: () => void;
  collapsed?: boolean;
}

/**
 * `usePathname` suspends during prerendering on routes with unknown dynamic
 * params (e.g. the plan editor), so the links live behind a Suspense
 * boundary — the nav itself stays statically prerendered (Next 16 cache
 * components requirement, see usePathname docs).
 */
function SidebarNavLinks({ onNavigate, collapsed = false }: SidebarNavProps) {
  const instanceId = useId();
  const dotLayoutId = `sidebar-active-dot-${instanceId}`;
  return (
    <nav
      className={cn(
        "flex flex-1 flex-col overflow-y-auto transition-all duration-300",
        collapsed ? "items-center gap-3 px-2 py-3" : "gap-5 px-3 py-4",
      )}
    >
      {NAV_SECTIONS.map((section, idx) => (
        <div
          key={section.title}
          className={cn("flex flex-col", collapsed ? "items-center gap-1.5 w-full" : "gap-1")}
        >
          {collapsed ? (
            idx > 0 && <div className="my-1 h-px w-6 bg-border/60" aria-hidden />
          ) : (
            <p className="px-2 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground/80 uppercase">
              {section.title}
            </p>
          )}
          {section.items.map((item) => (
            <SidebarLink
              key={item.href}
              href={item.href}
              label={item.label}
              icon={item.icon}
              onNavigate={onNavigate}
              collapsed={collapsed}
              dotLayoutId={dotLayoutId}
            />
          ))}
        </div>
      ))}
      <div
        className={cn(
          "mt-auto flex flex-col border-t pt-3",
          collapsed ? "items-center w-full" : "gap-1 pt-4",
        )}
      >
        <SidebarLink
          href={SETTINGS_NAV_ITEM.href}
          label={SETTINGS_NAV_ITEM.label}
          icon={SETTINGS_NAV_ITEM.icon}
          onNavigate={onNavigate}
          collapsed={collapsed}
          dotLayoutId={dotLayoutId}
        />
      </div>
    </nav>
  );
}

/** Prerenderable fallback: same layout, rendered without active states. */
function SidebarNavFallback({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <nav
      className={cn(
        "flex flex-1 flex-col overflow-y-auto",
        collapsed ? "items-center gap-3 px-2 py-3" : "gap-5 px-3 py-4",
      )}
      aria-hidden
    >
      {NAV_SECTIONS.map((section, idx) => (
        <div
          key={section.title}
          className={cn("flex flex-col", collapsed ? "items-center gap-1.5 w-full" : "gap-1")}
        >
          {collapsed ? (
            idx > 0 && <div className="my-1 h-px w-6 bg-border/60" />
          ) : (
            <p className="px-2 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground/80 uppercase">
              {section.title}
            </p>
          )}
          {section.items.map((item) => (
            <div
              key={item.href}
              className={cn(
                "flex items-center rounded-lg text-muted-foreground",
                collapsed ? "size-9 justify-center" : "h-8 gap-2 px-2 text-sm",
              )}
            >
              <item.icon className="size-4 shrink-0" aria-hidden />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </div>
          ))}
        </div>
      ))}
      <div
        className={cn(
          "mt-auto flex flex-col border-t pt-3",
          collapsed ? "items-center w-full" : "gap-1 pt-4",
        )}
      >
        <div
          className={cn(
            "flex items-center rounded-lg text-muted-foreground",
            collapsed ? "size-9 justify-center" : "h-8 gap-2 px-2 text-sm",
          )}
        >
          <SETTINGS_NAV_ITEM.icon className="size-4 shrink-0" aria-hidden />
          {!collapsed && <span className="truncate">{SETTINGS_NAV_ITEM.label}</span>}
        </div>
      </div>
    </nav>
  );
}

export function SidebarNav({ onNavigate, collapsed = false }: SidebarNavProps) {
  return (
    <TooltipProvider delayDuration={150}>
      <Suspense fallback={<SidebarNavFallback collapsed={collapsed} />}>
        <SidebarNavLinks onNavigate={onNavigate} collapsed={collapsed} />
      </Suspense>
    </TooltipProvider>
  );
}
