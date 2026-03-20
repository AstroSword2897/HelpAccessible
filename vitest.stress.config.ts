import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

/** Dedicated config for high-iteration stress tests (see test/stress/). */
export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    include: ["test/stress/**/*.test.ts"],
    globals: true,
    setupFiles: ["./test/setup.ts"],
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "./shared"),
      "@": path.resolve(__dirname, "./client/src"),
    },
  },
});
