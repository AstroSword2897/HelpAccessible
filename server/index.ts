import express, { type Request, Response, NextFunction } from "express";
import helmet from "helmet";
import { registerRoutes } from "./routes";
import { healthBody } from "./release";
import { serveStatic } from "./static";
import { createServer } from "http";
import { getRuntimeSessionStore } from "./sessionStore";
import { storage, assertStoragePolicy } from "./storage";
import { runCrisisSweep } from "./registerPhase4Routes";
import { remindUnacknowledgedCrisisAlerts, retryFailedCrisisEmails } from "./crisisAlerts";
import { runRuleEffectivenessJob, scheduleRuleEffectivenessJob } from "./behavior/ruleEffectivenessJob";
import { scheduleEvidenceWeightsJob } from "./rag/evidenceWeightsJob";
import { startOutboxRelay, type OutboxRelayHandle } from "./events/outboxRelay";
import { log, logger } from "./log";
import { requestContextMiddleware } from "./requestContext";
import { getDatabaseBootStatus, logStartupDiagnostics } from "./startupDiagnostics";
import { assertSyntheticsPolicy } from "./synthetics/config";
import { assertTransportPolicy, getListenHost } from "./security/transportPolicy";
import { getAppUrl } from "./appUrl";
import { jsonBodyLimitForPath, urlencodedBodyLimit } from "./security/jsonBodyLimit";
import { installZod3Messages } from "@shared/zodMessages";
import { clientErrorMessage } from "./security/clientErrorMessage";
import { markDraining, readinessHandler } from "./readiness";
import { createGracefulShutdown, drainTimeoutFromEnv, installShutdownSignals, notReadyDelayFromEnv } from "./gracefulShutdown";
import { pool } from "./db";
import { assertCaptchaPolicy } from "./auth";
import { assertMailDeliverabilityPolicy } from "./mailDeliverabilityPolicy";
import { assertAuthVerifyViaServicePolicy } from "./authVerifyPolicy";
import { assertAacViaServicePolicy } from "./aacServiceClient";
import { assertAssessmentViaServicePolicy } from "./assessmentServiceClient";
import { assertTelemetryHashPolicy } from "./observability/telemetryIds";
import { responseLogPreview } from "./http/responseLogPreview";
import { assertRedisPolicy } from "./security/redisPolicy";
import { assertObjectStorePolicy } from "./security/objectStorePolicy";
import { assertDatabaseTlsPolicy } from "./security/databaseTlsPolicy";
import { assertProductionTransportPolicy } from "./security/productionTransportPolicy";
import { assertVoiceServicePolicy } from "./security/voiceServicePolicy";
import { APPLY_IDEMPOTENCY_RETENTION_DAYS } from "./behaviorSafetyFlags";
import { defaultAccountDeletionDeps } from "./accountDeletion/deleteAccount";
import { sweepPendingObjectDeletions } from "./accountDeletion/pendingObjectDeletions";
import { sweepPendingVoiceDeletions } from "./accountDeletion/pendingVoiceDeletions";
import { getOutboxRelayRedis } from "./events/redisClient";
import { runStreamRetention } from "./events/streamRetention";
import { startLocalQwenVoice, type LocalQwenHandle } from "./localQwenVoice";
import { configureLocalVoiceService } from "./voiceServiceRuntimeConfig";

export { log };

declare global {
  // eslint-disable-next-line no-var
  var __auxelCronsStarted: boolean | undefined;
  // eslint-disable-next-line no-var
  var __auxelShutdownHandlersRegistered: boolean | undefined;
}

// Validation messages keep their zod 3 wording (shared/zodMessages.ts).
installZod3Messages();

const app = express();
const httpServer = createServer(app);

/** Trust first proxy hop so rate limiting sees the real client IP behind a load balancer. */
app.set("trust proxy", 1);

