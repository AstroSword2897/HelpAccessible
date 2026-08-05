import type { Express } from "express";
import { z } from "zod";
import {
  DEFAULT_SCORING_CONFIG,
  DOMAIN_IDS,
  STAR_ECONOMY,
  SUBDOMAIN_IDS,
  computeDCS,
  computeGR,
  computeLPI,
  computeSDI,
  mockSnapshotsForChild,
  projectGameState,
  rollupDomainIndependentLevel,
  rollupDomainSupportedLevel,
  type ComplexityLevel,
  type DomainId,
  type GameStateProjection,
  type HelpLevel,
  type IndexResult,
  type SubdomainId,
  type TrialResult,
} from "@shared/learn-and-play";
import { storage } from "../storage";
import { assertOwnsChild } from "../security/authMiddleware";
import { requireAuth, resolveRequestedChildId } from "./httpContext";
import type { Request, Response } from "express";

/**
 * DEV / pre-migration store only.
 * Resets on process restart and is not shared across replicas.
 * Replace with `server/storage/db/learnAndPlay.ts` + SQL migration before production.
 */
const STORAGE_BACKEND = "memory" as const;

const trialById = new Map<string, TrialResult>();
const trialsByChild = new Map<number, TrialResult[]>();

export interface MismatchOverrideAudit {
  id: string;
  childId: number;
  userId: number;
  planned: ComplexityLevel;
  independent: ComplexityLevel;
  reason: string;
  criterionIds: string[];
  at: string;
}

const mismatchOverrides: MismatchOverrideAudit[] = [];

const domainIdSchema = z.enum(DOMAIN_IDS as unknown as [DomainId, ...DomainId[]]);
const subdomainIdSchema = z.enum(SUBDOMAIN_IDS as unknown as [SubdomainId, ...SubdomainId[]]);
const themeIdSchema = z.enum(["train_station", "dino_dig", "default"]);
const complexitySchema = z.number().int().min(1).max(5);
const childIdQuerySchema = z.object({
  childId: z.coerce.number().int().positive().optional(),
});

const trialSchema = z.object({
  trialId: z.string().uuid().or(z.string().min(8).max(128)),
  childId: z.number().int().positive(),
  domainId: domainIdSchema,
  subdomainId: subdomainIdSchema,
  plannedLevel: complexitySchema,
  selectedOptionId: z.string().min(1).max(128),
  correct: z.boolean(),
  startedAtMs: z.number().int().nonnegative(),
  firstResponseLatencyMs: z.number().int().nonnegative(),
  endedAtMs: z.number().int().nonnegative(),
  finalHelpLevel: z.enum(["INDEPENDENT", "VISUAL", "VERBAL", "MODEL", "PHYSICAL"]),
  promptStepCount: z.number().int().min(0),
  errorCorrectionCount: z.number().int().min(0),
  didFade: z.boolean(),
  context: z.enum(["game", "in_person", "caregiver_report"]),
  themeId: themeIdSchema,
  routineSessionId: z.string().min(8).max(128).optional(),
  generalizationFlag: z.boolean().optional(),
  retentionFlag: z.boolean().optional(),
});

const mismatchOverrideBodySchema = z.object({
  childId: z.number().int().positive(),
  planned: complexitySchema,
  independent: complexitySchema,
  reason: z.string().min(8).max(2000),
  criterionIds: z.array(z.string().min(1).max(32)).max(16).default([]),
});

function latestHelpForDomain(childId: number, domainId: DomainId, fallback: HelpLevel): HelpLevel {
  const trials = trialsByChild.get(childId) ?? [];
  for (let i = trials.length - 1; i >= 0; i -= 1) {
    const trial = trials[i];
    if (trial?.domainId === domainId) return trial.finalHelpLevel;
  }
  return fallback;
}

/**
 * Honest GR needs a persisted independent-level baseline over time.
 * Until that exists, return insufficient_data — never invent a delta.
 */
function growthRateForChild(_childId: number): IndexResult {
  return computeGR(null, null);
}

async function resolveOwnedChildId(
  req: Request,
  res: Response,
  rawQuery: Request["query"],
): Promise<number | null> {
  const parsed = childIdQuerySchema.safeParse(rawQuery);
  if (!parsed.success) {
    res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid childId" });
    return null;
  }
  try {
    const childId = await resolveRequestedChildId(req, parsed.data.childId ?? null);
    const childProfile = await storage.getChildProfile(childId);
    if (!childProfile) {
      res.status(404).json({ message: "Profile not found" });
      return null;
    }
    if (!assertOwnsChild(req.sessionUser!.id, childProfile.userId, res)) return null;
    return childId;
  } catch {
    res.status(500).json({ message: "Internal Server Error" });
    return null;
  }
}

