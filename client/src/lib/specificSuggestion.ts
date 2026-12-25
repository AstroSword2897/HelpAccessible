/**
 * GUIDE-2 (owner, 2026-12-25): each idea's sentence says what the caregiver logged for this child, built from the
 * evidence of the pattern that suggested it. The advice is the catalog's (interventionCatalog.ts); only the logged
 * facts and the child's name are added. Null when no pattern in the idea's trace has a sentence, so the catalog
 * sentence shows. Presentation only: the engine, its order and the gate are untouched.
 */
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import type { DetectedPattern } from "@shared/behavior/patternTaxonomy";

const MAX_QUOTED = 80;

type Child = { name: string; Name: string; possessive: string };
type Line = (pattern: DetectedPattern, child: Child) => string | null;

function childOf(name: string | undefined): Child {
  const trimmed = name?.trim();
  if (!trimmed) return { name: "your child", Name: "Your child", possessive: "your child's" };
  return { name: trimmed, Name: trimmed, possessive: `${trimmed}'s` };
}

function quote(text: string): string {
  const trimmed = text.trim();
  return trimmed.length > MAX_QUOTED ? `${trimmed.slice(0, MAX_QUOTED - 1)}…` : trimmed;
}

function times(count: number): string {
  return count === 1 ? "1 time" : `${count} times`;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

// --- What was logged, one sentence per pattern (only what the measurement shows) ---

type LoopFacts = { trigger: string; behavior: string; count: number; days: number; tag?: string };

function loopFacts(p: DetectedPattern): LoopFacts | null {
  const [trigger, behavior] = p.evidence?.sampleLabels ?? [];
  const count = p.evidence?.count;
  if (!trigger?.trim() || !behavior?.trim() || !isCount(count)) return null;
  const tag = p.evidence.situationTag?.trim();
  return { trigger: quote(trigger), behavior: quote(behavior), count, days: p.evidence.windowDays, ...(tag ? { tag } : {}) };
}

/** TRIG-1: a group by situation tag has different wording per entry, so it names the tag and the newest entry. */
function loopLogged(f: LoopFacts, order: "before" | "after"): string {
  const pair = order === "before" ? `"${f.trigger}" before "${f.behavior}"` : `"${f.behavior}" after "${f.trigger}"`;
  if (f.tag) {
    const moments = f.count === 1 ? "1 hard moment" : `${f.count} hard moments`;
    return `You logged ${moments} tagged "${quote(f.tag)}" in the last ${f.days} days, most recently ${pair}.`;
  }
  return `You logged ${pair} ${times(f.count)} in the last ${f.days} days.`;
}

/** When the advice applies: the logged trigger, or for a tag group the kind of moment the tag names. */
function moment(f: LoopFacts, c: Child): string {
  if (f.tag === "transition") return "the next transition";
  if (f.tag === "demand") return `the next time something is asked of ${c.name}`;
  if (f.tag === "denied") return `the next time ${c.name} is told no`;
  return `"${f.trigger}"`;
}

function tagFacts(p: DetectedPattern): { tag: string; line: string } | null {
  const tag = p.evidence?.sampleLabels?.[0]?.trim();
  const count = p.evidence?.count;
  if (!tag || !isCount(count)) return null;
  const moments = count === 1 ? "1 high-rated moment" : `${count} high-rated moments`;
  return { tag: quote(tag), line: `You tagged ${moments} "${quote(tag)}" in the last ${p.evidence.windowDays} days.` };
}

function severityLogged(p: DetectedPattern, direction: "more" | "fewer"): string | null {
  const high = p.evidence?.rawHighCount;
  const total = p.evidence?.totalCount;
  if (!isCount(high) || !isCount(total) || total === 0) return null;
  const verb = high === 1 ? "was" : "were";
  return `${high} of the ${total} moments you logged in the last ${p.evidence.windowDays} days ${verb} rated high, ${direction} than before.`;
}

function talkAfterHardMoments(p: DetectedPattern): string | null {
  const without = p.evidence?.unrecoveredCount;
  const total = p.evidence?.threshold;
  if (!isCount(without) || !isCount(total) || total === 0) return null;
  // The measurement: no Talk tap recorded within a day of a high-rated entry. Never "didn't recover".
  return `After ${without} of the ${total} hard moments you logged, the tablet shows no Talk use in the next day.`;
}

function calmBreakAsks(p: DetectedPattern, child: Child): string | null {
  const count = p.evidence?.count;
  if (!isCount(count)) return null;
  // The measurement counts openings of the calm break on the child's tablet, not who opened it.
  return `The calm break was opened on ${child.possessive} tablet ${times(count)} in the last ${p.evidence.windowDays} days.`;
}

function steadyTalk(p: DetectedPattern, child: Child): string | null {
  const count = p.evidence?.count;
  if (!isCount(count) || count === 0) return null;
  return `${child.Name} used Talk about ${times(count)} a day recently.`;
}

// --- The advice, with the logged facts in front (same advice as the catalog) ---

const then = (fact: string | null, advice: string): string | null => (fact ? `${fact} ${advice}` : null);

const SCHEDULE = "what comes next: a picture schedule, a first-then card, or a countdown.";
const scheduleFromLoop: Line = (p, c) => {
  const f = loopFacts(p);
  if (!f) return null;
  const before = f.tag ? `Before ${moment(f, c)}` : `Next time, before ${moment(f, c)}`;
  return `${loopLogged(f, "before")} ${before}, show ${c.name} ${SCHEDULE}`;
};
const askForBreakFromLoop: Line = (p, c) => {
  const f = loopFacts(p);
  return f ? `${loopLogged(f, "before")} Just before ${moment(f, c)}, help ${c.name} tap a phrase to ask for a break.` : null;
};
const quietFromLoop: Line = (p, c) => {
  const f = loopFacts(p);
  return f ? `${loopLogged(f, f.tag ? "before" : "after")} Pick a calm, low-noise place ${c.name} can go to after a moment like that.` : null;
};
const quietFromRecovery: Line = (p, c) => then(talkAfterHardMoments(p), `Pick a calm, low-noise place ${c.name} can go to after a hard moment.`);

const CALM_BREAK = "When you see the first signs of a hard moment, open the calm break before it builds.";
const logAdvice = (c: Child) => `After the next one, write what happened before, what ${c.name} did, and what happened after, and add tags.`;
const praiseAdvice = (c: Child) => `When ${c.name} uses Talk, respond right away and praise it.`;

const LINES: Partial<Record<RankedIntervention["interventionId"], Partial<Record<DetectedPattern["patternId"], Line>>>> = {
  PRE_TRANSITION_VISUAL_SCHEDULE: { A_B_HIGH_CORRELATION: scheduleFromLoop, A_B_HIGH_CORRELATION_ESCALATING: scheduleFromLoop },
  PAIR_ESCAPE_LOOP_WITH_REQUESTING: { A_B_HIGH_CORRELATION: askForBreakFromLoop, A_B_HIGH_CORRELATION_ESCALATING: askForBreakFromLoop },
  PREPARE_QUIET_SPACE: { A_B_HIGH_CORRELATION_ESCALATING: quietFromLoop, LOW_RECOVERY_RATE: quietFromRecovery },
  ENABLE_REGULATION_MODE: {
    REGULATION_REQUESTS_FREQUENT: (p, c) => then(calmBreakAsks(p, c), CALM_BREAK),
    SEVERITY_RISING: (p) => then(severityLogged(p, "more"), CALM_BREAK),
    LOW_RECOVERY_RATE: (p) => then(talkAfterHardMoments(p), CALM_BREAK),
  },
  LOG_ABC_WITH_CONTEXT_TAGS: {
    HIGH_CONTEXT_TAG_LOAD: (p, c) => then(tagFacts(p)?.line ?? null, logAdvice(c)),
    SEVERITY_RISING: (p, c) => then(severityLogged(p, "more"), logAdvice(c)),
  },
  REVIEW_SENSORY_ENVIRONMENT: {
    HIGH_CONTEXT_TAG_LOAD: (p, c) => {
      const t = tagFacts(p);
      return t ? `${t.line} Where "${t.tag}" comes up, check the noise, the light, and how much is being asked of ${c.name}.` : null;
    },
    REGULATION_REQUESTS_FREQUENT: (p, c) =>
      then(calmBreakAsks(p, c), `Where those happen, check the noise, the light, and how much is being asked of ${c.name}.`),
  },
  REDUCE_TABLET_COMPLEXITY: {
    SEVERITY_RISING: (p, c) =>
      then(severityLogged(p, "more"), `While things are harder, lower how many buttons ${c.possessive} tablet shows at once, in Configuration.`),
  },
  PRACTICE_COMMUNICATION_PHRASES: {
    LOW_RECOVERY_RATE: (p, c) => then(talkAfterHardMoments(p), `At a calm moment, open the tablet and use 2 or 3 Talk buttons together with ${c.name}.`),
  },
  CELEBRATE_STEADY_COMMUNICATION: {
    ENGAGEMENT_STEADY: (p, c) => then(steadyTalk(p, c), praiseAdvice(c)),
    SEVERITY_EASING: (p, c) => then(severityLogged(p, "fewer"), praiseAdvice(c)),
  },
};

/** The sentence for this idea from the first pattern in its trace that has one, or null (show the catalog's). */
export function specificAction(
  rec: Pick<RankedIntervention, "interventionId" | "trace">,
  patterns: readonly DetectedPattern[],
  childName: string | undefined,
): string | null {
  const lines = LINES[rec.interventionId];
  if (!lines) return null;
  const child = childOf(childName);
  for (const step of rec.trace ?? []) {
    const line = lines[step.patternId as DetectedPattern["patternId"]];
    const pattern = patterns.find((p) => p?.patternId === step.patternId && p.evidence);
    const text = line && pattern ? line(pattern, child) : null;
    if (text) return text;
  }
  return null;
}