app.use(
  helmet({
    contentSecurityPolicy:
      process.env.NODE_ENV === "production"
        ? {
            useDefaults: true,
            directives: {
              defaultSrc: ["'self'"],
              scriptSrc: ["'self'", "https://www.google.com", "https://www.gstatic.com"],
              styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
              fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
              imgSrc: ["'self'", "data:", "blob:"],
              connectSrc: ["'self'", "https://www.google.com"],
              frameSrc: ["https://www.google.com", "https://www.gstatic.com"],
              objectSrc: ["'none'"],
              baseUri: ["'self'"],
              formAction: ["'self'"],
              frameAncestors: ["'none'"],
            },
          }
        : false, // Vite HMR / dev assets need a loose policy
    crossOriginEmbedderPolicy: false,
    frameguard: { action: "deny" },
    referrerPolicy: { policy: "no-referrer" },
  }),
);

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

app.use(requestContextMiddleware);

app.use((req, res, next) => {
  express.json({
    limit: jsonBodyLimitForPath(req.path),
    verify: (reqInner, _res, buf) => {
      reqInner.rawBody = buf;
    },
  })(req, res, next);
});

app.use(express.urlencoded({ extended: false, limit: urlencodedBodyLimit() }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, unknown> | undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson as Record<string, unknown>;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      logger.info(
        {
          event_type: "http_request",
          method: req.method,
          path,
          status_code: res.statusCode,
          duration_ms: duration,
          response_preview: capturedJsonResponse
            ? responseLogPreview(capturedJsonResponse, res.statusCode)
            : undefined,
        },
        `${req.method} ${path} ${res.statusCode} in ${duration}ms`,
      );
    }
  });

  next();
});


// Probe route: registered synchronously at module load so it is never shadowed by SPA fallback.
app.get("/health", (_req, res) => {
  res.json(healthBody());
});
app.get("/ready", readinessHandler);

