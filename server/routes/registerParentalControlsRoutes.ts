import type { Express } from "express";
import { z } from "zod";
import { api } from "@shared/routes";
import { storage } from "../storage";
import { hashPassword, verifyPassword } from "../security/password";
import { parentalPinVerifyRateLimit } from "../security/rateLimit";
import { assertChildAccess } from "../security/childAccess";
import {
  computeScreenTimeStatus,
  currentUsageDate,
  normalizeScreenTimeSettings,
  PARENTAL_PIN_MAX_FAILED_ATTEMPTS,
  SCREEN_TIME_GRANT_MINUTES,
} from "@shared/parentalControls";
import { requireAuth } from "./httpContext";
import { registerParentalPinResetRoutes } from "./registerParentalPinResetRoutes";

function serializeControls(row: { pinHash: string | null; pinLockEnabled: boolean } | null) {
  return {
    pinIsSet: Boolean(row?.pinHash),
    pinLockEnabled: row?.pinLockEnabled ?? false,
  };
}

export function registerParentalControlsRoutes(app: Express): void {
  registerParentalPinResetRoutes(app);

  app.get(api.parentalControls.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const row = await storage.getParentalControls(req.sessionUser.id);
    res.json(serializeControls(row));
  });

  app.put(api.parentalControls.setPin.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.parentalControls.setPin.input.parse(req.body);
      const pinHash = await hashPassword(input.pin);
      const row = await storage.setParentalPin(req.sessionUser.id, pinHash);
      res.json(serializeControls(row));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.patch(api.parentalControls.updateSettings.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.parentalControls.updateSettings.input.parse(req.body);
      const existing = await storage.getParentalControls(req.sessionUser.id);
      if (input.pinLockEnabled && !existing?.pinHash) {
        return res.status(400).json({ message: "Set a PIN before enabling the tablet-exit lock." });
      }
      if (!existing) {
        // Disabling with nothing set yet is a no-op — report the (already-off) default state.
        return res.json(serializeControls(null));
      }
      const row = await storage.setParentalPinLockEnabled(req.sessionUser.id, input.pinLockEnabled);
      res.json(serializeControls(row));
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post(
    api.parentalControls.verifyPin.path,
    parentalPinVerifyRateLimit,
    async (req, res) => {
      if (!requireAuth(req, res)) return;
      try {
        const input = api.parentalControls.verifyPin.input.parse(req.body);
        const row = await storage.getParentalControls(req.sessionUser.id);
        if (!row?.pinHash) {
          return res.status(400).json({ message: "No PIN set." });
        }
        if (row.lockedUntil && row.lockedUntil.getTime() > Date.now()) {
          return res.status(423).json({ ok: false, lockedUntil: row.lockedUntil.toISOString() });
        }
        const matches = await verifyPassword(input.pin, row.pinHash);
        if (matches) {
          await storage.recordParentalPinSuccess(req.sessionUser.id);
          return res.json({ ok: true });
        }
        const updated = await storage.recordParentalPinFailure(req.sessionUser.id);
        if (updated?.lockedUntil && updated.lockedUntil.getTime() > Date.now()) {
          return res.status(423).json({ ok: false, lockedUntil: updated.lockedUntil.toISOString() });
        }
        const remainingAttempts = Math.max(
          0,
          PARENTAL_PIN_MAX_FAILED_ATTEMPTS - (updated?.failedAttempts ?? 0),
        );
        return res.status(401).json({ ok: false, remainingAttempts });
      } catch (err) {
        if (err instanceof z.ZodError) {
          return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
        }
        res.status(500).json({ message: "Internal Server Error" });
      }
    },
  );

  app.post(api.parentalControls.usageTick.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    try {
      const input = api.parentalControls.usageTick.input.parse(req.body);
      const profile = await storage.getChildProfile(input.childId);
      if (!profile) return res.status(404).json({ message: "Profile not found" });
      if (!(await assertChildAccess(req, res, storage, profile.userId, input.childId, "write"))) return;

      const now = new Date();
      const usageDate = currentUsageDate(now);
      const usage =
        input.deltaMinutes > 0
          ? await storage.incrementChildScreenTimeUsage(input.childId, usageDate, input.deltaMinutes)
          : await storage.getChildScreenTimeUsage(input.childId, usageDate);

      const settings = normalizeScreenTimeSettings(profile.screenTimeSettings);
      const status = computeScreenTimeStatus(settings, usage, now);
      res.json(status);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.get(api.parentalControls.usageStatus.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.parentalControls.usageStatus.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid query" });
    }
    const profile = await storage.getChildProfile(parsed.data.childId);
    if (!profile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, profile.userId, parsed.data.childId, "read"))) return;

    const now = new Date();
    const usage = await storage.getChildScreenTimeUsage(parsed.data.childId, currentUsageDate(now));
    const settings = normalizeScreenTimeSettings(profile.screenTimeSettings);
    res.json(computeScreenTimeStatus(settings, usage, now));
  });

  app.post(
    api.parentalControls.grantExtra.path,
    parentalPinVerifyRateLimit,
    async (req, res) => {
      if (!requireAuth(req, res)) return;
      try {
        const input = api.parentalControls.grantExtra.input.parse(req.body);
        const profile = await storage.getChildProfile(input.childId);
        if (!profile) return res.status(404).json({ message: "Profile not found" });
        if (!(await assertChildAccess(req, res, storage, profile.userId, input.childId, "write"))) return;

        const controls = await storage.getParentalControls(req.sessionUser.id);
        if (!controls?.pinHash) {
          return res.status(400).json({ message: "No PIN set." });
        }
        if (controls.lockedUntil && controls.lockedUntil.getTime() > Date.now()) {
          return res.status(423).json({ ok: false, lockedUntil: controls.lockedUntil.toISOString() });
        }
        const matches = await verifyPassword(input.pin, controls.pinHash);
        if (!matches) {
          const updated = await storage.recordParentalPinFailure(req.sessionUser.id);
          if (updated?.lockedUntil && updated.lockedUntil.getTime() > Date.now()) {
            return res.status(423).json({ ok: false, lockedUntil: updated.lockedUntil.toISOString() });
          }
          const remainingAttempts = Math.max(
            0,
            PARENTAL_PIN_MAX_FAILED_ATTEMPTS - (updated?.failedAttempts ?? 0),
          );
          return res.status(401).json({ ok: false, remainingAttempts });
        }
        await storage.recordParentalPinSuccess(req.sessionUser.id);

        const now = new Date();
        const usageDate = currentUsageDate(now);
        const usage = await storage.grantExtraScreenTimeMinutes(
          input.childId,
          usageDate,
          SCREEN_TIME_GRANT_MINUTES,
        );
        const settings = normalizeScreenTimeSettings(profile.screenTimeSettings);
        res.json(computeScreenTimeStatus(settings, usage, now));
      } catch (err) {
        if (err instanceof z.ZodError) {
          return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
        }
        res.status(500).json({ message: "Internal Server Error" });
      }
    },
  );
}
