import type { Express } from "express";
import { randomBytes } from "crypto";
import { storage } from "../storage";
import { authApi } from "@shared/routes";
import { z } from "zod";
import {
  hashPassword,
  isLegacyScryptPasswordHash,
  verifyPassword,
  verifyCaptcha,
} from "../auth";
import { generatePasswordResetOtp, hashDigestsEqual, hashToken } from "../security/token";
import { checkOtpSendRateLimit } from "../security/otpSendRateLimit";
import { PASSWORD_RESET_OTP_TTL_MS } from "@shared/passwordReset";
import {
  getPasswordResetMailServiceStatus,
  sendPasswordResetOtpEmail,
} from "../passwordResetEmail";
import { authRateLimit } from "../security/rateLimit";
import { logger } from "../log";
import { AccountDeletionRetryableError, AccountDeletionUnavailableError, deleteAccount } from "../accountDeletion/deleteAccount";
import { syntheticRequestBypassesCaptcha } from "../synthetics/guard";
import { assertNotChildMode } from "../security/childModeGate";
import { getRuntimeSessionStore } from "../sessionStore";
import {
  requireAuth,
  setSessionCookie,
  readCookie,
  serializePasswordResetMailResult,
  requestWantsMailDebug,
} from "./httpContext";
import { DEFAULT_CHILD_THEME } from "@shared/schema";

/** The v2 checkbox has its own message; every other refusal reads the same. */
function captchaRefusalMessage(reason: string): string {
  return reason === "v2_checkbox_failed" ? "Please complete the reCAPTCHA checkbox." : "reCAPTCHA verification failed.";
}

