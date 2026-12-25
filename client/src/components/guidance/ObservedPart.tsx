/**
 * "What we've seen" (package 4): descriptive only. The journey's progress (its caregiver view carries no next steps,
 * #283) and the latest assessment. No advice and no usage targets: asking for more activity would steer the data the
 * dashboard and the BLM read.
 */
import { format } from "date-fns";
import { Link } from "wouter";
import type { LearnerJourneyResult } from "@shared/behavior/journey/types";
import type { DetectedPattern } from "@shared/behavior/patternTaxonomy";
import { supportLevelLabel } from "@/lib/supportLevelCopy";

type JourneyView = { feedback: Pick<LearnerJourneyResult["feedback"], "windowSummary" | "journeyStats" | "skillFeedback"> };
type AssessmentView = {
  completedAt?: string | Date | null;
  supportLevel: number;
  domainScores?: Record<string, number | null | undefined> | null;
  aiSummary?: string | null;
};

const DOMAIN_LABEL: Record<string, string> = {
  communication: "communication and requesting",
  social: "social interaction",
  adaptive: "daily routine flexibility",
  play: "engagement and motivation",
  physical: "movement and sensory-motor access",
  advanced: "executive function and readiness",
};

const SUMMARY_PREVIEW_CHARS = 280;

function lowestDomain(scores: AssessmentView["domainScores"]): string | null {
  if (!scores) return null;
  const sorted = Object.entries(scores)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number")
    .sort((a, b) => a[1] - b[1]);
  return sorted[0]?.[0] ?? null;
}

function percent(rate: number | null | undefined): string {
  return rate == null ? "—" : `${Math.round(rate * 100)}%`;
}

function JourneyStats({ stats }: { stats: NonNullable<JourneyView["feedback"]["journeyStats"]> }) {
  const rows: Array<[string, string | number]> = [
    ["Right on their own", percent(stats.independentCorrectRate)],
    ["Needed a hint", percent(stats.promptRate)],
    ["Sessions", stats.sessionCount],
    ["New places", stats.novelSettingCount],
    ["New people", stats.novelPersonCount],
    ["Missed tries", stats.incorrectTrialCount],
  ];
  return (
    <dl className="grid grid-cols-2 gap-4 type-body md:grid-cols-3">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AssessmentSummary({ assessment }: { assessment: AssessmentView | null | undefined }) {
  if (!assessment) {
    return (
      <p className="type-support">
        No skill assessment yet.{" "}
        <Link href="/assessment" className="font-medium text-primary underline-offset-2 hover:underline">
          Run the skill assessment
        </Link>
      </p>
    );
  }
  const level = supportLevelLabel(assessment.supportLevel) ?? supportLevelLabel(2);
  const domain = lowestDomain(assessment.domainScores);
  const date = assessment.completedAt ? format(new Date(assessment.completedAt), "MMM d, yyyy") : null;
  const summary = assessment.aiSummary;
  return (
    <div className="space-y-2">
      <p className="type-body max-w-prose">
        {date ? `Latest skill check (${date}): ` : "Latest skill check: "}
        {level}.{domain ? ` Most support is needed in ${DOMAIN_LABEL[domain] ?? domain}.` : ""}
      </p>
      {summary ? (
        <p className="whitespace-pre-wrap rounded-xl border border-border/60 bg-muted/30 p-3 type-body max-w-prose">
          {summary.length > SUMMARY_PREVIEW_CHARS ? `${summary.slice(0, SUMMARY_PREVIEW_CHARS)}…` : summary}
        </p>
      ) : null}
    </div>
  );
}

/** GUIDE-1: what the logs show, in the engine's own words (counts of what was logged, never why it happened). */
function DetectedPatterns({ patterns }: { patterns: readonly Pick<DetectedPattern, "patternId" | "title" | "summary">[] }) {
  if (patterns.length === 0) return null;
  return (
    <ul className="space-y-2" aria-label="What the logs show">
      {patterns.map((p, i) => (
        <li key={`${p.patternId}-${i}`} className="rounded-xl border border-border/60 bg-card/80 px-4 py-3">
          <div className="font-medium text-foreground">{p.title}</div>
          <p className="type-support">{p.summary}</p>
        </li>
      ))}
    </ul>
  );
}

export function ObservedPart({
  journey,
  assessment,
  patterns,
}: {
  journey: JourneyView | undefined;
  assessment: AssessmentView | null | undefined;
  patterns?: readonly Pick<DetectedPattern, "patternId" | "title" | "summary">[];
}) {
  const feedback = journey?.feedback;
  const skills = feedback?.skillFeedback ?? [];
  return (
    <div className="space-y-6">
      {feedback?.windowSummary ? <p className="type-support max-w-prose">{feedback.windowSummary}</p> : null}
      {feedback?.windowSummary?.includes("Complete the learner profile") ? (
        <p className="type-support">
          <Link href="/dashboard/config" className="font-medium text-primary underline-offset-2 hover:underline">
            Fill in the learner profile in Configuration
          </Link>
        </p>
      ) : null}
      <DetectedPatterns patterns={patterns ?? []} />
      {feedback?.journeyStats ? <JourneyStats stats={feedback.journeyStats} /> : null}
      {skills.length > 0 ? (
        <ul className="space-y-2">
          {skills.slice(0, 6).map((skill) => (
            <li key={skill.targetId} className="rounded-xl border border-border/60 bg-card/80 px-4 py-3">
              <div className="font-medium text-foreground">{skill.label}</div>
              <p className="type-support">
                {(skill.displayStatus ?? skill.phase).replaceAll("_", " ")}
                {skill.phaseIsProposal ? " (suggested)" : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      <AssessmentSummary assessment={assessment} />
      <p className="type-support">This only counts what was logged, not everything that happened.</p>
    </div>
  );
}
