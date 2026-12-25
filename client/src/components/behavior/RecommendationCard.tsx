/**
 * One recommendation, written for a parent (C-2 §3.1): what to try, the goal, how it is going, and when to
 * look again. When an idea has not been started by its check-in date, it asks gently what is getting in the
 * way instead of repeating itself. Status is always words plus an icon, never colour alone.
 */
import type { ReactNode } from "react";
import { CAREGIVER_CARD_STATE_LABELS, cardStateForStatus } from "@shared/behavior/feedbackContract";
import { format, parseISO } from "date-fns";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Lightbulb,
  PauseCircle,
  Sparkles,
  Target,
  History,
  type LucideIcon,
} from "lucide-react";
import { Link } from "wouter";
import { ConfirmDoneButton } from "@/components/guidance/ConfirmDoneButton";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import { INTERVENTION_CATALOG } from "@shared/behavior/interventionCatalog";
import { currentGoalText } from "@shared/behavior/carePlanPatch";
import { patternPlainName } from "@shared/behavior/patternTaxonomy";
import { EVIDENCE_COPY, type EvidenceAnnotation, type EvidenceClaim } from "@shared/rag/evidence";

type FeedbackStatus = NonNullable<RankedIntervention["feedback"]>["status"];

const STATUS: Record<FeedbackStatus, { label: string; icon: LucideIcon; chip: string; accent: string }> = {
  // ADR-019 approved labels (feedbackContract.CAREGIVER_CARD_STATE_LABELS); "Going well" is retired.
  new: { label: CAREGIVER_CARD_STATE_LABELS[cardStateForStatus("new")], icon: Sparkles, chip: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-100", accent: "border-l-sky-400" },
  in_plan: {
    label: CAREGIVER_CARD_STATE_LABELS[cardStateForStatus("in_plan")],
    icon: ClipboardCheck,
    chip: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-100",
    accent: "border-l-violet-400",
  },
  practising: {
    label: CAREGIVER_CARD_STATE_LABELS[cardStateForStatus("practising")],
    icon: History,
    chip: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100",
    accent: "border-l-emerald-400",
  },
  stalled: {
    label: CAREGIVER_CARD_STATE_LABELS[cardStateForStatus("stalled")],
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
  onDone: () => void;
  doneDisabled: boolean;
  /** RAG-1: what published sources say about this idea; absent while source evidence is off. */
  evidence?: EvidenceAnnotation;
  /** D1: extra context under the card's details, such as a report from a previous plan. */
  note?: ReactNode;
  /** GUIDE-1: the engine's sentences for why (from `whyLines`); without it, the plain pattern names. */
  why?: readonly string[];
};

export function RecommendationCard({ rec, onDone, doneDisabled, evidence, note, why: whyProp }: RecommendationCardProps) {
  const feedback = rec.feedback;
  const status = feedback ? STATUS[feedback.status] : null;
  const onHold = rec.eligible === false;
  // Plan 2.1: outside production an unsigned rule still shows, labelled, so staging is testable.
  const draft = rec.reason === "unsigned_rule" && !onHold;
  // Owner decision 2026-10-27: the reason in a caregiver's words (never the clinical label or the id).
  const why = whyProp ?? [...new Set(rec.triggeredByPatterns.map(patternPlainName))];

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
            <p className="mt-1 type-body max-w-prose">{rec.caregiverAction}</p>
          </div>

          {feedback?.suggestedTarget ? (
            <p className="flex max-w-prose items-start gap-2 type-body">
              <Target className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              <span>
                {/* D-13: only an idea in the plan has "your" goal; a new idea's goal is a suggestion (never imply saved). */}
                <span className="font-medium">{feedback.status === "new" ? "Suggested goal: " : "Your goal: "}</span>
                {currentGoalText(feedback.suggestedTarget)}
              </span>
            </p>
          ) : null}

          <CheckInDates nextCheck={friendlyDate(feedback?.nextReviewAt)} lastDone={friendlyDate(feedback?.lastCompletedAt)} />

          {feedback?.reviewPrompt === "barriers" ? <BarriersPrompt /> : null}

          {why.length > 0 ? <p className="type-body max-w-prose">Why we suggest this: {why.join("; ")}</p> : null}
          {/* 2.4 (v1_intel §15.1): say where the idea comes from; source passages, when RAG is on, sit apart from it. */}
          <p className="type-support">Suggested by AuXel's rules from what you've logged.</p>
          <RecommendationSources evidence={evidence} />
          {note}
        </div>

        {!onHold ? (
          <CardActions
            href={INTERVENTION_CATALOG[rec.interventionId]?.offline ? null : rec.href}
            title={rec.title}
            onDone={onDone}
            doneDisabled={doneDisabled}
          />
        ) : null}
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
          Not yet checked by a behavior specialist
        </span>
      ) : null}
    </div>
  );
}

