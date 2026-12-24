import type { Express } from "express";
import type { UpdateChildProfileRequest } from "@shared/schema";
import { storage } from "../storage";
import { api } from "@shared/routes";
import { z } from "zod";
import { assertOwnsChild } from "../security/authMiddleware";
import { normalizeCommunicationBoard } from "@shared/communicationBoard";
import { normalizeScreenTimeSettings } from "@shared/parentalControls";
import { reconcileAdaptiveBaseline } from "../adaptiveEngine";
import {
  requireAuth,
  resolveRequestedChildId,
} from "./httpContext";
import { logger } from "../log";

/**
 * AU-PLAY-01: the only self-service profile mutation the child tablet performs today is
 * picking an avatar. The path itself is allowlisted for child-mode sessions (childModeGate),
 * but the fields it may submit are additionally restricted here — same "exclude at the
 * boundary" technique used for playtimeEnabled, applied per-request instead of
 * statically since it only applies while childMode is active.
 */
const childModeChildProfileUpdateSchema = z
  .object({
    childId: z.number().int().positive().optional(),
    avatar: z.string().min(1),
  })
  .strict();

export function registerChildProfileRoutes(app: Express): void {
  // —— Child profile (session-aware) ——
  app.get(api.childProfile.get.path, async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = api.childProfile.get.query?.safeParse(req.query);
    if (parsed && !parsed.success) {
      return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid query" });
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
      if (req.childMode?.active) {
        const narrow = childModeChildProfileUpdateSchema.safeParse(req.body);
        if (!narrow.success) {
          return res.status(400).json({
            message: "Only the avatar can be changed while a child is using this tablet.",
          });
        }
      }
      const input = api.childProfile.update.input.parse(req.body);
      const childId = await resolveRequestedChildId(req, input.childId);
      const existing = await storage.getChildProfile(childId);
      if (!existing) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser.id, existing.userId, res)) return;
      const { childId: _ignoredChildId, acknowledgeSetup, ...restInput } = input;
      const payload: UpdateChildProfileRequest = { ...restInput };
      // D-1: only the server records setup, when the child's owner confirms it.
      if (acknowledgeSetup) payload.setupAcknowledgedAt = new Date();
      if (input.communicationBoard !== undefined) {
        payload.communicationBoard = normalizeCommunicationBoard(input.communicationBoard);
      }
      if (input.screenTimeSettings !== undefined) {
        payload.screenTimeSettings = normalizeScreenTimeSettings(input.screenTimeSettings);
      }
      const profile = await storage.updateChildProfile(childId, payload);
      if (!profile) return res.status(404).json({ message: "Profile not found" });

      try {
        await reconcileAdaptiveBaseline(storage, childId, "caregiver");
      } catch (e) {
        logger.error({ err: e }, "[child-profile] adaptive reconcile failed (non-fatal)");
      }

      res.json(profile);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.issues[0].message, field: err.issues[0].path.join(".") });
      }
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

}
