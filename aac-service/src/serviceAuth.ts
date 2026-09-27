import { timingSafeEqual } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { requestIdOf } from "./http";

export const SERVICE_TOKEN_HEADER = "x-auxel-service-token";

export function isProductionRuntime(): boolean {
  const auxel = process.env.AUXEL_ENV?.trim().toLowerCase();
  if (auxel === "production") return true;
  return process.env.NODE_ENV === "production";
}

export function serviceTokenFromEnv(): string | undefined {
  return process.env.AAC_SERVICE_TOKEN?.trim() || undefined;
}

/** Fail-closed at boot: production aac-service must never accept unauthenticated callers. */
export function assertServiceTokenPolicy(token: string | undefined): void {
  if (!token && isProductionRuntime()) {
    throw new Error("AAC_SERVICE_TOKEN is required in production. aac-service only trusts the monolith proxy.");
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
