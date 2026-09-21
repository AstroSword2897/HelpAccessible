import type { Page } from "@playwright/test";
import type { SyntheticsRunnerEnv } from "../../../shared/synthetics/env";

/** Attach synthetic trace headers only to same-origin requests (avoids font/CDN CORS failures). */
export async function attachSyntheticRequestHeaders(
  page: Page,
  env: SyntheticsRunnerEnv,
  runId: string,
): Promise<void> {
  const origin = env.baseUrl.replace(/\/$/, "");
  const requestId = `syntrun_${runId.slice(0, 20)}`;
  await page.setExtraHTTPHeaders({
    "X-Request-ID": requestId,
    "X-Synthetic-Run-Id": requestId,
    "X-Synthetic-Secret": env.sharedSecret,
  });
  await page.route(`${origin}/**`, async (route) => {
    const headers = {
      ...route.request().headers(),
      "X-Request-ID": requestId,
      "X-Synthetic-Run-Id": requestId,
      "X-Synthetic-Secret": env.sharedSecret,
    };
    await route.continue({ headers });
  });
}
