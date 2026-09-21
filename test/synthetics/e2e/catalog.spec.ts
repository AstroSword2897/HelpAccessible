import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { loadSyntheticsRunnerEnv } from "../../../shared/synthetics/env";
import { ACTIONS, assertBackend, type ActionContext } from "../actions";
import { loadCatalog } from "../runner/loadCatalog";
import { leaseAccount, releaseAccount } from "../runner/lease";
import { logSyntheticEvent, recordSyntheticRun, startSyntheticsTelemetry, shutdownSyntheticsTelemetry } from "../runner/telemetry";
import { foldVerdict, type AssertionFailure } from "../runner/verdict";
import { attachJourneyWatch } from "../runner/watch";
import { attachSyntheticRequestHeaders } from "../runner/headers";

const env = loadSyntheticsRunnerEnv();
const catalog = loadCatalog(env.schedule);

test.beforeAll(() => {
  startSyntheticsTelemetry(env);
});

test.afterAll(async () => {
  await shutdownSyntheticsTelemetry();
});

for (const scenario of catalog) {
  test(scenario.id, async ({ page, request }) => {
    test.setTimeout(scenario.timeout_ms + 15_000);
    const runId = randomUUID().replace(/-/g, "").slice(0, 24);
    await attachSyntheticRequestHeaders(page, env, runId);

    const started = Date.now();
    const failures: AssertionFailure[] = [];
    let blockedReason: string | undefined;
    let infraError: string | undefined;
    let timedOut = false;
    let leasePublicId: string | undefined;
    const watch = attachJourneyWatch(page);

    try {
      const ready = await request.get(`${env.baseUrl}/ready`);
      if (!ready.ok()) {
        infraError = `staging /ready ${ready.status()}`;
      } else {
        const lease = await leaseAccount(env, scenario.persona);
        leasePublicId = lease.publicId;
        const ctx: ActionContext = {
          page,
          request,
          baseUrl: env.baseUrl,
          lease,
          scenario,
          runId,
        };
        for (const step of scenario.steps) {
          const fn = ACTIONS[step.action];
          if (!fn) throw new Error(`Unknown action ${step.action}`);
          await fn(ctx);
        }
        for (const ui of scenario.assertions.ui ?? []) {
          if (ui.name && ui.role === "heading") {
            await expect(page.getByRole("heading", { name: ui.name })).toBeVisible();
          }
        }
        for (const backend of scenario.assertions.backend ?? []) {
          await assertBackend(ctx, backend.kind);
        }
        if (watch.http5xx.length > (scenario.assertions.http_5xx ?? 0)) {
          failures.push({
            layer: "http",
            expected: `${scenario.assertions.http_5xx} 5xx`,
            actual: JSON.stringify(watch.http5xx.slice(0, 5)),
          });
        }
        if (watch.consoleErrors.length > (scenario.assertions.console_errors ?? 0)) {
          failures.push({
            layer: "console",
            expected: `${scenario.assertions.console_errors} console errors`,
            actual: watch.consoleErrors.slice(0, 5).join(" | "),
          });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/timeout/i.test(message)) timedOut = true;
      if (
        /reCAPTCHA|synthetics lease failed|no idle synthetic account|429|Too many authentication|rate limit|UNTESTABLE:/i.test(
          message,
        )
      ) {
        blockedReason = message;
      }
      if (!timedOut && !blockedReason && !infraError) {
        failures.push({ layer: "ui", expected: "step success", actual: message });
      }
    } finally {
      if (leasePublicId) await releaseAccount(env, leasePublicId);
    }

    if (
      !blockedReason
      && watch.consoleErrors.some((text) => /429|Too many authentication|rate limit/i.test(text))
    ) {
      blockedReason = "authentication blocked (429 / rate limit)";
    }

    const durationMs = Date.now() - started;
    const verdict = foldVerdict({ timeout: timedOut, blockedReason, infraError, failures });
    const workflow = scenario.id.split(".")[1] ?? scenario.id;
    recordSyntheticRun({ workflow, severity: scenario.severity, verdict, durationMs });
    logSyntheticEvent({
      test_id: scenario.id,
      synthetic_user: leasePublicId ?? null,
      scenario: scenario.goal,
      verdict,
      duration_ms: durationMs,
      url: page.url(),
      expected: failures[0]?.expected ?? "all assertions",
      actual: failures[0]?.actual ?? verdict,
      http_status: watch.http5xx[0]?.status ?? null,
      console_errors: watch.consoleErrors.slice(0, 8),
      trace_id: runId,
    });

    expect(verdict, JSON.stringify({ verdict, failures, infraError, blockedReason })).toBe("PASS");
  });
}
