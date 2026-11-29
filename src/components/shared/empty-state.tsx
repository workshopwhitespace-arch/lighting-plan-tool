"use client";

import { motion } from "framer-motion";
import { fadeSlideUpVariants } from "@/lib/animations";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Optional call-to-action rendered under the description. */
  children?: ReactNode;
  /** Optional feature bullets rendered under the description. */
  bullets?: string[];
  className?: string;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  children,
  bullets,
  className,
}: EmptyStateProps) {
  return (
    <motion.div
      variants={fadeSlideUpVariants}
      initial="initial"
      animate="animate"
      className={cn(
        "flex flex-col items-center justify-center rounded-xl border border-dashed bg-card px-6 py-14 text-center",
        className,
      )}
    >
      <span className="mb-1 flex size-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600 ring-1 ring-amber-200/70">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="flex max-w-md flex-col gap-1.5">
        <h3 className="text-sm font-semibold tracking-tight">{title}</h3>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {description}
        </p>
      </div>
      {bullets && bullets.length > 0 ? (
        <ul className="mt-4 flex flex-col items-start gap-1.5 text-left">
          {bullets.map((bullet) => (
            <li
              key={bullet}
              className="flex items-center gap-2 text-xs text-muted-foreground"
            >
              <span
                className="size-1 rounded-full bg-amber-500"
                aria-hidden
              />
              {bullet}
            </li>
          ))}
        </ul>
      ) : null}
      {children ? <div className="mt-5">{children}</div> : null}
    </motion.div>
  );
}
