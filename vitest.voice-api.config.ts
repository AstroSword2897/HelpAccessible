import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    include: [
      "voice-api/src/voiceApi.integration.test.ts",
      "voice-api/src/internalRoutes.integration.test.ts",
      "voice-api/src/voiceApiClient.integration.test.ts",
      "server/voiceApiFeatureFlag.integration.test.ts",
    ],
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
