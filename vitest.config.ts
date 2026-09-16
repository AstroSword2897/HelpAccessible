import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    include: ["**/*.test.ts", "**/*.test.tsx"],
    /** Heavy property/stress loops live in test/stress — run via `npm run test:stress` */
    exclude: [
      "**/node_modules/**",
      "**/dist/**",
      "auth-service/**",
      "aac-service/**",
      "assessment-service/**",
      "test/stress/**",
      "test/system/**",
      "test/synthetics/e2e/**",
      "test/synthetics/exploratory/**",
      "**/*.integration.test.ts",
    ],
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
