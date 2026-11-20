/**
 * Deterministic BLM golden-path verifier against the real pipeline (MemoryStorage / IStorage).
 * Processing model: synchronous on GET recommendations (no worker/queue).
 */

import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { setStorageForTests, type IStorage } from "../storage";
import { MemoryStorage } from "../storage/MemoryStorage";
import { registerBehaviorRoutes } from "../routes/registerBehaviorRoutes";
import { loadBehaviorRecommendations } from "../behaviorPhase3";
import {
  BLM_GOLDEN_ANTECEDENT,
  BLM_GOLDEN_BEHAVIOR,
  BLM_GOLDEN_CONSEQUENCE,
  BLM_GOLDEN_EVENT_COUNT,
  BLM_GOLDEN_INTERVENTION_ID,
  BLM_GOLDEN_PATTERN_IDS,
  BLM_VERIFY_TAG,
  blmVerifyRunTag,
  filterBlmVerificationEventsForRun,
  newBlmVerifyRunId,
  type BlmVerificationCheck,
  type BlmVerificationResult,
  type BlmVerificationStatus,
} from "@shared/behavior/blmVerification";
import { assessBlmVerificationEnvironment } from "./envSafety";

export type RunBlmVerificationOptions = {
  scenario?: "golden-path" | "single-event-support" | "insufficient-evidence";
  keepData?: boolean;
  requireMetrics?: boolean;
  requireWorker?: boolean;
  allowProductionSyntheticCli?: boolean;
  /** Inject storage (defaults to ephemeral MemoryStorage). */
  storage?: IStorage;
  /** Fixed clock for deterministic occurredAt spacing. */
  now?: Date;
};

type JsonResponse = { status: number; json: Record<string, unknown> | unknown[] };

function daysAgoIso(now: Date, n: number): string {
  const d = new Date(now);
  d.setUTCHours(10, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString();
}

type BehaviorSessionUser = {
  id: number;
  email: string;
  name: string;
  role?: "caregiver" | "therapist";
};

async function withBehaviorApp(
  storage: IStorage,
  sessionUser: BehaviorSessionUser,
  run: (request: (method: string, path: string, body?: unknown) => Promise<JsonResponse>) => Promise<void>,
): Promise<void> {
  const prevEnv = process.env.NODE_ENV;
  if (prevEnv !== "test") process.env.NODE_ENV = "test";
  setStorageForTests(storage);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as express.Request & { sessionUser: typeof sessionUser }).sessionUser = sessionUser;
    // In-process only: lets verification-tagged events keep their reserved tags (stripped on real HTTP).
    req.blmVerificationContext = true;
    next();
  });
  registerBehaviorRoutes(app);

  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = server.address() as { port: number };

  const request = (method: string, path: string, body?: unknown): Promise<JsonResponse> =>
    new Promise((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path,
          method,
          headers: payload
            ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }
            : undefined,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (chunk) => chunks.push(chunk));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            resolve({
              status: res.statusCode ?? 0,
              json: text ? (JSON.parse(text) as Record<string, unknown>) : {},
            });
          });
        },
      );
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });

  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    // Keep the injected storage for subsequent checks; do not resetStorageForTests here.
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
}

function check(
  name: string,
  status: BlmVerificationStatus,
  started: number,
  summary: string,
  evidence: Record<string, unknown> = {},
  error?: { code?: string; message: string },
): BlmVerificationCheck {
  return {
    name,
    status,
    durationMs: Math.max(0, Date.now() - started),
    summary,
    evidence,
    error,
  };
}

function overallFrom(checks: BlmVerificationCheck[]): BlmVerificationResult["overallStatus"] {
  if (checks.some((c) => c.status === "failed")) return "failed";
  if (checks.some((c) => c.status === "inconclusive")) return "inconclusive";
  if (checks.some((c) => c.status === "degraded")) return "degraded";
  return "passed";
}

