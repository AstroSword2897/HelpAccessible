import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { assertServiceTokenPolicy as assertSharedPolicy, type ServiceTokenMode } from "@shared/service-auth/policy";

export const SERVICE_TOKEN_HEADER = "x-auxel-service-token";

export function serviceTokenFromEnv(): string | undefined {
  return process.env.ASSESSMENT_SERVICE_TOKEN?.trim() || undefined;
}

/** Fail-closed at boot; see shared/service-auth/policy.ts. */
export function assertServiceTokenPolicy(
  token: string | undefined,
  host: string,
  env: Record<string, string | undefined> = process.env,
): ServiceTokenMode {
  return assertSharedPolicy({ serviceName: "assessment-service", tokenEnvName: "ASSESSMENT_SERVICE_TOKEN", token, host, env });
}

function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Only the monolith proxy (which has already authenticated the user and authorized the child)
 * may call /v1/*. Without a configured token (local dev escape only — boot refuses otherwise),
 * requests pass through.
 */
export function requireServiceToken(token: string | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!token) return next();
    const provided = req.header(SERVICE_TOKEN_HEADER)?.trim();
    if (!provided || !secretsEqual(provided, token)) {
      res.status(401).json({ code: "unauthorized", message: "service token required" });
      return;
    }
    next();
  };
}
