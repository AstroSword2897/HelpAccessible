import type { Express } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { isSyntheticsEnabled, requireSyntheticsSecret } from "../synthetics/guard";
import type { SyntheticPersona } from "@shared/synthetics/scenario";
import { passwordMeetsPolicy } from "@shared/passwordPolicy";

const provisionBody = z.object({
  password: z.string().min(12).max(128),
});

const leaseBody = z.object({
  persona: z.enum(["new_caregiver", "returning", "power_user"]),
});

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
    const result = await storage.provisionSyntheticPool(parsed.data.password);
    res.json(result);
  });

  app.post("/internal/synthetics/lease", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const parsed = leaseBody.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    const row = await storage.leaseSyntheticAccount(parsed.data.persona as SyntheticPersona);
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

  app.get("/internal/synthetics/leases", async (req, res) => {
    if (!isSyntheticsEnabled()) return res.status(404).json({ message: "Not found" });
    if (!requireSyntheticsSecret(req)) return res.status(401).json({ message: "Unauthorized" });
    const leased = await storage.countLeasedSyntheticAccounts();
    res.json({ leased });
  });
}
