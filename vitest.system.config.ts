import { defineConfig } from "vitest/config";
import path from "path";

/**
 * System tests: real Postgres + Express private bind.
 * Requires DATABASE_URL. Skipped automatically when unset.
 * HTTPS-first: set PUBLIC_APP_URL=https://localhost in CI.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/system/**/*.system.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    globals: true,
    setupFiles: [],
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "./shared"),
      "@": path.resolve(__dirname, "./client/src"),
    },
  },
});
