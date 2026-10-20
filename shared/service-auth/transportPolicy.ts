/**
 * B4-T (docs/backlog/B4-db-tls-policy.md §Transport): every production route that carries child data or a
 * credential uses TLS that verifies the server. Postgres has its own contract (shared/databaseTlsPolicy.ts); this
 * covers the rest, per process, from each process's own route list:
 * - Redis: `rediss://` (ioredis verifies the certificate against the host);
 * - HTTP(S) routes (internal services, object store, telemetry, Mailgun): `https://`;
 * - SMTP_URL: `smtps://` (password-reset links travel by email).
 * Certificates are verified by Node's defaults; NODE_TLS_REJECT_UNAUTHORIZED=0 (which turns that off for the
 * whole process) is refused. Private CAs for internal hosts go in NODE_EXTRA_CA_CERTS, never by disabling checks.
 *
 * Exceptions, by TRANSPORT_TLS_POLICY, and only for a same-machine target (loopback or a Unix socket):
 * - `local-proxy`: a sidecar on this machine (an OTLP collector, a TLS-terminating proxy). Allowed in deployed
 *   production; the deployment must ensure the listener is the intended sidecar (this check cannot prove it).
 * - `allow-plaintext`: local runs and drills; refused when AUXEL_ENV or DEPLOYMENT_ENVIRONMENT marks a deployment.
 * A remote target is never plaintext, whatever the environment says.
 *
 * Shared secrets must differ from each other: reusing one value as two services' tokens means a leak at one
 * service opens the other. Messages name routes and variables only, never a URL, host or secret.
 */
import { isMarkedDeployment, localTarget } from "../databaseTlsPolicy";

export class TransportPolicyError extends Error {
  constructor(message: string) {
    super(`Production transport policy: ${message}`);
    this.name = "TransportPolicyError";
  }
}

export type RouteKind = "redis" | "https" | "smtp";
export type TransportRoute = { name: string; envVar: string; kind: RouteKind };

/** Routes the monolith sends data or credentials over (besides Postgres). */
export const MONOLITH_ROUTES: readonly TransportRoute[] = [
  { name: "redis", envVar: "REDIS_URL", kind: "redis" },
  { name: "auth-service", envVar: "AUTH_SERVICE_URL", kind: "https" },
  { name: "aac-service", envVar: "AAC_SERVICE_URL", kind: "https" },
  { name: "assessment-service", envVar: "ASSESSMENT_SERVICE_URL", kind: "https" },
  { name: "voice-service", envVar: "VOICE_TTS_SERVICE_URL", kind: "https" },
  { name: "object-store", envVar: "OBJECT_STORE_ENDPOINT", kind: "https" },
  { name: "telemetry", envVar: "OTEL_EXPORTER_OTLP_ENDPOINT", kind: "https" },
  { name: "mailgun", envVar: "MAILGUN_API_BASE_URL", kind: "https" },
  { name: "smtp", envVar: "SMTP_URL", kind: "smtp" },
];
export const AUTH_SERVICE_ROUTES: readonly TransportRoute[] = [{ name: "redis", envVar: "REDIS_URL", kind: "redis" }];
export const AAC_SERVICE_ROUTES: readonly TransportRoute[] = [
  { name: "inference-service", envVar: "INFERENCE_SERVICE_URL", kind: "https" },
];

/** Secrets that must each be unique. The same variable shared by a caller and its service is expected. */
export const DISTINCT_SECRET_VARS = [
  "AAC_SERVICE_TOKEN",
  "ASSESSMENT_SERVICE_TOKEN",
  "VOICE_SERVICE_TOKEN",
  "INFERENCE_SERVICE_TOKEN",
  "AUTH_SERVICE_TOKEN",
  "OPERATOR_API_TOKEN",
  "SYNTHETICS_SHARED_SECRET",
  "TELEMETRY_HASH_SECRET",
  "SESSION_SECRET",
] as const;

const TLS_SCHEME: Record<RouteKind, string> = { redis: "rediss:", https: "https:", smtp: "smtps:" };
const PLAIN_SCHEME: Record<RouteKind, string> = { redis: "redis:", https: "http:", smtp: "smtp:" };

export type TransportException = { route: string; mode: "local-proxy" | "allow-plaintext"; target: "loopback" | "unix_socket" };

function hostOf(url: URL, route: TransportRoute): string {
  try {
    return decodeURIComponent(url.hostname);
  } catch {
    throw new TransportPolicyError(`${route.envVar} (${route.name}) has a host that could not be decoded.`);
  }
}

function checkRoute(route: TransportRoute, raw: string, env: NodeJS.ProcessEnv): TransportException | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new TransportPolicyError(`${route.envVar} (${route.name}) could not be parsed as a URL.`);
  }
  if (url.protocol === TLS_SCHEME[route.kind]) {
    if (!hostOf(url, route)) throw new TransportPolicyError(`${route.envVar} (${route.name}) names no host.`);
    return null;
  }
  if (url.protocol !== PLAIN_SCHEME[route.kind]) {
    throw new TransportPolicyError(`${route.envVar} (${route.name}) must use ${TLS_SCHEME[route.kind]}//.`);
  }
  const target = localTarget(hostOf(url, route));
  const mode = env.TRANSPORT_TLS_POLICY?.trim();
  if (target && mode === "local-proxy") return { route: route.name, mode, target };
  if (target && mode === "allow-plaintext") {
    if (isMarkedDeployment(env)) {
      throw new TransportPolicyError(
        `TRANSPORT_TLS_POLICY=allow-plaintext is for local runs and drills, and this process is marked as a deployment; ${route.envVar} (${route.name}) must use ${TLS_SCHEME[route.kind]}//.`,
      );
    }
    return { route: route.name, mode, target };
  }
  throw new TransportPolicyError(
    `${route.envVar} (${route.name}) is not encrypted; use ${TLS_SCHEME[route.kind]}// (a same-machine sidecar needs TRANSPORT_TLS_POLICY=local-proxy).`,
  );
}

function checkDistinctSecrets(env: NodeJS.ProcessEnv): void {
  const seen = new Map<string, string>();
  for (const name of DISTINCT_SECRET_VARS) {
    const value = env[name]?.trim();
    if (!value) continue;
    const other = seen.get(value);
    if (other) throw new TransportPolicyError(`${other} and ${name} have the same value; give each its own secret.`);
    seen.set(value, name);
  }
}

/**
 * Throws TransportPolicyError when production would send data or credentials over an unverified route. Returns
 * the exceptions it granted (for audit logging). Outside production it does nothing.
 */
export function evaluateTransportPolicy(input: {
  production: boolean;
  env: NodeJS.ProcessEnv;
  routes: readonly TransportRoute[];
}): TransportException[] {
  if (!input.production) return [];
  const { env } = input;
  if (env.NODE_TLS_REJECT_UNAUTHORIZED?.trim() === "0") {
    throw new TransportPolicyError("NODE_TLS_REJECT_UNAUTHORIZED=0 turns off certificate verification for this process; unset it.");
  }
  checkDistinctSecrets(env);
  const exceptions: TransportException[] = [];
  for (const route of input.routes) {
    const raw = env[route.envVar]?.trim();
    if (!raw) continue; // whether a route is required is its own policy's decision
    const exception = checkRoute(route, raw, env);
    if (exception) exceptions.push(exception);
  }
  return exceptions;
}
