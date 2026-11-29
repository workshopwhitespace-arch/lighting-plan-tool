import type { Transition, Variants } from "framer-motion";

/**
 * Shared Framer Motion configuration for the Lighting Plan Tool.
 *
 * Design principles:
 * - Fast, responsive, GPU-composited transitions (transform + opacity only).
 * - Smooth ease-in-out / cubic-bezier curves without exaggerated bounce.
 * - Strictly for UI chrome (dialogs, popovers, panels, toolbars, toasts, states).
 * - Never used on high-frequency canvas/SVG pointer-move or drawing loops.
 */

export const MOTION_EASE = [0.22, 1, 0.36, 1] as const;
export const MOTION_EASE_EXIT = [0.4, 0, 1, 1] as const;

export const MOTION_DURATION = {
  instant: 0.14,
  fast: 0.17,
  normal: 0.2,
  panel: 0.24,
} as const;

export const FAST_TRANSITION: Transition = {
  duration: MOTION_DURATION.fast,
  ease: MOTION_EASE,
};

export const DEFAULT_TRANSITION: Transition = {
  duration: MOTION_DURATION.normal,
  ease: MOTION_EASE,
};

export const PANEL_TRANSITION: Transition = {
  duration: MOTION_DURATION.panel,
  ease: MOTION_EASE,
};

export const EXIT_TRANSITION: Transition = {
  duration: MOTION_DURATION.instant,
  ease: MOTION_EASE_EXIT,
};

export const PANEL_EXIT_TRANSITION: Transition = {
  duration: 0.2,
  ease: MOTION_EASE_EXIT,
};

export const SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 34,
  mass: 0.8,
};

/** Subtle opacity fade for backdrops and inline status indicators. */
export const fadeVariants: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: FAST_TRANSITION },
  exit: { opacity: 0, transition: EXIT_TRANSITION },
};

/** Subtle fade + scale for popovers, selects, and dropdown menus (160-180ms). */
export const fadeScaleVariants: Variants = {
  initial: { opacity: 0, scale: 0.94, y: -4 },
  animate: { opacity: 1, scale: 1, y: 0, transition: FAST_TRANSITION },
  exit: { opacity: 0, scale: 0.95, y: -2, transition: EXIT_TRANSITION },
};

/** Smooth fade + scale for centered modal dialogs (200ms). */
export const dialogContentVariants: Variants = {
  initial: { opacity: 0, scale: 0.94, y: 8 },
  animate: { opacity: 1, scale: 1, y: 0, transition: DEFAULT_TRANSITION },
  exit: { opacity: 0, scale: 0.95, y: 6, transition: EXIT_TRANSITION },
};

/** Subtle fade + upward slide for empty states, cards, and toast notifications. */
export const fadeSlideUpVariants: Variants = {
  initial: { opacity: 0, y: 12, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1, transition: DEFAULT_TRANSITION },
  exit: { opacity: 0, y: 8, scale: 0.97, transition: EXIT_TRANSITION },
};

/** Subtle fade + downward slide for floating toolbars and top-anchored menus. */
export const fadeSlideDownVariants: Variants = {
  initial: { opacity: 0, y: -8 },
  animate: { opacity: 1, y: 0, transition: FAST_TRANSITION },
  exit: { opacity: 0, y: -6, transition: EXIT_TRANSITION },
};

/** Full smooth horizontal slide for left and right side drawers / sheets (240ms). */
export const panelSlideLeftVariants: Variants = {
  initial: { opacity: 0, x: "-100%" },
  animate: { opacity: 1, x: 0, transition: PANEL_TRANSITION },
  exit: { opacity: 0, x: "-100%", transition: PANEL_EXIT_TRANSITION },
};

export const panelSlideRightVariants: Variants = {
  initial: { opacity: 0, x: "100%" },
  animate: { opacity: 1, x: 0, transition: PANEL_TRANSITION },
  exit: { opacity: 0, x: "100%", transition: PANEL_EXIT_TRANSITION },
};

/** Vertical drawer slide variants for top and bottom sheets (240ms). */
export const sheetSlideTopVariants: Variants = {
  initial: { opacity: 0, y: "-100%" },
  animate: { opacity: 1, y: 0, transition: PANEL_TRANSITION },
  exit: { opacity: 0, y: "-100%", transition: PANEL_EXIT_TRANSITION },
};

export const sheetSlideBottomVariants: Variants = {
  initial: { opacity: 0, y: "100%" },
  animate: { opacity: 1, y: 0, transition: PANEL_TRANSITION },
  exit: { opacity: 0, y: "100%", transition: PANEL_EXIT_TRANSITION },
};

/** Subtle fade + lift for route/page navigation transitions (200ms). */
export const pageTransitionVariants: Variants = {
  initial: { opacity: 0, y: 6 },
  animate: { opacity: 1, y: 0, transition: DEFAULT_TRANSITION },
};

/** Micro-interaction props for buttons and interactive controls. */
export const interactiveTapProps = {
  whileTap: { scale: 0.97 },
  transition: FAST_TRANSITION,
} as const;

/** Micro-interaction props for color palette swatches. */
export const swatchMotionProps = {
  whileHover: { scale: 1.12 },
  whileTap: { scale: 0.94 },
  transition: FAST_TRANSITION,
} as const;
