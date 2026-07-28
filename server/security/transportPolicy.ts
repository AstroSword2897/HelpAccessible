/**
 * Transport and cookie policy for ethics-first / production-safe deploys.
 *
 * Public surface = HTTPS only (browser, cookies, email links).
 * Edge (Caddy / ALB / Cloudflare) terminates TLS.
 * Node may speak plain HTTP on a *private* bind (loopback / VPC) — that hop is
 * not the public system and must not be confused with PUBLIC_APP_URL.
 */

import { getAppUrl } from "../appUrl";
import { shouldUseSecureCookies } from "./cookieSecure";

function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Escape hatch for rare local tooling — never honored in production. */
export function allowInsecurePublicUrl(): boolean {
  if (isProductionRuntime()) return false;
  const v = process.env.ALLOW_INSECURE_PUBLIC_URL?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/** Canonical public origin for policy checks (HTTPS-first). */
export function resolvePublicAppUrl(): string {
  const configured = (process.env.PUBLIC_APP_URL?.trim() || process.env.APP_URL?.trim() || "").replace(
    /\/$/,
    "",
  );
  if (isProductionRuntime() && !configured) return "";
  return getAppUrl();
}

/** Host the app process binds to. Production defaults to loopback unless overridden. */
export function getListenHost(): string {
  const explicit = process.env.LISTEN_HOST?.trim();
  const host = explicit || (isProductionRuntime() ? "127.0.0.1" : "0.0.0.0");
  // #region agent log
  fetch("http://127.0.0.1:7555/ingest/acd4639f-7e30-43ab-8293-490704ef7357", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "6841f5" },
    body: JSON.stringify({
      sessionId: "6841f5",
      runId: "https-first",
      hypothesisId: "H2",
      location: "server/security/transportPolicy.ts:getListenHost",
      message: "listen host resolved",
      data: { host, isProd: isProductionRuntime(), hadExplicit: Boolean(explicit) },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  return host;
}

/**
 * Enforce HTTPS public URL + Secure cookies.
 * Production: always. Development: always unless ALLOW_INSECURE_PUBLIC_URL=1.
 */
export function assertTransportPolicy(): void {
  const errors: string[] = [];
  const publicUrl = resolvePublicAppUrl();
  const insecureAllowed = allowInsecurePublicUrl();

  if (!publicUrl) {
    errors.push("PUBLIC_APP_URL is required and must be https://…");
  } else if (!publicUrl.toLowerCase().startsWith("https://")) {
    if (!insecureAllowed) {
      errors.push(
        `PUBLIC_APP_URL must be https:// (got ${publicUrl}). Use Caddy (` +
          `PUBLIC_APP_URL=https://localhost) or set ALLOW_INSECURE_PUBLIC_URL=1 for local-only escape.`,
      );
    }
  }

  const cookieOverride = process.env.COOKIE_SECURE?.trim().toLowerCase();
  if (isProductionRuntime()) {
    if (cookieOverride === "0" || cookieOverride === "false" || cookieOverride === "no") {
      errors.push("COOKIE_SECURE cannot be disabled in production");
    }
    if (!shouldUseSecureCookies()) {
      errors.push("Session cookies would not be Secure — set PUBLIC_APP_URL=https://… or COOKIE_SECURE=1");
    }
  } else if (!insecureAllowed && publicUrl.toLowerCase().startsWith("https://") && !shouldUseSecureCookies()) {
    errors.push("HTTPS PUBLIC_APP_URL requires Secure cookies (unset COOKIE_SECURE=0)");
  }

  // #region agent log
  fetch("http://127.0.0.1:7555/ingest/acd4639f-7e30-43ab-8293-490704ef7357", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "6841f5" },
    body: JSON.stringify({
      sessionId: "6841f5",
      runId: "https-first",
      hypothesisId: "H1",
      location: "server/security/transportPolicy.ts:assertTransportPolicy",
      message: "public HTTPS policy evaluated",
      data: {
        errorCount: errors.length,
        errors: errors.map((e) => e.slice(0, 100)),
        publicUrlScheme: publicUrl ? publicUrl.split(":")[0] : "missing",
        hasHttpsPublicUrl: publicUrl.toLowerCase().startsWith("https://"),
        insecureAllowed,
        wouldUseSecureCookies: shouldUseSecureCookies(),
        isProd: isProductionRuntime(),
      },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion

  if (errors.length > 0) {
    throw new Error(
      [
        "Refusing to start: public URL must be HTTPS (TLS at Caddy/ALB; Node stays private).",
        ...errors.map((e) => `  - ${e}`),
        "See docs/OBSERVABILITY.md.",
      ].join("\n"),
    );
  }
}

/** @deprecated Use assertTransportPolicy — kept for call-site clarity during rename. */
export function assertProductionTransportPolicy(): void {
  assertTransportPolicy();
}

export function describeTransportStatus(): string {
  const publicUrl = resolvePublicAppUrl() || "(missing PUBLIC_APP_URL)";
  const secure = shouldUseSecureCookies();
  const host = getListenHost();
  const httpsPublic = publicUrl.toLowerCase().startsWith("https://");

  if (isProductionRuntime()) {
    return `prod listen=${host} (private HTTP); public=${publicUrl}; Secure cookies=${secure ? "yes" : "NO"}`;
  }

  if (!httpsPublic) {
    return `dev listen=${host}; public=${publicUrl} (INSECURE — set PUBLIC_APP_URL=https://localhost + Caddy)`;
  }
  return `dev listen=${host} (private HTTP); public=${publicUrl}; Secure cookies=${secure ? "yes" : "no"}`;
}

/** Production default: omit user/session from logs unless explicitly enabled (data minimization). */
export function shouldIncludeSessionCorrelationInLogs(): boolean {
  const explicit = process.env.LOG_INCLUDE_SESSION_CORRELATION?.trim().toLowerCase();
  let include: boolean;
  if (explicit === "1" || explicit === "true" || explicit === "yes") include = true;
  else if (explicit === "0" || explicit === "false" || explicit === "no") include = false;
  else include = !isProductionRuntime();
  // #region agent log
  fetch("http://127.0.0.1:7555/ingest/acd4639f-7e30-43ab-8293-490704ef7357", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Debug-Session-Id": "6841f5" },
    body: JSON.stringify({
      sessionId: "6841f5",
      runId: "https-first",
      hypothesisId: "H3",
      location: "server/security/transportPolicy.ts:shouldIncludeSessionCorrelationInLogs",
      message: "session log correlation policy",
      data: { include, isProd: isProductionRuntime(), explicit: explicit || null },
      timestamp: Date.now(),
    }),
  }).catch(() => {});
  // #endregion
  return include;
}
