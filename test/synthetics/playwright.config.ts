import { defineConfig, devices } from "@playwright/test";
import { loadSyntheticsRunnerEnv } from "../../shared/synthetics/env";

const env = loadSyntheticsRunnerEnv();

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./globalSetup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "../../playwright-report" }]],
  use: {
    baseURL: env.baseUrl,
    ignoreHTTPSErrors: true,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "off",
    ...devices["Desktop Chrome"],
  },
  outputDir: "../../test-results/synthetics",
});
