/**
 * One recommendation, written for a parent (C-2 §3.1): what to try, the goal, how it is going, and when to
 * look again. When an idea has not been started by its check-in date, it asks gently what is getting in the
 * way instead of repeating itself. Status is always words plus an icon, never colour alone.
 */
import { format, parseISO } from "date-fns";
import {
  CalendarClock,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Lightbulb,
  PauseCircle,
  Sparkles,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { Link } from "wouter";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import { EVIDENCE_COPY, type EvidenceAnnotation, type EvidenceClaim } from "@shared/rag/evidence";

type FeedbackStatus = NonNullable<RankedIntervention["feedback"]>["status"];

const STATUS: Record<FeedbackStatus, { label: string; icon: LucideIcon; chip: string; accent: string }> = {
  new: { label: "New idea", icon: Sparkles, chip: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100", accent: "border-l-sky-400" },
  in_plan: {
    label: "In your plan",
    icon: ClipboardCheck,
    chip: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100",
    accent: "border-l-violet-400",
  },
  practising: {
    label: "Going well",
    icon: TrendingUp,
    chip: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
    accent: "border-l-emerald-400",
  },
  stalled: {
    label: "Not started yet",
    icon: Lightbulb,
    chip: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100",
    accent: "border-l-amber-400",
  },
};

function friendlyDate(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = parseISO(iso);
  return Number.isNaN(date.getTime()) ? null : format(date, "EEE, MMM d");
}

export type RecommendationCardProps = {
  rec: RankedIntervention;
  /** Pattern titles by id, so "why" is in words, not codes. */
  patternTitles: Record<string, string>;
  evidence?: EvidenceAnnotation;
  onDone: () => void;
  doneDisabled: boolean;
};

export function RecommendationCard({ rec, patternTitles, evidence, onDone, doneDisabled }: RecommendationCardProps) {
  const feedback = rec.feedback;
  const status = feedback ? STATUS[feedback.status] : null;
  const onHold = rec.eligible === false;
  // Plan 2.1: outside production an unsigned rule still shows, labelled, so staging is testable.
  const draft = rec.reason === "unsigned_rule" && !onHold;
  const why = rec.triggeredByPatterns.map((id) => patternTitles[id]).filter(Boolean);

  return (
    <li
      className={`rounded-2xl border border-border/60 border-l-4 bg-card p-5 shadow-sm ${status?.accent ?? "border-l-border"}`}
      aria-label={rec.title}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-3">
          <StatusChips status={status} onHold={onHold} draft={draft} />

          <div>
            <h3 className="text-base font-semibold leading-snug text-foreground">{rec.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{rec.caregiverAction}</p>
          </div>

          {feedback?.suggestedTarget ? (
            <p className="flex items-start gap-2 text-sm text-foreground">
              <Target className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>
                <span className="font-medium">Your goal: </span>
                {feedback.suggestedTarget}
              </span>
            </p>
          ) : null}

          <CheckInDates nextCheck={friendlyDate(feedback?.nextReviewAt)} lastDone={friendlyDate(feedback?.lastCompletedAt)} />

          {feedback?.reviewPrompt === "barriers" ? <BarriersPrompt /> : null}

          {why.length > 0 ? <p className="text-xs text-muted-foreground">Why this: {why.join(" · ")}</p> : null}
          {/* 2.4 (v1_intel §15.1): say where the idea comes from; source passages, when RAG is on, sit apart from it. */}
          <p className="text-xs text-muted-foreground">Suggested by AuXel's rules from what you've logged.</p>
          {evidence ? <PublishedEvidence evidence={evidence} /> : null}
        </div>

        {!onHold ? <CardActions href={rec.href} onDone={onDone} doneDisabled={doneDisabled} /> : null}
      </div>
    </li>
  );
}

const RELATIONSHIP_COPY: Record<EvidenceClaim["relationship"], string> = {
  supports: "What the source supports",
  limits: "Important limitation",
  contextualizes: "When this may apply",
  contradicts: "Conflicting evidence",
};

function PublishedEvidence({ evidence }: { evidence: EvidenceAnnotation }) {
  if (evidence.rule === "E3") {
    return <p className="text-xs text-muted-foreground">{EVIDENCE_COPY.noSourceEvidence}</p>;
  }
  return (
    <details className="rounded-xl border border-border/60 bg-muted/20 p-3 text-sm">
      <summary className="cursor-pointer font-medium text-foreground">Published evidence and safety information</summary>
      {evidence.cautions.map((caution) => (
        <p key={caution} className="mt-2 font-medium text-amber-800 dark:text-amber-200">
          {caution}
        </p>
      ))}
      <ul className="mt-3 space-y-3">
        {evidence.records.map((record) => (
          <li key={record.evidenceId} className="border-t border-border/50 pt-3 first:border-0 first:pt-0">
            <p className="flex items-center gap-1.5 font-medium text-foreground">
              <BookOpen className="h-4 w-4 shrink-0" aria-hidden />
              {record.sourceUrl ? (
                <a href={record.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                  {record.sourceTitle}
                </a>
              ) : (
                record.sourceTitle
              )}
              {record.sourceSection ? `, ${record.sourceSection}` : ""}
            </p>
            {(record.claims ?? []).length > 0 ? (
              <ul className="mt-2 space-y-2">
                {(record.claims ?? []).map((claim) => (
                  <li key={claim.claimId}>
                    <span className="font-medium">{RELATIONSHIP_COPY[claim.relationship]}: </span>
                    {claim.claimText}
                    {claim.ageGroups.length > 0 ? <span> Age group: {claim.ageGroups.join(", ")}.</span> : null}
                    {claim.communicationMethods.length > 0 ? (
                      <span> Communication methods: {claim.communicationMethods.join(", ")}.</span>
                    ) : null}
                    {claim.limitations ? <span> Limitation: {claim.limitations}</span> : null}
                    {claim.safetyConsiderations.length > 0 ? (
                      <span> Safety: {claim.safetyConsiderations.join(" ")}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-muted-foreground">{record.passage}</p>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}

function StatusChips({
  status,
  onHold,
  draft,
}: {
  status: (typeof STATUS)[FeedbackStatus] | null;
  onHold: boolean;
  draft: boolean;
}) {
  const StatusIcon = status?.icon;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status && StatusIcon ? (
        <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${status.chip}`}>
          <StatusIcon className="h-3.5 w-3.5" aria-hidden />
          {status.label}
        </span>
      ) : null}
      {onHold ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">
          <PauseCircle className="h-3.5 w-3.5" aria-hidden />
          On hold right now
        </span>
      ) : null}
      {draft ? (
        <span className="inline-flex items-center gap-1 rounded-full border border-dashed border-amber-500 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
          Draft rule: not reviewed for families yet
        </span>
      ) : null}
    </div>
  );
}

function CheckInDates({ nextCheck, lastDone }: { nextCheck: string | null; lastDone: string | null }) {
  if (!nextCheck && !lastDone) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {nextCheck ? (
        <span className="inline-flex items-center gap-1">
          <CalendarClock className="h-3.5 w-3.5" aria-hidden />
          Next check-in: {nextCheck}
        </span>
      ) : null}
      {lastDone ? (
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
          Last done: {lastDone}
        </span>
      ) : null}
    </div>
  );
}

function BarriersPrompt() {
  return (
    <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-50">
      <p className="font-medium">What's getting in the way?</p>
      <p className="mt-1">Try a smaller first step this week, or ask your BCBA to help adjust it.</p>
    </div>
  );
}

function CardActions({ href, onDone, doneDisabled }: { href: string; onDone: () => void; doneDisabled: boolean }) {
  return (
    <div className="flex shrink-0 flex-row gap-2 sm:flex-col">
      <Link
        href={href}
        className="inline-flex items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
      >
        Do this
      </Link>
      <button
        type="button"
        disabled={doneDisabled}
        onClick={onDone}
        className="inline-flex items-center justify-center gap-1 rounded-xl border border-border px-3 py-2 text-sm font-medium text-foreground disabled:opacity-50"
      >
        <CheckCircle2 className="h-4 w-4" aria-hidden />
        Done
      </button>
    </div>
  );
}
