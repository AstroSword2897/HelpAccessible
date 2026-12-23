/**
 * Deterministic skill-assessment scoring — behavior-preserving extract from SkillAssessment.tsx.
 * Golden tests pin current outputs; client and server must call these, not local copies.
 */
import type { AssessmentDomainScores } from "../assessmentSchema";
import {
  ASSESSMENT_DOMAIN_KEYS,
  FIXED_FORM_ITEMS,
  type AssessmentFixedDomainKey,
  type FixedFormItem,
} from "./fixedForm";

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
  // Skill check v2: only scored areas (1–3) count; null or 0 means "not scored", never "lowest".
  const values = Object.values(scoredDomainScores(scores));
  if (values.length === 0) return 2;
  const avg = values.reduce((a, v) => a + v, 0) / values.length;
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

// ── Skill check v2 (docs/assessment/SKILL_CHECK_V2.md "Scoring") ────────────────────────────────────────────────

export type ScoredDomainScores = Partial<Record<AssessmentFixedDomainKey, number>>;

/** Only the areas that were scored (1–3). Use before handing scores to anything that reads numbers as levels. */
export function scoredDomainScores(
  scores: Partial<Record<string, number | null | undefined>> | null | undefined,
): ScoredDomainScores {
  const out: ScoredDomainScores = {};
  if (!scores) return out;
  for (const key of ASSESSMENT_DOMAIN_KEYS) {
    const v = scores[key];
    if (typeof v === "number" && v >= 1 && v <= 3) out[key] = v;
  }
  return out;
}

/** A question is asked when the child is at least its anchor age, or when the age is unknown. */
export function isItemAskedAtAge(item: Pick<FixedFormItem, "minAgeMonths">, ageMonths: number | null): boolean {
  return ageMonths == null || ageMonths >= item.minAgeMonths;
}

/** Scored answers an area needs: at least 3, and at least half of the questions asked. */
export function minScoredAnswers(askedCount: number): number {
  return Math.max(3, Math.ceil(askedCount / 2));
}

export type SkillCheckScore = AuthoritativeSubmitScores & { scoredDomains: AssessmentFixedDomainKey[] };

const ITEMS_BY_CODE = new Map(FIXED_FORM_ITEMS.map((item) => [item.itemCode, item]));
const REQUIRED_DOMAINS = ["communication", "social", "adaptive", "play"] as const;

/**
 * Score item answers (1 Not yet, 2 With help, 3 On their own; "Not sure" is never sent). An area with fewer than
 * minScoredAnswers(asked) answers is null for the four required keys and absent for physical/advanced.
 */
export function scoreSkillCheck(
  itemResponses: ReadonlyArray<{ itemCode: string; response: number }>,
  ageMonths: number | null,
): SkillCheckScore {
  const answers = new Map<string, number>();
  for (const ir of itemResponses) {
    const item = ITEMS_BY_CODE.get(ir.itemCode);
    if (!item || answers.has(item.itemCode)) continue;
    if (!Number.isInteger(ir.response) || ir.response < 1 || ir.response > 3) continue;
    answers.set(item.itemCode, ir.response);
  }

  const domainScores: AssessmentDomainScores = { communication: null, social: null, adaptive: null, play: null };
  const scoredDomains: AssessmentFixedDomainKey[] = [];
  for (const domain of ASSESSMENT_DOMAIN_KEYS) {
    const items = FIXED_FORM_ITEMS.filter((item) => item.domain === domain);
    const values = items.flatMap((item) => (answers.has(item.itemCode) ? [answers.get(item.itemCode)!] : []));
    const asked = items.filter((item) => isItemAskedAtAge(item, ageMonths) || answers.has(item.itemCode)).length;
    if (values.length === 0 || values.length < minScoredAnswers(asked)) continue;
    const mean = values.reduce((a, v) => a + v, 0) / values.length;
    domainScores[domain] = Math.max(1, Math.min(3, Math.round(mean)));
    scoredDomains.push(domain);
  }
  for (const key of REQUIRED_DOMAINS) domainScores[key] ??= null;

  const supportLevel = computeSupportLevel(domainScores);
  return {
    domainScores,
    scoredDomains,
    supportLevel,
    recommendedComplexity: computeRecommendedComplexity(supportLevel),
  };
}

/** Item answers that score no area: the server refuses them instead of saving an invented support level. */
export class NotEnoughAnswersError extends Error {
  constructor() {
    super("Not enough answers to score any area. \"Not sure\" answers aren't counted.");
    this.name = "NotEnoughAnswersError";
  }
}

/**
 * Server-authoritative scoring for skill-assessment submit. Client supportLevel / recommendedComplexity are always
 * ignored. With item answers, scores come from them only (client domainScores ignored); without them (manual
 * Configuration form) the given domain scores are kept and support is recomputed.
 */
export function authoritativeScoresFromSubmit(input: {
  domainScores: AssessmentDomainScores;
  itemResponses?: ReadonlyArray<{ itemCode: string; response: number }>;
  ageMonths?: number | null;
}): AuthoritativeSubmitScores {
  if (input.itemResponses && input.itemResponses.length > 0) {
    const scored = scoreSkillCheck(input.itemResponses, input.ageMonths ?? null);
    if (scored.scoredDomains.length === 0) throw new NotEnoughAnswersError();
    const { domainScores, supportLevel, recommendedComplexity } = scored;
    return { domainScores, supportLevel, recommendedComplexity };
  }
  const domainScores: AssessmentDomainScores = { ...input.domainScores };
  const supportLevel = computeSupportLevel(domainScores);
  return { domainScores, supportLevel, recommendedComplexity: computeRecommendedComplexity(supportLevel) };
}
