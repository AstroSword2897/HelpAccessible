/**
 * Deterministic skill-assessment scoring — behavior-preserving extract from SkillAssessment.tsx.
 * Golden tests pin current outputs; client and server must call these, not local copies.
 */
import type { AssessmentDomainScores } from "../assessmentSchema";
import { ASSESSMENT_DOMAIN_KEYS, type AssessmentFixedDomainKey } from "./fixedForm";

export type DomainAnswerMap = Record<string, number>; // keys like "communication-0"

/** Average each domain's answered items (1–3 Likert) to a rounded domain score. */
export function domainScoresFromAnswers(answers: DomainAnswerMap): AssessmentDomainScores {
  const scores: AssessmentDomainScores = {
    communication: 0,
    social: 0,
    adaptive: 0,
    play: 0,
  };
  for (const domain of ASSESSMENT_DOMAIN_KEYS) {
    const vals: number[] = [];
    for (let i = 0; i < 12; i++) {
      const v = answers[`${domain}-${i}`];
      if (typeof v === "number" && v >= 1 && v <= 3) vals.push(v);
    }
    if (vals.length === 0) continue;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const rounded = Math.max(1, Math.min(3, Math.round(avg)));
    if (domain === "physical" || domain === "advanced") {
      scores[domain] = rounded;
    } else {
      scores[domain] = rounded;
    }
  }
  return scores;
}

/**
 * Domain-average → support tier (1 = minimal, 3 = very substantial).
 * Verbatim thresholds from SkillAssessment.tsx.
 */
export function computeSupportLevel(scores: AssessmentDomainScores): number {
  const keys = (ASSESSMENT_DOMAIN_KEYS as readonly AssessmentFixedDomainKey[]).filter(
    (k) => scores[k] != null,
  );
  if (keys.length === 0) return 2;
  const sum = keys.reduce((a, k) => a + (scores[k] ?? 0), 0);
  const avg = sum / keys.length;
  if (avg <= 1.5) return 3;
  if (avg <= 2.5) return 2;
  return 1;
}

/** support 3 → complexity 1; support 1 → complexity 3. */
export function computeRecommendedComplexity(supportLevel: number): number {
  return Math.max(1, Math.min(3, 4 - supportLevel));
}

/** Mean of numeric scale answers (analyze fallback path). Same cutpoints. */
export function computeSupportLevelFromScaleAnswers(scaleAnswers: Record<string, number>): number {
  const vals = Object.values(scaleAnswers).filter((v) => typeof v === "number");
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 2;
  if (avg <= 1.5) return 3;
  if (avg <= 2.5) return 2;
  return 1;
}

const ITEM_CODE_RE = /^([a-z]+)\.(\d{2})$/;

/** Map `communication.01` → answer key `communication-0`. */
export function answersFromItemResponses(
  itemResponses: ReadonlyArray<{ itemCode: string; response: number }>,
): DomainAnswerMap {
  const answers: DomainAnswerMap = {};
  const domainSet = new Set<string>(ASSESSMENT_DOMAIN_KEYS);
  for (const ir of itemResponses) {
    const m = ITEM_CODE_RE.exec(ir.itemCode);
    if (!m) continue;
    const domain = m[1]!;
    if (!domainSet.has(domain)) continue;
    const idx = Number(m[2]) - 1;
    if (idx < 0 || idx > 11) continue;
    if (typeof ir.response !== "number" || ir.response < 1 || ir.response > 3) continue;
    answers[`${domain}-${idx}`] = ir.response;
  }
  return answers;
}

export type AuthoritativeSubmitScores = {
  domainScores: AssessmentDomainScores;
  supportLevel: number;
  recommendedComplexity: number;
};

/**
 * Server-authoritative scoring for skill-assessment submit.
 * Ignores client supportLevel / recommendedComplexity. Prefer itemResponses when present;
 * otherwise trust domainScores values but recompute support/complexity from them.
 */
export function authoritativeScoresFromSubmit(input: {
  domainScores: AssessmentDomainScores;
  itemResponses?: ReadonlyArray<{ itemCode: string; response: number }>;
}): AuthoritativeSubmitScores {
  let domainScores: AssessmentDomainScores = { ...input.domainScores };

  if (input.itemResponses && input.itemResponses.length > 0) {
    const answers = answersFromItemResponses(input.itemResponses);
    const answeredDomains = ASSESSMENT_DOMAIN_KEYS.filter((d) =>
      Array.from({ length: 12 }, (_, i) => answers[`${d}-${i}`]).some((v) => typeof v === "number"),
    );
    if (answeredDomains.length > 0) {
      const fromItems = domainScoresFromAnswers(answers);
      domainScores = { ...input.domainScores };
      for (const d of answeredDomains) {
        const v = fromItems[d];
        if (typeof v === "number" && v >= 1) {
          domainScores[d] = v;
        }
      }
    }
  }

  const supportLevel = computeSupportLevel(domainScores);
  const recommendedComplexity = computeRecommendedComplexity(supportLevel);
  return { domainScores, supportLevel, recommendedComplexity };
}
