import path from "node:path";
import { defineConfig } from "vitest/config";

/**
 * Vitest runs the pure editor modules (fixture ops, history, quantities,
 * geometry) in a plain Node environment — no DOM required.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "src"),
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
