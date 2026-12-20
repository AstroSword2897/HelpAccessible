/**
 * What the HTTP instrumentation may write about incoming request URLs (docs/OBSERVABILITY.md "Trace privacy").
 *
 * The server span records the query string in `url.query`. Links the app sends put sensitive values there: invite
 * tokens, the reset link's email, a returnTo that carries the invite link, a child's routine payload. Each listed
 * parameter's value is replaced with REDACTED before export (GHSA-3v2p-hm54-8qcq; option added in 0.222).
 *
 * `redactedQueryParamsServer` REPLACES the library's default list, so the defaults are repeated here. Names match
 * exactly, case-sensitively. A new link that puts a token, an email, child data or any credential in a query string
 * must add its parameter here in the same change.
 */
import type { HttpInstrumentationConfig } from "@opentelemetry/instrumentation-http";

/** The library's own defaults (cloud signature parameters), from @opentelemetry/instrumentation-http 0.223. */
const LIBRARY_DEFAULT_REDACTED = [
  "sig",
  "Signature",
  "AWSAccessKeyId",
  "X-Goog-Signature",
  "X-Amz-Signature",
  "X-Amz-Credential",
  "X-Amz-Security-Token",
] as const;

/** The app's own sensitive query parameters, and where each comes from. */
const APP_REDACTED = [
  "token", // therapist invite link: /dashboard/therapist/accept?token=…
  "email", // password-reset email link: /forgot-password?email=…
  "returnTo", // after-sign-in redirect; can carry the invite link and its token
  "data", // /play/routine?data=…: a child's routine payload
] as const;

export const REDACTED_SERVER_QUERY_PARAMS: readonly string[] = Object.freeze([...LIBRARY_DEFAULT_REDACTED, ...APP_REDACTED]);

export const httpInstrumentationConfig: HttpInstrumentationConfig = {
  redactedQueryParamsServer: [...REDACTED_SERVER_QUERY_PARAMS],
};
