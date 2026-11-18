"use client";

import { pageTitleFor } from "@/lib/navigation";
import { usePathname } from "next/navigation";
import { Suspense } from "react";

/**
 * `usePathname` suspends during prerendering on routes with unknown dynamic
 * params, so the title sits behind a Suspense boundary with a static
 * fallback (Next 16 cache components requirement).
 */
function HeaderTitleText() {
  const pathname = usePathname();
  const title = pageTitleFor(pathname);

  return (
    <div className="flex min-w-0 items-center gap-2">
      <h1 className="truncate max-w-[130px] sm:max-w-none text-sm font-semibold tracking-tight text-foreground">
        {title}
      </h1>
    </div>
  );
}

export function HeaderTitle() {
  return (
    <Suspense
      fallback={
        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate max-w-[130px] sm:max-w-none text-sm font-semibold tracking-tight text-foreground">
            Lighting Layout Tool
          </h1>
        </div>
      }
    >
      <HeaderTitleText />
    </Suspense>
  );
}
