import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  setNavSidebarCollapsed,
  toggleNavSidebar,
  useNavSidebar,
  getNavSidebarSnapshot,
} from "./use-nav-sidebar";
import * as React from "react";
import { renderToString } from "react-dom/server";

function TestComponent() {
  const { isCollapsed } = useNavSidebar();
  return <div data-collapsed={isCollapsed ? "true" : "false"} />;
}

describe("useNavSidebar", () => {
  const store = new Map<string, string>();
  const originalWindow = globalThis.window;

  beforeEach(() => {
    store.clear();
    (globalThis as unknown as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    };
    setNavSidebarCollapsed(false);
  });

  afterEach(() => {
    (globalThis as unknown as { window: unknown }).window = originalWindow;
  });

  it("defaults to expanded (not collapsed)", () => {
    expect(getNavSidebarSnapshot()).toBe(false);
    const html = renderToString(<TestComponent />);
    expect(html).toContain('data-collapsed="false"');
  });

  it("toggles collapsed state and updates localStorage", () => {
    toggleNavSidebar();
    expect(getNavSidebarSnapshot()).toBe(true);
    expect(store.get("lumen.plan.nav-sidebar.v1")).toBe("collapsed");

    toggleNavSidebar();
    expect(getNavSidebarSnapshot()).toBe(false);
    expect(store.get("lumen.plan.nav-sidebar.v1")).toBe("expanded");
  });

  it("allows setting collapsed explicitly", () => {
    setNavSidebarCollapsed(true);
    expect(getNavSidebarSnapshot()).toBe(true);
    expect(store.get("lumen.plan.nav-sidebar.v1")).toBe("collapsed");

    setNavSidebarCollapsed(false);
    expect(getNavSidebarSnapshot()).toBe(false);
    expect(store.get("lumen.plan.nav-sidebar.v1")).toBe("expanded");
  });

  it("loads stored preference on initial read", () => {
    store.set("lumen.plan.nav-sidebar.v1", "collapsed");
    setNavSidebarCollapsed(true);
    expect(getNavSidebarSnapshot()).toBe(true);
  });
});
