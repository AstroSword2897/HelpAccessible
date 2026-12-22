import { useMemo, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Stack } from "@/components/ui/stack";
import { useActiveChild } from "@/hooks/use-active-child";
import { useBehaviorEvents, useCreateBehaviorEvent } from "@/hooks/use-behavior-events";
import { useBehaviorPatterns } from "@/hooks/use-behavior-patterns";
import { useBehaviorRecommendations } from "@/hooks/use-behavior-recommendations";
import { format } from "date-fns";
import { AlertCircle, ClipboardPlus, History, TrendingUp } from "lucide-react";
import { RECOMMENDATION_DISCLOSURE, isAwaitingClinicalReview, visibleRecommendations } from "@/lib/recommendationDisclosure";
import { nextEmptyMessage } from "@/lib/caregiverGuidance";
import { ideasViewState, restingLines } from "@/lib/ideasState";
import { IdeasStateNote } from "@/components/guidance/IdeasStateNote";
import { RecommendationSources } from "@/components/behavior/RecommendationCard";
import { ABC_OCCURRED_AT_MAX_AGE_DAYS, abcOccurredAtProblem } from "@shared/routes";
import { patternPlainName } from "@shared/behavior/patternTaxonomy";

const QUICK_TAGS = ["transition", "noise", "demand", "denied", "fatigue", "hunger", "sensory", "social"] as const;