(async () => {
  let localQwen: LocalQwenHandle = { status: "skipped", stop: async () => undefined };
  const localQwenAbort = new AbortController();
  // Voice is optional in development: initialize it beside app startup rather than blocking the UI.
  const localQwenStartup = startLocalQwenVoice(process, {}, {
    signal: localQwenAbort.signal,
    onConfig: configureLocalVoiceService,
  }).then((handle) => {
    localQwen = handle;
    return handle;
  });

  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = clientErrorMessage(status, err);

    console.error("Internal Server Error:", err);

    if (res.headersSent) {
      return next(err);
    }

    return res.status(status).json({ message });
  });

  // Last-resort guard before SPA static/vite: API paths must never return HTML.
  app.use((req, res, next) => {
    if (req.path === "/health") {
      return res.json({ status: "ok" });
    }
    if (req.path === "/ready") {
      return readinessHandler(req, res);
    }
    if (req.path.startsWith("/api")) {
      return res.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } });
    }
    next();
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  const port = parseInt(process.env.PORT || "3000", 10);
  const listenHost = getListenHost();

  try {
    assertTransportPolicy();
    assertStoragePolicy();
    assertRedisPolicy();
    assertObjectStorePolicy();
    assertDatabaseTlsPolicy();
    assertProductionTransportPolicy();
    assertVoiceServicePolicy();
    assertCaptchaPolicy();
    assertMailDeliverabilityPolicy();
    assertAuthVerifyViaServicePolicy();
    assertAacViaServicePolicy();
    assertAssessmentViaServicePolicy();
    assertTelemetryHashPolicy();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  const dbStatus = await getDatabaseBootStatus();
  if (dbStatus === "connected") log("Database connected (PostgreSQL)");
  else if (dbStatus === "failed") console.warn("WARN: DATABASE_URL set but connection failed; check your database.");
  else log("Using in-memory storage (set DATABASE_URL for PostgreSQL)");

  try {
    assertSyntheticsPolicy(dbStatus);
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }

  await logStartupDiagnostics();

  // SO_REUSEPORT (reusePort) is reliable on Linux; on macOS it can throw ENOTSUP on listen().
  const listenOpts: { port: number; host: string; reusePort?: boolean } = {
    port,
    host: listenHost,
  };
  if (process.platform === "linux") {
    listenOpts.reusePort = true;
  }
  httpServer.listen(listenOpts, () => {
    const publicUrl = getAppUrl();
    log(`private bind http://${listenHost === "0.0.0.0" ? "localhost" : listenHost}:${port} (not public)`);
    log(`public origin ${publicUrl} (TLS at edge / Caddy — open this URL)`);
    log("Probe GET /health -> application/json (liveness)");
    log("Probe GET /ready -> application/json (Postgres + optional Redis)");
  });

  // Periodic cleanup of expired sessions (best-effort).
  // Keeps the sessions table/map from growing unbounded over time.
  const sessionStore = getRuntimeSessionStore();
  if (!globalThis.__auxelCronsStarted) {
    globalThis.__auxelCronsStarted = true;
    // Kept so shutdown can stop them before draining (MI-4).
    const recurringJobs: Array<ReturnType<typeof setInterval>> = [];

    recurringJobs.push(setInterval(() => {
      sessionStore
        .deleteExpiredSessions()
        .then((n) => {
          if (n > 0) log(`Cleaned ${n} expired session(s)`, "cleanup");
        })
        .catch(() => {
          // ignore cleanup errors
        });
    }, 60 * 60 * 1000));

    recurringJobs.push(setInterval(() => {
      const olderThan = new Date(Date.now() - APPLY_IDEMPOTENCY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
      storage.cleanupExpiredApplyIdempotency(olderThan).catch(() => undefined);
    }, 60 * 60 * 1000));

    if (process.env.NODE_ENV !== "test") {
      const runStartupSweep =
        process.env.NODE_ENV !== "development" || process.env.CRISIS_SWEEP_ON_START === "1";
      if (runStartupSweep) {
        runCrisisSweep(storage);
      }

      // 2.5: a crisis job that fails is logged, never swallowed: a silent retry job means alerts silently not sent.
      const logCrisisJobError = (job: string) => (err: unknown) =>
        logger.error({ err: err instanceof Error ? err.message : String(err), job, event_type: "crisis_job_failed" }, "crisis job failed");

      recurringJobs.push(setInterval(() => {
        runCrisisSweep(storage).catch(logCrisisJobError("sweep"));
      }, 6 * 60 * 60 * 1000));

      recurringJobs.push(setInterval(() => {
        retryFailedCrisisEmails(storage).catch(logCrisisJobError("email_retry"));
        remindUnacknowledgedCrisisAlerts(storage).catch(logCrisisJobError("reminder"));
      }, 5 * 60 * 1000));

      // Plan 2.2: daily rule-effectiveness batch (read-only report; closed weeks written once).
      const runRuleEffectiveness = () =>
        runRuleEffectivenessJob(storage)
          .then(({ locked, weeksInserted, flagsInserted }) => {
            if (locked && (weeksInserted > 0 || flagsInserted > 0)) {
              log(`rule effectiveness: ${weeksInserted} week(s), ${flagsInserted} flag(s) recorded`, "behavior");
            }
          })
          .catch((err: unknown) =>
            logger.error(
              { err: err instanceof Error ? err.message : String(err), event_type: "rule_effectiveness_job_failed" },
              "rule effectiveness job failed",
            ),
          );
      // D-20: once shortly after startup (jittered), then daily.
      recurringJobs.push(...scheduleRuleEffectivenessJob(runRuleEffectiveness));

      // Plan 5.F F-3: daily passage weights from caregiver marks (shadow; never reorders recommendations).
      // D-21: only with source evidence on (scheduleEvidenceWeightsJob).
      const evidenceWeights = scheduleEvidenceWeightsJob(storage);
      if (evidenceWeights) recurringJobs.push(evidenceWeights);

      // S3-3: stored objects left after an account deletion are retried until each is gone.
      const sweepDeletedObjects = () =>
        sweepPendingObjectDeletions(storage, defaultAccountDeletionDeps.deleteObject)
          .then(({ deleted, failed }) => {
            if (deleted > 0 || failed > 0) log(`pending object deletions: ${deleted} deleted, ${failed} still failing`, "cleanup");
          })
          .catch(() => undefined);
      void sweepDeletedObjects();
      // In recurringJobs so shutdown stops it (it was missing before S3-4).
      recurringJobs.push(setInterval(sweepDeletedObjects, 60 * 60 * 1000));

      // S3-4: voice embeddings left after an account deletion or a voice removal, retried the same way.
      const sweepDeletedVoice = () =>
        sweepPendingVoiceDeletions(storage, defaultAccountDeletionDeps.deleteVoiceEmbeddings)
          .then(({ deleted, failed }) => {
            if (deleted > 0 || failed > 0) log(`pending voice deletions: ${deleted} deleted, ${failed} still failing`, "cleanup");
          })
          .catch(() => undefined);
      void sweepDeletedVoice();
      recurringJobs.push(setInterval(sweepDeletedVoice, 60 * 60 * 1000));

      // S3-4: the events stream keeps 30 days, and deleted accounts' entries go within a day.
      const streamRedis = getOutboxRelayRedis();
      if (streamRedis) {
        const retainStream = async () => {
          try {
            if (streamRedis.status === "wait") await streamRedis.connect();
            const { ran, trimmed, removed } = await runStreamRetention(streamRedis, storage);
            // Every run is logged, so a quiet day reads as "ran, removed 0", not as "did not run".
            logger.info(
              { event_type: "events_stream_retention", ran, trimmed, deleted_account_entries_removed: removed },
              ran ? "events stream retention ran" : "events stream retention skipped (another instance holds the lock)",
            );
          } catch (err) {
            log(`events stream retention failed: ${err instanceof Error ? err.message : String(err)}`, "cleanup");
          }
        };
        void retainStream();
        recurringJobs.push(setInterval(() => void retainStream(), 24 * 60 * 60 * 1000));
      }

      const relay: OutboxRelayHandle = startOutboxRelay(storage);
      if (!globalThis.__auxelShutdownHandlersRegistered) {
        globalThis.__auxelShutdownHandlersRegistered = true;
        // MI-4: drain in-flight requests before background work stops and the process exits.
        const shutdown = createGracefulShutdown({
          server: httpServer,
          drainTimeoutMs: drainTimeoutFromEnv(process.env.SHUTDOWN_DRAIN_TIMEOUT_MS),
          onDraining: markDraining,
          notReadyDelayMs: notReadyDelayFromEnv(process.env.SHUTDOWN_NOT_READY_DELAY_MS),
          intervals: recurringJobs,
          log: (message) => log(message, "shutdown"),
          steps: [
            {
              // HTTP is drained first, then inference stops before telemetry and storage are closed.
              name: "local Qwen worker",
              run: async () => {
                localQwenAbort.abort();
                await localQwenStartup;
                await localQwen.stop();
              },
            },
            { name: "outbox relay", run: () => relay.stop() },
            {
              name: "opentelemetry",
              run: async () => {
                // Instrumentation may be absent if preload was skipped.
                const { shutdownOpenTelemetry } = await import("./instrumentation").catch(() => ({
                  shutdownOpenTelemetry: async () => undefined,
                }));
                await shutdownOpenTelemetry();
              },
            },
            { name: "postgres pool", run: async () => void (await pool?.end()) },
          ],
        });
        installShutdownSignals({
          proc: process,
          shutdown,
          exit: (code) => process.exit(code),
          log: (message) => log(message, "shutdown"),
        });
      }
    }
  }

  httpServer.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\nPort ${port} is already in use. Use another port, e.g:\n  PORT=3000 npm run dev\n`);
    } else {
      console.error(err);
    }
    process.exit(1);
  });
})();
