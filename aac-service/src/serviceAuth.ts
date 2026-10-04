import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import {
  assertServiceTokenPolicy as assertSharedPolicy,
  MIN_SERVICE_TOKEN_LENGTH,
  type ServiceTokenMode,
} from "@shared/service-auth/policy";
import { requestIdOf } from "./http";

export const SERVICE_TOKEN_HEADER = "x-auxel-service-token";

export function serviceTokenFromEnv(): string | undefined {
  return process.env.AAC_SERVICE_TOKEN?.trim() || undefined;
}

/**
 * Fail-closed at boot: aac-service trusts childId from its caller, so it must never run without
 * the service token that only the monolith proxy holds. See shared/service-auth/policy.ts.
 */
export function assertServiceTokenPolicy(
  token: string | undefined,
  host: string,
  env: Record<string, string | undefined> = process.env,
): ServiceTokenMode {
  return assertSharedPolicy({ serviceName: "aac-service", tokenEnvName: "AAC_SERVICE_TOKEN", token, host, env });
}

/** inference-service requires a token too; enabling inference without one is a boot error. */
export function assertInferenceClientPolicy(env: Record<string, string | undefined> = process.env): void {
  const raw = env.AAC_INFERENCE_ENABLED?.trim().toLowerCase();
  const enabled = raw === "1" || raw === "true" || raw === "yes" || raw === "on";
  if (!enabled) return;
  const token = env.INFERENCE_SERVICE_TOKEN?.trim();
  if (!token) {
    throw new Error(
      "AAC_INFERENCE_ENABLED is on but INFERENCE_SERVICE_TOKEN is unset. inference-service rejects unauthenticated callers.",
    );
  }
  // inference-service refuses to start with a shorter token, so every inference call would fail.
  if (token.length < MIN_SERVICE_TOKEN_LENGTH) {
    throw new Error(`INFERENCE_SERVICE_TOKEN must be at least ${MIN_SERVICE_TOKEN_LENGTH} characters (inference-service refuses to start with less).`);
  }
}

function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Only the monolith /api/aac proxy (which has already authenticated the user and authorized
 * the child) may call /v1/*. When no token is configured (local dev only — production refuses
 * to boot), requests pass through.
 */
export function requireServiceToken(token: string | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!token) return next();
    const provided = req.header(SERVICE_TOKEN_HEADER)?.trim();
    if (!provided || !secretsEqual(provided, token)) {
      res.status(401).json({ code: "unauthorized", message: "service token required", requestId: requestIdOf(req) });
      return;
    }
    next();
  };
}