function CheckInDates({ nextCheck, lastDone }: { nextCheck: string | null; lastDone: string | null }) {
  if (!nextCheck && !lastDone) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 type-detail">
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

export function BarriersPrompt() {
  return (
    <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-50">
      <p className="font-medium">What's getting in the way?</p>
      <p className="mt-1">Try a smaller first step this week, or ask your BCBA to help adjust it.</p>
    </div>
  );
}

/** `href` null: the step is done with the child, away from the app, so there is nowhere to send the parent. */
function CardActions({
  title,
  href,
  onDone,
  doneDisabled,
}: {
  title: string;
  href: string | null;
  onDone: () => void;
  doneDisabled: boolean;
}) {
  return (
    <div className="flex shrink-0 flex-row gap-2 sm:flex-col">
      {href ? (
        <Link
          href={href}
          className="inline-flex items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
        >
          Do this
        </Link>
      ) : (
        <p className="max-w-[10rem] type-support">Do this with your child, away from the app.</p>
      )}
      <ConfirmDoneButton itemName={title} pending={doneDisabled} onConfirm={onDone} />
    </div>
  );
}

/** Longest passage excerpt shown on a card; the full passage is at the source. */
const MAX_EXCERPT_CHARS = 280;

function excerpt(passage: string): string {
  return passage.length <= MAX_EXCERPT_CHARS ? passage : `${passage.slice(0, MAX_EXCERPT_CHARS).trimEnd()}…`;
}

/** Only a web link is shown as a link; anything else (for example `javascript:`) is shown as the title alone. */
function webUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const { protocol } = new URL(url);
    return protocol === "https:" || protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * RAG-1 §2.4: what published sources say about one idea (E1 citations, E2 caution, E3 "nothing yet"), set apart from
 * the idea and its reason. Renders nothing when there is no evidence, so with RAG off the card is unchanged.
 */
export function RecommendationSources({ evidence }: { evidence: EvidenceAnnotation | undefined }) {
  if (!evidence) return null;
  return (
    <section aria-label="Sources" className="rounded-xl border border-border/60 bg-muted/20 p-3 text-sm">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Published evidence and safety information
      </h4>
      {evidence.rule === "E3" ? (
        <p className="mt-1 text-muted-foreground">{EVIDENCE_COPY.noSourceEvidence}</p>
      ) : (
        <>
          {evidence.cautions.length > 0 ? (
            <div role="note" className="mt-2 rounded-lg bg-amber-50 p-2 text-amber-950 dark:bg-amber-950/40 dark:text-amber-50">
              {evidence.cautions.map((caution) => (
                <p key={caution}>{caution}</p>
              ))}
            </div>
          ) : null}
          <ul className="mt-2 space-y-2">
            {evidence.records.map((record) => {
              const href = webUrl(record.sourceUrl);
              return (
                <li key={record.evidenceId}>
                  {(record.claims ?? []).length > 0 ? (
                    <ul className="space-y-2 text-foreground">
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
                    <blockquote className="border-l-2 border-border pl-2 text-foreground">{excerpt(record.passage)}</blockquote>
                  )}
                  <p className="mt-1 type-detail">
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer" className="underline">
                        {record.sourceTitle}
                      </a>
                    ) : (
                      record.sourceTitle
                    )}
                    {record.sourceSection ? `, ${record.sourceSection}` : ""}
                    {record.publicationDate ? ` (${record.publicationDate})` : ""}
                  </p>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
