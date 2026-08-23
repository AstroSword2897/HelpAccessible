import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomBytes } from "node:crypto";
import type { Request, Response, NextFunction } from "express";

export type RequestLogContext = {
  request_id?: string;
  correlation_id?: string;
  user_id?: number;
  /** Full cryptographic digest of the session cookie — never the raw token. */
  session_id?: string;
  event_type?: string;
  synthetic_run_id?: string;
};

/** Strict tracking IDs only (no whitespace / control chars — blocks log injection). */
const SAFE_TRACKING_ID = /^[A-Za-z0-9_-]{8,128}$/;

export const requestLogContext = new AsyncLocalStorage<RequestLogContext>();

/**
 * Time-sortable UUIDv7 (RFC 9562) for request correlation.
 * Prefer over UUIDv4 for high-volume log/index locality.
 */
export function createRequestId(): string {
  const bytes = randomBytes(16);
  const ms = BigInt(Date.now());
  bytes[0] = Number((ms >> BigInt(40)) & BigInt(0xff));
  bytes[1] = Number((ms >> BigInt(32)) & BigInt(0xff));
  bytes[2] = Number((ms >> BigInt(24)) & BigInt(0xff));
  bytes[3] = Number((ms >> BigInt(16)) & BigInt(0xff));
  bytes[4] = Number((ms >> BigInt(8)) & BigInt(0xff));
  bytes[5] = Number(ms & BigInt(0xff));
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function acceptTrackingId(raw: string | undefined): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (!SAFE_TRACKING_ID.test(value)) return null;
  return value;
}

/**
 * Log-only correlation id for a session cookie.
 * Full SHA-512/256 (256-bit) base64url — no truncation (avoids birthday collisions at scale).
 * Distinct from DB `hashToken` (sha256 hex) used for session storage.
 */
export function hashSessionToken(token: string): string {
  return createHash("sha512-256").update(token, "utf8").digest("base64url");
}

export function getRequestLogContext(): RequestLogContext {
  return requestLogContext.getStore() ?? {};
}

export function patchRequestLogContext(patch: Partial<RequestLogContext>): void {
  const current = requestLogContext.getStore();
  if (!current) return;
  Object.assign(current, patch);
}

/**
 * Binds request_id (and optional correlation) for the lifetime of the request.
 * Client-supplied IDs must pass SAFE_TRACKING_ID; otherwise a fresh UUIDv7 is generated.
 */
export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = acceptTrackingId(req.header("x-request-id") ?? undefined);
  const incomingCorr = acceptTrackingId(req.header("x-correlation-id") ?? undefined);
  const syntheticRunId = acceptTrackingId(req.header("x-synthetic-run-id") ?? undefined);
  const requestId = incomingId ?? createRequestId();
  const correlationId = incomingCorr ?? requestId;
  res.setHeader("X-Request-ID", requestId);
  if (syntheticRunId) res.setHeader("X-Synthetic-Run-Id", syntheticRunId);

  const store: RequestLogContext = {
    request_id: requestId,
    correlation_id: correlationId,
    ...(syntheticRunId ? { synthetic_run_id: syntheticRunId } : {}),
  };
  (req as Request & { auxelRequestId?: string }).auxelRequestId = requestId;

  requestLogContext.run(store, () => next());
}
