"use client";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { NAV_SECTIONS, SETTINGS_NAV_ITEM } from "@/lib/navigation";
import { SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

/**
 * Global command palette. Searches the real navigation of the app and
 * navigates on selection — bound to ⌘K / Ctrl+K.
 */
export function GlobalSearch() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((current) => !current);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  function goTo(href: string) {
    setOpen(false);
    router.push(href);
  }

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen(true)}
        className="h-8 justify-between gap-2 text-muted-foreground sm:w-56"
      >
        <span className="flex items-center gap-2">
          <SearchIcon aria-hidden />
          <span className="hidden sm:inline">Search pages…</span>
          <span className="sm:hidden">Search</span>
        </span>
        <kbd className="pointer-events-none hidden h-5 items-center rounded border bg-muted px-1.5 font-mono text-[10px] font-medium sm:inline-flex">
          ⌘K
        </kbd>
      </Button>

      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search"
        description="Search pages and settings of Lumen Plan."
      >
        <Command>
          <CommandInput placeholder="Type a page name…" />
          <CommandList>
            <CommandEmpty>No matching pages found.</CommandEmpty>
            {NAV_SECTIONS.map((section) => (
              <CommandGroup key={section.title} heading={section.title}>
                {section.items.map((item) => (
                  <CommandItem
                    key={item.href}
                    value={`${item.label} ${item.description}`}
                    onSelect={() => goTo(item.href)}
                  >
                    <item.icon aria-hidden />
                    {item.label}
                    <span className="ml-auto hidden max-w-36 truncate text-xs text-muted-foreground group-data-selected/command-item:hidden md:block">
                      {item.description}
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            <CommandGroup heading="Account">
              <CommandItem
                value={`${SETTINGS_NAV_ITEM.label} ${SETTINGS_NAV_ITEM.description}`}
                onSelect={() => goTo(SETTINGS_NAV_ITEM.href)}
              >
                <SETTINGS_NAV_ITEM.icon aria-hidden />
                {SETTINGS_NAV_ITEM.label}
                <span className="ml-auto hidden max-w-36 truncate text-xs text-muted-foreground md:block">
                  {SETTINGS_NAV_ITEM.description}
                </span>
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
