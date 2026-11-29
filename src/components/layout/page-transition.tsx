"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { usePathname } from "next/navigation";
import { pageTransitionVariants } from "@/lib/animations";

function PageTransitionInner({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <motion.div
      key={pathname}
      data-testid="page-transition-wrapper"
      variants={pageTransitionVariants}
      initial="initial"
      animate="animate"
      className="flex min-h-0 w-full flex-1 flex-col"
    >
      {children}
    </motion.div>
  );
}

/**
 * Wraps route content with a subtle GPU-composited fade transition on navigation.
 * Uses Suspense so Next.js 16 dynamic prerendering remains non-blocking.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-0 w-full flex-1 flex-col">{children}</div>
      }
    >
      <PageTransitionInner>{children}</PageTransitionInner>
    </React.Suspense>
  );
}
