import type { Express, Request, Response, NextFunction } from "express";
import type { Server } from "http";
import { randomBytes } from "crypto";
import { storage } from "./storage";
import { api, authApi, VOICE_CLIP_MAX_BYTES, VOICE_CLIPS_MAX_TOTAL_BYTES } from "@shared/routes";
import { z } from "zod";
import { hashPassword, verifyPassword, verifyRecaptchaV3, verifyRecaptchaV2 } from "./auth";
import { generatePasswordResetOtp, hashDigestsEqual, hashToken } from "./security/token";
import { checkOtpSendRateLimit } from "./security/otpSendRateLimit";
import { PASSWORD_RESET_OTP_TTL_MS } from "@shared/passwordReset";
import {
  getPasswordResetMailServiceStatus,
  sendPasswordResetOtpEmail,
  type PasswordResetMailResult,
} from "./passwordResetEmail";
import { apiRateLimit, authRateLimit } from "./security/rateLimit";
import { assertOwnsChild } from "./security/authMiddleware";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import { validateTabletEventPayload } from "@shared/communicationBoards";
import { deleteVoiceSample, getVoiceSample, storeVoiceSample } from "./voiceSamples";
import { pipeline } from "node:stream/promises";
import {
  recordBehavioralVoiceEvent,
  recordSystemVoiceEvent,
  serializeVoiceSystemSummary,
  serializeVoiceUsageSummary,
} from "./voiceTelemetry";
import { proxyVoiceEnroll, proxyVoiceSynthesis, proxyVoiceSynthesisStream, probeVoiceServiceHealth, warmVoiceService } from "./voiceTtsProxy";
import { prepareSpeakableForChild } from "./pronunciation/prepareForChild";
import {
  deletePronunciationOverride,
  listPronunciationOverrides,
  upsertPronunciationOverride,
} from "./pronunciation/store";
import { applyAdaptiveEvent, getAdaptiveReadModel } from "./adaptiveEngine";
import { getRuntimeSessionStore } from "./sessionStore";
import { createMailgunReceivingAdapter } from "./mail/providers/mailgunAdapter";
import {
  getThirdPartyMessageDetail,
  ingestThirdPartyWebhook,
  syncThirdPartyTestInbox,
} from "./mail/service";
import { computeBehaviorPatterns } from "@shared/behaviorPatterns";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import {
  carePlanPatchFromRecommendations,
  toCarePlanItemSnapshot,
} from "@shared/behavior/carePlanPatch";
import {
  applyRecommendationsBodySchema,
  applyRecommendationsResponseSchema,
  interventionCompleteBodySchema,
  interventionCompleteResponseSchema,
  outcomesQuerySchema,
  outcomeResponseSchema,
  VERSION_APPLY_RECS,
  VERSION_COMPLETE,
  VERSION_OUTCOMES,
} from "@shared/behavior/phase3Schemas";
import { INTERVENTION_CATALOG, interventionIdSchema } from "@shared/behavior/interventionCatalog";
import { PATTERN_INTERVENTION_MAP } from "@shared/behavior/interventionRules";
import { computeAdherence7d, computeFrequencyTrend, computeRegulationTrend } from "@shared/behavior/outcomes";
import { toISODate, addDays } from "@shared/behavior/primitives";
import { loadBehaviorRecommendations, severityCountsFromAbcEvents, buildRecommendationsIdempotencyKey } from "./behaviorPhase3";
import { applyRecommendationsWithAudit } from "./behaviorAuditService";
import { assessLearnerJourney } from "./journeyEngine";
import { registerPhase4Routes, runCrisisEvaluationForChildWithDelivery, runCrisisSweep } from "./registerPhase4Routes";
import { requireCaregiver } from "./phase4Middleware";

const SESSION_DAYS = 30;

