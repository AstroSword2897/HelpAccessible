import { defineConfig } from "vitest/config";
import path from "path";

/**
 * Auth dual-write DB integration (main + nightly).
 * Requires DATABASE_URL and AUTH_SCHEMA_DUAL_WRITE=true with migration 039 applied.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["server/storage/db/authDualWrite.integration.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
    globals: true,
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "./shared"),
      "@": path.resolve(__dirname, "./client/src"),
    },
  },
});
