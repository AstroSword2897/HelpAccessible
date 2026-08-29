import type { Request, Response } from "express";
import { pingDatabase, isDatabaseConfigured } from "../db";
import { pingRedis } from "../redis";

export function healthHandler(_req: Request, res: Response): void {
  res.status(200).json({ status: "ok" });
}

export async function readyHandler(_req: Request, res: Response): Promise<void> {
  const redisConfigured = Boolean(process.env.REDIS_URL?.trim());
  if (redisConfigured) {
    const redisOk = await pingRedis();
    if (!redisOk) {
      res.status(503).json({ status: "not_ready", redis: false });
      return;
    }
    res.status(200).json({ status: "ok", redis: true });
    return;
  }
  if (isDatabaseConfigured) {
    const dbOk = await pingDatabase();
    if (!dbOk) {
      res.status(503).json({ status: "not_ready", database: false });
      return;
    }
    res.status(200).json({ status: "ok", database: true });
    return;
  }
  res.status(503).json({ status: "not_ready", reason: "no_session_store" });
}
