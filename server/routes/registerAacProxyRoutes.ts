import type { Express, Request, RequestHandler, Response } from "express";
import { aacTabletEventIngestSchema } from "@shared/aac-service/schemas";
import { validateTabletEventPayload } from "@shared/communicationBoards";
import { api } from "@shared/routes";
import { getAacServiceToken, getAacServiceUrl, isAacViaService } from "../aacServiceClient";
import { invalidatePipelineCache } from "../behaviorPhase3";
import { runCrisisEvaluationForChildWithDelivery } from "../registerPhase4Routes";
import { logger } from "../log";
import { recordAacProxyRequest } from "../observability/metrics";
import { assertChildAccess } from "../security/childAccess";
import { aacIngestRateLimit } from "../security/rateLimit";
import { storage } from "../storage";
import { requireAuth } from "./httpContext";

/** The only aac-service operations the browser may reach through the proxy. */
const ALLOWED = new Set(["GET /v1/boards", "GET /v1/tablet-events", "POST /v1/tablet-events"]);

type RequestWithId = Request & { auxelRequestId?: string };

function parseChildId(raw: unknown): number | null | "invalid" {
  if (raw === undefined || raw === null || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : "invalid";
}

function runMiddleware(mw: RequestHandler, req: Request, res: Response): Promise<boolean> {
  return new Promise((resolve, reject) => {
    Promise.resolve(mw(req, res, (err?: unknown) => (err ? reject(err) : resolve(true)))).then(
      () => resolve(false),
      reject,
    );
  });
}

/**
 * The monolith stays the authoritative tablet-event store while aac-service is dual-run: crisis
 * evaluation, the behavior pipeline and the communication_tap outbox all read public.tablet_events.
 * Written before forwarding so crisis coverage never depends on aac-service being up; both sides
 * dedupe on clientEventId, so client retries are no-ops. Mirrors POST /api/tablet/events.
 */
async function ingestIntoMonolith(
  childId: number,
  batch: { events: { clientEventId: string; eventType: string; payload: Record<string, unknown>; occurredAt: string }[] },
  res: Response,
): Promise<boolean> {
  const input = api.tabletEvents.ingest.input.safeParse({ childId, events: batch.events });
  if (!input.success) {
    recordAacProxyRequest("bad_request");
    res.status(400).json({ message: input.error.errors[0]?.message ?? "invalid body" });
    return false;
  }
  const events = input.data.events.map((e) => ({ ...e, childId }));
  for (const event of events) {
    const check = validateTabletEventPayload({
      eventType: event.eventType,
      payload: (event.payload ?? {}) as Record<string, unknown>,
    });
    if (!check.ok) {
      recordAacProxyRequest("bad_request");
      res.status(400).json({ message: check.message, field: "events.payload" });
      return false;
    }
  }
  try {
    await storage.ingestTabletEvents(childId, events);
  } catch (err) {
    recordAacProxyRequest("upstream_error");
    logger.error(
      { event_type: "aac_proxy", err: err instanceof Error ? err.message : String(err) },
      "aac proxy monolith ingest failed",
    );
    res.status(500).json({ message: "Internal Server Error" });
    return false;
  }
  await invalidatePipelineCache(childId).catch(() => undefined);
  runCrisisEvaluationForChildWithDelivery(storage, childId, "tablet_ingest").catch((e) =>
    logger.error({ event_type: "aac_proxy", err: e instanceof Error ? e.message : String(e) }, "crisis evaluation failed (non-fatal)"),
  );
  return true;
}

/**
 * Same-origin proxy so the tablet can call /api/aac/* without a separate browser CORS origin.
 * Used when AAC_VIA_SERVICE is on and AAC_SERVICE_URL is set.
 *
 * Session AuthZ stays on the monolith: aac-service trusts only callers holding
 * AAC_SERVICE_TOKEN, so this proxy must authenticate the user, authorize the child, and
 * pin the checked childId before forwarding. No retries: client retries are idempotent.
 */
export function registerAacProxyRoutes(
  app: Express,
  opts: { ingestLimiter?: RequestHandler } = {},
): void {
  const ingestLimiter = opts.ingestLimiter ?? aacIngestRateLimit;

  app.use("/api/aac", async (req: Request, res: Response) => {
    const base = getAacServiceUrl();
    if (!base || !isAacViaService()) {
      res.status(404).json({ message: "aac-service not enabled" });
      return;
    }

    const upstreamPath = req.path.startsWith("/v1/") ? req.path : `/v1${req.path}`;
    if (!ALLOWED.has(`${req.method} ${upstreamPath}`)) {
      recordAacProxyRequest("method_not_allowed");
      res.status(405).json({ message: "Method not allowed" });
      return;
    }

    if (!requireAuth(req, res)) {
      recordAacProxyRequest("unauthenticated");
      return;
    }

    const isWrite = req.method === "POST";
    const requested = parseChildId(isWrite ? req.body?.childId : req.query.childId);
    if (requested === "invalid") {
      recordAacProxyRequest("bad_request");
      res.status(400).json({ message: "childId must be a positive integer" });
      return;
    }
    const childId = requested ?? req.defaultChildId ?? null;
    if (childId == null) {
      res.status(404).json({ message: "No child profile found" });
      return;
    }

    const child = await storage.getChildProfile(childId);
    if (!child) {
      recordAacProxyRequest("forbidden");
      res.status(404).json({ message: "Profile not found" });
      return;
    }
    if (!(await assertChildAccess(req, res, storage, child.userId, childId, isWrite ? "write" : "read"))) {
      recordAacProxyRequest("forbidden");
      return;
    }
    if (req.childMode?.active && req.childMode.childId !== childId) {
      recordAacProxyRequest("child_mode_mismatch");
      res.status(403).json({
        error: { code: "CHILD_MODE_LOCKED", message: "This device is locked to a different child." },
      });
      return;
    }

    let body: string | undefined;
    if (isWrite) {
      if (!(await runMiddleware(ingestLimiter, req, res))) return;
      const parsed = aacTabletEventIngestSchema.safeParse({ ...req.body, childId });
      if (!parsed.success) {
        recordAacProxyRequest("bad_request");
        res.status(400).json({ message: parsed.error.errors[0]?.message ?? "invalid body" });
        return;
      }
      if (!(await ingestIntoMonolith(childId, parsed.data, res))) return;
      body = JSON.stringify(parsed.data);
    }

    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === "string" && k !== "childId") qs.set(k, v);
    }
    if (!isWrite) qs.set("childId", String(childId));
    const query = qs.toString();
    const url = `${base}${upstreamPath}${query ? `?${query}` : ""}`;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Auxel-Service-Token": getAacServiceToken() ?? "",
      "X-Auxel-User-Id": String(req.sessionUser.id),
    };
    const requestId = (req as RequestWithId).auxelRequestId;
    if (requestId) headers["X-Request-Id"] = requestId;
    const idempotencyKey = req.header("idempotency-key");
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 2000);
    try {
      const upstream = await fetch(url, { method: req.method, headers, body, signal: ac.signal });
      const text = await upstream.text();
      recordAacProxyRequest(upstream.status >= 500 ? "upstream_error" : "forwarded");
      res.status(upstream.status);
      if (text) {
        try {
          res.json(JSON.parse(text));
        } catch {
          res.send(text);
        }
      } else {
        res.end();
      }
    } catch (err) {
      recordAacProxyRequest("upstream_error");
      logger.error({ event_type: "aac_proxy", err: err instanceof Error ? err.message : String(err) }, "aac proxy failed");
      res.status(502).json({ message: "aac-service unreachable" });
    } finally {
      clearTimeout(timer);
    }
  });
}
