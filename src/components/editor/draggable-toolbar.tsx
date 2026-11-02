"use client";

import * as React from "react";
import { GripVerticalIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface DraggableToolbarProps {
  defaultPosition: { x: number; y: number };
  children: React.ReactNode;
  className?: string;
  dragHandleAriaLabel?: string;
  onPositionChange?: (pos: { x: number; y: number }) => void;
  testId?: string;
}

export function DraggableToolbar({
  defaultPosition,
  children,
  className,
  dragHandleAriaLabel = "Drag to reposition toolbar",
  onPositionChange,
  testId,
}: DraggableToolbarProps) {
  const [customPosition, setCustomPosition] = React.useState<{
    x: number;
    y: number;
  } | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const toolbarRef = React.useRef<HTMLDivElement | null>(null);
  const dragStartRef = React.useRef<{
    startX: number;
    startY: number;
    pointerX: number;
    pointerY: number;
  }>({ startX: 0, startY: 0, pointerX: 0, pointerY: 0 });

  const position = customPosition ?? defaultPosition;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const target = e.currentTarget;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture fails
    }

    setIsDragging(true);
    dragStartRef.current = {
      startX: position.x,
      startY: position.y,
      pointerX: e.clientX,
      pointerY: e.clientY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    e.preventDefault();
    e.stopPropagation();

    const toolbar = toolbarRef.current;
    const container = toolbar?.parentElement;
    if (!container || !toolbar) return;

    const containerRect = container.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();

    const deltaX = e.clientX - dragStartRef.current.pointerX;
    const deltaY = e.clientY - dragStartRef.current.pointerY;

    const maxX = Math.max(8, containerRect.width - toolbarRect.width - 8);
    const maxY = Math.max(8, containerRect.height - toolbarRect.height - 8);

    const nextX = Math.max(8, Math.min(maxX, dragStartRef.current.startX + deltaX));
    const nextY = Math.max(8, Math.min(maxY, dragStartRef.current.startY + deltaY));

    const nextPos = { x: nextX, y: nextY };
    setCustomPosition(nextPos);
    onPositionChange?.(nextPos);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDragging) {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      setIsDragging(false);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCustomPosition(null);
    onPositionChange?.(defaultPosition);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 20 : 5;
    let nextX = position.x;
    let nextY = position.y;

    if (e.key === "ArrowLeft") nextX -= step;
    else if (e.key === "ArrowRight") nextX += step;
    else if (e.key === "ArrowUp") nextY -= step;
    else if (e.key === "ArrowDown") nextY += step;
    else if (e.key === "Home") {
      setCustomPosition(null);
      onPositionChange?.(defaultPosition);
      return;
    } else {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const toolbar = toolbarRef.current;
    const container = toolbar?.parentElement;
    if (container && toolbar) {
      const containerRect = container.getBoundingClientRect();
      const toolbarRect = toolbar.getBoundingClientRect();
      const maxX = Math.max(8, containerRect.width - toolbarRect.width - 8);
      const maxY = Math.max(8, containerRect.height - toolbarRect.height - 8);
      nextX = Math.max(8, Math.min(maxX, nextX));
      nextY = Math.max(8, Math.min(maxY, nextY));
    }

    const nextPos = { x: nextX, y: nextY };
    setCustomPosition(nextPos);
    onPositionChange?.(nextPos);
  };

  return (
    <div
      ref={toolbarRef}
      data-testid={testId}
      style={{
        transform: `translate3d(${position.x}px, ${position.y}px, 0)`,
      }}
      className={cn(
        "absolute top-0 left-0 z-20 pointer-events-auto flex items-center gap-1 transition-shadow",
        isDragging && "z-30 select-none shadow-xl",
        className,
      )}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label={dragHandleAriaLabel}
        title="Drag to move toolbar · Double-click to reset position"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onKeyDown={handleKeyDown}
        className="flex h-7 w-4.5 cursor-grab items-center justify-center rounded-lg border bg-card/95 text-muted-foreground/60 shadow-sm backdrop-blur-md transition-colors hover:text-foreground active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring select-none"
      >
        <GripVerticalIcon className="size-3.5" />
      </div>
      {children}
    </div>
  );
}
