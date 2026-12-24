/**
 * Assessment psychometrics feature flags — all default OFF in production.
 * Adaptive scoring additionally requires GATE_VERDICT.json = VERIFIED.
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { isFeatureEnabled } from "@shared/featureRegistry";
import { logger } from "../log";

function envOn(env: NodeJS.ProcessEnv, name: string): boolean {
  const raw = env[name]?.trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function isAssessmentItemCaptureEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return envOn(env, "ASSESSMENT_ITEM_CAPTURE");
}

export function isAssessmentRaschShadowEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return envOn(env, "ASSESSMENT_RASCH_SHADOW");
}

export function isAssessmentCatShadowEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return envOn(env, "ASSESSMENT_CAT_SHADOW");
}

/**
 * External AI analysis of a caregiver's assessment answers (free text included). Off unless
 * explicitly enabled: an API key on its own is not authorization to send child data to an
 * external model (VERIFY-4; docs/v1_intel §7.6, amendment A-8).
 */
export function isAssessmentAiAnalysisEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  // Read through the registry, so the release manifest reports exactly what this gate does (S3-1 §8).
  return isFeatureEnabled("assessmentAiAnalysis", env, "server");
}

export function readAssessmentGateVerdict(
  root = process.cwd(),
): { status: "VERIFIED" | "NOT_VERIFIED" | "MISSING" } {
  const path = resolve(root, "docs/assessment/GATE_VERDICT.json");
  if (!existsSync(path)) return { status: "MISSING" };
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as { status?: string };
    if (raw.status === "VERIFIED") return { status: "VERIFIED" };
    return { status: "NOT_VERIFIED" };
  } catch {
    return { status: "NOT_VERIFIED" };
  }
}

/**
 * Phase 5: production requires explicit on AND GATE_VERDICT = VERIFIED; else force OFF.
 */
export function isAssessmentAdaptiveScoringEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!envOn(env, "ASSESSMENT_ADAPTIVE_SCORING")) return false;
  const gate = readAssessmentGateVerdict();
  if (gate.status !== "VERIFIED") {
    logger.warn(
      { gateStatus: gate.status },
      "[assessment] ASSESSMENT_ADAPTIVE_SCORING ignored: GATE_VERDICT is not VERIFIED",
    );
    return false;
  }
  return true;
}

export function assessmentAdaptiveCohortUserIds(env: NodeJS.ProcessEnv = process.env): number[] {
  const raw = env.ASSESSMENT_ADAPTIVE_COHORT_USER_IDS?.trim();
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
}
