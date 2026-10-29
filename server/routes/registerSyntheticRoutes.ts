import type { Express } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { isSyntheticsEnabled, requireSyntheticsSecret } from "../synthetics/guard";
import { SYNTHETIC_POOL_PERSONAS } from "@shared/synthetics/scenario";
import { passwordMeetsPolicy } from "@shared/passwordPolicy";
import { ensureSyntheticTherapistLink } from "../synthetics/therapistLink";
import { deleteAccount } from "../accountDeletion/deleteAccount";
import { logger } from "../log";

const provisionBody = z
  .object({
    password: z.string().min(12).max(128),
    /** 1.3d: one throwaway caregiver for a journey that deletes it, instead of the pool. */
    disposable: z.boolean().optional(),
  })
  .strict();

const leaseBody = z.object({
  persona: z.enum(SYNTHETIC_POOL_PERSONAS),
});

/** 1.3d: a per-run signup account is only swept once it is this old, so a running journey keeps its account. */
const SIGNUP_SWEEP_AGE_MS = 60 * 60 * 1000;

const releaseBody = z.object({
  publicId: z.string().regex(/^SU-\d{3}$/),
});

export function registerSyntheticRoutes(app: Express): void {
  app.post("/internal/synthetics/provision", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const parsed = provisionBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    if (!passwordMeetsPolicy(parsed.data.password)) {
      return res.status(400).json({ message: "Password does not meet policy" });
    }
    if (parsed.data.disposable) {
      const account = await storage.provisionDisposableSyntheticAccount(parsed.data.password);
      return res.status(201).json({ publicId: account.publicId, email: account.email, persona: "disposable" });
    }
    const result = await storage.provisionSyntheticPool(parsed.data.password);
    const therapistLink = await ensureSyntheticTherapistLink(storage);
    res.json({ ...result, therapistLinkCreated: therapistLink.created });
  });

  app.post("/internal/synthetics/lease", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const parsed = leaseBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    const row = await storage.leaseSyntheticAccount(parsed.data.persona);
    if (!row) return res.status(409).json({ message: "No idle synthetic account for persona" });
    const user = await storage.getUserById(row.userId);
    if (!user) return res.status(500).json({ message: "Synthetic user missing" });
    res.json({ publicId: row.publicId, email: user.email, persona: row.persona });
  });

  app.post("/internal/synthetics/release", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const parsed = releaseBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    await storage.releaseSyntheticAccount(parsed.data.publicId);
    res.json({ ok: true });
  });

  app.post("/internal/synthetics/reset-new-caregivers", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const result = await storage.resetSyntheticNewCaregiverAccounts();
    res.json(result);
  });

  /**
   * 1.3d: deletes, through the real account deletion, the disposable accounts no journey holds and the per-run
   * signup accounts older than an hour (storage.listSyntheticSweepCandidates). Never a pool account.
   */
  app.post("/internal/synthetics/sweep", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const userIds = await storage.listSyntheticSweepCandidates(SIGNUP_SWEEP_AGE_MS);
    let deleted = 0;
    let failed = 0;
    for (const userId of userIds) {
      try {
        await deleteAccount(storage, userId);
        deleted += 1;
      } catch (err) {
        failed += 1;
        logger.warn(
          { event_type: "synthetics_sweep_failed", err_name: err instanceof Error ? err.name : "unknown" },
          "synthetic account sweep could not delete an account",
        );
      }
    }
    res.json({ candidates: userIds.length, deleted, failed });
  });

  app.get("/internal/synthetics/leases", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const leased = await storage.countLeasedSyntheticAccounts();
    res.json({ leased });
  });
}
