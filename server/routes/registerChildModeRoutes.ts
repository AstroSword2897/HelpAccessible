import type { Express } from "express";
import { z } from "zod";
import { api } from "@shared/routes";
import { PARENTAL_PIN_MAX_FAILED_ATTEMPTS } from "@shared/parentalControls";
import { storage } from "../storage";
import { assertOwnsChild } from "../security/authMiddleware";
import { verifyPassword } from "../security/password";
import { parentalPinVerifyRateLimit } from "../security/rateLimit";
import { hashToken } from "../security/token";
import { requireAuth, resolveRawSessionToken } from "./httpContext";

function serializeStatus(childMode: { active: boolean; childId: number | null } | undefined) {
  return { active: childMode?.active ?? false, childId: childMode?.childId ?? null };
}

/**
 * AU-PLAY-01: enter/exit/status for the session-scoped child-mode lock. childModeGate
 * (server/security/childModeGate.ts) is what actually enforces the boundary on every other
 * route — these three endpoints only manage the lock itself.
 */
export function registerChildModeRoutes(app: Express): void {
  app.post(api.childMode.enter.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (req.sessionUser.role === "therapist") {
      return res.status(403).json({ message: "Therapists cannot enter child mode." });
    }
    const parsed = api.childMode.enter.input.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid childId" });
    }
    // childModeGate already blocks this route entirely once a lock is active (it is
    // deliberately not on the allowlist), so an already-active session never reaches here.
    const childProfile = await storage.getChildProfile(parsed.data.childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!assertOwnsChild(req.sessionUser.id, childProfile.userId, res)) return;

    const token = resolveRawSessionToken(req);
    if (!token) return res.status(401).json({ message: "Not signed in" });
    await storage.setChildModeLock(hashToken(token), {
      userId: req.sessionUser.id,
      childId: parsed.data.childId,
    });
    res.json({ active: true, childId: parsed.data.childId });
  });

  app.post(api.childMode.exit.path, parentalPinVerifyRateLimit, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.childMode.exit.input.parse(req.body ?? {});
      const controls = await storage.getParentalControls(req.sessionUser.id);
      // PIN required only when the caregiver enabled "Require this PIN to leave the child tablet".
      if (controls?.pinHash && controls.pinLockEnabled) {
        if (!input.pin) {
          return res.status(400).json({ message: "A caregiver PIN is required to exit child mode." });
        }
        if (controls.lockedUntil && controls.lockedUntil.getTime() > Date.now()) {
          return res.status(423).json({ ok: false, lockedUntil: controls.lockedUntil.toISOString() });
        }
        if (!(await verifyPassword(input.pin, controls.pinHash))) {
          const updated = await storage.recordParentalPinFailure(req.sessionUser.id);
          if (updated?.lockedUntil && updated.lockedUntil.getTime() > Date.now()) {
            return res.status(423).json({ ok: false, lockedUntil: updated.lockedUntil.toISOString() });
          }
          return res.status(401).json({
            ok: false,
            remainingAttempts: Math.max(
              0,
              PARENTAL_PIN_MAX_FAILED_ATTEMPTS - (updated?.failedAttempts ?? 0),
            ),
          });
        }
        await storage.recordParentalPinSuccess(req.sessionUser.id);
      }

      const token = resolveRawSessionToken(req);
      if (token) await storage.clearChildModeLock(hashToken(token));
      res.json({ active: false, childId: null });
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ message: error.errors[0]?.message ?? "Invalid PIN" });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.childMode.status.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json(serializeStatus(req.childMode));
  });
}
