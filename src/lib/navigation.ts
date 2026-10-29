import type { LucideIcon } from "lucide-react";
import {
  CalendarClock,
  FolderKanban,
  LayoutDashboard,
  Lightbulb,
  Settings2,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: "Workspace",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        description: "Workspace overview",
      },
      {
        label: "Projects",
        href: "/projects",
        icon: FolderKanban,
        description: "Manage lighting projects",
      },
    ],
  },
  {
    title: "Library",
    items: [
      {
        label: "Fixture Library",
        href: "/fixtures",
        icon: Lightbulb,
        description: "Luminaires and accessories",
      },
    ],
  },
  {
    title: "Output",
    items: [
      {
        label: "Schedules & Exports",
        href: "/schedules",
        icon: CalendarClock,
        description: "Schedules of record and drawing sets",
      },
    ],
  },
];

export const SETTINGS_NAV_ITEM: NavItem = {
  label: "Settings",
  href: "/settings",
  icon: Settings2,
  description: "Workspace preferences",
};

export const ALL_NAV_ITEMS: NavItem[] = [
  ...NAV_SECTIONS.flatMap((section) => section.items),
  SETTINGS_NAV_ITEM,
];

/** Resolves the visible page title for a given pathname. */
export function pageTitleFor(pathname: string): string {
  const match = ALL_NAV_ITEMS.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  return match?.label ?? "Lumen Plan";
}