function serializePasswordResetMailResult(result: PasswordResetMailResult) {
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

function parseProviderEventDate(value: unknown): Date | null {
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

function requestWantsMailDebug(req: Request): boolean {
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

function parseCookie(header: string | undefined): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split(";").map((s) => {
      const [k, v] = s.trim().split("=");
      return [k?.trim() ?? "", decodeURIComponent((v ?? "").trim())];
    }).filter(([k]) => k)
  );
}

async function ensureMvpData(): Promise<{ id: number }> {
  let user = await storage.getFirstUser();
  if (!user) {
    // Random one-time seed password (not a known default). Meets password policy.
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

  const existingPrompts = await storage.getPrompts();
  if (existingPrompts.length === 0) {
    for (const p of [
      { skillCategory: "social", promptText: "Greet someone", options: ["Hello", "Goodbye", "Wait"], expectedResponse: "Hello", complexityLevel: 1 },
      { skillCategory: "communication", promptText: "Request a toy", options: ["Toy", "Food", "Drink"], expectedResponse: "Toy", complexityLevel: 1 },
      { skillCategory: "communication", promptText: "Ask for help opening a jar", options: ["Help", "Stop", "Bathroom"], expectedResponse: "Help", complexityLevel: 2 },
      { skillCategory: "emotional-regulation", promptText: "Tell someone you need a break", options: ["Stop", "More", "Hello"], expectedResponse: "Stop", complexityLevel: 2 },
    ]) {
      await storage.createPrompt({ ...p, isActive: true });
    }
  }

  return { id: profile.id };
}

async function sessionMiddleware(req: Request, _res: Response, next: NextFunction) {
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

function requireAuth(req: Request, res: Response): req is Request & { sessionUser: NonNullable<Request["sessionUser"]> } {
  if (!req.sessionUser) {
    res.status(401).json({ message: "Not signed in" });
    return false;
  }
  return true;
}

async function resolveChildId(req: Request): Promise<number> {
  if (req.sessionUser && req.defaultChildId != null) return req.defaultChildId;
  throw Object.assign(new Error("No child profile found"), { status: 404 });
}

async function resolveRequestedChildId(
  req: Request,
  requestedChildId?: number | null,
): Promise<number> {
  if (requestedChildId != null) return requestedChildId;
  return await resolveChildId(req);
}

function setSessionCookie(res: Response, token: string, cookieName: string): void {
  res.cookie(cookieName, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: "/",
  });
}

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  // Load balancers / probes — register before session and SPA fallback.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  const sessionStore = getRuntimeSessionStore();
  const mailAdapter = createMailgunReceivingAdapter();
  app.use(sessionMiddleware);
  /** L3 — abuse prevention: global API throttle (per IP). */
  app.use("/api", apiRateLimit);

  // —— Auth: signup ——
  app.post(authApi.signup.path, authRateLimit, async (req, res) => {
    try {
      const { email, password, name, recaptchaToken, recaptchaV2Token } = authApi.signup.input.parse(req.body);
      const hasV3 = Boolean(process.env.RECAPTCHA_SECRET_KEY);
      const hasV2 = Boolean(process.env.RECAPTCHA_V2_SECRET_KEY);
      if (hasV3) {
        const v3 = await verifyRecaptchaV3(recaptchaToken ?? "", "signup");
        if (!v3.success) return res.status(400).json({ message: "reCAPTCHA verification failed." });
      }
      if (hasV2) {
        const v2 = await verifyRecaptchaV2(recaptchaV2Token ?? "");
        if (!v2.success) return res.status(400).json({ message: "Please complete the reCAPTCHA checkbox." });
      }
      const existing = await storage.getUserByEmail(email);
      if (existing) return res.status(409).json({ message: "An account with this email already exists." });
      const user = await storage.createUser({
        email: email.toLowerCase(),
        passwordHash: await hashPassword(password),
        name: name ?? "Caregiver",
        role: "caregiver",
      } as any);
      await storage.createChildProfile({
        userId: user.id,
        name: "My child",
        avatar: "default-avatar.png",
        theme: "calm",
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
      });
      const session = await sessionStore.createSession({
        id: user.id,
        email: user.email,
        name: user.name,
        role: "caregiver",
      });
      setSessionCookie(res, session.token, sessionStore.cookieName);
      res.status(201).json({
        user: { id: user.id, email: user.email, name: user.name, role: "caregiver" as const },
      });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Signup failed" });
    }
  });

  // —— Auth: login ——
  app.post(authApi.login.path, authRateLimit, async (req, res) => {
    try {
      const { email, password, recaptchaToken, recaptchaV2Token } = authApi.login.input.parse(req.body);
      const hasV3 = Boolean(process.env.RECAPTCHA_SECRET_KEY);
      const hasV2 = Boolean(process.env.RECAPTCHA_V2_SECRET_KEY);
      if (hasV3) {
        const v3 = await verifyRecaptchaV3(recaptchaToken ?? "", "login");
        if (!v3.success) return res.status(400).json({ message: "reCAPTCHA verification failed." });
      }
      if (hasV2) {
        const v2 = await verifyRecaptchaV2(recaptchaV2Token ?? "");
        if (!v2.success) return res.status(400).json({ message: "Please complete the reCAPTCHA checkbox." });
      }
      const user = await storage.getUserByEmail(email);
      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        return res.status(401).json({ message: "Invalid email or password." });
      }
      const role = user.role === "therapist" ? "therapist" : "caregiver";
      const session = await sessionStore.createSession({
        id: user.id,
        email: user.email,
        name: user.name,
        role,
      });
      setSessionCookie(res, session.token, sessionStore.cookieName);
      res.json({ user: { id: user.id, email: user.email, name: user.name, role } });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Login failed" });
    }
  });

  app.post(authApi.logout.path, async (req, res) => {
    const cookies = parseCookie(req.headers.cookie);
    const token = cookies[sessionStore.cookieName];
    if (token) await sessionStore.deleteSession(token);
    res.clearCookie(sessionStore.cookieName, { path: "/" });
    res.json({ ok: true });
  });

  app.get(authApi.me.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const role = req.sessionUser.role ?? "caregiver";
    if (role === "therapist") {
      const links = await storage.listTherapistChildLinksForTherapist(req.sessionUser.id);
      const children = [];
      for (const link of links.filter((l) => l.status === "active")) {
        const child = await storage.getChildProfile(link.childId);
        if (child) children.push({ id: child.id, name: child.name });
      }
      return res.json({
        user: { ...req.sessionUser, role },
        children,
        defaultChildId: req.defaultChildId ?? children[0]?.id ?? null,
      });
    }
    const children = await storage.getChildProfilesByUserId(req.sessionUser.id);
    res.json({
      user: { ...req.sessionUser, role: "caregiver" as const },
      children: children.map((c) => ({ id: c.id, name: c.name })),
      defaultChildId: req.defaultChildId ?? children[0]?.id ?? null,
    });
  });

  app.patch(authApi.updateProfile.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = authApi.updateProfile.input.parse(req.body);
      const updated = await storage.updateUser(req.sessionUser.id, input);
      if (!updated) return res.status(404).json({ message: "User not found" });
      const token = parseCookie(req.headers.cookie)[sessionStore.cookieName];
      if (token) {
        await sessionStore.updateSessionUser(token, {
          id: updated.id,
          email: updated.email,
          name: updated.name,
        });
      }
      res.json({ user: { id: updated.id, email: updated.email, name: updated.name } });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Update failed" });
    }
  });

  app.post(authApi.changePassword.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const { currentPassword, newPassword } = authApi.changePassword.input.parse(req.body);
      const user = await storage.getUserById(req.sessionUser.id);
      if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
        return res.status(400).json({ message: "Current password is incorrect." });
      }
      await storage.updateUser(req.sessionUser.id, { passwordHash: await hashPassword(newPassword) });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Change password failed" });
    }
  });

  const RESET_TOKEN_HOURS = 1;
  const OTP_VALID_MS = PASSWORD_RESET_OTP_TTL_MS;
  const OTP_MAX_ATTEMPTS = 5;

  app.post(authApi.forgotPassword.path, authRateLimit, async (req, res) => {
    try {
      const { email } = authApi.forgotPassword.input.parse(req.body);
      const mailService = getPasswordResetMailServiceStatus();
      const sendLimit = checkOtpSendRateLimit(email);
      if (!sendLimit.ok) {
        const mins = Math.max(1, Math.ceil(sendLimit.retryAfterSec / 60));
        return res.status(429).json({
          message: `Too many reset requests for this email. Try again in about ${mins} minute(s).`,
        });
      }
      if (!mailService.configured) {
        return res.status(503).json({
          message:
            "Password recovery is unavailable right now because email delivery is not configured for this app yet.",
          deliveryStatus: "service_unavailable",
          ...(requestWantsMailDebug(req)
            ? {
                deliveryDebug: {
                  ok: false,
                  provider: mailService.provider,
                  accepted: [],
                  rejected: [],
                  providerMessageId: null,
                  providerLastEvent: null,
                  detail:
                    mailService.reason === "missing_from"
                      ? "EMAIL_FROM is not configured."
                      : "No password reset mail transport is configured.",
                  failureReason: mailService.reason,
                },
              }
            : {}),
        });
      }
      const user = await storage.getUserByEmail(email);
      let deliveryDebug: ReturnType<typeof serializePasswordResetMailResult> | undefined;
      if (user) {
        await storage.deletePasswordResetOtpsForUser(user.id);
        await storage.deletePasswordResetTokensForUser(user.id);
        const otp = generatePasswordResetOtp();
        const expiresAt = new Date(Date.now() + OTP_VALID_MS);
        await storage.createPasswordResetOtp({
          userId: user.id,
          otpHash: hashToken(otp),
          expiresAt,
        });
        const host = req.get("host") ?? "localhost";
        const base =
          process.env.PUBLIC_APP_URL?.replace(/\/$/, "") ??
          `${req.protocol}://${host}`;
        const continueUrl = `${base}/forgot-password?${new URLSearchParams({ email: user.email }).toString()}`;
        const deliveryRecord = await storage.createEmailDelivery({
          userId: user.id,
          purpose: "password_reset",
          provider: mailService.provider,
          recipient: user.email,
          subject: "Your AuXel verification code",
          status: "queued",
          accepted: [],
          rejected: [],
        });
        const delivery = await sendPasswordResetOtpEmail(user.email, otp, continueUrl);
        await storage.updateEmailDelivery(deliveryRecord.id, {
          providerMessageId: delivery.providerMessageId,
          status: delivery.ok ? delivery.providerLastEvent ?? "accepted" : "failed",
          failureReason: delivery.ok ? null : delivery.failureReason,
          accepted: delivery.accepted,
          rejected: delivery.rejected,
          detail: delivery.detail,
          latestEventAt: new Date(),
        });
        if (requestWantsMailDebug(req)) {
          deliveryDebug = serializePasswordResetMailResult(delivery);
        }
        if (!delivery.ok) {
          if (process.env.NODE_ENV === "development") {
            console.log(`[password reset] email not sent for ${user.email} — check SMTP config`);
          } else {
            console.error(
              `[password reset] OTP email failed or not configured; user ${user.email} did not receive mail (check SMTP / Resend / EMAIL_FROM).`,
            );
          }
        } else if (process.env.NODE_ENV !== "production") {
          console.log("[password reset] provider accepted OTP email", {
            email: user.email,
            provider: delivery.provider,
            providerMessageId: delivery.providerMessageId,
            providerLastEvent: delivery.providerLastEvent,
          });
        }
      }
      res.json({
        message:
          "If an account exists for that email, you’ll get a verification code shortly.",
        ...(deliveryDebug ? { deliveryDebug } : {}),
      });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Could not process request" });
    }
  });

  app.post(authApi.verifyResetOtp.path, authRateLimit, async (req, res) => {
    try {
      const { email, otp } = authApi.verifyResetOtp.input.parse(req.body);
      const user = await storage.getUserByEmail(email);
      if (!user) {
        return res.status(400).json({ message: "Invalid or expired verification code." });
      }
      const row = await storage.getPasswordResetOtpForUser(user.id);
      if (!row || new Date(row.expiresAt) < new Date()) {
        return res.status(400).json({ message: "Invalid or expired verification code." });
      }
      if (row.attempts >= OTP_MAX_ATTEMPTS) {
        return res.status(400).json({
          message:
            "Too many incorrect attempts. Go back and request a new code from the forgot password page.",
        });
      }
      const candidateHash = hashToken(otp);
      if (!hashDigestsEqual(row.otpHash, candidateHash)) {
        await storage.incrementPasswordResetOtpAttempts(row.id);
        return res.status(400).json({ message: "Invalid or expired verification code." });
      }
      await storage.deletePasswordResetOtpsForUser(user.id);
      await storage.deletePasswordResetTokensForUser(user.id);
      const raw = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + RESET_TOKEN_HOURS * 60 * 60 * 1000);
      await storage.createPasswordResetToken({
        userId: user.id,
        tokenHash: hashToken(raw),
        expiresAt,
      });
      res.json({ resetToken: raw });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Could not verify code" });
    }
  });

  app.post(authApi.resetPassword.path, authRateLimit, async (req, res) => {
    try {
      const { token, newPassword } = authApi.resetPassword.input.parse(req.body);
      const row = await storage.getPasswordResetByTokenHash(hashToken(token));
      if (!row || new Date(row.expiresAt) < new Date()) {
        return res.status(400).json({
          message: "This reset link is invalid or has expired. Request a new one.",
        });
      }
      await storage.updateUser(row.userId, { passwordHash: await hashPassword(newPassword) });
      await storage.deletePasswordResetToken(row.id);
      await sessionStore.deleteSessionsForUser(row.userId);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Could not reset password" });
    }
  });

  app.get(authApi.listChildren.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const children = await storage.getChildProfilesByUserId(req.sessionUser.id);
    res.json(children.map((c) => ({ id: c.id, name: c.name })));
  });

  app.post(authApi.createChild.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const { name } = authApi.createChild.input.parse(req.body);
      const child = await storage.createChildProfile({
        userId: req.sessionUser.id,
        name,
        avatar: "default-avatar.png",
        theme: "calm",
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
        communicationBoard: { icons: {} },
      });
      res.status(201).json({ id: child.id, name: child.name });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Create child failed" });
    }
  });

  // —— Child profile (session-aware) ——
  app.get(api.childProfile.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.childProfile.get.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const profile = await storage.getChildProfile(childId);
    if (!profile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, profile.userId, res)) return;
    res.json(profile);
  });

  app.put(api.childProfile.update.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.childProfile.update.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const { childId: _ignoredChildId, ...restInput } = input;
      const payload = { ...restInput };
      if (input.communicationBoard !== undefined) {
        payload.communicationBoard = normalizeCommunicationBoard(input.communicationBoard);
      }
      const profile = await storage.updateChildProfile(childId, payload);
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      res.json(profile);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Communication board: voice sample (enrollment for future neural TTS) ——
  app.post(api.communicationVoice.upload.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.communicationVoice.upload.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const buf = Buffer.from(input.audioBase64, "base64");
      if (buf.length < 800) {
        return res.status(400).json({ message: "Recording too short — try at least a few seconds." });
      }
      if (buf.length > 6 * 1024 * 1024) {
        return res.status(400).json({ message: "Audio file too large (max 6 MB)." });
      }
      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_upload_consent_required",
        });
        return res.status(403).json({ message: "Enable caregiver consent for voice features before uploading." });
      }
      await storeVoiceSample(childId, buf, input.mimeType);
      const voice = {
        ...board.voice,
        enrollmentStatus: "uploaded" as const,
        referenceAudioUrl: api.communicationVoice.get.path,
      };
      const profile = await storage.updateChildProfile(childId, {
        communicationBoard: normalizeCommunicationBoard({ ...board, voice }),
      });
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      await recordBehavioralVoiceEvent(storage, {
        childId,
        board: profile.communicationBoard,
        eventType: "voice_sample_enrolled",
        provider: "server",
        uiActionId: "voiceEnrollmentSave",
      });
      res.json(profile);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.communicationVoice.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.communicationVoice.get.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const sample = await getVoiceSample(childId);
      if (!sample) return res.status(404).json({ message: "No voice sample" });
      res.setHeader("Content-Type", sample.mime);
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.send(sample.buffer);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.delete(api.communicationVoice.remove.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.communicationVoice.remove.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const board = normalizeCommunicationBoard(childProfile.communicationBoard);
      const hasSample = Boolean(await getVoiceSample(childId));
      if (!hasSample) return res.status(404).json({ message: "No voice sample" });
      await deleteVoiceSample(childId);
      const profile = await storage.updateChildProfile(childId, {
        communicationBoard: normalizeCommunicationBoard({
          ...board,
          voice: {
            ...board.voice,
            enrollmentStatus: "none",
            enrollmentId: null,
            enrollmentClipCount: undefined,
            referenceAudioUrl: null,
            ttsMode: "browser",
          },
        }),
      });
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      await recordBehavioralVoiceEvent(storage, {
        childId,
        board: profile.communicationBoard,
        eventType: "voice_sample_removed",
        provider: "server",
        uiActionId: "voiceEnrollmentRemove",
      });
      res.json(profile);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Multi-clip voice enrollment (wizard flow) ——
  app.post(api.voiceEnroll.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.voiceEnroll.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;

      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_enroll_consent_required",
        });
        return res.status(403).json({ message: "Enable caregiver consent for voice features before enrolling." });
      }

      let totalBytes = 0;
      for (const clip of input.clips) {
        const buf = Buffer.from(clip.audioBase64, "base64");
        if (buf.length < 800) return res.status(400).json({ message: "One or more clips are too short." });
        if (buf.length > VOICE_CLIP_MAX_BYTES) return res.status(400).json({ message: "One or more clips exceed 6 MB." });
        totalBytes += buf.length;
      }
      if (totalBytes > VOICE_CLIPS_MAX_TOTAL_BYTES) {
        return res.status(400).json({ message: "Total enrollment audio exceeds the maximum allowed size." });
      }

      const result = await proxyVoiceEnroll({ childId, ...input });
      if ("error" in result) {
        return res.status(result.status).json({ message: result.error });
      }

      // Persist the first clip as a playback reference; voice quality comes from the averaged embeddings
      const firstClip = input.clips[0]!;
      const firstBuf = Buffer.from(firstClip.audioBase64, "base64");
      await storeVoiceSample(childId, firstBuf, firstClip.mimeType);

      const voice = {
        ...board.voice,
        enrollmentStatus: "uploaded" as const,
        enrollmentId: result.enrollmentId,
        enrollmentClipCount: result.clipCount,
        referenceAudioUrl: api.communicationVoice.get.path,
        ttsMode: "server" as const,
        ...(input.defaultTone ? { defaultTone: input.defaultTone } : {}),
      };
      const profile = await storage.updateChildProfile(childId, {
        communicationBoard: normalizeCommunicationBoard({ ...board, voice }),
      });
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      await recordBehavioralVoiceEvent(storage, {
        childId,
        board: profile.communicationBoard,
        eventType: "voice_sample_enrolled",
        provider: "server",
        uiActionId: "voiceEnrollmentWizard",
      });
      res.json({ enrollmentId: result.enrollmentId, clipCount: result.clipCount });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0]?.message ?? "Invalid input", field: err.errors[0]?.path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voiceAnalytics.event.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.voiceAnalytics.event.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const result = await recordBehavioralVoiceEvent(storage, {
        childId,
        board: childProfile.communicationBoard,
        ...input,
      });
      if (!result.ok) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: input.provider,
          failureCode: "voice_consent_required",
        });
        return res.status(403).json({ message: "Caregiver consent required for voice analytics." });
      }
      res.status(201).json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.voiceAnalytics.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.voiceAnalytics.list.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const limit = parsed?.success ? parsed.data?.limit : undefined;
      const offset = parsed?.success ? parsed.data?.offset : undefined;
      const events = await storage.listVoiceUsageEvents(childId, { limit, offset });
      res.json(events);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.voiceAnalytics.summary.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.voiceAnalytics.summary.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const board = normalizeCommunicationBoard(childProfile.communicationBoard);
      const sampleEnrolled = board.voice?.enrollmentStatus === "uploaded";
      const behavioral = await storage.getVoiceUsageSummary(childId, sampleEnrolled);
      const system = await storage.getVoiceSystemSummary();
      res.json({
        childVoiceSummary: {
          childId,
          ...serializeVoiceUsageSummary(behavioral),
        },
        systemHealthSummary: serializeVoiceSystemSummary(system),
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.adaptive.getState.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.adaptive.getState.query.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, Number(parsed.data.childId));
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const readModel = await getAdaptiveReadModel(storage, childId);
      res.json(readModel);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.adaptive.listHistory.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.adaptive.listHistory.query.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, Number(parsed.data.childId));
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const [snapshots, audits] = await Promise.all([
        storage.listAdaptiveStateSnapshots(childId, { limit: parsed.data.limit, offset: parsed.data.offset }),
        storage.listAdaptiveAuditEvents(childId, { limit: parsed.data.limit, offset: parsed.data.offset }),
      ]);
      const snapshotBySequence = new Map(snapshots.map((snapshot) => [snapshot.sequenceNumber, snapshot]));
      const history = audits
        .map((audit) => {
          const snapshot = snapshotBySequence.get(audit.sequenceNumber);
          if (!snapshot) return null;
          return { snapshot, event: audit.event };
        })
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
      res.json(history);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.adaptive.applyEvent.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.adaptive.applyEvent.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, Number(input.childId));
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const result = await applyAdaptiveEvent(storage, { ...input, childId });
      res.status(201).json({
        snapshot: result.snapshot,
        uiContract: result.audit.uiContract,
        audit: result.audit,
      });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  /** Neural TTS: proxies to Coqui/XTTS (or compatible) when VOICE_TTS_SERVICE_URL is set */
  app.get(api.voiceHealth.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const health = await probeVoiceServiceHealth();
      res.json(health);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voiceWarmup.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const result = await warmVoiceService();
      res.status(result.ok ? 200 : 503).json(result);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voicePrepareSpeakable.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.voicePrepareSpeakable.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const result = await prepareSpeakableForChild(input.text, childId);
      res.json(result);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0]?.message ?? "Invalid input" });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.pronunciationOverrides.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.pronunciationOverrides.list.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const rows = await listPronunciationOverrides(childId);
      res.json(rows);
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.pronunciationOverrides.upsert.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.pronunciationOverrides.upsert.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const row = await upsertPronunciationOverride({
        childId,
        term: input.term,
        spoken: input.spoken,
        category: input.category,
        verified: true,
        source: "caregiver",
      });
      res.json(row);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0]?.message ?? "Invalid input" });
      }
      const status = err && typeof err === "object" && "status" in err ? Number((err as { status: number }).status) : 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        message: err instanceof Error ? err.message : "Internal Server Error",
      });
    }
  });

  app.delete(api.pronunciationOverrides.remove.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id < 1) {
        return res.status(400).json({ message: "Invalid id" });
      }
      const parsed = api.pronunciationOverrides.remove.query.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const ok = await deletePronunciationOverride(id, childId);
      if (!ok) return res.status(404).json({ message: "Override not found" });
      res.json({ ok: true as const });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.voiceSpeak.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.voiceSpeak.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_synthesis_consent_required",
        });
        return res.status(403).json({ message: "Caregiver consent required for voice synthesis." });
      }
      const enrollmentId = board.voice?.enrollmentId ?? null;
      const prepared = await prepareSpeakableForChild(input.text, childId);
      const result = await proxyVoiceSynthesis({
        childId,
        enrollmentId,
        ...input,
        text: prepared.speakable || input.text,
      });
      if ("error" in result) {
        return res.status(result.status).json({ message: result.error });
      }
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("Cache-Control", "no-store");
      res.send(result.buffer);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  /** Neural TTS streaming: pipes AUX1-framed WAV chunks from the voice microservice */
  app.post(api.voiceSpeakStream.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.voiceSpeakStream.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const board = normalizeCommunicationBoard(existing.communicationBoard);
      if (!board.voice?.caregiverConsentAt) {
        await recordSystemVoiceEvent(storage, {
          component: "routes",
          eventType: "consent_blocked",
          provider: "server",
          failureCode: "voice_stream_consent_required",
        });
        return res.status(403).json({ message: "Caregiver consent required for voice synthesis." });
      }
      const enrollmentIdStream = board.voice?.enrollmentId ?? null;
      const preparedStream = await prepareSpeakableForChild(input.text, childId);
      const result = await proxyVoiceSynthesisStream({
        childId,
        enrollmentId: enrollmentIdStream,
        ...input,
        text: preparedStream.speakable || input.text,
      });
      if ("error" in result) {
        return res.status(result.status).json({ message: result.error });
      }
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("X-AuXel-Tts-Stream", "auxel-v1");
      res.setHeader("Cache-Control", "no-store");
      try {
        await pipeline(result.stream, res);
      } catch {
        if (!res.headersSent) {
          res.status(500).json({ message: "Stream failed" });
        } else {
          res.end();
        }
      }
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Session logs (session-aware) ——
  app.get(api.sessionLogs.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.sessionLogs.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const limit = parsed?.success ? parsed.data?.limit : undefined;
    const offset = parsed?.success ? parsed.data?.offset : undefined;
    const since = parsed?.success ? parsed.data?.since : undefined;
    const eventType = parsed?.success ? parsed.data?.eventType : undefined;
    const logs = await storage.getSessionLogs(childId, { limit, offset, since, eventType });
    res.json(logs);
  });

  app.get(api.sessionLogs.dailyCounts.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.sessionLogs.dailyCounts.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed.data.childId);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const days = parsed.data.days;
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const counts = await storage.countSessionLogsByDay(childId, {
      since,
      eventType: parsed.data.eventType,
    });
    res.json(counts);
  });

  app.post(api.sessionLogs.create.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.sessionLogs.create.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const log = await storage.createSessionLog({ ...input, childId });
      res.status(201).json(log);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Tablet events (ship-standard ingest) ——
  app.post(api.tabletEvents.ingest.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.tabletEvents.ingest.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const events = input.events.map((e) => ({
        ...e,
        childId,
      }));
      for (const event of events) {
        const check = validateTabletEventPayload({
          eventType: event.eventType,
          payload: (event.payload ?? {}) as Record<string, unknown>,
        });
        if (!check.ok) {
          return res.status(400).json({ message: check.message, field: "events.payload" });
        }
      }
      const result = await storage.ingestTabletEvents(childId, events);
      runCrisisEvaluationForChildWithDelivery(storage, childId, "tablet_ingest").catch((e) =>
        console.error("[tablet/events] crisis evaluation failed (non-fatal)", e),
      );
      res.status(201).json(result);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      console.error("[tablet/events]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.tabletEvents.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.tabletEvents.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

    const limit = parsed?.success ? parsed.data?.limit : undefined;
    const offset = parsed?.success ? parsed.data?.offset : undefined;
    const eventType = parsed?.success ? parsed.data?.eventType : undefined;
    const events = await storage.listTabletEvents(childId, { limit, offset, eventType });
    res.json(events);
  });

  // —— Prompts (session-aware) ——
  app.get(api.prompts.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    await ensureMvpData();
    const promptsList = await storage.getPrompts();
    res.json(promptsList);
  });

  // —— Behavior events (ABC/FBA logging) ——
  app.get(api.behaviorEvents.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.behaviorEvents.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

    const limit = parsed?.success ? parsed.data?.limit : undefined;
    const offset = parsed?.success ? parsed.data?.offset : undefined;
    const severity = parsed?.success ? parsed.data?.severity : undefined;
    const events = await storage.listBehaviorEvents(childId, { limit, offset, severity });
    res.json(events);
  });

  app.post(api.behaviorEvents.create.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const input = api.behaviorEvents.create.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const row = await storage.createBehaviorEvent({
        ...input,
        childId,
        contextTags: normalizeTagsForStorage(input.contextTags ?? []),
        notes: input.notes ?? null,
        occurredAt: input.occurredAt as any,
      });

      // Passive signal → adaptive state (deterministic, non-diagnostic).
      // Severity is interpreted as a regulation load proxy; tags hint at channel/context.
      try {
        const tags = new Set((row.contextTags ?? []) as string[]);
        const channel = tags.has("noise") ? "sound" : tags.has("sensory") ? "visual" : "sound";
        const intensity =
          row.severity === "high" ? 0.85 : row.severity === "low" ? 0.35 : 0.6;

        await applyAdaptiveEvent(storage, {
          eventId: `abc-${row.id}-sensory`,
          childId,
          schemaVersion: 1,
          origin: "caregiver",
          eventType: "SENSORY_OVERLOAD_DETECTED",
          payload: { channel, intensity },
        });
      } catch {
        // Do not fail ABC logging if adaptive update fails.
      }

      runCrisisEvaluationForChildWithDelivery(storage, childId, "abc_ingest").catch((e) =>
        console.error("[behavior-events] crisis evaluation failed (non-fatal)", e),
      );

      res.status(201).json(row);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      console.error("[behavior-events]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorEvents.patterns.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.behaviorEvents.patterns.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = parsed?.success ? parsed.data?.windowDays ?? 28 : 28;
      const [behaviorEventsList, tabletEventsList] = await Promise.all([
        storage.listBehaviorEvents(childId, { limit: 200, offset: 0 }),
        storage.listTabletEvents(childId, { limit: 200, offset: 0 }),
      ]);

      const summary = computeBehaviorPatterns({
        childId,
        behaviorEvents: behaviorEventsList,
        tabletEvents: tabletEventsList,
        windowDays,
      });
      res.json(summary);
    } catch (err) {
      console.error("[behavior-events/patterns]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorRecommendations.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.behaviorRecommendations.get.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = parsed?.success ? parsed.data?.windowDays ?? 28 : 28;
      const includeTrace = parsed?.success && parsed.data?.trace === "1";
      const recommendations = await loadBehaviorRecommendations(storage, childId, windowDays, {
        includeEngineTrace: includeTrace,
      });
      res.json(recommendations);
    } catch (err) {
      console.error("[behavior/recommendations]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorJourney.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const parsed = api.behaviorJourney.get.query?.safeParse(req.query);
      if (parsed && !parsed.success) {
        return res.status(400).json({
          message: parsed.error.errors[0]?.message ?? "Invalid query",
        });
      }
      const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = parsed?.success ? (parsed.data?.windowDays ?? 28) : 28;
      const result = await assessLearnerJourney(storage, childId, { windowDays });
      res.json(result);
    } catch (err) {
      console.error("[behavior/journey]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Phase 3: care plan binding + completion + outcomes ——
  app.post(api.carePlanApplyRecommendations.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const parsed = applyRecommendationsBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
      }

      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const recs = await loadBehaviorRecommendations(storage, childId, 28);

      if (recs.recommendations.length === 0) {
        const existing = await storage.listCarePlanItems(childId);
        return res.json(
          applyRecommendationsResponseSchema.parse({
            schemaVersion: VERSION_APPLY_RECS,
            childId,
            appliedAt: new Date().toISOString(),
            inserted: [],
            skipped: [],
            carePlanItemCount: existing.length,
          }),
        );
      }

      const existingItems = await storage.listCarePlanItems(childId);
      const patchResult = carePlanPatchFromRecommendations(
        recs.recommendations,
        existingItems.map(toCarePlanItemSnapshot),
        { selectedRanks: parsed.data.recommendationRanks },
      );

      if (!patchResult.ok) {
        return res.status(400).json({ message: patchResult.error.code });
      }

      const [abcEvents] = await Promise.all([
        storage.listBehaviorEvents(childId, { limit: 200, offset: 0 }),
      ]);

      let inserted: import("@shared/schema").CarePlanItem[] = [];
      if (patchResult.value.append.length > 0) {
        const auditResult = await applyRecommendationsWithAudit(storage, {
          childId,
          items: patchResult.value.append,
          snapshot: {
            windowDays: 28,
            patternIds: recs.patterns.map((p) => p.patternId),
            severityCounts: severityCountsFromAbcEvents(abcEvents),
            abcEventCount: recs.metricsDigest.abcEventCount,
            recommendationIds: recs.recommendations.map((r) => r.interventionId),
            adherence7d: null,
          },
          idempotencyKey: buildRecommendationsIdempotencyKey(
            childId,
            recs,
            parsed.data.idempotencyKey,
          ),
        });

        if (!auditResult.ok) {
          if (auditResult.reason === "duplicate") {
            return res.status(409).json({ message: "Duplicate idempotency key" });
          }
          throw auditResult.error;
        }
        inserted = auditResult.inserted;
      }

      return res.json(
        applyRecommendationsResponseSchema.parse({
          schemaVersion: VERSION_APPLY_RECS,
          childId,
          appliedAt: new Date().toISOString(),
          inserted: inserted.map((r) => ({
            id: r.id,
            interventionId: r.interventionId!,
            goalText: r.goalText,
            sourceRuleId: r.sourceRuleId!,
            reviewDate: toISODate(new Date(r.reviewDate as Date)),
          })),
          skipped: patchResult.value.skip,
          carePlanItemCount: existingItems.length + inserted.length,
        }),
      );
    } catch (err) {
      console.error("[care-plan/apply-recommendations]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.behaviorInterventionComplete.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      if (!requireCaregiver(req, res)) return;
      const parsed = interventionCompleteBodySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
      }

      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      if (!interventionIdSchema.safeParse(parsed.data.interventionId).success) {
        return res.status(422).json({ message: "Unknown interventionId" });
      }

      const completedAt = parsed.data.completedAt ? new Date(parsed.data.completedAt) : new Date();
      if (completedAt.getTime() > Date.now() + 60_000) {
        return res.status(400).json({ message: "completedAt must not be in the future" });
      }

      if (parsed.data.carePlanItemId !== undefined) {
        const items = await storage.listCarePlanItems(childId);
        if (!items.some((i) => i.id === parsed.data.carePlanItemId)) {
          return res.status(403).json({ message: "carePlanItemId does not belong to this child" });
        }
      }

      const before = await storage.getCompletionsSince(childId, new Date(0));
      const completion = await storage.recordInterventionCompletion(childId, {
        interventionId: parsed.data.interventionId,
        completedAt,
        source: parsed.data.source,
        carePlanItemId: parsed.data.carePlanItemId ?? null,
        notes: parsed.data.notes ?? null,
      });

      const isDuplicate = before.some(
        (r) =>
          r.interventionId === parsed.data.interventionId &&
          new Date(r.completedAt as Date).getTime() === completedAt.getTime(),
      );

      const matchingRules = Object.values(PATTERN_INTERVENTION_MAP)
        .flat()
        .filter((r) => r.interventionId === parsed.data.interventionId);
      const maxCooldownHours = matchingRules.reduce((max, r) => Math.max(max, r.cooldownHours), 0);
      const cooldownExpiresAt =
        maxCooldownHours > 0
          ? new Date(completedAt.getTime() + maxCooldownHours * 3_600_000).toISOString()
          : undefined;

      return res.json(
        interventionCompleteResponseSchema.parse({
          schemaVersion: VERSION_COMPLETE,
          completionId: completion.id,
          interventionId: parsed.data.interventionId,
          childId,
          completedAt: new Date(completion.completedAt as Date).toISOString(),
          source: completion.source as "manual" | "inferred",
          isDuplicate,
          affectsRecommendations: matchingRules.length > 0,
          cooldownExpiresAt,
        }),
      );
    } catch (err) {
      console.error("[behavior/interventions/complete]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.behaviorOutcomes.get.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const parsed = outcomesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
      }

      const childId = await resolveRequestedChildId(req, parsed.data.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const windowDays = parsed.data.windowDays;
      const now = new Date();
      const since7d = addDays(now, -7);

      const [abcEvents, tabletEvents, completions7d, lastCompletions] = await Promise.all([
        storage.listBehaviorEvents(childId, { limit: 200, offset: 0 }),
        storage.listTabletEvents(childId, { limit: 200, offset: 0 }),
        storage.getCompletionsSince(childId, since7d),
        storage.getLastCompletionsByChild(childId),
      ]);

      const recs = await loadBehaviorRecommendations(storage, childId, windowDays);

      const adherence7d = computeAdherence7d(
        completions7d.map((c) => ({
          interventionId: c.interventionId,
          completedAt: new Date(c.completedAt as Date),
        })),
        recs.recommendations,
      );

      const frequencyTrend = computeFrequencyTrend(
        abcEvents.map((e) => ({
          occurredAt: new Date(e.occurredAt as Date),
          severity: e.severity as "low" | "medium" | "high",
        })),
        now,
        4,
      );

      const regulationTrend = computeRegulationTrend(
        tabletEvents.map((e) => ({
          occurredAt: new Date(e.occurredAt as Date),
          eventType: e.eventType,
        })),
        now,
        4,
      );

      const escalatedInterventionIds = recs.recommendations
        .filter((r) => !lastCompletions[r.interventionId])
        .map((r) => r.interventionId)
        .filter((id) => interventionIdSchema.safeParse(id).success) as Array<
        z.infer<typeof interventionIdSchema>
      >;

      return res.json(
        outcomeResponseSchema.parse({
          schemaVersion: VERSION_OUTCOMES,
          childId,
          windowDays,
          computedAt: now.toISOString(),
          adherence7d: {
            completedCount: adherence7d.completedCount,
            recommendedCount: adherence7d.recommendedCount,
            rate: adherence7d.rate,
            byIntervention: Object.fromEntries(
              Object.entries(adherence7d.byIntervention).map(([id, v]) => [
                id,
                {
                  ...v,
                  lastCompletedAt: v.lastCompletedAt?.toISOString() ?? null,
                },
              ]),
            ),
            dataQualityNote: adherence7d.dataQualityNote,
          },
          frequencyTrend,
          regulationTrend,
          recentCompletions: completions7d
            .sort((a, b) => new Date(b.completedAt as Date).getTime() - new Date(a.completedAt as Date).getTime())
            .slice(0, 20)
            .map((c) => ({
              completionId: c.id,
              interventionId: c.interventionId,
              title: INTERVENTION_CATALOG[c.interventionId as keyof typeof INTERVENTION_CATALOG]?.title ?? c.interventionId,
              completedAt: new Date(c.completedAt as Date).toISOString(),
              source: c.source as "manual" | "inferred",
            })),
          activePatternCount: recs.patterns.length,
          escalatedInterventionIds,
        }),
      );
    } catch (err) {
      console.error("[behavior/outcomes]", err);
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  // —— Skill assessment (session-aware) ——
  app.get(api.skillAssessment.getLatest.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.skillAssessment.getLatest.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }
    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
    const latest = await storage.getLatestSkillAssessment(childId);
    res.json(latest ?? null);
  });

  app.post(api.skillAssessment.submit.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.skillAssessment.submit.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;
      const assessment = await storage.createSkillAssessment({ ...input, childId });
      res.status(201).json(assessment);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      const message = err instanceof Error ? err.message : "Internal Server Error";
      console.error("[skill-assessment]", err);
      res.status(500).json({ message });
    }
  });

  // —— Care plan items (optional) ——
  app.get(api.carePlanItems.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;

    const parsed = api.carePlanItems.list.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid query" });
    }

    const childId = await resolveRequestedChildId(req, parsed?.success ? parsed.data?.childId : undefined);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

    const items = await storage.listCarePlanItems(childId);
    res.json(items);
  });

  app.post(api.carePlanItems.replace.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const input = api.carePlanItems.replace.input.parse(req.body);

      const childProfile = await storage.getChildProfile(input.childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const itemsWithChildId = input.items.map((item) => ({ ...item, childId: input.childId }));
      const saved = await storage.replaceCarePlanItems(input.childId, itemsWithChildId);
      res.status(201).json(saved);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      const message = err instanceof Error ? err.message : "Internal Server Error";
      console.error("[care-plan-items]", err);
      res.status(500).json({ message });
    }
  });

  // —— Assessment analyze ——
  app.post(api.assessmentAnalyze.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const { childId: requestedChildId, scaleAnswers, freeResponses } = api.assessmentAnalyze.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, requestedChildId);

      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

      const apiKey = process.env.OPENAI_API_KEY;
      let summary: string;
      let suggestedDomainScores: Record<string, number> | undefined;
      let suggestedSupportLevel: number | undefined;

      if (apiKey) {
        const prompt = `You are an autism support assessor. Based on the following caregiver assessment data, provide a brief, professional summary of support needs (communication, social, adaptive, play, physical, advanced) and recommend a support tier. Do not diagnose. Use plain language for caregivers.

Scale answers (1=limited, 2=emerging, 3=consistent): ${JSON.stringify(scaleAnswers)}

Free-text responses: ${JSON.stringify(freeResponses)}

Respond with a JSON object only: { "summary": "2-4 sentences", "suggestedDomainScores": { "communication": 1-3, "social": 1-3, "adaptive": 1-3, "play": 1-3, "physical": 1-3, "advanced": 1-3 }, "suggestedSupportLevel": 1 or 2 or 3 }`;

        const openaiRes = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "user", content: prompt }], temperature: 0.3 }),
        });
        if (!openaiRes.ok) {
          const errText = await openaiRes.text();
          return res.status(502).json({ message: `LLM error: ${errText.slice(0, 200)}` });
        }
        const data = (await openaiRes.json()) as { choices?: Array<{ message?: { content?: string } }> };
        const content = data.choices?.[0]?.message?.content?.trim() ?? "";
        const parsed = JSON.parse(content.replace(/^```json?\s*|\s*```$/g, "")) as {
          summary?: string;
          suggestedDomainScores?: Record<string, number>;
          suggestedSupportLevel?: number;
        };
        summary = parsed.summary ?? "Summary not generated.";
        suggestedDomainScores = parsed.suggestedDomainScores;
        suggestedSupportLevel = parsed.suggestedSupportLevel;
      } else {
        const vals = Object.values(scaleAnswers).filter((v) => typeof v === "number");
        const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 2;
        const tier = avg <= 1.5 ? 3 : avg <= 2.5 ? 2 : 1;
        const freeText = Object.entries(freeResponses ?? {})
          .filter(([, v]) => v?.trim())
          .map(([k, v]) => `${k}: ${(v as string).slice(0, 80)}...`)
          .join("; ");
        summary = `Based on the scale answers (average ${avg.toFixed(1)}), support needs align with tier ${tier}. ${freeText ? `Caregiver notes: ${freeText}` : "No free-text notes provided."} Set OPENAI_API_KEY for an AI-generated summary.`;
        suggestedSupportLevel = tier;
      }

      const updated = await storage.updateLatestSkillAssessmentAiSummary(childId, summary);
      if (!updated) {
        console.warn(
          "[assessment/analyze] No latest skill assessment row found to persist aiSummary for childId=%s",
          childId,
        );
      }

      res.json(api.assessmentAnalyze.responses[200].parse({ summary, suggestedDomainScores, suggestedSupportLevel }));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message, field: err.errors[0].path.join(".") });
      }
      const message = err instanceof Error ? err.message : "Analysis failed";
      console.error("[assessment/analyze]", err);
      res.status(500).json({ message });
    }
  });

  app.post("/api/webhooks/mailgun/events", async (req, res) => {
    try {
      if (!mailAdapter.verifyWebhookSignature(req.body)) {
        return res.status(401).json({ message: "Invalid Mailgun signature" });
      }
      const result = await ingestThirdPartyWebhook(req.body);
      res.json({ ok: true, eventType: result.eventType, messageId: result.message?.id ?? null });
    } catch (error) {
      console.error("[mailgun webhook]", error);
      res.status(500).json({ message: "Mailgun webhook failed" });
    }
  });

  app.get("/api/email/test-inbox", async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const limit = Math.max(1, Math.min(100, Number(req.query.limit ?? 25)));
      const inbox = await syncThirdPartyTestInbox(limit);
      res.json({
        connection: inbox.connection,
        mailbox: inbox.mailbox,
        messages: inbox.messages,
        provider: inbox.status.provider,
        providerConfigured: inbox.status.providerConfigured,
        mailboxAddress: inbox.status.mailboxAddress,
        syncStatus: inbox.status.syncStatus,
        syncMessage: inbox.status.syncMessage,
      });
    } catch (error) {
      console.error("[test inbox list]", error);
      res.status(500).json({ message: "Could not load test inbox" });
    }
  });

  app.get("/api/email/test-inbox/:id", async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "Invalid message id" });
      }
      const detail = await getThirdPartyMessageDetail(id);
      const raw = req.query.raw === "1";
      if (raw) {
        if (!detail.rawMime) {
          return res.status(404).json({ message: "Raw MIME is not available for this message" });
        }
        res.type("message/rfc822").send(detail.rawMime);
        return;
      }
      res.json(detail);
    } catch (error) {
      if ((error as { status?: number }).status === 404) {
        return res.status(404).json({ message: error instanceof Error ? error.message : "Message not found" });
      }
      console.error("[test inbox read]", error);
      res.status(500).json({ message: "Could not retrieve stored message" });
    }
  });

  registerPhase4Routes(app, storage);

  // Unmatched API paths return JSON 404 (never SPA HTML).
  app.get("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } });
  });
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: { code: "NOT_FOUND", message: "API route not found" } });
  });

  return httpServer;
}
