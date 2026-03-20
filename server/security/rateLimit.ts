/**
 * In-process rate limiter (sliding window, by IP).
 * No external dependency — suitable for a single-server deployment.
 */
import type { Request, Response, NextFunction } from "express";

interface WindowEntry {
  count: number;
  resetAt: number;
}

const windows = new Map<string, WindowEntry>();

/** Clear all windows (Vitest only) — keeps security tests isolated. */
export function resetRateLimitStateForTests(): void {
  if (process.env.NODE_ENV !== "test" && !process.env.VITEST) {
    throw new Error("resetRateLimitStateForTests is only for automated tests");
  }
  windows.clear();
}

/** Purge stale entries every 5 minutes to prevent unbounded memory growth. */
setInterval(() => {
  const now = Date.now();
  Array.from(windows.entries()).forEach(([key, entry]) => {
    if (entry.resetAt < now) windows.delete(key);
  });
}, 5 * 60 * 1000).unref();

function getIP(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string") return forwarded.split(",")[0].trim();
  return req.socket?.remoteAddress ?? "unknown";
}

export function rateLimit(opts: {
  windowMs: number;
  max: number;
  message?: string;
  keyPrefix?: string;
}) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getIP(req);
    const key = `${opts.keyPrefix ?? "rl"}:${ip}`;
    const now = Date.now();
    const entry = windows.get(key);

    if (!entry || entry.resetAt < now) {
      windows.set(key, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > opts.max) {
      res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({
        message: opts.message ?? "Too many requests. Please wait and try again.",
      });
    }

    return next();
  };
}

/** Strict limiter for auth endpoints: 10 attempts per 15 min per IP. */
export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: "auth",
  message: "Too many authentication attempts. Please wait 15 minutes.",
});

/** General API limiter: 300 req per minute per IP. */
export const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  keyPrefix: "api",
});
