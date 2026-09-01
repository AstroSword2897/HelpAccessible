import type { Request, Response } from "express";
import { checkDatabase, isDatabaseConfigured } from "./db";
import { isProductionRuntime } from "./storage";
import { pingRedis } from "./events/redisClient";

export type ReadinessCheck = "ok" | "fail" | "skipped";

export type ReadinessResult = {
  status: "ok" | "fail";
  checks: {
    postgres: ReadinessCheck;
    redis: ReadinessCheck;
  };
};

export async function evaluateReadiness(opts?: {
  databaseConfigured?: boolean;
  checkDatabase?: () => Promise<boolean>;
  redisUrl?: string;
  pingRedis?: (url: string) => Promise<boolean>;
  isProduction?: boolean;
}): Promise<ReadinessResult> {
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
