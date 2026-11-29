"use client";

import * as React from "react";

/**
 * Manages controlled or uncontrolled Radix `open` state so child Content/Overlay
 * wrappers can coordinate Framer Motion `AnimatePresence` exit animations.
 */
export function useControlledOpenState(
  open: boolean | undefined,
  defaultOpen: boolean | undefined,
  onOpenChange: ((open: boolean) => void) | undefined,
) {
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(
    Boolean(defaultOpen),
  );
  const isOpen = open !== undefined ? open : uncontrolledOpen;

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (open === undefined) {
        setUncontrolledOpen(nextOpen);
      }
      onOpenChange?.(nextOpen);
    },
    [open, onOpenChange],
  );

  return { isOpen, handleOpenChange };
}

/**
 * Coordinates Radix `forceMount` with Framer Motion `AnimatePresence`:
 * keeps Portal/Content mounted while `exit` runs, then releases `forceMount`
 * cleanly on `onExitComplete`.
 */
export function useAnimatedPresence(isOpen: boolean) {
  const [exiting, setExiting] = React.useState(false);
  const [prevOpen, setPrevOpen] = React.useState(isOpen);

  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    setExiting(!isOpen);
  }

  const shouldMount = isOpen || exiting;

  const handleExitComplete = React.useCallback(() => {
    setExiting(false);
  }, []);

  React.useEffect(() => {
    if (!exiting) return;
    const timer = window.setTimeout(() => {
      setExiting(false);
    }, 380);
    return () => window.clearTimeout(timer);
  }, [exiting]);

  return { shouldMount, handleExitComplete };
}
