/**
 * "What we've seen" (package 4): descriptive only. The journey's progress (its caregiver view carries no next steps,
 * #283) and the latest assessment. No advice and no usage targets: asking for more activity would steer the data the
 * dashboard and the BLM read.
 */
import { format } from "date-fns";
import { Link } from "wouter";
import type { LearnerJourneyResult } from "@shared/behavior/journey/types";

type JourneyView = { feedback: Pick<LearnerJourneyResult["feedback"], "windowSummary" | "journeyStats" | "skillFeedback"> };
type AssessmentView = {
  completedAt?: string | Date | null;
  supportLevel: number;
  domainScores?: Record<string, number | null | undefined> | null;
  aiSummary?: string | null;
};

const SUPPORT_LEVEL_TITLE: Record<number, string> = {
  1: "Level 1 — Low amount of help",
  2: "Level 2 — Moderate amount of help",
  3: "Level 3 — High amount of help",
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
    ["Independent correct", percent(stats.independentCorrectRate)],
    ["Prompt rate", percent(stats.promptRate)],
    ["Sessions", stats.sessionCount],
    ["Novel settings", stats.novelSettingCount],
    ["Novel people", stats.novelPersonCount],
    ["Incorrect trials", stats.incorrectTrialCount],
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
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
      <p className="text-sm text-muted-foreground">
        No skill assessment yet.{" "}
        <Link href="/assessment" className="font-medium text-primary underline-offset-2 hover:underline">
          Run the skill assessment
        </Link>
      </p>
    );
  }
  const level = SUPPORT_LEVEL_TITLE[assessment.supportLevel] ?? SUPPORT_LEVEL_TITLE[2];
  const domain = lowestDomain(assessment.domainScores);
  const date = assessment.completedAt ? format(new Date(assessment.completedAt), "MMM d, yyyy") : null;
  const summary = assessment.aiSummary;
  return (
    <div className="space-y-2 text-sm">
      <p className="text-foreground">
        {date ? `Latest assessment (${date}): ` : "Latest assessment: "}
        {level}.{domain ? ` Most support is needed in ${DOMAIN_LABEL[domain] ?? domain}.` : ""}
      </p>
      {summary ? (
        <p className="whitespace-pre-wrap rounded-xl border border-border/60 bg-muted/30 p-3 text-foreground">
          {summary.length > SUMMARY_PREVIEW_CHARS ? `${summary.slice(0, SUMMARY_PREVIEW_CHARS)}…` : summary}
        </p>
      ) : null}
    </div>
  );
}

export function ObservedPart({ journey, assessment }: { journey: JourneyView | undefined; assessment: AssessmentView | null | undefined }) {
  const feedback = journey?.feedback;
  const skills = feedback?.skillFeedback ?? [];
  return (
    <div className="space-y-4">
      {feedback?.windowSummary ? <p className="text-sm text-muted-foreground">{feedback.windowSummary}</p> : null}
      {feedback?.windowSummary?.includes("Complete the learner profile") ? (
        <p className="text-sm">
          <Link href="/dashboard/config" className="font-medium text-primary underline-offset-2 hover:underline">
            Open Configuration → Learner profile
          </Link>
        </p>
      ) : null}
      {feedback?.journeyStats ? <JourneyStats stats={feedback.journeyStats} /> : null}
      {skills.length > 0 ? (
        <ul className="space-y-2">
          {skills.slice(0, 6).map((skill) => (
            <li key={skill.targetId} className="rounded-xl border border-border/60 bg-card/80 px-4 py-3">
              <div className="font-medium text-foreground">{skill.label}</div>
              <p className="text-sm text-muted-foreground">
                {(skill.displayStatus ?? skill.phase).replaceAll("_", " ")}
                {skill.phaseIsProposal ? " (proposal)" : ""}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
      <AssessmentSummary assessment={assessment} />
      <p className="text-xs text-muted-foreground">This counts what was logged, not everything that happened.</p>
    </div>
  );
}
