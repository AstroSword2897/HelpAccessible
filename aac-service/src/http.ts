import type { Request, Response, NextFunction } from "express";
import { randomBytes } from "node:crypto";

const SAFE_TRACKING_ID = /^[A-Za-z0-9_-]{8,128}$/;

export function createRequestId(): string {
  return randomBytes(16).toString("hex");
}

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id")?.trim();
  const requestId = incoming && SAFE_TRACKING_ID.test(incoming) ? incoming : createRequestId();
  (req as Request & { auxelRequestId?: string }).auxelRequestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  next();
}

export function requestIdOf(req: Request): string {
  return (req as Request & { auxelRequestId?: string }).auxelRequestId ?? createRequestId();
}
