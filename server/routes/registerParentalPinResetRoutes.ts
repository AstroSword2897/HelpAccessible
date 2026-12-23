/**
 * PIN-1 (docs/backlog/PIN-1-forgot-pin-email-reset.md): "Forgot your PIN?".
 * Intended function: a caregiver who forgot the tablet PIN (often while Child Mode locks every caregiver screen) gets
 * a one-time code at the account's own email address and uses it to choose a new PIN. The PIN is a one-way hash, so
 * it is never sent. Overall: the server, not the button, decides when this is available (three wrong tries or a
 * lockout); sends are limited; a code is hashed, lasts 2 minutes, allows 5 tries and works once.
 */
import type { Express, Response } from "express";
import { z } from "zod";
import { api } from "@shared/routes";
import {
  isForgotPinAvailable,
  PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS,
  PARENTAL_PIN_RESET_CODE_MINUTES,
  PARENTAL_PIN_RESET_CODE_TTL_MS,
} from "@shared/parentalControls";
import { storage } from "../storage";
import { hashPassword } from "../security/password";
import { generatePasswordResetOtp, hashDigestsEqual, hashToken } from "../security/token";
import { checkOtpSendRateLimit } from "../security/otpSendRateLimit";
import { parentalPinResetRateLimit } from "../security/rateLimit";
import { getParentalPinResetMailStatus, sendParentalPinResetEmail } from "../parentalPinResetEmail";
import { requireAuth } from "./httpContext";
import { logger } from "../log";

/** "caregiver@example.com" → "ca…@example.com": enough to recognise the inbox, not enough to learn the address. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "…";
  return `${email.slice(0, Math.min(2, at))}…${email.slice(at)}`;
}

/** Sends get their own key so they never share a budget with password-reset sends for the same address. */
function sendLimitKey(email: string): string {
  return `parental-pin-reset:${email}`;
}

function refuseSendLimit(res: Response, limit: Awaited<ReturnType<typeof checkOtpSendRateLimit>>) {
  if ("unavailable" in limit && limit.unavailable) {
    return res.status(503).json({ message: "PIN reset is temporarily unavailable. Please try again shortly." });
  }
  const retryAfterSec = "retryAfterSec" in limit ? limit.retryAfterSec : 60;
  const mins = Math.max(1, Math.ceil(retryAfterSec / 60));
  return res.status(429).json({ message: `Too many codes requested. Try again in about ${mins} minute(s).` });
}

export function registerParentalPinResetRoutes(app: Express): void {
  app.post(api.parentalControls.forgotPin.path, parentalPinResetRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const userId = req.sessionUser.id;
      const controls = await storage.getParentalControls(userId);
      if (!controls?.pinHash) return res.status(400).json({ message: "No PIN set." });
      if (!isForgotPinAvailable(controls.failedAttempts, controls.lockedUntil)) {
        return res.status(403).json({
          code: "forgot_pin_not_available",
          message: "Forgot PIN is available after three wrong tries.",
        });
      }

      const mail = getParentalPinResetMailStatus();
      if (!mail.configured) {
        return res.status(503).json({ message: "Email isn't set up for this app yet, so a code can't be sent." });
      }

      // The address always comes from the account, never from the request.
      const user = await storage.getUserById(userId);
      if (!user) return res.status(401).json({ message: "Not signed in" });

      const limit = await checkOtpSendRateLimit(sendLimitKey(user.email));
      if (!limit.ok) return refuseSendLimit(res, limit);

      const code = generatePasswordResetOtp();
      await storage.setParentalPinResetCode(userId, hashToken(code), new Date(Date.now() + PARENTAL_PIN_RESET_CODE_TTL_MS));

      const delivery = await storage.createEmailDelivery({
        userId,
        purpose: "parental_pin_reset",
        provider: mail.provider,
        recipient: user.email,
        subject: "Your AuXel caregiver PIN reset code",
        status: "queued",
        accepted: [],
        rejected: [],
      });
      const result = await sendParentalPinResetEmail(user.email, code);
      await storage.updateEmailDelivery(delivery.id, {
        providerMessageId: result.providerMessageId,
        status: result.ok ? result.providerLastEvent ?? "accepted" : "failed",
        failureReason: result.ok ? null : result.failureReason,
        accepted: result.accepted,
        rejected: result.rejected,
        detail: result.detail,
        latestEventAt: new Date(),
      });

      if (!result.ok) {
        // A code nobody received must not stay usable.
        await storage.clearParentalPinResetCode(userId);
        // F-5: structured, and no email address in the log (the caregiver still sees the masked one).
        logger.warn(
          { event_type: "parental_pin_reset_mail_failed", userId, provider: result.provider, failureReason: result.failureReason },
          "parental PIN reset email failed",
        );
        return res.status(502).json({ message: "The code couldn't be emailed. Please try again in a moment." });
      }

      return res.json({ ok: true, sentTo: maskEmail(user.email), expiresInMinutes: PARENTAL_PIN_RESET_CODE_MINUTES });
    } catch (err) {
      logger.error(
        { event_type: "parental_pin_reset_forgot_failed", userId: req.sessionUser?.id, err: err instanceof Error ? err.message : String(err) },
        "parental PIN reset request failed",
      );
      return res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(api.parentalControls.resetPinWithCode.path, parentalPinResetRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.parentalControls.resetPinWithCode.input.parse(req.body);
      const userId = req.sessionUser.id;
      const controls = await storage.getParentalControls(userId);
      const now = new Date();

      if (!controls?.pinResetCodeHash || !controls.pinResetExpiresAt || controls.pinResetExpiresAt <= now) {
        return res.status(400).json({
          code: "reset_code_expired",
          message: "That code has expired or was already used. Ask for a new code.",
        });
      }
      if (controls.pinResetAttempts >= PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS) {
        return res.status(400).json({
          code: "reset_code_attempts_exhausted",
          message: "Too many wrong codes. Ask for a new code.",
        });
      }

      const candidateHash = hashToken(input.code);
      if (!hashDigestsEqual(controls.pinResetCodeHash, candidateHash)) {
        const updated = await storage.incrementParentalPinResetAttempts(userId);
        const used = updated?.pinResetAttempts ?? PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS;
        return res
          .status(401)
          .json({ ok: false, remainingAttempts: Math.max(0, PARENTAL_PIN_RESET_CODE_MAX_ATTEMPTS - used) });
      }

      const row = await storage.resetParentalPinWithCode(userId, candidateHash, await hashPassword(input.pin), now);
      if (!row) {
        // Another request used or replaced the code between the read and the swap.
        return res.status(400).json({
          code: "reset_code_expired",
          message: "That code has expired or was already used. Ask for a new code.",
        });
      }
      return res.json({ pinIsSet: Boolean(row.pinHash), pinLockEnabled: row.pinLockEnabled });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      }
      logger.error(
        { event_type: "parental_pin_reset_failed", userId: req.sessionUser?.id, err: err instanceof Error ? err.message : String(err) },
        "parental PIN reset failed",
      );
      return res.status(500).json({ message: "Internal Server Error" });
    }
  });
}
