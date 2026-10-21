/**
 * Typed client for auth-service `POST /v1/session/verify` only.
 * Other OpenAPI operations are not implemented (monolith remains write owner).
 *
 * Timeouts (proposed defaults; Platform SRE may revise before prod):
 * - Connect budget: 500ms (folded into the total AbortSignal; undici has no separate connect knob here)
 * - Total: 2000ms
 * - Retries: 0 (avoid stampede on a read-only POST)
 *
 * Never logs session tokens, credentials, reset tokens, or raw cookies.
 */
import { authErrorSchema, sessionClaimsSchema, type SessionClaims } from "@shared/auth-service/schemas";
import { logger } from "./log";
import { getRequestLogContext } from "./requestContext";

export const AUTH_SESSION_COOKIE_NAME = "auxel_session";
export const AUTH_VERIFY_CONNECT_TIMEOUT_MS = 500;
export const AUTH_VERIFY_TOTAL_TIMEOUT_MS = 2000;
export const AUTH_VERIFY_RETRIES = 0;

export type VerifySessionResult =
  | { ok: true; claims: SessionClaims }
  | { ok: false; kind: "unauthorized" }
  | { ok: false; kind: "upstream"; reason: "timeout" | "error" | "contract_mismatch" };

export type VerifySessionInput = {
  cookieToken: string;
  requestId?: string;
  correlationId?: string;
  fetchImpl?: typeof fetch;
};

export function getAuthServiceUrl(): string | undefined {
  const raw = process.env.AUTH_SERVICE_URL?.trim();
  return raw ? raw.replace(/\/$/, "") : undefined;
}

function isAbortError(err: unknown): boolean {
  if (err instanceof Error && err.name === "AbortError") return true;
  if (err instanceof Error && err.name === "TimeoutError") return true;
  return false;
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export async function verifySession(input: VerifySessionInput): Promise<VerifySessionResult> {
  const base = getAuthServiceUrl();
  const started = Date.now();
  const ctx = getRequestLogContext();
  const requestId = input.requestId ?? ctx.request_id;
  const correlationId = input.correlationId ?? ctx.correlation_id ?? requestId;

  const logOutcome = (status: number | undefined, kind: string) => {
    logger.info(
      {
        event_type: "auth_verify_via_service",
        status,
        kind,
        latency_ms: Date.now() - started,
        request_id: requestId,
      },
      "auth-service session verify",
    );
  };

  if (!base) {
    logOutcome(undefined, "upstream_error");
    return { ok: false, kind: "upstream", reason: "error" };
  }

  const url = `${base}/v1/session/verify`;
  const headers: Record<string, string> = {
    Cookie: `${AUTH_SESSION_COOKIE_NAME}=${input.cookieToken}`,
  };
  if (requestId) headers["X-Request-ID"] = requestId;
  if (correlationId) headers["X-Correlation-ID"] = correlationId;
  // B6: auth-service answers /v1 only to callers holding the service token.
  const serviceToken = process.env.AUTH_SERVICE_TOKEN?.trim();
  if (serviceToken) headers["x-auxel-service-token"] = serviceToken;

  const fetchImpl = input.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await fetchImpl(url, {
      method: "POST",
      headers,
      // The session cookie must never follow a redirect to another host.
      redirect: "error",
      signal: AbortSignal.timeout(AUTH_VERIFY_TOTAL_TIMEOUT_MS),
    });
  } catch (err) {
    const reason = isAbortError(err) ? "timeout" : "error";
    logOutcome(undefined, reason === "timeout" ? "upstream_timeout" : "upstream_error");
    return { ok: false, kind: "upstream", reason };
  }

  const body = await readJson(upstream);

  if (upstream.status === 200) {
    const parsed = sessionClaimsSchema.safeParse(body);
    if (!parsed.success) {
      logOutcome(200, "contract_mismatch");
      return { ok: false, kind: "upstream", reason: "contract_mismatch" };
    }
    logOutcome(200, "success");
    return { ok: true, claims: parsed.data };
  }

  if (upstream.status === 401) {
    const parsed = authErrorSchema.safeParse(body);
    if (!parsed.success) {
      logOutcome(401, "contract_mismatch");
      return { ok: false, kind: "upstream", reason: "contract_mismatch" };
    }
    logOutcome(401, "unauthorized");
    return { ok: false, kind: "unauthorized" };
  }

  logOutcome(upstream.status, "upstream_error");
  return { ok: false, kind: "upstream", reason: "error" };
}
