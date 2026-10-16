import type { Request, Response } from "express";
import { checkDatabase, isDatabaseConfigured } from "./db";
import { isProductionRuntime } from "./storage";
import { pingRedis } from "./events/redisClient";

export type ReadinessCheck = "ok" | "fail" | "skipped";

export type ReadinessResult = {
  /** "draining": shutdown has started; the load balancer should stop routing here (MI-4). */
  status: "ok" | "fail" | "draining";
  checks: {
    postgres: ReadinessCheck;
    redis: ReadinessCheck;
  };
};

let draining = false;

/** MI-4: from now on readiness answers draining (503), so traffic moves away before the drain. */
export function markDraining(): void {
  draining = true;
}

export function resetDrainingForTests(): void {
  draining = false;
}

export async function evaluateReadiness(opts?: {
  databaseConfigured?: boolean;
  checkDatabase?: () => Promise<boolean>;
  redisUrl?: string;
  pingRedis?: (url: string) => Promise<boolean>;
  isProduction?: boolean;
}): Promise<ReadinessResult> {
  if (draining) return { status: "draining", checks: { postgres: "skipped", redis: "skipped" } };
  const databaseConfigured = opts?.databaseConfigured ?? isDatabaseConfigured;
  const redisUrl = opts?.redisUrl ?? process.env.REDIS_URL?.trim() ?? "";
  const isProduction = opts?.isProduction ?? isProductionRuntime();
  const checkDb = opts?.checkDatabase ?? checkDatabase;
  const ping = opts?.pingRedis ?? pingRedis;

  let postgres: ReadinessCheck = "skipped";
  if (databaseConfigured) {
    postgres = (await checkDb()) ? "ok" : "fail";
  } else if (isProduction) {
    postgres = "fail";
  }

  let redis: ReadinessCheck = "skipped";
  if (redisUrl) {
    redis = (await ping(redisUrl)) ? "ok" : "fail";
  } else if (isProduction) {
    redis = "fail";
  }

  const status = postgres === "fail" || redis === "fail" ? "fail" : "ok";
  return { status, checks: { postgres, redis } };
}

export async function readinessHandler(_req: Request, res: Response): Promise<void> {
  const body = await evaluateReadiness();
  res.status(body.status === "ok" ? 200 : 503).json(body);
}
