/**
 * B6: only the main app may call /v1/* (it sends AUTH_SERVICE_TOKEN). Fail-closed at boot via the shared
 * policy: no token means no start, except local development on loopback (shared/service-auth/policy.ts).
 */
import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { assertServiceTokenPolicy as assertSharedPolicy, type ServiceTokenMode } from "@shared/service-auth/policy";
import { requestIdOf } from "./http";

export const SERVICE_TOKEN_HEADER = "x-auxel-service-token";

export function serviceTokenFromEnv(): string | undefined {
  return process.env.AUTH_SERVICE_TOKEN?.trim() || undefined;
}

export function assertServiceTokenPolicy(
  token: string | undefined,
  host: string,
  env: Record<string, string | undefined> = process.env,
): ServiceTokenMode {
  return assertSharedPolicy({ serviceName: "auth-service", tokenEnvName: "AUTH_SERVICE_TOKEN", token, host, env });
}

function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** With no token configured (local development only; production refuses to boot) requests pass through. */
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
