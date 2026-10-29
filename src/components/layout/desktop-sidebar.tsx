import { SidebarBrand } from "@/components/layout/sidebar-brand";
import { SidebarNav } from "@/components/layout/sidebar-nav";
import { Badge } from "@/components/ui/badge";

export function DesktopSidebar() {
  return (
    <aside className="sticky top-0 hidden h-svh w-60 shrink-0 flex-col border-r bg-card lg:flex">
      <div className="border-b px-3 py-3.5">
        <SidebarBrand />
      </div>
      <SidebarNav />
      <div className="flex items-center justify-between border-t px-5 py-3">
        <p className="text-[11px] text-muted-foreground">Phase 1 · Local</p>
        <Badge variant="outline" className="text-[10px] text-muted-foreground">
          v0.1.0
        </Badge>
      </div>
    </aside>
  );
}
