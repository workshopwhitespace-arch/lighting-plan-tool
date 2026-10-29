import { GlobalSearch } from "@/components/layout/global-search";
import { HeaderTitle } from "@/components/layout/header-title";
import { MobileNav } from "@/components/layout/mobile-nav";
import { UserMenu } from "@/components/layout/user-menu";
import { Separator } from "@/components/ui/separator";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b bg-background/85 px-4 backdrop-blur-md lg:px-6">
      <MobileNav />
      <HeaderTitle />
      <div className="ml-auto flex items-center gap-2">
        <GlobalSearch />
        <Separator orientation="vertical" className="mx-1 hidden h-6 sm:block" />
        <UserMenu />
      </div>
    </header>
  );
}