/** D-14: the value a datetime-local field takes (local time, minutes). */
const toLocalInputValue = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");
const HOUR_MS = 60 * 60 * 1000;
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export default function AbcLog() {
  const { children, activeChildId, setActiveChildId } = useActiveChild();
  const { data: events, isLoading } = useBehaviorEvents(activeChildId);
  const { data: patterns } = useBehaviorPatterns(activeChildId);
  const {
    data: recommendations,
    isError: recommendationsFailed,
    refetch: refetchRecommendations,
  } = useBehaviorRecommendations(activeChildId);
  const allRecommendations = recommendations?.recommendations ?? [];
  const shownRecommendations = visibleRecommendations(allRecommendations);
  // V1-13: with no idea to list, still say why. The ABC Log has no record of what was done, so resting ideas are counted.
  const suggestionsState = ideasViewState({
    query: { hasData: recommendations != null, isError: recommendationsFailed },
    listedCount: shownRecommendations.length,
    emptyMessage: nextEmptyMessage({
      awaitingClinicalReview: isAwaitingClinicalReview(allRecommendations, shownRecommendations),
      hasPatterns: (recommendations?.patterns.length ?? 0) > 0,
      allInPlan: false,
    }),
    resting: restingLines(recommendations?.suppressed ?? [], {}),
  });
  const create = useCreateBehaviorEvent();

  const [antecedent, setAntecedent] = useState("");
  const [behavior, setBehavior] = useState("");
  const [consequence, setConsequence] = useState("");
  const [severity, setSeverity] = useState<"low" | "medium" | "high">("medium");
  const [tags, setTags] = useState<string[]>([]);
  const [notes, setNotes] = useState("");
  // D-14: when it happened; empty means now (the time of saving).
  const [when, setWhen] = useState("");
  const [whenProblem, setWhenProblem] = useState<string | null>(null);
  const saveProblem = whenProblem ?? (create.isError ? `Entry not saved: ${create.error.message}` : null);

  const canSubmit = antecedent.trim() && behavior.trim() && consequence.trim();

  const recent = useMemo(() => (events ?? []).slice(0, 12), [events]);
  return (
    <DashboardLayout>
      <Stack space="section" className="max-w-4xl mx-auto">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-display font-bold text-foreground flex items-center gap-2">
              <ClipboardPlus className="w-7 h-7 text-primary" aria-hidden />
              ABC quick log
            </h1>
            <p className="type-body mt-2 max-w-prose text-muted-foreground">
              Write down a hard moment in about a minute: what happened before, what your child did, and what happened after
              (A, B and C). It helps you and your child&apos;s BCBA see what keeps happening. It is not a diagnosis.
            </p>
          </div>

          <label className="flex flex-col gap-2 type-label text-muted-foreground min-w-56">
            <span>Child context</span>
            <select
              value={activeChildId ?? ""}
              onChange={(e) => setActiveChildId(Number(e.target.value))}
              className="h-11 rounded-xl border bg-card px-3 text-foreground"
              disabled={children.length === 0}
            >
              {children.length === 0 ? (
                <option value="">No child profiles</option>
              ) : (
                children.map((child) => (
                  <option key={child.id} value={child.id}>
                    {child.name}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        <div className="rounded-2xl border border-amber-200/80 bg-amber-50/80 p-4 flex gap-3" role="status">
          <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden />
          <p className="type-support text-amber-900 max-w-prose">
            <strong>Safety note:</strong> Keep entries factual and minimal. Avoid sensitive medical detail. If you’re concerned about
            safety or crisis risk, use your local emergency resources.
          </p>
        </div>

        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="type-section-title mb-4">New ABC entry</h2>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="type-label text-foreground">Before</label>
              <textarea
                value={antecedent}
                onChange={(e) => setAntecedent(e.target.value)}
                className="mt-2 w-full min-h-24 rounded-xl border bg-background px-3 py-2 text-foreground"
                placeholder="What happened right before?"
              />
            </div>
            <div>
              <label className="type-label text-foreground">What your child did</label>
              <textarea
                value={behavior}
                onChange={(e) => setBehavior(e.target.value)}
                className="mt-2 w-full min-h-24 rounded-xl border bg-background px-3 py-2 text-foreground"
                placeholder="What did you observe?"
              />
            </div>
            <div>
              <label className="type-label text-foreground">After</label>
              <textarea
                value={consequence}
                onChange={(e) => setConsequence(e.target.value)}
                className="mt-2 w-full min-h-24 rounded-xl border bg-background px-3 py-2 text-foreground"
                placeholder="What happened after?"
              />
            </div>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <div>
              <label className="type-label text-foreground">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as any)}
                className="mt-2 h-11 w-full rounded-xl border bg-background px-3 text-foreground"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="type-label text-foreground">Context tags (optional)</label>
              <div className="mt-2 flex flex-wrap gap-2">
                {QUICK_TAGS.map((t) => {
                  const on = tags.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setTags((prev) => (prev.includes(t) ? prev.filter((x) => x !== t) : [...prev, t]))}
                      className={`h-9 rounded-full border px-3 text-sm ${
                        on ? "bg-primary/10 text-primary border-primary/30" : "bg-background text-foreground border-border"
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="mt-4">
            <label htmlFor="abc-when" className="type-label text-foreground">When did it happen?</label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                id="abc-when"
                type="datetime-local"
                value={when}
                max={toLocalInputValue(new Date())}
                min={toLocalInputValue(new Date(Date.now() - ABC_OCCURRED_AT_MAX_AGE_DAYS * 24 * HOUR_MS))}
                onChange={(e) => {
                  setWhen(e.target.value);
                  setWhenProblem(null);
                }}
                className="h-11 rounded-xl border bg-background px-3 text-foreground"
              />
              <button
                type="button"
                onClick={() => {
                  setWhen("");
                  setWhenProblem(null);
                }}
                className={`h-9 rounded-full border px-3 text-sm ${
                  when === "" ? "bg-primary/10 text-primary border-primary/30" : "bg-background text-foreground border-border"
                }`}
              >
                Now
              </button>
              <button
                type="button"
                onClick={() => {
                  setWhen(toLocalInputValue(new Date(Date.now() - HOUR_MS)));
                  setWhenProblem(null);
                }}
                className="h-9 rounded-full border border-border bg-background px-3 text-sm text-foreground"
              >
                1 hour ago
              </button>
            </div>
            <p className="mt-2 type-support">Leave empty if it just happened.</p>
          </div>

          <div className="mt-4">
            <label className="type-label text-foreground">Notes (optional)</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-2 w-full min-h-20 rounded-xl border bg-background px-3 py-2 text-foreground"
              placeholder="Short caregiver notes (optional)"
            />
          </div>

          <div className="mt-5 flex gap-3">
            <button
              type="button"
              disabled={!canSubmit || create.isPending || activeChildId == null}
              onClick={() => {
                if (activeChildId == null) return;
                const occurredAt = when ? new Date(when) : new Date();
                const problem = abcOccurredAtProblem(occurredAt);
                if (problem) {
                  create.reset();
                  setWhenProblem(problem);
                  return;
                }
                create.mutate(
                  {
                    childId: activeChildId,
                    antecedent: antecedent.trim(),
                    behavior: behavior.trim(),
                    consequence: consequence.trim(),
                    severity,
                    contextTags: tags,
                    notes: notes.trim() || undefined,
                    occurredAt,
                  },
                  {
                    onSuccess: () => {
                      setAntecedent("");
                      setBehavior("");
                      setConsequence("");
                      setSeverity("medium");
                      setTags([]);
                      setNotes("");
                      setWhen("");
                    },
                  },
                );
              }}
              className="inline-flex items-center justify-center rounded-2xl bg-primary px-6 py-3 font-semibold text-primary-foreground disabled:opacity-50"
            >
              Save entry
            </button>
            <button
              type="button"
              className="rounded-2xl border border-border px-6 py-3 font-medium text-foreground hover:bg-muted"
              onClick={() => {
                setAntecedent("");
                setBehavior("");
                setConsequence("");
                setSeverity("medium");
                setTags([]);
                setNotes("");
                setWhen("");
                setWhenProblem(null);
                create.reset();
              }}
            >
              Clear
            </button>
          </div>
          {saveProblem && (
            <p role="alert" className="mt-3 type-support text-destructive">
              {saveProblem}
            </p>
          )}
        </section>

        {recommendations?.measurementQuality.status === "abstained" && (
          <section
            className="rounded-2xl border border-amber-300/60 bg-amber-50/60 p-6 shadow-sm dark:bg-amber-950/20"
            role="status"
          >
            <h2 className="type-section-title mb-2">
              More observations are needed
            </h2>
            <p className="type-support max-w-prose">
              {/* Only a cut-off ABC history abstains (owner review of #278); no ABC entries is a warning, not this. */}
              Some of the history was incomplete, so AuXel held back a suggestion rather than guess from part of the
              record.
            </p>
          </section>
        )}

        {suggestionsState.kind !== "available" && activeChildId != null && (
          <section className="rounded-2xl border bg-card p-6 shadow-sm" aria-labelledby="abc-suggestions-title">
            <h2 id="abc-suggestions-title" className="type-section-title mb-2">
              Suggestions
            </h2>
            <IdeasStateNote state={suggestionsState} onRetry={() => void refetchRecommendations()} />
          </section>
        )}

        {/* SIGN-2: only suggestions a parent may see (A-12, A-13); the reason in plain words, never pattern ids. */}
        {shownRecommendations.length > 0 && (
          <section className="rounded-2xl border border-primary/30 bg-card p-6 shadow-sm">
            <h2 className="type-section-title mb-2">Recommended next steps</h2>
            <p className="type-support mb-4 max-w-prose">{RECOMMENDATION_DISCLOSURE}</p>
            <ul className="space-y-3">
              {shownRecommendations.slice(0, 3).map((rec) => {
                const why = [...new Set(rec.triggeredByPatterns.map(patternPlainName))];
                return (
                  <li key={rec.interventionId} className="rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="type-body font-semibold">{rec.title}</div>
                    <p className="type-body mt-1 max-w-prose">{rec.caregiverAction}</p>
                    {why.length > 0 && <p className="type-support mt-2 max-w-prose">Why we suggest this: {why.join("; ")}</p>}
                    <div className="mt-2">
                      <RecommendationSources evidence={recommendations?.evidence?.byIntervention[rec.interventionId]} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {patterns && patterns.detectedPatterns.length > 0 && (
          <section className="rounded-2xl border bg-card p-6 shadow-sm">
            <h2 className="type-section-title mb-2 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-primary" aria-hidden />
              Detected patterns
            </h2>
            <p className="type-support mb-4">
              Found in {patterns.abcEventCount} ABC entries from the last {patterns.windowDays} days.
            </p>
            <ul className="space-y-3">
              {patterns.detectedPatterns.map((p) => (
                <li key={`${p.patternId}-${p.evidence.instanceKey ?? ""}`} className="rounded-xl border border-border/60 bg-muted/20 p-4">
                  {/* SIGN-2: plain words only; the pattern id is internal and never shown. */}
                  <div className="type-body font-semibold">{capitalize(patternPlainName(p.patternId))}</div>
                  <p className="type-body mt-1 max-w-prose">{p.summary}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="type-section-title mb-4 flex items-center gap-2">
            <History className="w-5 h-5 text-primary" aria-hidden />
            Recent ABC entries
          </h2>
          {isLoading ? (
            <div className="text-muted-foreground">Loading…</div>
          ) : recent.length ? (
            <div className="space-y-3">
              {recent.map((e) => (
                <div key={e.id} className="rounded-xl border border-border/60 bg-muted/20 p-4">
                  <div className="type-detail">
                    {format(new Date(e.occurredAt ?? e.createdAt ?? Date.now()), "MMM d, h:mm a")} •{" "}
                    <span className="font-semibold text-foreground">{String(e.severity)}</span>
                  </div>
                  <div className="mt-3 grid gap-4 md:grid-cols-3 type-body">
                    <div>
                      <div className="type-detail font-semibold uppercase tracking-wide">Before</div>
                      <div className="text-foreground">{e.antecedent}</div>
                    </div>
                    <div>
                      <div className="type-detail font-semibold uppercase tracking-wide">Your child</div>
                      <div className="text-foreground">{e.behavior}</div>
                    </div>
                    <div>
                      <div className="type-detail font-semibold uppercase tracking-wide">After</div>
                      <div className="text-foreground">{e.consequence}</div>
                    </div>
                  </div>
                  {Array.isArray(e.contextTags) && e.contextTags.length ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {e.contextTags.map((t: any) => (
                        <span key={String(t)} className="rounded-full bg-background border px-2.5 py-1 type-detail">
                          {String(t)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {e.notes ? <div className="mt-3 type-support max-w-prose">{e.notes}</div> : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-muted-foreground">No ABC entries yet.</div>
          )}
        </section>
      </Stack>
    </DashboardLayout>
  );
}

