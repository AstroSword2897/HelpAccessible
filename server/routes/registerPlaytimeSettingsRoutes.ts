import type { Express } from "express";
import { z } from "zod";
import { api } from "@shared/routes";
import {
  normalizePlaytimeSettings,
  requiredOutsideAllowedDomains,
  type PlaytimeSettings,
} from "@shared/learn-and-play/playtimeSettings";
import { storage } from "../storage";
import { loadPlaytimeSettings } from "../playtime/loadPlaytimeSettings";
import { assertChildAccess } from "../security/childAccess";
import { assertNotChildMode } from "../security/childModeGate";
import { requireAuth, resolveRequestedChildId } from "./httpContext";
import { isLearnAndPlayEnabled } from "../learnAndPlayEnabled";

function serialize(childId: number, playtimeEnabled: boolean, settings: PlaytimeSettings) {
  return {
    childId,
    playtimeEnabled,
    allowedWorldIds: settings.allowedWorldIds,
    allowedDomainIds: settings.allowedDomainIds,
    sessionDurationMinutes: settings.sessionDurationMinutes,
    sensoryIntensity: settings.sensoryIntensity,
    reducedMotion: settings.reducedMotion,
    soundEnabled: settings.soundEnabled,
    allowedCommunicationModalities: settings.allowedCommunicationModalities,
    requiredSubdomainIds: settings.requiredSubdomainIds,
    customizationEnabled: settings.customizationEnabled,
    allowedCustomizationIds: settings.allowedCustomizationIds,
  };
}

export function registerPlaytimeSettingsRoutes(app: Express): void {
  // 3.10: Playtime is off in V1; its caregiver settings are gated by the same kill switch as the other
  // Playtime routes (ENABLE_LEARN_AND_PLAY), so nothing under /api/playtime answers when it is off.
  if (!isLearnAndPlayEnabled()) {
    app.use("/api/playtime/settings", (_req, res) => {
      res.status(404).json({
        error: { code: "FEATURE_DISABLED", message: "Playtime is not enabled" },
      });
    });
    return;
  }

  // Tablet-facing projection. In child mode the child is always the one pinned to the session;
  // a client-supplied childId is ignored so the tablet can't read a sibling's settings.
  app.get(api.playtimeSettings.childView.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.playtimeSettings.childView.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid childId" });
    }
    let childId: number;
    if (req.childMode?.active) {
      if (req.childMode.childId == null) return res.status(404).json({ message: "Profile not found" });
      childId = req.childMode.childId;
    } else {
      try {
        childId = await resolveRequestedChildId(req, parsed.data.childId ?? null);
      } catch {
        return res.status(404).json({ message: "Profile not found" });
      }
    }
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, childId, "read"))) return;

    const settings = await loadPlaytimeSettings(childId);
    res.json(
      api.playtimeSettings.childView.responses[200].parse({
        childId,
        allowedDomainIds: settings.allowedDomainIds,
        sensoryIntensity: settings.sensoryIntensity,
        reducedMotion: settings.reducedMotion,
        soundEnabled: settings.soundEnabled,
        // Customization settings are deliberately absent: the tablet gets the resolved
        // allowedCustomizationOptionIds from world-state instead, so it never sees the
        // caregiver's raw allowed-list. The .strict() schema enforces that.
        requiredSubdomainIds: settings.requiredSubdomainIds,
      }),
    );
  });

  app.get(api.playtimeSettings.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.playtimeSettings.get.query.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid childId" });
    }
    let childId: number;
    try {
      childId = await resolveRequestedChildId(req, parsed.data.childId ?? null);
    } catch {
      return res.status(404).json({ message: "Profile not found" });
    }
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, childId, "read"))) return;

    const settings = await loadPlaytimeSettings(childId);
    res.json(serialize(childId, childProfile.playtimeEnabled, settings));
  });

  app.patch(api.playtimeSettings.update.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!assertNotChildMode(req, res)) return;
    let parsed: z.infer<typeof api.playtimeSettings.update.input>;
    try {
      parsed = api.playtimeSettings.update.input.parse(req.body);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0]?.message ?? "Invalid settings" });
      }
      return res.status(500).json({ message: "Internal Server Error" });
    }

    const childProfile = await storage.getChildProfile(parsed.childId);
    if (!childProfile) return res.status(404).json({ message: "Profile not found" });
    if (!(await assertChildAccess(req, res, storage, childProfile.userId, parsed.childId, "write"))) return;

    const existingRow = await storage.getPlaytimeSettings(parsed.childId);
    const current = normalizePlaytimeSettings(existingRow);
    const merged: PlaytimeSettings = {
      // `null` is a real value ("all allowed"), so only an absent field keeps the current list.
      allowedWorldIds: parsed.allowedWorldIds !== undefined ? parsed.allowedWorldIds : current.allowedWorldIds,
      allowedDomainIds: parsed.allowedDomainIds !== undefined ? parsed.allowedDomainIds : current.allowedDomainIds,
      sessionDurationMinutes:
        parsed.sessionDurationMinutes !== undefined
          ? parsed.sessionDurationMinutes
          : current.sessionDurationMinutes,
      sensoryIntensity: parsed.sensoryIntensity ?? current.sensoryIntensity,
      reducedMotion: parsed.reducedMotion ?? current.reducedMotion,
      soundEnabled: parsed.soundEnabled ?? current.soundEnabled,
      allowedCommunicationModalities:
        parsed.allowedCommunicationModalities ?? current.allowedCommunicationModalities,
      requiredSubdomainIds: parsed.requiredSubdomainIds ?? current.requiredSubdomainIds,
      customizationEnabled: parsed.customizationEnabled ?? current.customizationEnabled,
      // An allowed-list is nullable, so `undefined` (absent) and `null` (all allowed) differ.
      allowedCustomizationIds:
        parsed.allowedCustomizationIds !== undefined
          ? parsed.allowedCustomizationIds
          : current.allowedCustomizationIds,
    };

    // Validate the merged result before any write: a required activity outside the allowed
    // activity types could never be completed. Checked on the merge so disallowing a domain later
    // is caught too.
    const unreachable = requiredOutsideAllowedDomains(merged);
    if (unreachable.length > 0) {
      return res.status(400).json({
        error: {
          code: "REQUIRED_NOT_ALLOWED",
          message: "Required activities must belong to an allowed activity type.",
          subdomainIds: unreachable,
        },
      });
    }

    let effectivePlaytimeEnabled = childProfile.playtimeEnabled;
    if (parsed.playtimeEnabled !== undefined) {
      await storage.updateChildProfile(parsed.childId, { playtimeEnabled: parsed.playtimeEnabled });
      effectivePlaytimeEnabled = parsed.playtimeEnabled;
    }
    const row = await storage.upsertPlaytimeSettings(parsed.childId, merged);
    res.json(serialize(parsed.childId, effectivePlaytimeEnabled, normalizePlaytimeSettings(row)));
  });
}
