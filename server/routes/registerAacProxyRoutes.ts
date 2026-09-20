import type { Express, Request, Response } from "express";
import { storage } from "../storage";
import { assertChildAccess } from "../security/childAccess";
import { getAacServiceUrl, isAacViaService } from "../aacServiceClient";
import { requireAuth, resolveRequestedChildId } from "./httpContext";
import { logger } from "../log";

function parsePositiveInt(value: unknown): number | undefined {
  const n = typeof value === "string" || typeof value === "number" ? Number(value) : NaN;
  if (!Number.isInteger(n) || n <= 0) return undefined;
  return n;
}

export function parseAacProxyChildId(req: Request): number | undefined {
  const fromQuery = parsePositiveInt(req.query.childId);
  if (fromQuery != null) return fromQuery;
  if (req.body && typeof req.body === "object" && !Array.isArray(req.body)) {
    return parsePositiveInt((req.body as Record<string, unknown>).childId);
  }
  return undefined;
}

function isMutatingMethod(method: string): boolean {
  return method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
}

function bindChildIdOnBody(req: Request, childId: number): string | null {
  if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) return null;
  const body = req.body as Record<string, unknown>;
  if (!("childId" in body)) {
    body.childId = childId;
    return null;
  }
  const bodyChild = parsePositiveInt(body.childId);
  if (bodyChild != null && bodyChild !== childId) {
    return "childId does not match authorized child";
  }
  body.childId = childId;
  return null;
}

function withChildIdQuery(url: string, childId: number): string {
  const parsed = new URL(url);
  const existing = parsePositiveInt(parsed.searchParams.get("childId"));
  if (existing != null && existing !== childId) {
    parsed.searchParams.set("childId", String(childId));
  } else if (existing == null) {
    parsed.searchParams.set("childId", String(childId));
  }
  return parsed.toString();
}

/**
 * Same-origin proxy so the tablet can call /api/aac/* without a separate browser CORS origin.
 * Used when AAC_VIA_SERVICE is on and AAC_SERVICE_URL is set.
 *
 * Session AuthZ stays on the monolith. aac-service has no user session checks —
 * Caddy must not reverse_proxy /api/aac/* to :4002 (see deploy/caddy).
 */
export function registerAacProxyRoutes(app: Express): void {
  app.use("/api/aac", async (req: Request, res: Response) => {
    if (!requireAuth(req, res)) return;

    const base = getAacServiceUrl();
    if (!base || !isAacViaService()) {
      res.status(404).json({ message: "aac-service not enabled" });
      return;
    }

    let childId: number;
    try {
      childId = await resolveRequestedChildId(req, parseAacProxyChildId(req));
    } catch (err) {
      const status = err && typeof err === "object" && "status" in err ? Number((err as { status?: unknown }).status) : 400;
      res.status(status === 404 ? 404 : 400).json({
        message: status === 404 ? "No child profile found" : "childId required",
      });
      return;
    }

    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    const mode = isMutatingMethod(req.method) ? "write" : "read";
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, childId, mode))) {
      return;
    }

    const mismatch = bindChildIdOnBody(req, childId);
    if (mismatch) {
      res.status(400).json({ message: mismatch });
      return;
    }

    const suffixPath = req.path.startsWith("/v1") ? req.path : `/v1${req.path}`;
    const qs = req.url.includes("?") ? req.url.slice(req.url.indexOf("?")) : "";
    let url = `${base}${suffixPath}${qs}`;
    url = withChildIdQuery(url, childId);

    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 2000);
    try {
      const upstream = await fetch(url, {
        method: req.method,
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": String(req.header("idempotency-key") ?? ""),
        },
        body: req.method === "GET" || req.method === "HEAD" ? undefined : JSON.stringify(req.body ?? {}),
        signal: ac.signal,
      });
      const text = await upstream.text();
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
      logger.error({ event_type: "aac_proxy", err: err instanceof Error ? err.message : String(err) }, "aac proxy failed");
      res.status(502).json({ message: "aac-service unreachable" });
    } finally {
      clearTimeout(timer);
    }
  });
}
