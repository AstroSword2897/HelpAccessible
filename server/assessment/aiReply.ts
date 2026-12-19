/**
 * V1-REQ-1 (A-17): the external model's reply is checked before anyone sees it. Pure: raw text in, the checked
 * analysis or null out. Unknown fields are dropped; anything out of range refuses the whole reply.
 */

export const ASSESSMENT_DOMAINS = ["communication", "social", "adaptive", "play", "physical", "advanced"] as const;
export type AssessmentDomain = (typeof ASSESSMENT_DOMAINS)[number];

export interface AiAnalysis {
  summary: string;
  suggestedDomainScores?: Partial<Record<AssessmentDomain, number>>;
  suggestedSupportLevel?: number;
}

const MAX_SUMMARY_LENGTH = 1200;
const MIN_LEVEL = 1;
const MAX_LEVEL = 3;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLevel(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= MIN_LEVEL && value <= MAX_LEVEL;
}

function parseJson(raw: string): unknown {
  const unfenced = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(unfenced);
  } catch {
    return undefined;
  }
}

function checkDomainScores(value: unknown): Partial<Record<AssessmentDomain, number>> | null {
  if (!isPlainObject(value)) return null;
  const entries = Object.entries(value);
  const allValid = entries.every(([k, v]) => (ASSESSMENT_DOMAINS as readonly string[]).includes(k) && isLevel(v));
  return allValid ? (Object.fromEntries(entries) as Partial<Record<AssessmentDomain, number>>) : null;
}

export function parseAiReply(raw: string): AiAnalysis | null {
  const parsed = parseJson(raw);
  if (!isPlainObject(parsed)) return null;

  const summary = typeof parsed.summary === "string" ? parsed.summary.trim() : "";
  if (summary.length === 0 || summary.length > MAX_SUMMARY_LENGTH) return null;

  const scores = parsed.suggestedDomainScores === undefined ? undefined : checkDomainScores(parsed.suggestedDomainScores);
  if (scores === null) return null;

  const level = parsed.suggestedSupportLevel;
  if (level !== undefined && !isLevel(level)) return null;

  return {
    summary,
    ...(scores !== undefined ? { suggestedDomainScores: scores } : {}),
    ...(level !== undefined ? { suggestedSupportLevel: level } : {}),
  };
}
