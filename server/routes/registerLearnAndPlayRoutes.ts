import type { Express } from "express";
import { z } from "zod";
import {
  DEFAULT_SCORING_CONFIG,
  DOMAIN_IDS,
  STAR_ECONOMY,
  SUBDOMAIN_IDS,
  asComplexityLevel,
  collectIaIndependentLevels,
  computeDCS,
  computeGR,
  computeLPI,
  computeSDI,
  projectGameState,
  resolveLapTheme,
  themeLabel,
  type ComplexityLevel,
  type DomainId,
  type GameStateProjection,
  type HelpLevel,
  type IndexResult,
  type SubdomainId,
  type TrialResult,
} from "@shared/learn-and-play";
import { storage } from "../storage";
import { loadPlaytimeSettings } from "../playtime/loadPlaytimeSettings";
import { classifyLapStarQueryError } from "../storage/db/lapStarErrors";
import { assertOwnsChild } from "../security/authMiddleware";
import { assertChildAccess, assertPlaytimeEnabled } from "../security/childAccess";
import { assertNotChildMode } from "../security/childModeGate";
import {
  isDomainAllowed,
  isWorldAllowed,
  restrictThemeToAllowedWorlds,
} from "@shared/learn-and-play/playtimeSettings";
import { coerceLapThemeId } from "@shared/learn-and-play/themeRegistry";
import { domainForSubdomain } from "@shared/learn-and-play/taxonomy";
import { recordWorldActivityCompletion } from "../playtime/worldActivityLedger";
import { requireAuth, resolveRequestedChildId } from "./httpContext";
import { isLearnAndPlayEnabled } from "../learnAndPlayEnabled";
import {
  isIllustratedWorldForChild,
  isLapCaregiverOverrideEnabled,
  isLapThemeResolverEnabled,
} from "../lapThemeFlags";
import {
  recordLapActivityInteractiveMs,
  recordLapActivityTransitionMs,
  recordLapFpsSample,
  recordLapThemeResolution,
  recordLapThemeResolutionFallback,
} from "../observability/metrics";
import type { Request, Response } from "express";
import { recordProhibitedUse } from "../observability/quarantineMetrics";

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
const themeIdSchema = z.enum(["train_station", "dino_dig"]);
/** Legacy inbound trials may send "default"; coerce to train_station. */
const inboundThemeIdSchema = z
  .string()
  .transform((v) => (v === "default" ? "train_station" : v))
  .pipe(themeIdSchema);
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
  themeId: inboundThemeIdSchema,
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
    if (!assertPlaytimeEnabled(childProfile, res)) return null;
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
      storageBackend: process.env.DATABASE_URL ? "postgres" : STORAGE_BACKEND,
    });
  });

  app.get("/api/learn-and-play/stars", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = await resolveOwnedChildId(req, res, req.query);
    if (childId == null) {
      return;
    }
    try {
      const balance = await storage.getLapStarBalance(childId);
      res.json({
        childId,
        balance,
        storageBackend: process.env.DATABASE_URL ? "postgres" : STORAGE_BACKEND,
      });
    } catch (err) {
      const classified = classifyLapStarQueryError(err);
      const httpStatus =
        classified.kind === "ledger_missing" || classified.kind === "db_not_configured" ? 503 : 500;
      const errorCode =
        classified.kind === "query_failed" ? "STAR_LEDGER_QUERY_FAILED" : "STAR_LEDGER_UNAVAILABLE";
      res.status(httpStatus).json({
        error: {
          code: errorCode,
          message:
            classified.kind === "ledger_missing"
              ? "Star ledger is unavailable; apply migrations/062_lap_star_ledger.sql"
              : classified.kind === "db_not_configured"
                ? "Database is not configured"
                : "Failed to load star balance",
        },
      });
    }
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
      const settings = await loadPlaytimeSettings(childId);
      // Activity types the caregiver disallowed are left out of the child's projection entirely.
      const snaps = snapshotsFromTrials(childId).filter((snap) => isDomainAllowed(settings, snap.domainId));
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

  app.post("/api/learn-and-play/functional-support-events", (req, res) => {
    if (!requireAuth(req, res)) return;
    res.status(410).json({
      code: "GONE",
      message: "Use POST /api/play-comm/events/functional-support",
    });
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
      if (!assertPlaytimeEnabled(childProfile, res)) return;
      // OBS-1 §2.3: a routine never creates trials. Refused before anything below records it; 422 tells the
      // tablet's queue never to resend it.
      if (trial.routineSessionId) {
        recordProhibitedUse("trials");
        return res.status(422).json({
          code: "ROUTINE_TRIAL_REFUSED",
          message: "Trials from a routine are not recorded: a routine is not a skill trial.",
        });
      }

      const settings = await loadPlaytimeSettings(trial.childId);
      if (!isWorldAllowed(settings, trial.themeId)) {
        return res.status(403).json({
          error: { code: "WORLD_DISABLED", message: "This world is disabled for this child." },
        });
      }
      if (!isDomainAllowed(settings, trial.domainId)) {
        return res.status(403).json({
          error: { code: "ACTIVITY_DISABLED", message: "This activity category is disabled for this child." },
        });
      }

      // Non-clinical Playtime "world state" (AU-PLAY-03) — recorded unconditionally, regardless
      // of the trialById dedup below. The ledger's own DB-level uniqueness on (childId, trialId)
      // is what actually guarantees idempotency, since trialById is in-memory/not durable and
      // an offline-queue replay after a restart must not double-count.
      await recordWorldActivityCompletion(trial.childId, trial.trialId, coerceLapThemeId(trial.themeId));
      // Required activities (AU-PLAY-02): an accepted Playtime game trial completes its subdomain
      // for the live session, right or wrong. In-person and caregiver-reported trials don't count,
      // and neither does a trial whose subdomain isn't in its domain: the activity-type check above
      // is on domainId, so a mismatched subdomain must not be credited. (Mismatched trials are still
      // accepted: routine pages send subdomainId "dl_chores" for every routine, and the offline
      // queue would retry a rejected trial forever.) Atomic and idempotent.
      if (trial.context === "game" && domainForSubdomain(trial.subdomainId) === trial.domainId) {
        await storage.markPlaytimeRequiredActivityComplete(trial.childId, trial.subdomainId);
      }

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

  /**
   * Caregiver/therapist only — raw IndexResult map. Learners must use /projection.
   * Uses assertChildAccess (role-branching: caregiver-owner OR linked therapist) rather than
   * resolveOwnedChildId's caregiver-only assertOwnsChild — the previous version admitted the
   * "therapist" role in its own check above, then always 403'd anyway once it hit
   * assertOwnsChild, so a therapist with a valid link could never actually reach this route.
   */
  app.get("/api/learn-and-play/telemetry", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const role = req.sessionUser?.role;
    if (role !== "caregiver" && role !== "therapist") {
      return res.status(403).json({
        message: "Raw clinical indices require caregiver or therapist role",
      });
    }
    const parsed = childIdQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid childId" });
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
    if (!assertPlaytimeEnabled(childProfile, res)) return;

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
      if (!assertPlaytimeEnabled(childProfile, res)) return;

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

  app.get("/api/learn-and-play/theme-resolution", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!isLapThemeResolverEnabled()) {
      return res.status(404).json({
        error: { code: "FEATURE_DISABLED", message: "Theme resolver is not enabled" },
      });
    }
    const childId = await resolveOwnedChildId(req, res, req.query);
    if (childId == null) return;
    try {
      const pref = await storage.getLapThemePreference(childId);
      const override = pref?.override ?? "auto";
      const version = pref?.version ?? 0;
      const iaIndependentLevels = collectIaIndependentLevels(trialsByChild.get(childId) ?? []);
      const settings = await loadPlaytimeSettings(childId);
      const resolved = restrictThemeToAllowedWorlds(
        resolveLapTheme({ override, kidPreference: null, iaIndependentLevels }),
        settings,
      );
      recordLapThemeResolution(resolved.source);
      res.json({
        themeId: resolved.themeId,
        source: resolved.source,
        themeLabel: themeLabel(resolved.themeId),
        override,
        kidPreference: null,
        version,
        illustratedWorld: isIllustratedWorldForChild(childId),
        worldsAvailable: resolved.worldsAvailable,
      });
    } catch {
      recordLapThemeResolutionFallback("error");
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  app.put("/api/learn-and-play/theme-preference", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!assertNotChildMode(req, res)) return;
    if (!isLapCaregiverOverrideEnabled()) {
      return res.status(404).json({
        error: { code: "FEATURE_DISABLED", message: "Caregiver theme override is not enabled" },
      });
    }
    const bodySchema = z.object({
      childId: z.number().int().positive(),
      override: z.enum(["auto", "train_station", "dino_dig"]),
      version: z.number().int().nonnegative(),
    });
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: parsed.error.errors[0]?.message ?? "Invalid body" });
    }
    try {
      const childProfile = await storage.getChildProfile(parsed.data.childId);
      if (!childProfile) return res.status(404).json({ message: "Profile not found" });
      if (
        !(await assertChildAccess(req, res, storage, childProfile.userId, parsed.data.childId, "write"))
      ) {
        return;
      }

      const result = await storage.putLapThemePreference({
        childId: parsed.data.childId,
        override: parsed.data.override,
        expectedVersion: parsed.data.version,
        actorUserId: req.sessionUser!.id,
        actorRole: "caregiver",
      });
      if (!result.ok) {
        return res.status(409).json({ error: "version_conflict", version: result.version });
      }

      const iaIndependentLevels = collectIaIndependentLevels(
        trialsByChild.get(parsed.data.childId) ?? [],
      );
      const resolved = resolveLapTheme({
        override: parsed.data.override,
        kidPreference: null,
        iaIndependentLevels,
      });
      res.json({
        override: parsed.data.override,
        kidPreference: null,
        version: result.version,
        changed: result.changed,
        resolved: {
          themeId: resolved.themeId,
          source: resolved.source,
          themeLabel: themeLabel(resolved.themeId),
        },
      });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });

  /**
   * Observational RUM. childId is forbidden here — use childId % 100 only in
   * lapThemeFlags.isIllustratedWorldForChild for rollout assignment, never telemetry.
   */
  app.post("/api/learn-and-play/rum", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (req.body && typeof req.body === "object" && "childId" in req.body) {
      return res.status(400).json({ message: "childId is not allowed in RUM payloads" });
    }
    const rumCommon = {
      rumSessionId: z.string().min(8).max(128),
      themeId: z.enum(["train_station", "dino_dig"]),
      visualVariant: z.enum(["illustrated", "css_fallback"]),
      uaClass: z.enum(["ios_tablet", "android_tablet", "desktop", "other"]),
      trafficType: z.enum(["household", "synthetic"]),
    };
    // One per sampled mount. Payloads without `kind` (all clients before AUX-146) are mount payloads.
    const mountSchema = z.object({
      kind: z.literal("mount").optional(),
      ...rumCommon,
      viewport: z.string().min(3).max(32),
      dpr: z.number().positive().max(8),
      interactiveStatus: z.enum(["ok", "timeout"]),
      fpsStatus: z.enum(["ok", "abandoned", "unavailable"]),
      interactiveMs: z.number().nonnegative().optional(),
      fps: z.number().nonnegative().optional(),
      loadCache: z.enum(["cached", "cold", "none", "unavailable"]).optional(),
    });
    // Trial finished → result on screen, from the same sampled mount (AUX-146).
    const transitionSchema = z.object({
      kind: z.literal("transition"),
      ...rumCommon,
      transition: z.literal("trial_result"),
      status: z.enum(["ok", "error"]),
      transitionMs: z.number().nonnegative().max(120_000),
    });
    const parsed = z.union([transitionSchema, mountSchema]).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid rum payload" });
    }
    try {
      if (parsed.data.kind === "transition") {
        recordLapActivityTransitionMs(parsed.data.transitionMs, {
          transition: parsed.data.transition,
          status: parsed.data.status,
          trafficType: parsed.data.trafficType,
        });
        return res.json({ ok: true });
      }
      const trafficType = parsed.data.trafficType;
      if (parsed.data.interactiveStatus === "ok" && parsed.data.interactiveMs != null) {
        recordLapActivityInteractiveMs(parsed.data.interactiveMs, trafficType, parsed.data.loadCache);
      }
      if (parsed.data.fpsStatus === "ok" && parsed.data.fps != null) {
        recordLapFpsSample(parsed.data.fps < 30, trafficType);
      }
      res.json({ ok: true });
    } catch {
      res.status(500).json({ message: "Internal Server Error" });
    }
  });
}

/**
 * AU-PLAY-03: lets registerPlaytimeWorldStateRoutes.ts reconcile its "unlocked locations" view
 * against the same IA-affinity signal /theme-resolution already uses, without duplicating
 * access to this module's private in-memory trial store. IA (interests/affinities) independent
 * levels are the existing, already-sanctioned non-clinical signal used for theme resolution —
 * not behavioral/clinical data.
 */
export function getIaIndependentLevelsForChild(childId: number): number[] {
  return collectIaIndependentLevels(trialsByChild.get(childId) ?? []);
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
