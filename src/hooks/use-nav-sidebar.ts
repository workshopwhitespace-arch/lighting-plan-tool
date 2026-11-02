"use client";

import * as React from "react";

const STORAGE_KEY = "lumen.plan.nav-sidebar.v1";

let isCollapsedCache: boolean | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getNavSidebarSnapshot(): boolean {
  if (isCollapsedCache === null) {
    if (typeof window !== "undefined") {
      try {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        isCollapsedCache = stored === "collapsed";
      } catch {
        isCollapsedCache = false;
      }
    } else {
      return false;
    }
  }
  return isCollapsedCache;
}

function getServerSnapshot(): boolean {
  return false;
}

export function setNavSidebarCollapsed(collapsed: boolean): void {
  isCollapsedCache = collapsed;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        collapsed ? "collapsed" : "expanded",
      );
    } catch {
      // Ignore storage quota / access errors
    }
  }
  emit();
}

export function toggleNavSidebar(): void {
  setNavSidebarCollapsed(!getNavSidebarSnapshot());
}

export function useNavSidebar() {
  const isCollapsed = React.useSyncExternalStore(
    subscribe,
    getNavSidebarSnapshot,
    getServerSnapshot,
  );

  const toggle = React.useCallback(() => {
    toggleNavSidebar();
  }, []);

  const setCollapsed = React.useCallback((collapsed: boolean) => {
    setNavSidebarCollapsed(collapsed);
  }, []);

  return {
    isCollapsed,
    toggle,
    setCollapsed,
  };
}
