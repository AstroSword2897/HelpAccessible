import type { Express } from "express";
import { z } from "zod";
import {
  DEFAULT_SCORING_CONFIG,
  DOMAIN_IDS,
  STAR_ECONOMY,
  SUBDOMAIN_IDS,
  asComplexityLevel,
  computeDCS,
  computeGR,
  computeLPI,
  computeSDI,
  projectGameState,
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
import { isLearnAndPlayEnabled } from "../learnAndPlayEnabled";
import { functionalSupportEventSchema } from "@shared/learn-and-play/play-comm";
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

/** In-memory functional_support_events only — never written to behavior_events. */
const functionalSupportEvents: unknown[] = [];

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

/** Honest ranks from persisted (in-memory) trials only — never fixture snapshots. */
function snapshotsFromTrials(childId: number): Array<{
  domainId: DomainId;
  independentLevel: ComplexityLevel;
  supportedLevel: ComplexityLevel;
  currentPromptLevel: HelpLevel;
}> {
  const trials = trialsByChild.get(childId) ?? [];
  const acc = new Map<DomainId, { independent: number; supported: number; prompt: HelpLevel }>();
  for (const trial of trials) {
    const cur = acc.get(trial.domainId) ?? {
      independent: 0,
      supported: 0,
      prompt: "INDEPENDENT" as HelpLevel,
    };
    if (trial.correct) {
      cur.supported = Math.max(cur.supported, trial.plannedLevel);
      if (trial.finalHelpLevel === "INDEPENDENT") {
        cur.independent = Math.max(cur.independent, trial.plannedLevel);
      }
    }
    cur.prompt = trial.finalHelpLevel;
    acc.set(trial.domainId, cur);
  }
  const out: Array<{
    domainId: DomainId;
    independentLevel: ComplexityLevel;
    supportedLevel: ComplexityLevel;
    currentPromptLevel: HelpLevel;
  }> = [];
  for (const [domainId, v] of acc) {
    if (v.independent < 1 && v.supported < 1) continue;
    const independent = asComplexityLevel(Math.max(1, v.independent));
    const supported = asComplexityLevel(Math.max(independent, v.supported));
    out.push({
      domainId,
      independentLevel: independent,
      supportedLevel: supported,
      currentPromptLevel: latestHelpForDomain(childId, domainId, v.prompt),
    });
  }
  return out;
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
  if (!isLearnAndPlayEnabled()) {
    app.use("/api/learn-and-play", (_req, res) => {
      res.status(404).json({
        error: { code: "FEATURE_DISABLED", message: "Learn & Play is not enabled" },
      });
    });
    return;
  }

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
      const snaps = snapshotsFromTrials(childId);
      const projections: GameStateProjection[] = [];
      const highWaterByDomain: Record<string, ComplexityLevel> = {};

      for (const snap of snaps) {
        projections.push(
          projectGameState({
            domainId: snap.domainId,
            independentLevel: snap.independentLevel,
            supportedLevel: snap.supportedLevel,
            currentPromptLevel: snap.currentPromptLevel,
          }),
        );
        highWaterByDomain[snap.domainId] = snap.independentLevel;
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

  app.post("/api/learn-and-play/functional-support-events", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const parsed = functionalSupportEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid event" });
    }
    const childId = Number(parsed.data.childId);
    if (!Number.isInteger(childId) || childId <= 0) {
      return res.status(400).json({ message: "Invalid childId" });
    }
    try {
      const childProfile = await storage.getChildProfile(childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (!assertOwnsChild(req.sessionUser!.id, childProfile.userId, res)) return;
      functionalSupportEvents.push(parsed.data);
      res.status(201).json({ accepted: 1, eventType: parsed.data.eventType });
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
  functionalSupportEvents.length = 0;
}
