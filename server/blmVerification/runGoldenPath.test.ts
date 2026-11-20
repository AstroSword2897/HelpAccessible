/** @vitest-environment node */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { resetStorageForTests } from "../storage";
import { runBlmVerification } from "./runGoldenPath";
import { assessBlmVerificationEnvironment } from "./envSafety";

describe("BLM verification harness", () => {
  beforeAll(() => {
    mswServer.close();
  });
  afterAll(() => {
    mswServer.listen({ onUnhandledRequest: "error" });
  });

  beforeEach(() => {
    process.env.NODE_ENV = "test";
    delete process.env.ALLOW_SYNTHETIC_BLM_VERIFICATION;
    delete process.env.BLM_VERIFICATION_ENV;
    delete process.env.ENVIRONMENT;
    delete process.env.APP_ENV;
    resetStorageForTests();
  });

  it("golden-path: ingest → persist → pattern → recommendation with isolation", async () => {
    const result = await runBlmVerification({ scenario: "golden-path" });
    expect(result.overallStatus).toBe("degraded"); // metrics degraded by design
    const byName = Object.fromEntries(result.checks.map((c) => [c.name, c]));
    expect(byName.environment_safety?.status).toBe("passed");
    expect(byName.abc_event_ingestion?.status).toBe("passed");
    expect(byName.persistence?.status).toBe("passed");
    expect(byName.ordinary_path_exclusion?.status).toBe("passed");
    expect(byName.pattern_and_recommendation?.status).toBe("passed");
    expect(byName.unauthorized_write?.status).toBe("passed");
    expect(byName.unauthorized_read?.status).toBe("passed");
    expect(byName.cleanup?.status).toBe("passed");
    expect(byName.metrics_telemetry?.status).toBe("degraded");
    expect(result.cleanup.succeeded).toBe(true);
  });

  it("insufficient-evidence does not produce golden recommendation", async () => {
    const result = await runBlmVerification({ scenario: "insufficient-evidence" });
    const pattern = result.checks.find((c) => c.name === "pattern_and_recommendation");
    expect(pattern?.status).toBe("passed");
  });

  it("single event: recommends, applies once, prevents a duplicate, and records completion", async () => {
    const result = await runBlmVerification({ scenario: "single-event-support" });
    const byName = Object.fromEntries(result.checks.map((check) => [check.name, check]));

    expect(result.overallStatus).toBe("degraded"); // live metrics remain external to this harness
    expect(result.artifacts.eventCount).toBe(1);
    expect(byName.pattern_and_recommendation?.status).toBe("passed");
    expect(byName.care_plan_end_to_end?.status).toBe("passed");
    expect(byName.cleanup?.status).toBe("passed");
  });

  it("refuses production without overrides", () => {
    process.env.NODE_ENV = "production";
    const assessment = assessBlmVerificationEnvironment();
    expect(assessment.allowed).toBe(false);
  });

  it("require-metrics fails when requested", async () => {
    const result = await runBlmVerification({
      scenario: "golden-path",
      requireMetrics: true,
    });
    expect(result.overallStatus).toBe("failed");
    expect(result.checks.find((c) => c.name === "metrics_telemetry")?.status).toBe("failed");
  });

  it("require-worker fails (sync architecture)", async () => {
    const result = await runBlmVerification({
      scenario: "golden-path",
      requireWorker: true,
    });
    expect(result.overallStatus).toBe("failed");
    expect(result.checks.find((c) => c.name === "trigger_and_processing")?.status).toBe("failed");
  });

  it("two runs with different runIds do not share artifact labels", async () => {
    const a = await runBlmVerification({ scenario: "golden-path", keepData: true });
    const b = await runBlmVerification({ scenario: "golden-path", keepData: true });
    expect(a.runId).not.toBe(b.runId);
    expect(a.artifacts.eventCount).toBeGreaterThan(0);
    expect(b.artifacts.eventCount).toBeGreaterThan(0);
  });
});

describe("BLM env safety production-synthetic", () => {
  it("allows production only with full override set", () => {
    process.env.NODE_ENV = "production";
    process.env.ALLOW_SYNTHETIC_BLM_VERIFICATION = "true";
    process.env.BLM_VERIFICATION_ENV = "production-synthetic";
    expect(assessBlmVerificationEnvironment({ allowProductionSyntheticCli: true }).allowed).toBe(true);
    expect(assessBlmVerificationEnvironment({ allowProductionSyntheticCli: false }).allowed).toBe(false);
  });
});
