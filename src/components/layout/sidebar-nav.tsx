"use client";

import { cn } from "@/lib/utils";
import { NAV_SECTIONS, SETTINGS_NAV_ITEM } from "@/lib/navigation";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type ComponentType } from "react";

interface SidebarLinkProps {
  href: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  onNavigate?: () => void;
}

function SidebarLink({ href, label, icon: Icon, onNavigate }: SidebarLinkProps) {
  const pathname = usePathname();
  const isActive =
    pathname === href ||
    (href !== "/dashboard" && pathname.startsWith(`${href}/`));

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
        <span
          className="ml-auto size-1.5 shrink-0 rounded-full bg-amber-500"
          aria-hidden
        />
      ) : null}
    </Link>
  );
}

interface SidebarNavProps {
  /** Closes the mobile sheet after navigating. */
  onNavigate?: () => void;
}

/**
 * `usePathname` suspends during prerendering on routes with unknown dynamic
 * params (e.g. the plan editor), so the links live behind a Suspense
 * boundary — the nav itself stays statically prerendered (Next 16 cache
 * components requirement, see usePathname docs).
 */
function SidebarNavLinks({ onNavigate }: SidebarNavProps) {
  return (
    <nav className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      {NAV_SECTIONS.map((section) => (
        <div key={section.title} className="flex flex-col gap-1">
          <p className="px-2 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground/80 uppercase">
            {section.title}
          </p>
          {section.items.map((item) => (
            <SidebarLink
              key={item.href}
              href={item.href}
              label={item.label}
              icon={item.icon}
              onNavigate={onNavigate}
            />
          ))}
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-1 border-t pt-4">
        <SidebarLink
          href={SETTINGS_NAV_ITEM.href}
          label={SETTINGS_NAV_ITEM.label}
          icon={SETTINGS_NAV_ITEM.icon}
          onNavigate={onNavigate}
        />
      </div>
    </nav>
  );
}

/** Prerenderable fallback: same layout, rendered without active states. */
function SidebarNavFallback() {
  return (
    <nav
      className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4"
      aria-hidden
    >
      {NAV_SECTIONS.map((section) => (
        <div key={section.title} className="flex flex-col gap-1">
          <p className="px-2 pb-1 text-[11px] font-medium tracking-wider text-muted-foreground/80 uppercase">
            {section.title}
          </p>
          {section.items.map((item) => (
            <div
              key={item.href}
              className="flex h-8 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground"
            >
              <item.icon className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-1 border-t pt-4">
        <div className="flex h-8 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground">
          <SETTINGS_NAV_ITEM.icon className="size-4 shrink-0" aria-hidden />
          <span className="truncate">{SETTINGS_NAV_ITEM.label}</span>
        </div>
      </div>
    </nav>
  );
}

export function SidebarNav({ onNavigate }: SidebarNavProps) {
  return (
    <Suspense fallback={<SidebarNavFallback />}>
      <SidebarNavLinks onNavigate={onNavigate} />
    </Suspense>
  );
}