export function registerAuthRoutes(app: Express): void {
  const sessionStore = getRuntimeSessionStore();
  // —— Auth: signup ——
  app.post(authApi.signup.path, authRateLimit, async (req, res) => {
    try {
      const { email, password, name, recaptchaToken, recaptchaV2Token } = authApi.signup.input.parse(req.body);
      const skipCaptcha = syntheticRequestBypassesCaptcha(req);
      if (!skipCaptcha) {
        const captcha = await verifyCaptcha({ action: "signup", v3Token: recaptchaToken, v2Token: recaptchaV2Token, checkV2: true });
        if (!captcha.ok) return res.status(400).json({ message: captchaRefusalMessage(captcha.reason) });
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
        theme: DEFAULT_CHILD_THEME,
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
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
      res.status(500).json({ message: "Signup failed" });
    }
  });

  // —— Auth: login ——
  app.post(authApi.login.path, async (req, res, next) => {
    if (syntheticRequestBypassesCaptcha(req)) return next();
    return authRateLimit(req, res, next);
  }, async (req, res) => {
    try {
      const { email, password, recaptchaToken, recaptchaV2Token } = authApi.login.input.parse(req.body);
      const skipCaptcha = syntheticRequestBypassesCaptcha(req);
      if (!skipCaptcha) {
        const captcha = await verifyCaptcha({ action: "login", v3Token: recaptchaToken, v2Token: recaptchaV2Token, checkV2: true });
        if (!captcha.ok) return res.status(400).json({ message: captchaRefusalMessage(captcha.reason) });
      }
      const user = await storage.getUserByEmail(email);
      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        return res.status(401).json({ message: "Invalid email or password." });
      }
      if (isLegacyScryptPasswordHash(user.passwordHash)) {
        try {
          await storage.updateUser(user.id, { passwordHash: await hashPassword(password) });
        } catch (rehashErr) {
          logger.warn({ err: rehashErr }, "[auth/login] password rehash failed; login continues");
        }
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
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
      res.status(500).json({ message: "Login failed" });
    }
  });

  app.post(authApi.logout.path, async (req, res) => {
    const token = readCookie(req.headers.cookie, sessionStore.cookieName);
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
      // D-1: the client decides "set up" from the server record, never from browser storage.
      children: children.map((c) => ({ id: c.id, name: c.name, setupAcknowledgedAt: c.setupAcknowledgedAt ?? null })),
      defaultChildId: req.defaultChildId ?? children[0]?.id ?? null,
    });
  });

  app.patch(authApi.updateProfile.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = authApi.updateProfile.input.parse(req.body);
      const updated = await storage.updateUser(req.sessionUser.id, input);
      if (!updated) return res.status(404).json({ message: "User not found" });
      const token = readCookie(req.headers.cookie, sessionStore.cookieName);
      if (token) {
        await sessionStore.updateSessionUser(token, {
          id: updated.id,
          email: updated.email,
          name: updated.name,
        });
      }
      res.json({ user: { id: updated.id, email: updated.email, name: updated.name } });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
      res.status(500).json({ message: "Update failed" });
    }
  });

  // S3-3: in-app account deletion (App Store 5.1.1(v)). Child mode never reaches here: the gate's
  // allowlist doesn't include this route.
  app.delete(authApi.deleteAccount.path, authRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    // Defence in depth: the global gate already refuses this route in child mode.
    if (!assertNotChildMode(req, res)) return;
    const parsed = authApi.deleteAccount.input.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Enter your password to delete your account." });
    try {
      const user = await storage.getUserById(req.sessionUser.id);
      if (!user || !(await verifyPassword(parsed.data.password, user.passwordHash))) {
        return res.status(400).json({ message: "Password is incorrect." });
      }
      const { objectsPending, voicePending } = await deleteAccount(storage, user.id);
      // The only trace that a deletion was honoured: the user id (already in the request log) and how
      // many stored objects and voice embeddings are left to the sweepers. No email, child id or key.
      logger.info(
        { event_type: "account_deleted", user_id: user.id, objects_pending: objectsPending, voice_pending: voicePending },
        "account deleted",
      );
      res.clearCookie(sessionStore.cookieName, { path: "/" });
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof AccountDeletionUnavailableError) {
        return res.status(501).json({ error: { code: err.code, message: err.message } });
      }
      if (err instanceof AccountDeletionRetryableError) {
        logger.warn(
          { event_type: "account_deletion_retry", err: err.cause instanceof Error ? err.cause.message : String(err.cause) },
          "account deletion stopped before changing anything",
        );
        return res.status(503).json({ error: { code: err.code, message: err.message } });
      }
      logger.error(
        { event_type: "account_deletion_failed", err: err instanceof Error ? err.message : String(err) },
        "account deletion failed",
      );
      // The account still exists (rows go in one transaction); sessions or stored samples may already be gone.
      res.status(500).json({ message: "Your account could not be deleted. Please sign in and try again." });
    }
  });

  app.post(authApi.changePassword.path, authRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const { currentPassword, newPassword } = authApi.changePassword.input.parse(req.body);
      const user = await storage.getUserById(req.sessionUser.id);
      if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
        return res.status(400).json({ message: "Current password is incorrect." });
      }
      await storage.updateUser(req.sessionUser.id, { passwordHash: await hashPassword(newPassword) });
      // E2E-009 / AUDIT-004: a new password signs out every other session (someone else may hold one); this
      // browser gets a fresh session, as at login.
      await sessionStore.deleteSessionsForUser(user.id);
      const role = user.role === "therapist" ? "therapist" : "caregiver";
      const session = await sessionStore.createSession({ id: user.id, email: user.email, name: user.name, role });
      setSessionCookie(res, session.token, sessionStore.cookieName);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
      res.status(500).json({ message: "Change password failed" });
    }
  });

  const RESET_TOKEN_HOURS = 1;
  const OTP_VALID_MS = PASSWORD_RESET_OTP_TTL_MS;
  const OTP_MAX_ATTEMPTS = 5;

  app.post(authApi.forgotPassword.path, authRateLimit, async (req, res) => {
    try {
      const { email, recaptchaToken } = authApi.forgotPassword.input.parse(req.body);
      // docs/security/CAPTCHA.md: the one unauthenticated route that sends mail. Same answer for every address.
      if (!syntheticRequestBypassesCaptcha(req)) {
        const captcha = await verifyCaptcha({ action: "forgot_password", v3Token: recaptchaToken });
        if (!captcha.ok) return res.status(400).json({ message: captchaRefusalMessage(captcha.reason) });
      }
      const mailService = getPasswordResetMailServiceStatus();
      const sendLimit = await checkOtpSendRateLimit(email);
      if (!sendLimit.ok) {
        if ("unavailable" in sendLimit && sendLimit.unavailable) {
          return res.status(503).json({
            code: "rate_limit_unavailable",
            message: "Password reset rate limiting is temporarily unavailable. Please try again shortly.",
          });
        }
        const mins = Math.max(1, Math.ceil(("retryAfterSec" in sendLimit ? sendLimit.retryAfterSec : 60) / 60));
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
            logger.warn(
              { event_type: "password_reset_mail_failed", userId: user.id, failureReason: delivery.failureReason },
              "[password reset] email not sent; check SMTP config",
            );
          } else {
            // SEC-07: the user id only; an email address must not reach production logs.
            logger.error(
              { event_type: "password_reset_mail_failed", userId: user.id, failureReason: delivery.failureReason },
              "[password reset] OTP email failed or not configured (check SMTP / Resend / EMAIL_FROM)",
            );
          }
        } else if (process.env.NODE_ENV !== "production") {
          logger.info({
            event_type: "password_reset_mail_accepted",
            userId: user.id,
            provider: delivery.provider,
            providerMessageId: delivery.providerMessageId,
            providerLastEvent: delivery.providerLastEvent,
          }, "[password reset] provider accepted OTP email");
        }
      }
      res.json({
        message:
          "If an account exists for that email, you’ll get a verification code shortly.",
        ...(deliveryDebug ? { deliveryDebug } : {}),
      });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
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
      // F-21: the attempt is taken atomically before the code is compared, so parallel guesses can't all pass
      // the limit. A correct guess also uses an attempt; the code is deleted on success anyway.
      const attemptTaken = await storage.claimPasswordResetOtpAttempt(row.id, OTP_MAX_ATTEMPTS);
      if (!attemptTaken) {
        return res.status(400).json({
          message:
            "Too many incorrect attempts. Go back and request a new code from the forgot password page.",
        });
      }
      const candidateHash = hashToken(otp);
      if (!hashDigestsEqual(row.otpHash, candidateHash)) {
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
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
      res.status(500).json({ message: "Could not verify code" });
    }
  });

  app.post(authApi.resetPassword.path, authRateLimit, async (req, res) => {
    try {
      const { token, newPassword } = authApi.resetPassword.input.parse(req.body);
      // F-22: the token is consumed before the password changes, so two requests with one token can't both win.
      // If the change then fails, the token is already spent and the person asks for a new link (fails closed).
      const consumed = await storage.consumePasswordResetToken(hashToken(token), new Date());
      if (!consumed) {
        return res.status(400).json({
          message: "This reset link is invalid or has expired. Request a new one.",
        });
      }
      await storage.updateUser(consumed.userId, { passwordHash: await hashPassword(newPassword) });
      await sessionStore.deleteSessionsForUser(consumed.userId);
      res.json({ ok: true });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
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
        theme: DEFAULT_CHILD_THEME,
        complexityLevel: 1,
        interfaceType: "hybrid",
        sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
        communicationBoard: { icons: {} },
      });
      res.status(201).json({ id: child.id, name: child.name });
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({ message: err.issues[0].message });
      res.status(500).json({ message: "Create child failed" });
    }
  });

}
