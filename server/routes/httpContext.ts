import type { Request, Response, NextFunction } from "express";
import { randomBytes } from "crypto";
import { storage } from "../storage";
import { hashPassword } from "../auth";
import { getRuntimeSessionStore } from "../sessionStore";
import type { PasswordResetMailResult } from "../passwordResetEmail";
import { shouldUseSecureCookies } from "../security/cookieSecure";
import { hashSessionToken, patchRequestLogContext } from "../requestContext";

export const SESSION_DAYS = 30;

export function serializePasswordResetMailResult(result: PasswordResetMailResult) {
  return {
    ok: result.ok,
    provider: result.provider,
    accepted: result.accepted,
    rejected: result.rejected,
    providerMessageId: result.providerMessageId,
    providerLastEvent: result.providerLastEvent,
    detail: result.detail,
    failureReason: result.ok ? null : result.failureReason,
  };
}

export function parseProviderEventDate(value: unknown): Date | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value * 1000);
  }
  if (typeof value === "string" && value.trim().length > 0) {
    const asNumber = Number(value);
    if (Number.isFinite(asNumber)) return new Date(asNumber * 1000);
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export function requestWantsMailDebug(req: Request): boolean {
  return process.env.NODE_ENV !== "production" && req.get("x-auxel-debug-mail") === "1";
}

declare global {
  namespace Express {
    interface Request {
      sessionUser?: { id: number; email: string; name: string; role?: "caregiver" | "therapist" };
      defaultChildId?: number | null;
    }
  }
}

export function parseCookie(header: string | undefined): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split(";").map((s) => {
      const [k, v] = s.trim().split("=");
      return [k?.trim() ?? "", decodeURIComponent((v ?? "").trim())];
    }).filter(([k]) => k)
  );
}

export async function ensureDefaultPrompts(): Promise<void> {
  const existingPrompts = await storage.getPrompts();
  if (existingPrompts.length > 0) return;

  for (const p of [
    { skillCategory: "social", promptText: "Greet someone", options: ["Hello", "Goodbye", "Wait"], expectedResponse: "Hello", complexityLevel: 1 },
    { skillCategory: "communication", promptText: "Request a toy", options: ["Toy", "Food", "Drink"], expectedResponse: "Toy", complexityLevel: 1 },
    { skillCategory: "communication", promptText: "Ask for help opening a jar", options: ["Help", "Stop", "Bathroom"], expectedResponse: "Help", complexityLevel: 2 },
    { skillCategory: "emotional-regulation", promptText: "Tell someone you need a break", options: ["Stop", "More", "Hello"], expectedResponse: "Stop", complexityLevel: 2 },
  ]) {
    await storage.createPrompt({ ...p, isActive: true });
  }
}

/**
 * @deprecated Prefer ensureDefaultPrompts for API paths.
 * Full user/child seeding is development-only and must never run in production.
 */
export async function ensureMvpData(): Promise<{ id: number }> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("ensureMvpData cannot create seed users/children in production");
  }

  let user = await storage.getFirstUser();
  if (!user) {
    const seedPassword = `Seed-${randomBytes(18).toString("base64url")}!aA1`;
    user = await storage.createUser({
      email: "default@auxel.local",
      passwordHash: await hashPassword(seedPassword),
      name: "Default Caregiver",
    });
  }

  const children = await storage.getChildProfilesByUserId(user.id);
  let profile = children[0];
  if (!profile) {
    profile = await storage.createChildProfile({
      userId: user.id,
      name: "Alex",
      avatar: "alex.png",
      theme: "calm",
      complexityLevel: 1,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
    });
  }

  await ensureDefaultPrompts();
  return { id: profile.id };
}

export async function sessionMiddleware(req: Request, _res: Response, next: NextFunction) {
  const sessionStore = getRuntimeSessionStore();
  const cookies = parseCookie(req.headers.cookie);
  const token = cookies[sessionStore.cookieName];
  if (token) {
    const session = await sessionStore.getSession(token);
    if (session) {
      const dbUser = await storage.getUserById(session.user.id);
      const role = dbUser?.role === "therapist" ? "therapist" : "caregiver";
      req.sessionUser = {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
        role,
      };
      patchRequestLogContext({
        user_id: session.user.id,
        session_id: hashSessionToken(token),
      });
      if (role === "therapist") {
        const links = await storage.listTherapistChildLinksForTherapist(session.user.id);
        const active = links.find((l) => l.status === "active");
        req.defaultChildId = active?.childId ?? null;
      } else {
        const children = await storage.getChildProfilesByUserId(session.user.id);
        req.defaultChildId = children[0]?.id ?? null;
      }
    }
  }
  next();
}

export function requireAuth(req: Request, res: Response): req is Request & { sessionUser: NonNullable<Request["sessionUser"]> } {
  if (!req.sessionUser) {
    res.status(401).json({ message: "Not signed in" });
    return false;
  }
  return true;
}

export async function resolveChildId(req: Request): Promise<number> {
  if (req.sessionUser && req.defaultChildId != null) return req.defaultChildId;
  throw Object.assign(new Error("No child profile found"), { status: 404 });
}

export async function resolveRequestedChildId(
  req: Request,
  requestedChildId?: number | null,
): Promise<number> {
  if (requestedChildId != null) return requestedChildId;
  return await resolveChildId(req);
}

export function setSessionCookie(res: Response, token: string, cookieName: string): void {
  res.cookie(cookieName, token, {
    httpOnly: true,
    secure: shouldUseSecureCookies(),
    sameSite: "lax",
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: "/",
  });
}