export async function runBlmVerification(
  options: RunBlmVerificationOptions = {},
): Promise<BlmVerificationResult> {
  const startedAt = new Date();
  const runId = newBlmVerifyRunId(startedAt);
  const scenario = options.scenario ?? "golden-path";
  const now = options.now ?? startedAt;
  const checks: BlmVerificationCheck[] = [];
  const keepData = options.keepData === true;

  let eventCount = 0;
  let patternCount = 0;
  let recommendationCount = 0;
  let traceCount = 0;
  let caregiverId: number | undefined;
  let childId: number | undefined;
  let unauthorizedId: number | undefined;
  let cleanupAttempted = false;
  let cleanupSucceeded = false;
  const cleanupFailures: string[] = [];

  const envStarted = Date.now();
  const env = assessBlmVerificationEnvironment({
    allowProductionSyntheticCli: options.allowProductionSyntheticCli,
  });
  if (!env.allowed) {
    checks.push(
      check("environment_safety", "inconclusive", envStarted, env.reason, {
        environment: env.environment,
      }),
    );
    return {
      runId,
      scenario,
      environment: env.environment,
      startedAt: startedAt.toISOString(),
      completedAt: new Date().toISOString(),
      overallStatus: "inconclusive",
      checks,
      artifacts: { eventCount: 0 },
      cleanup: {
        attempted: false,
        succeeded: true,
        retainedByRequest: false,
      },
    };
  }
  checks.push(
    check("environment_safety", "passed", envStarted, env.reason, {
      environment: env.environment,
    }),
  );

  const storage = options.storage ?? new MemoryStorage();
  const ownsStorage = !options.storage;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  setStorageForTests(storage);

  try {
    const authStarted = Date.now();
    const caregiver = await storage.createUser({
      email: `blm-verify-${runId}@example.invalid`,
      passwordHash: "blm-verify-not-a-real-hash",
      name: "BLM Verify Caregiver",
      role: "caregiver",
    } as never);
    const unauthorized = await storage.createUser({
      email: `blm-verify-unauth-${runId}@example.invalid`,
      passwordHash: "blm-verify-not-a-real-hash",
      name: "BLM Verify Other",
      role: "caregiver",
    } as never);
    const child = await storage.createChildProfile({
      userId: caregiver.id,
      name: `BLM Verify Child ${runId.slice(-8)}`,
      avatar: "default-avatar.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
    });
    caregiverId = caregiver.id;
    unauthorizedId = unauthorized.id;
    childId = child.id;
    checks.push(
      check("authentication_isolation_setup", "passed", authStarted, "Synthetic caregiver, child, and unauthorized peer created.", {
        caregiverIdLabel: `user:${caregiver.id}`,
        childIdLabel: `child:${child.id}`,
        unauthorizedIdLabel: `user:${unauthorized.id}`,
      }),
    );

    const eventCountTarget = scenario === "golden-path" ? BLM_GOLDEN_EVENT_COUNT : 1;
    const tags = [
      BLM_VERIFY_TAG,
      blmVerifyRunTag(runId),
      ...(scenario === "insufficient-evidence" ? [] : ["transition"]),
    ];

    const ingestStarted = Date.now();
    const createdIds: number[] = [];
    await withBehaviorApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      for (let i = 0; i < eventCountTarget; i += 1) {
        const res = await request("POST", "/api/behavior-events", {
          childId: child.id,
          antecedent: BLM_GOLDEN_ANTECEDENT,
          behavior: BLM_GOLDEN_BEHAVIOR,
          consequence: BLM_GOLDEN_CONSEQUENCE,
          severity: scenario === "golden-path" ? "high" : "medium",
          contextTags: tags,
          occurredAt: daysAgoIso(now, 3 + i),
        });
        if (res.status !== 201) {
          throw new Error(`Ingest failed status=${res.status} body=${JSON.stringify(res.json)}`);
        }
        const id = (res.json as { id?: number }).id;
        if (typeof id === "number") createdIds.push(id);
      }

      const malformed = await request("POST", "/api/behavior-events", {
        childId: child.id,
        antecedent: "",
        behavior: BLM_GOLDEN_BEHAVIOR,
        consequence: BLM_GOLDEN_CONSEQUENCE,
        severity: "high",
        contextTags: tags,
        occurredAt: daysAgoIso(now, 1),
      });
      if (malformed.status !== 400) {
        throw new Error(`Expected malformed rejection 400, got ${malformed.status}`);
      }
    });
    eventCount = createdIds.length;
    checks.push(
      check("abc_event_ingestion", "passed", ingestStarted, `Accepted ${eventCount} synthetic ABC events; rejected malformed.`, {
        acceptedCount: eventCount,
        eventIdLabels: createdIds.map((id) => `event:${id}`),
      }),
    );

    const unauthWriteStarted = Date.now();
    await withBehaviorApp(storage, { ...unauthorized, role: "caregiver" }, async (request) => {
      const res = await request("POST", "/api/behavior-events", {
        childId: child.id,
        antecedent: BLM_GOLDEN_ANTECEDENT,
        behavior: BLM_GOLDEN_BEHAVIOR,
        consequence: BLM_GOLDEN_CONSEQUENCE,
        severity: "high",
        contextTags: tags,
        occurredAt: daysAgoIso(now, 2),
      });
      if (res.status !== 403 && res.status !== 404) {
        throw new Error(`Unauthorized write expected 403/404, got ${res.status}`);
      }
      checks.push(
        check("unauthorized_write", "passed", unauthWriteStarted, `Unauthorized write denied (${res.status}).`, {
          status: res.status,
        }),
      );
    });

    const persistStarted = Date.now();
    const listed = await storage.listBehaviorEvents(child.id, { limit: 50 });
    const runEvents = filterBlmVerificationEventsForRun(listed, runId);
    if (runEvents.length !== eventCount) {
      checks.push(
        check("persistence", "failed", persistStarted, "Persisted event count mismatch.", {
          expected: eventCount,
          actual: runEvents.length,
        }, { message: "Persisted verification events missing or contaminated." }),
      );
    } else {
      checks.push(
        check("persistence", "passed", persistStarted, "Verification-tagged events persisted with run id.", {
          persistedCount: runEvents.length,
        }),
      );
    }

    const procStarted = Date.now();
    // Real model: synchronous compute on recommendation load — no worker.
    if (options.requireWorker) {
      checks.push(
        check(
          "trigger_and_processing",
          "failed",
          procStarted,
          "Architecture has no behavior worker/queue; --require-worker cannot be satisfied.",
          { processingModel: "synchronous_on_read" },
          { code: "NO_WORKER", message: "BLM recommendations are computed synchronously on GET." },
        ),
      );
    } else {
      checks.push(
        check("trigger_and_processing", "passed", procStarted, "Synchronous pipeline on recommendation load (no worker).", {
          processingModel: "synchronous_on_read",
        }),
      );
    }

    const recStarted = Date.now();
    const ordinary = await loadBehaviorRecommendations(storage, child.id, 28, {
      includeEngineTrace: true,
      includeBlmVerification: false,
    });
    const verified = await loadBehaviorRecommendations(storage, child.id, 28, {
      includeEngineTrace: true,
      includeBlmVerification: true,
    });
    patternCount = verified.patterns.length;
    recommendationCount = verified.recommendations.length;
    traceCount = verified.engineTrace ? 1 : verified.trace?.length ?? 0;

    const hasGoldenPattern = verified.patterns.some((p) =>
      (BLM_GOLDEN_PATTERN_IDS as readonly string[]).includes(p.patternId),
    );
    const hasGoldenRec = verified.recommendations.some((r) => r.interventionId === BLM_GOLDEN_INTERVENTION_ID);
    const ordinaryClean =
      !ordinary.patterns.some((p) => (BLM_GOLDEN_PATTERN_IDS as readonly string[]).includes(p.patternId)) &&
      !ordinary.recommendations.some((r) => r.interventionId === BLM_GOLDEN_INTERVENTION_ID);

    if (!ordinaryClean) {
      checks.push(
        check(
          "ordinary_path_exclusion",
          "failed",
          recStarted,
          "Verification events leaked into ordinary recommendation path.",
          {},
          { message: "includeBlmVerification=false still produced golden artifacts." },
        ),
      );
    } else {
      checks.push(
        check("ordinary_path_exclusion", "passed", recStarted, "Ordinary path excludes blm-verify events.", {}),
      );
    }

    const hasSingleEventSupport = verified.patterns.some(
      (pattern) => pattern.patternId === "SINGLE_EVENT_SITUATIONAL_SUPPORT",
    );

    if (scenario === "insufficient-evidence") {
      if (hasGoldenRec) {
        checks.push(
          check(
            "pattern_and_recommendation",
            "failed",
            Date.now(),
            "Insufficient evidence unexpectedly produced golden recommendation.",
            { recommendationCount },
            { message: "Threshold not respected." },
          ),
        );
      } else {
        checks.push(
          check("pattern_and_recommendation", "passed", Date.now(), "Insufficient evidence did not produce golden recommendation.", {
            patternCount,
            recommendationCount,
          }),
        );
      }
    } else if (scenario === "single-event-support" && (!hasSingleEventSupport || !hasGoldenRec)) {
      checks.push(
        check(
          "pattern_and_recommendation",
          "failed",
          Date.now(),
          "Expected single-event situational support was missing.",
          {
            patternIds: verified.patterns.map((pattern) => pattern.patternId),
            interventionIds: verified.recommendations.map((recommendation) => recommendation.interventionId),
          },
          { message: "One tagged event should produce conservative support without a function inference." },
        ),
      );
    } else if (scenario === "single-event-support") {
      const evidence = verified.patterns.find(
        (pattern) => pattern.patternId === "SINGLE_EVENT_SITUATIONAL_SUPPORT",
      )?.evidence;
      const boundedClaim =
        evidence?.observationScope === "single_event" &&
        evidence.supportsFunctionInference === false;
      checks.push(
        check(
          "pattern_and_recommendation",
          boundedClaim ? "passed" : "failed",
          Date.now(),
          boundedClaim
            ? "One tagged event produced situational support with explicit inference limits."
            : "Single-event recommendation did not preserve its inference limits.",
          { evidence, interventionId: BLM_GOLDEN_INTERVENTION_ID },
          boundedClaim ? undefined : { message: "Missing single-event/non-function evidence metadata." },
        ),
      );
    } else if (!hasGoldenPattern || !hasGoldenRec) {
      checks.push(
        check(
          "pattern_and_recommendation",
          "failed",
          Date.now(),
          "Expected golden pattern/recommendation missing.",
          {
            patternIds: verified.patterns.map((p) => p.patternId),
            interventionIds: verified.recommendations.map((r) => r.interventionId),
          },
          { message: `Need one of ${BLM_GOLDEN_PATTERN_IDS.join("|")} and ${BLM_GOLDEN_INTERVENTION_ID}` },
        ),
      );
    } else {
      checks.push(
        check("pattern_and_recommendation", "passed", Date.now(), "Golden pattern and recommendation present for verification-scoped load.", {
          patternIds: BLM_GOLDEN_PATTERN_IDS,
          interventionId: BLM_GOLDEN_INTERVENTION_ID,
          recommendationCount,
        }),
      );
    }

    const traceStarted = Date.now();
    if (verified.engineTrace || (verified.trace && verified.trace.length > 0)) {
      checks.push(
        check("trace_explanation", "passed", traceStarted, "Recommendation trace/engineTrace present.", {
          hasEngineTrace: Boolean(verified.engineTrace),
          traceStepCount: verified.trace?.length ?? 0,
        }),
      );
    } else if (scenario !== "insufficient-evidence") {
      checks.push(
        check("trace_explanation", "degraded", traceStarted, "No engineTrace/trace steps on recommendation payload.", {
          hint: "Pass includeEngineTrace; ensure pipeline returns trace.",
        }),
      );
    } else {
      checks.push(
        check("trace_explanation", "skipped", traceStarted, "Trace not required for insufficient-evidence scenario.", {}),
      );
    }

    const authzReadStarted = Date.now();
    await withBehaviorApp(storage, { ...unauthorized, role: "caregiver" }, async (request) => {
      const res = await request("GET", `/api/behavior/recommendations?childId=${child.id}`);
      if (res.status !== 403 && res.status !== 404) {
        throw new Error(`Unauthorized read expected 403/404, got ${res.status}`);
      }
      checks.push(
        check("unauthorized_read", "passed", authzReadStarted, `Unauthorized read denied (${res.status}).`, {
          status: res.status,
        }),
      );
    });

    await withBehaviorApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
      const res = await request("GET", `/api/behavior/recommendations?childId=${child.id}&trace=1`);
      if (res.status !== 200) {
        throw new Error(`Authorized read failed status=${res.status}`);
      }
      checks.push(
        check("authorized_read", "passed", Date.now(), "Authorized caregiver retrieved recommendations.", {
          status: res.status,
        }),
      );
    });

    if (scenario === "single-event-support") {
      const carePlanStarted = Date.now();
      await withBehaviorApp(storage, { ...caregiver, role: "caregiver" }, async (request) => {
        const first = await request("POST", "/api/care-plan/apply-recommendations", {
          childId: child.id,
          recommendationRanks: [1],
          idempotencyKey: `blm-${runId}-first`,
        });
        if (first.status !== 200) {
          throw new Error(`Care-plan apply failed status=${first.status} body=${JSON.stringify(first.json)}`);
        }
        const firstBody = first.json as {
          inserted?: Array<{ id: number; interventionId: string }>;
        };
        const inserted = firstBody.inserted ?? [];
        if (inserted.length !== 1 || inserted[0]?.interventionId !== BLM_GOLDEN_INTERVENTION_ID) {
          throw new Error(`Expected one visual-support care-plan item, got ${JSON.stringify(first.json)}`);
        }

        const second = await request("POST", "/api/care-plan/apply-recommendations", {
          childId: child.id,
          recommendationRanks: [1],
          idempotencyKey: `blm-${runId}-duplicate-check`,
        });
        if (second.status !== 200) {
          throw new Error(`Duplicate check failed status=${second.status} body=${JSON.stringify(second.json)}`);
        }
        const secondBody = second.json as {
          inserted?: unknown[];
          skipped?: Array<{ reason: string }>;
        };
        const duplicatePrevented = secondBody.skipped?.some(
          (row) => row.reason === "already_active" || row.reason === "within_cooldown",
        );
        if ((secondBody.inserted?.length ?? 0) !== 0 || !duplicatePrevented) {
          throw new Error(`Duplicate care-plan item was not prevented: ${JSON.stringify(second.json)}`);
        }

        const completion = await request("POST", "/api/behavior/interventions/complete", {
          childId: child.id,
          interventionId: BLM_GOLDEN_INTERVENTION_ID,
          source: "manual",
          carePlanItemId: inserted[0].id,
          notes: "Synthetic end-to-end verification only",
        });
        if (completion.status !== 200) {
          throw new Error(`Completion failed status=${completion.status} body=${JSON.stringify(completion.json)}`);
        }
      });
      checks.push(
        check(
          "care_plan_end_to_end",
          "passed",
          carePlanStarted,
          "Recommendation was added once, duplicate-protected, and completed through the real endpoints.",
          { interventionId: BLM_GOLDEN_INTERVENTION_ID },
        ),
      );
    }

    const metricsStarted = Date.now();
    if (options.requireMetrics) {
      checks.push(
        check(
          "metrics_telemetry",
          "failed",
          metricsStarted,
          "In-process OTEL counters are not queryable without an exporter; --require-metrics cannot be proven here.",
          {},
          { code: "METRICS_UNAVAILABLE", message: "No safe metrics snapshot API in this harness." },
        ),
      );
    } else {
      checks.push(
        check(
          "metrics_telemetry",
          "degraded",
          metricsStarted,
          "Metrics declarations exist (behavior.abc.created, behavior.pipeline.*) but live deltas were not queried.",
          { note: "Use Prometheus against a running stack for runtime proof." },
        ),
      );
    }
  } catch (err) {
    checks.push(
      check("runner_exception", "failed", Date.now(), "Verifier threw before completion.", {}, {
        message: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  const cleanupStarted = Date.now();
  cleanupAttempted = !keepData;
  if (keepData) {
    checks.push(
      check("cleanup", "passed", cleanupStarted, "Artifacts retained by --keep-data request.", {
        retained: true,
      }),
    );
    cleanupSucceeded = true;
  } else if (childId != null) {
    try {
      await storage.deleteBehaviorDataForChild(childId);
      const remaining = await storage.listBehaviorEvents(childId, { limit: 10 });
      if (remaining.length > 0) {
        cleanupFailures.push("behavior_events_remain");
        cleanupSucceeded = false;
      } else {
        cleanupSucceeded = true;
      }
      checks.push(
        check(
          "cleanup",
          cleanupSucceeded ? "passed" : "failed",
          cleanupStarted,
          cleanupSucceeded ? "Deleted synthetic behavior data for child." : "Cleanup incomplete.",
          { failures: cleanupFailures },
        ),
      );
    } catch (err) {
      cleanupSucceeded = false;
      cleanupFailures.push(err instanceof Error ? err.message : "cleanup_error");
      checks.push(
        check("cleanup", "failed", cleanupStarted, "Cleanup threw.", {}, {
          message: err instanceof Error ? err.message : String(err),
        }),
      );
    }
  } else {
    cleanupSucceeded = true;
    checks.push(check("cleanup", "skipped", cleanupStarted, "No child created; nothing to delete.", {}));
  }

  // MemoryStorage has no deleteUser — ephemeral process storage is discarded when ownsStorage.
  if (ownsStorage && !keepData) {
    cleanupSucceeded = cleanupSucceeded && true;
  }

  if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = prevNodeEnv;

  return {
    runId,
    scenario,
    environment: env.environment,
    startedAt: startedAt.toISOString(),
    completedAt: new Date().toISOString(),
    overallStatus: overallFrom(checks),
    checks,
    artifacts: {
      syntheticCaregiverId: caregiverId != null ? `user:${caregiverId}` : undefined,
      syntheticChildId: childId != null ? `child:${childId}` : undefined,
      syntheticTenantId: unauthorizedId != null ? `peer:user:${unauthorizedId}` : undefined,
      eventCount,
      patternCount,
      recommendationCount,
      traceCount,
    },
    cleanup: {
      attempted: cleanupAttempted,
      succeeded: cleanupSucceeded,
      retainedByRequest: keepData,
      failures: cleanupFailures.length ? cleanupFailures : undefined,
    },
  };
}
