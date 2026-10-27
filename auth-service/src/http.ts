import type { Request, Response, NextFunction } from "express";
import { randomBytes } from "node:crypto";

const SAFE_TRACKING_ID = /^[A-Za-z0-9_-]{8,128}$/;

export const COOKIE_NAME = "auxel_session";

export function createRequestId(): string {
  const bytes = randomBytes(16);
  const ms = BigInt(Date.now());
  bytes[0] = Number((ms >> BigInt(40)) & BigInt(0xff));
  bytes[1] = Number((ms >> BigInt(32)) & BigInt(0xff));
  bytes[2] = Number((ms >> BigInt(24)) & BigInt(0xff));
  bytes[3] = Number((ms >> BigInt(16)) & BigInt(0xff));
  bytes[4] = Number((ms >> BigInt(8)) & BigInt(0xff));
  bytes[5] = Number(ms & BigInt(0xff));
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Buffer.from(bytes).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Parses a Cookie header. Never throws: a cookie whose value isn't valid percent-encoding is
 * skipped (treated as absent), so one unreadable cookie on the shared domain can't turn a verify
 * call into a 500 or hide a valid session cookie (VERIFY-3).
 */
export function parseCookie(header: string | undefined): Record<string, string> {
  if (!header) return {};
  const entries: Array<[string, string]> = [];
  for (const part of header.split(";")) {
    const [k, v] = part.trim().split("=");
    const name = k?.trim() ?? "";
    if (!name) continue;
    try {
      entries.push([name, decodeURIComponent((v ?? "").trim())]);
    } catch {
      // Malformed percent-escape: skip this cookie only.
    }
  }
  return Object.fromEntries(entries);
}

export function extractSessionToken(req: Request): string | null {
  const cookies = parseCookie(req.headers.cookie);
  const fromCookie = cookies[COOKIE_NAME]?.trim();
  if (fromCookie) return fromCookie;
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice("bearer ".length).trim();
    return token.length > 0 ? token : null;
  }
  return null;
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
