import type { Express, Request, Response, NextFunction } from "express";
import type { Server } from "http";
import { randomBytes } from "crypto";
import { storage } from "./storage";
import { api, authApi } from "@shared/routes";
import { z } from "zod";
import { hashPassword, verifyPassword, verifyRecaptchaV3, verifyRecaptchaV2 } from "./auth";
import { generatePasswordResetOtp, hashDigestsEqual, hashToken } from "./security/token";
import { checkOtpSendRateLimit } from "./security/otpSendRateLimit";
import { PASSWORD_RESET_OTP_TTL_MS } from "@shared/passwordReset";
import { sendPasswordResetOtpEmail } from "./passwordResetEmail";
import { apiRateLimit, authRateLimit } from "./security/rateLimit";
import { assertOwnsChild } from "./security/authMiddleware";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import { deleteVoiceSample, getVoiceSample, storeVoiceSample } from "./voiceSamples";
import { pipeline } from "node:stream/promises";
import {
  recordBehavioralVoiceEvent,
  recordSystemVoiceEvent,
  serializeVoiceSystemSummary,
  serializeVoiceUsageSummary,
} from "./voiceTelemetry";
import { proxyVoiceSynthesis, proxyVoiceSynthesisStream } from "./voiceTtsProxy";
import { applyAdaptiveEvent, getAdaptiveReadModel } from "./adaptiveEngine";

const SESSION_COOKIE = "auxel_session";
const SESSION_DAYS = 30;

declare global {
  namespace Express {
    interface Request {
      sessionUser?: { id: number; email: string; name: string };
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
    user = await storage.createUser({
      email: "default@auxel.local",
      passwordHash: hashPassword("password"),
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
  const cookies = parseCookie(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (token) {
    const session = await storage.getSessionByToken(token);
    if (session) {
      req.sessionUser = { id: session.user.id, email: session.user.email, name: session.user.name };
      const children = await storage.getChildProfilesByUserId(session.user.id);
      req.defaultChildId = children[0]?.id ?? null;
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

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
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
      const token = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
      const { user } = await storage.createUserWithChildAndSession({
        user: {
          email: email.toLowerCase(),
          passwordHash: hashPassword(password),
          name: name ?? "Caregiver",
        },
        childProfile: {
          name: "My child",
          avatar: "default-avatar.png",
          theme: "calm",
          complexityLevel: 1,
          interfaceType: "hybrid",
          sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
        },
        session: { userId: 0, token, expiresAt },
      });
      res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
        path: "/",
      });
      res.status(201).json({ user: { id: user.id, email: user.email, name: user.name } });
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
      if (!user || !verifyPassword(password, user.passwordHash)) {
        return res.status(401).json({ message: "Invalid email or password." });
      }
      const token = randomBytes(32).toString("hex");
      const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
      await storage.createSession({ userId: user.id, token, expiresAt });
      res.cookie(SESSION_COOKIE, token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
        path: "/",
      });
      res.json({ user: { id: user.id, email: user.email, name: user.name } });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.errors[0].message });
      res.status(500).json({ message: "Login failed" });
    }
  });

  app.post(authApi.logout.path, async (req, res) => {
    const cookies = parseCookie(req.headers.cookie);
    const token = cookies[SESSION_COOKIE];
    if (token) await storage.deleteSession(token);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  app.get(authApi.me.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const children = await storage.getChildProfilesByUserId(req.sessionUser.id);
    res.json({
      user: req.sessionUser,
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
      if (!user || !verifyPassword(currentPassword, user.passwordHash)) {
        return res.status(400).json({ message: "Current password is incorrect." });
      }
      await storage.updateUser(req.sessionUser.id, { passwordHash: hashPassword(newPassword) });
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
      const sendLimit = checkOtpSendRateLimit(email);
      if (!sendLimit.ok) {
        const mins = Math.max(1, Math.ceil(sendLimit.retryAfterSec / 60));
        return res.status(429).json({
          message: `Too many reset requests for this email. Try again in about ${mins} minute(s).`,
        });
      }
      const user = await storage.getUserByEmail(email);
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
        const sent = await sendPasswordResetOtpEmail(user.email, otp, continueUrl);
        if (!sent) {
          if (process.env.NODE_ENV === "development") {
            console.log(`[password reset] email not sent — OTP for ${user.email}: ${otp}`);
          } else {
            console.error(
              `[password reset] OTP email failed or not configured; user ${user.email} did not receive mail (check SMTP / Resend / EMAIL_FROM).`,
            );
          }
        }
      }
      res.json({
        message:
          "If an account exists for that email, you’ll get a verification code shortly.",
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
      await storage.updateUser(row.userId, { passwordHash: hashPassword(newPassword) });
      await storage.deletePasswordResetToken(row.id);
      await storage.deleteSessionsForUser(row.userId);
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
      storeVoiceSample(childId, buf, input.mimeType);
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
      const sample = getVoiceSample(childId);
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
      const hasSample = Boolean(getVoiceSample(childId));
      if (!hasSample) return res.status(404).json({ message: "No voice sample" });
      deleteVoiceSample(childId);
      const profile = await storage.updateChildProfile(childId, {
        communicationBoard: normalizeCommunicationBoard({
          ...board,
          voice: {
            ...board.voice,
            enrollmentStatus: "none",
            referenceAudioUrl: null,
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
      const result = await proxyVoiceSynthesis({ childId, ...input });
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
      const result = await proxyVoiceSynthesisStream({ childId, ...input });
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
    const logs = await storage.getSessionLogs(childId, { limit, offset });
    res.json(logs);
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

  // —— Prompts (session-aware) ——
  app.get(api.prompts.list.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    await ensureMvpData();
    const promptsList = await storage.getPrompts();
    res.json(promptsList);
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

  // —— Assessment analyze ——
  app.post(api.assessmentAnalyze.path, async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const { scaleAnswers, freeResponses } = api.assessmentAnalyze.input.parse(req.body);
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

  return httpServer;
}
