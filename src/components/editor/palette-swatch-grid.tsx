"use client";

import * as React from "react";
import { motion } from "framer-motion";
import { swatchMotionProps } from "@/lib/animations";
import { BALANCED_20_PALETTE, type PaletteColor } from "@/lib/editor/palette";

interface PaletteSwatchGridProps {
  selectedColor: string;
  onSelect: (color: PaletteColor) => void;
  testId: string;
  variant?: "panel" | "popover";
  ariaLabelForColor?: (color: PaletteColor) => string;
}

/**
 * Renders the 20 architectural palette colors in a balanced 5-column grid
 * separating similar hues and tones horizontally and vertically.
 */
export function PaletteSwatchGrid({
  selectedColor,
  onSelect,
  testId,
  variant = "panel",
  ariaLabelForColor,
}: PaletteSwatchGridProps) {
  const normalizedSelected = selectedColor.trim().toUpperCase();
  const isPopover = variant === "popover";

  return (
    <div
      className={
        isPopover
          ? "grid grid-cols-5 gap-1.5"
          : "grid grid-cols-5 gap-1 rounded-md border bg-card p-1.5"
      }
      data-testid={testId}
    >
      {BALANCED_20_PALETTE.map((color, idx) => {
        const displayNumber = idx + 1;
        const isSelected = normalizedSelected === color.hex.toUpperCase();
        return (
          <motion.button
            key={color.index}
            type="button"
            {...swatchMotionProps}
            onClick={() => onSelect(color)}
            title={`${displayNumber}. ${color.name} (${color.hex})`}
            aria-label={ariaLabelForColor ? ariaLabelForColor(color) : `Select ${color.name}`}
            className={
              isPopover
                ? `group relative flex h-7 w-full items-center justify-center rounded-md border text-[10px] font-bold ${
                    isSelected ? "ring-2 ring-foreground ring-offset-1" : "border-black/15"
                  }`
                : `group relative flex h-6 w-full items-center justify-center rounded text-[9px] font-bold ${
                    isSelected
                      ? "ring-2 ring-foreground ring-offset-1 z-10"
                      : "border border-black/10 opacity-90 hover:opacity-100"
                  }`
            }
            style={{
              backgroundColor: color.hex,
              color: color.darkText ? "#000000" : "#FFFFFF",
            }}
          >
            <span>{displayNumber}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