export function registerLearnAndPlayRoutes(app: Express): void {
  app.get("/api/learn-and-play/config", async (req, res) => {
    if (!requireAuth(req, res)) return;
    res.json({
      economy: STAR_ECONOMY,
      scoring: DEFAULT_SCORING_CONFIG,
      storageBackend: STORAGE_BACKEND,
    });
  });

  /**
   * Learner-safe projection only: GameStateProjection fields + high-water ranks.
   * Never includes raw LPI/SDI/DCS/CI/CS/GR.
   */
  app.get("/api/learn-and-play/projection", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = await resolveOwnedChildId(req, res, req.query);
    if (childId == null) return;

    try {
      const snaps = mockSnapshotsForChild(childId);
      const projections: GameStateProjection[] = [];
      const highWaterByDomain: Record<string, ComplexityLevel> = {};

      for (const domainId of DOMAIN_IDS) {
        const levels = snaps.filter((s) => s.domainId === domainId);
        if (levels.length === 0) continue;
        const independent = rollupDomainIndependentLevel(levels.map((s) => s.independentLevel));
        const supported = rollupDomainSupportedLevel(levels.map((s) => s.supportedLevel));
        const snapPrompt = levels[0]?.currentPromptLevel ?? "INDEPENDENT";
        const currentPromptLevel = latestHelpForDomain(childId, domainId, snapPrompt);
        projections.push(
          projectGameState({
            domainId,
            independentLevel: independent,
            supportedLevel: supported,
            currentPromptLevel,
          }),
        );
        highWaterByDomain[domainId] = independent;
      }

      res.json({
        childId,
        projections,
        highWaterByDomain,
        storageBackend: STORAGE_BACKEND,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post("/api/learn-and-play/trials", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = trialSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid trial" });
    }
    const trial = parsed.data as TrialResult;
    try {
      const childProfile = await storage.getChildProfile(trial.childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser!.id, childProfile.userId, res)) return;

      if (trialById.has(trial.trialId)) {
        return res.json({
          accepted: 0,
          deduped: 1,
          trialId: trial.trialId,
          storageBackend: STORAGE_BACKEND,
        });
      }
      trialById.set(trial.trialId, trial);
      const list = trialsByChild.get(trial.childId) ?? [];
      list.push(trial);
      trialsByChild.set(trial.childId, list);
      res.status(201).json({
        accepted: 1,
        deduped: 0,
        trialId: trial.trialId,
        storageBackend: STORAGE_BACKEND,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  /** Caregiver/therapist only — raw IndexResult map. Learners must use /projection. */
  app.get("/api/learn-and-play/telemetry", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const role = req.sessionUser?.role;
    if (role !== "caregiver" && role !== "therapist") {
      return res.status(403).json({
        message: "Raw clinical indices require caregiver or therapist role",
      });
    }
    const childId = await resolveOwnedChildId(req, res, req.query);
    if (childId == null) return;

    try {
      const trials = trialsByChild.get(childId) ?? [];
      res.json({
        childId,
        storageBackend: STORAGE_BACKEND,
        indices: {
          sdi: computeSDI(trials),
          lpi: computeLPI(trials),
          dcs: computeDCS(trials),
          gr: growthRateForChild(childId),
        },
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.post("/api/learn-and-play/mismatch-override", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = mismatchOverrideBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    }
    try {
      const childProfile = await storage.getChildProfile(parsed.data.childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser!.id, childProfile.userId, res)) return;

      const audit: MismatchOverrideAudit = {
        id: crypto.randomUUID(),
        childId: parsed.data.childId,
        userId: req.sessionUser!.id,
        planned: parsed.data.planned as ComplexityLevel,
        independent: parsed.data.independent as ComplexityLevel,
        reason: parsed.data.reason,
        criterionIds: parsed.data.criterionIds,
        at: new Date().toISOString(),
      };
      mismatchOverrides.push(audit);
      res.status(201).json({
        ok: true,
        id: audit.id,
        storageBackend: STORAGE_BACKEND,
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });
}

/** Test/dev inspection only — not a public route. */
export function __learnAndPlayMemoryStatsForTests() {
  return {
    storageBackend: STORAGE_BACKEND,
    trialCount: trialById.size,
    overrideCount: mismatchOverrides.length,
  };
}

/** Clears in-memory trial/override stores between route tests. */
export function __resetLearnAndPlayMemoryForTests() {
  trialById.clear();
  trialsByChild.clear();
  mismatchOverrides.length = 0;
}
