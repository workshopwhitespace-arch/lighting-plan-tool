"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import type { UseEditorResult } from "@/hooks/use-editor";
import { CheckIcon, HistoryIcon, Redo2Icon, Undo2Icon } from "lucide-react";

export interface HistoryPanelProps {
  editor: UseEditorResult;
  onSelectEntry?: () => void;
}

/**
 * Lightweight Photoshop-style History Panel showing chronological floor edits,
 * the active history state, and dimmed redoable future states that can all be
 * restored with a single click.
 */
export function HistoryPanel({ editor, onSelectEntry }: HistoryPanelProps) {
  const {
    historyEntries = [],
    historyIndex = 0,
    undoAvailable,
    redoAvailable,
    undo,
    redo,
    jumpToHistory,
  } = editor;

  const actionCount = Math.max(0, historyEntries.length - 1);

  return (
    <div
      data-testid="history-panel"
      className="flex flex-col text-xs select-none"
    >
      <div className="flex items-center justify-between border-b px-3 py-2 bg-muted/30">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <HistoryIcon className="size-3.5 text-amber-500" />
          <span>History</span>
        </div>
        <span
          data-testid="history-count"
          className="text-[10px] font-mono text-muted-foreground"
        >
          {historyIndex}/{actionCount}
        </span>
      </div>

      <div
        data-testid="history-entries-list"
        className="max-h-64 overflow-y-auto divide-y divide-border/40"
      >
        {historyEntries.length === 0 ? (
          <div className="px-3 py-4 text-center text-[11px] text-muted-foreground">
            No actions recorded yet
          </div>
        ) : (
          historyEntries.map((entry, idx) => {
            const isCurrent = idx === historyIndex;
            const isFuture = idx > historyIndex;

            return (
              <button
                key={entry.id}
                type="button"
                data-testid={`history-entry-${idx}`}
                data-active={isCurrent ? "true" : "false"}
                data-future={isFuture ? "true" : "false"}
                onClick={() => {
                  jumpToHistory?.(idx);
                  onSelectEntry?.();
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left transition-colors ${
                  isCurrent
                    ? "bg-amber-500/15 text-foreground font-semibold"
                    : isFuture
                      ? "text-muted-foreground/60 italic hover:bg-muted/50"
                      : "text-foreground/90 hover:bg-muted/60"
                }`}
              >
                <span className="truncate flex-1 text-[11px]">
                  {entry.action}
                </span>
                {isCurrent ? (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-medium text-amber-700 dark:text-amber-400 shrink-0">
                    <CheckIcon className="size-2.5" />
                    Current
                  </span>
                ) : (
                  <span className="text-[10px] font-mono text-muted-foreground/70 shrink-0">
                    #{idx}
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between gap-1.5 border-t px-2.5 py-1.5 bg-muted/20">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={undo}
          disabled={!undoAvailable}
          data-testid="history-panel-undo"
          className="h-6 flex-1 gap-1 text-[11px]"
        >
          <Undo2Icon className="size-3" />
          Undo
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={redo}
          disabled={!redoAvailable}
          data-testid="history-panel-redo"
          className="h-6 flex-1 gap-1 text-[11px]"
        >
          <Redo2Icon className="size-3" />
          Redo
        </Button>
      </div>
    </div>
  );
}
