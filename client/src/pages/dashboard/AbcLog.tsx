import { useMemo, useState } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useActiveChild } from "@/hooks/use-active-child";
import { useBehaviorEvents, useCreateBehaviorEvent } from "@/hooks/use-behavior-events";
import { useBehaviorPatterns } from "@/hooks/use-behavior-patterns";
import { useBehaviorRecommendations } from "@/hooks/use-behavior-recommendations";
import { format } from "date-fns";
import { AlertCircle, ClipboardPlus, History, TrendingUp } from "lucide-react";
import { RECOMMENDATION_DISCLOSURE } from "@/lib/recommendationDisclosure";

const QUICK_TAGS = ["transition", "noise", "demand", "denied", "fatigue", "hunger", "sensory", "social"] as const;

export default function AbcLog() {
  const { children, activeChildId, setActiveChildId } = useActiveChild();
  const { data: events, isLoading } = useBehaviorEvents(activeChildId);
  const { data: patterns } = useBehaviorPatterns(activeChildId);
  const { data: recommendations } = useBehaviorRecommendations(activeChildId);
  const create = useCreateBehaviorEvent();

  const [antecedent, setAntecedent] = useState("");
  const [behavior, setBehavior] = useState("");
  const [consequence, setConsequence] = useState("");
  const [severity, setSeverity] = useState<"low" | "medium" | "high">("medium");
  const [tags, setTags] = useState<string[]>([]);
  const [notes, setNotes] = useState("");

  const canSubmit = antecedent.trim() && behavior.trim() && consequence.trim();

  const recent = useMemo(() => (events ?? []).slice(0, 12), [events]);
  const recommendationPatternTitles = useMemo(
    () => new Map<string, string>((recommendations?.patterns ?? []).map((pattern) => [pattern.patternId, pattern.title])),
    [recommendations?.patterns],
  );

  return (
    <DashboardLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-2xl font-display font-bold text-foreground flex items-center gap-2">
              <ClipboardPlus className="w-7 h-7 text-primary" aria-hidden />
              ABC quick log
            </h1>
            <p className="text-muted-foreground mt-1">
              Capture antecedent → behavior → consequence in ~30–60 seconds. This is for caregiver tracking and clinician preparation,
              not diagnosis.
            </p>
          </div>

          <label className="flex flex-col gap-2 text-sm text-muted-foreground min-w-56">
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
          <p className="text-sm text-amber-900">
            <strong>Safety note:</strong> Keep entries factual and minimal. Avoid sensitive medical detail. If you’re concerned about
            safety or crisis risk, use your local emergency resources.
          </p>
        </div>

        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="font-display font-semibold text-lg mb-4">New ABC entry</h2>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="text-sm font-medium text-foreground">Antecedent (trigger)</label>
              <textarea
                value={antecedent}
                onChange={(e) => setAntecedent(e.target.value)}
                className="mt-2 w-full min-h-24 rounded-xl border bg-background px-3 py-2 text-foreground"
                placeholder="What happened right before?"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground">Behavior</label>
              <textarea
                value={behavior}
                onChange={(e) => setBehavior(e.target.value)}
                className="mt-2 w-full min-h-24 rounded-xl border bg-background px-3 py-2 text-foreground"
                placeholder="What did you observe?"
              />
            </div>
            <div>
              <label className="text-sm font-medium text-foreground">Consequence (what followed)</label>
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
              <label className="text-sm font-medium text-foreground">Severity</label>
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
              <label className="text-sm font-medium text-foreground">Context tags (optional)</label>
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
            <label className="text-sm font-medium text-foreground">Notes (optional)</label>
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
                create.mutate(
                  {
                    childId: activeChildId,
                    antecedent: antecedent.trim(),
                    behavior: behavior.trim(),
                    consequence: consequence.trim(),
                    severity,
                    contextTags: tags,
                    notes: notes.trim() || undefined,
                    occurredAt: new Date(),
                  },
                  {
                    onSuccess: () => {
                      setAntecedent("");
                      setBehavior("");
                      setConsequence("");
                      setSeverity("medium");
                      setTags([]);
                      setNotes("");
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
              }}
            >
              Clear
            </button>
          </div>
        </section>

        {recommendations?.measurementQuality.status === "abstained" && (
          <section
            className="rounded-2xl border border-amber-300/60 bg-amber-50/60 p-6 shadow-sm dark:bg-amber-950/20"
            role="status"
          >
            <h2 className="font-display font-semibold text-lg mb-2">
              More observations are needed
            </h2>
            <p className="text-sm text-muted-foreground">
              {recommendations.measurementQuality.abstentionReasons.includes(
                "EVENTS_TRUNCATED",
              )
                ? "The available history was incomplete, so AuXel withheld a recommendation instead of analyzing a partial record."
                : "There are not enough intervention-period observations in this window to support a recommendation yet."}
            </p>
          </section>
        )}

        {(recommendations?.recommendations.length ?? 0) > 0 && (
          <section className="rounded-2xl border border-primary/30 bg-card p-6 shadow-sm">
            <h2 className="font-display font-semibold text-lg mb-2">Recommended next steps</h2>
            <p className="text-sm text-muted-foreground mb-4">{RECOMMENDATION_DISCLOSURE}</p>
            <ul className="space-y-3">
              {recommendations!.recommendations.slice(0, 3).map((rec) => (
                <li key={rec.interventionId} className="rounded-xl border border-border/60 bg-muted/20 p-4">
                  <div className="font-semibold text-sm">{rec.title}</div>
                  <p className="text-sm text-muted-foreground mt-1">{rec.caregiverAction}</p>
                  <p className="text-xs text-muted-foreground mt-2">
                    Why this: {rec.triggeredByPatterns
                      .map((id) => recommendationPatternTitles.get(id))
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {recommendations!.evidence?.byIntervention[rec.interventionId]?.records.map((record) => (
                    <p key={record.evidenceId} className="mt-2 text-xs text-muted-foreground">
                      Source: {record.sourceUrl ? (
                        <a href={record.sourceUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                          {record.sourceTitle}
                        </a>
                      ) : record.sourceTitle}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        )}

        {patterns && patterns.detectedPatterns.length > 0 && (
          <section className="rounded-2xl border bg-card p-6 shadow-sm">
            <h2 className="font-display font-semibold text-lg mb-2 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-primary" aria-hidden />
              Detected patterns
            </h2>
            <p className="text-sm text-muted-foreground mb-4">
              Stable pattern IDs from {patterns.abcEventCount} ABC entries in the last {patterns.windowDays} days.
            </p>
            <ul className="space-y-3">
              {patterns.detectedPatterns.map((p) => (
                <li key={`${p.patternId}-${p.evidence.instanceKey ?? ""}`} className="rounded-xl border border-border/60 bg-muted/20 p-4">
                  <div className="text-xs font-mono text-muted-foreground">{p.patternId}</div>
                  <div className="font-semibold text-sm mt-1">{p.title}</div>
                  <p className="text-sm text-muted-foreground mt-1">{p.summary}</p>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="rounded-2xl border bg-card p-6 shadow-sm">
          <h2 className="font-display font-semibold text-lg mb-4 flex items-center gap-2">
            <History className="w-5 h-5 text-primary" aria-hidden />
            Recent ABC entries
          </h2>
          {isLoading ? (
            <div className="text-muted-foreground">Loading…</div>
          ) : recent.length ? (
            <div className="space-y-3">
              {recent.map((e) => (
                <div key={e.id} className="rounded-xl border border-border/60 bg-muted/20 p-4">
                  <div className="text-xs text-muted-foreground">
                    {format(new Date(e.occurredAt ?? e.createdAt ?? Date.now()), "MMM d, h:mm a")} •{" "}
                    <span className="font-semibold text-foreground">{String(e.severity)}</span>
                  </div>
                  <div className="mt-2 grid gap-2 md:grid-cols-3 text-sm">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">A</div>
                      <div className="text-foreground">{e.antecedent}</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">B</div>
                      <div className="text-foreground">{e.behavior}</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">C</div>
                      <div className="text-foreground">{e.consequence}</div>
                    </div>
                  </div>
                  {Array.isArray(e.contextTags) && e.contextTags.length ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {e.contextTags.map((t: any) => (
                        <span key={String(t)} className="rounded-full bg-background border px-2.5 py-1 text-xs text-muted-foreground">
                          {String(t)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {e.notes ? <div className="mt-3 text-sm text-muted-foreground">{e.notes}</div> : null}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-muted-foreground">No ABC entries yet.</div>
          )}
        </section>
      </div>
    </DashboardLayout>
  );
}

