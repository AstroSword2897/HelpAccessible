import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import {
  assertServiceTokenPolicy as assertSharedPolicy,
  type ServiceTokenMode,
} from "@shared/service-auth/policy";
import { requestIdOf } from "./http";

export const SERVICE_TOKEN_HEADER = "x-auxel-service-token";

/**
 * Reads AUTH_SERVICE_TOKEN from the environment.
 * Empty / whitespace-only values are treated as unset.
 */
export function serviceTokenFromEnv(): string | undefined {
  const value = process.env.AUTH_SERVICE_TOKEN?.trim();
  return value || undefined;
}

/**
 * Delegates to the shared policy so every service applies the same
 * production / local-dev rules.
 */
export function assertServiceTokenPolicy(
  token: string | undefined,
  host: string,
  env: Record<string, string | undefined> = process.env,
): ServiceTokenMode {
  return assertSharedPolicy({
    serviceName: "auth-service",
    tokenEnvName: "AUTH_SERVICE_TOKEN",
    token,
    host,
    env,
  });
}

/**
 * Constant-time comparison of two secrets.
 * Returns false immediately on length mismatch (safe, no timing leak).
 */
function secretsEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");

  if (a.length !== b.length) {
    return false;
  }

  return timingSafeEqual(a, b);
}

/**
 * Express middleware that requires a valid service token.
 *
 * - When no token is configured (local development only) the request
 *   is allowed through.
 * - Production must refuse to boot if the token is missing; that
 *   guarantee lives in assertServiceTokenPolicy / shared policy.
 */
export function requireServiceToken(token: string | undefined) {
  return (req: Request, res: Response, next: NextFunction): void => {
    // Local-dev bypass – production never reaches here with a missing token
    if (!token) {
      next();
      return;
    }

    const provided = req.header(SERVICE_TOKEN_HEADER)?.trim();

    if (!provided || !secretsEqual(provided, token)) {
      res.status(401).json({
        code: "unauthorized",
        message: "service token required",
        requestId: requestIdOf(req),
      });
      return;
    }

    next();
  };
}
