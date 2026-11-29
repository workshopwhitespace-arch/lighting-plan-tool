import { AppHeader } from "@/components/layout/app-header";
import { DesktopSidebar } from "@/components/layout/desktop-sidebar";
import { PageTransition } from "@/components/layout/page-transition";
import type { ReactNode } from "react";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-svh w-full bg-background">
      <DesktopSidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader />
        <main
          data-app-main
          className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 lg:px-8 lg:py-8 has-[[data-editor-root]]:max-w-none has-[[data-editor-root]]:p-0"
        >
          <PageTransition>{children}</PageTransition>
        </main>
      </div>
    </div>
  );
}
