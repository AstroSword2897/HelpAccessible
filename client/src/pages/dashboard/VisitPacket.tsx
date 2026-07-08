import { useMemo } from "react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useActiveChild } from "@/hooks/use-active-child";
import { useChildProfile } from "@/hooks/use-child-profile";
import { useSessionLogs } from "@/hooks/use-session-logs";
import { useSkillAssessment } from "@/hooks/use-skill-assessment";
import { useBehaviorPatterns } from "@/hooks/use-behavior-patterns";
import { useTabletEventsList } from "@/hooks/use-tablet-events-list";
import { getAacBoard } from "@shared/communicationBoards";
import { useBehaviorEvents } from "@/hooks/use-behavior-events";
import { format } from "date-fns";
import { FileText, Activity, Stethoscope, AlertTriangle, Printer, TrendingUp } from "lucide-react";
import { Link } from "wouter";

const SUPPORT_TIERS: Record<number, { title: string }> = {
  1: { title: "Requiring support — minimal" },
  2: { title: "Requiring substantial support" },
  3: { title: "Requiring very substantial support" },
};

function toMs(value: unknown): number {
  const ms = new Date(String(value ?? "")).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export default function VisitPacket() {
  const { activeChildId, activeChild } = useActiveChild();
  const { data: profile, isLoading: profileLoading } = useChildProfile(activeChildId);
  const { data: assessment, isLoading: assessmentLoading } = useSkillAssessment(activeChildId);
  const { data: logs, isLoading: logsLoading } = useSessionLogs({ childId: activeChildId, limit: 60 });
  const { data: patterns, isLoading: patternsLoading } = useBehaviorPatterns(activeChildId);
  const { data: abcEvents, isLoading: abcLoading } = useBehaviorEvents(activeChildId);
  const { data: tabletTaps } = useTabletEventsList(activeChildId, {
    eventType: "communication_tap",
    limit: 15,
  });

  function formatTabletTap(payload: Record<string, unknown> | null | undefined): string {
    if (!payload) return "Communication";
    const boardId = typeof payload.boardId === "string" ? payload.boardId : undefined;
    const text = typeof payload.text === "string" ? payload.text : undefined;
    const boardTitle = boardId ? getAacBoard(boardId)?.title ?? boardId : undefined;
    if (boardTitle && text) return `${boardTitle}: ${text}`;
    return text ?? "Communication";
  }

  const sortedLogs = useMemo(() => {
    return [...(logs ?? [])].sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
  }, [logs]);

  const communicationLogs = useMemo(() => {
    return sortedLogs.filter((l) => l.eventType === "communication");
  }, [sortedLogs]);

  const promptLogs = useMemo(() => {
    return sortedLogs.filter((l) => l.eventType === "prompt_started" || l.eventType === "prompt_response");
  }, [sortedLogs]);

  if (activeChildId == null) {
    return (
      <DashboardLayout>
        <div className="max-w-3xl mx-auto rounded-2xl border border-border/50 bg-card p-6 text-muted-foreground">
          Select a child profile from the dashboard first.
        </div>
      </DashboardLayout>
    );
  }

  if (profileLoading || assessmentLoading || logsLoading || patternsLoading || abcLoading) {
    return (
      <DashboardLayout>
        <div className="max-w-3xl mx-auto flex items-center justify-center min-h-[40vh]">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
        </div>
      </DashboardLayout>
    );
  }

  const completedAtLabel = assessment?.completedAt ? format(new Date(assessment.completedAt), "MMM d, yyyy") : null;
  const aiSummaryText = assessment?.aiSummary?.trim() || null;
  const domainScoresSorted = assessment
    ? (Object.entries(assessment.domainScores) as Array<[string, number | undefined]>)
        .filter(([, v]) => typeof v === "number")
        .sort((a, b) => (a[1] as number) - (b[1] as number))
    : [];

  return (
    <DashboardLayout>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          body { background: #fff !important; }
        }
      `}</style>

      <div className="max-w-4xl mx-auto space-y-6">
        <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-display font-bold text-foreground flex items-center gap-2">
              <FileText className="w-7 h-7 text-primary" aria-hidden />
              Visit packet for clinician handoff
            </h1>
            <p className="text-muted-foreground mt-1">
              A caregiver-managed, structured summary of activity and assessment insights. AuXel does not replace licensed medical evaluation.
            </p>
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              className="no-print inline-flex items-center gap-2 rounded-2xl bg-primary px-4 py-2 font-semibold text-primary-foreground shadow-sm"
              onClick={() => window.print()}
            >
              <Printer className="w-4 h-4" aria-hidden />
              Print / Save as PDF
            </button>
            <Link
              href="/dashboard"
              className="no-print inline-flex items-center justify-center rounded-2xl border border-border/70 bg-card px-4 py-2 font-semibold text-foreground"
            >
              Back
            </Link>
          </div>
        </div>

        <div className="rounded-2xl border border-border/50 bg-card p-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Child</div>
              <div className="text-lg font-semibold mt-1">{profile?.name || activeChild?.name || "—"}</div>
              <div className="text-sm text-muted-foreground mt-1">
                Complexity: {profile?.complexityLevel ?? "—"} • Interface: {profile?.interfaceType ?? "—"} • Theme:{" "}
                {profile?.theme ?? "—"}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Packet time</div>
              <div className="text-sm font-medium mt-1">{format(new Date(), "MMM d, yyyy • h:mm a")}</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-2xl border border-border/50 bg-card p-6">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <Stethoscope className="w-5 h-5 text-primary" aria-hidden />
              Latest assessment snapshot
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              Not a diagnosis. Use for structured preparation and caregiver-clinician communication.
            </p>

            {assessment ? (
              <>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                    <div className="text-xs text-muted-foreground">Completed</div>
                    <div className="font-semibold">{completedAtLabel ?? "—"}</div>
                  </div>
                  <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                    <div className="text-xs text-muted-foreground">Recommended tablet complexity</div>
                    <div className="font-semibold">{assessment.recommendedComplexity}</div>
                  </div>
                </div>

                {aiSummaryText ? (
                  <div className="mt-4 rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">AI caregiver summary</div>
                    <p className="text-sm text-foreground mt-2 whitespace-pre-wrap">{aiSummaryText}</p>
                  </div>
                ) : (
                  <div className="mt-4 text-sm text-muted-foreground">No AI summary saved yet for this assessment.</div>
                )}

                <div className="mt-4">
                  <div className="text-sm font-semibold">Most support-needed areas (from assessment)</div>
                  {domainScoresSorted.length ? (
                    <ul className="mt-2 text-sm text-muted-foreground list-disc pl-5 space-y-1">
                      {domainScoresSorted.slice(0, 4).map(([k, v]) => (
                        <li key={k}>
                          <span className="text-foreground font-medium">{k}</span> (score {v})
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-sm text-muted-foreground mt-2">Domain scores not available.</div>
                  )}
                </div>

                <div className="mt-4 text-sm text-muted-foreground">
                  Support tier: {SUPPORT_TIERS[assessment.supportLevel]?.title ?? assessment.supportLevel}
                </div>
              </>
            ) : (
              <div className="mt-4 text-sm text-muted-foreground">
                No assessment found for this child yet. You can still export session logs, but assessment-driven prep will be blank.
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border/50 bg-card p-6">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <Activity className="w-5 h-5 text-primary" aria-hidden />
              Recent caregiver activity logs
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              Communication and learning actions captured from the tablet activity stream.
            </p>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">Communication events</div>
                <div className="font-semibold">{communicationLogs.length}</div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">Lesson actions</div>
                <div className="font-semibold">{promptLogs.length}</div>
              </div>
            </div>

            <div className="mt-4">
              <div className="text-sm font-semibold">Latest communication events</div>
              {communicationLogs.length ? (
                <ul className="mt-2 text-sm text-muted-foreground space-y-2">
                  {communicationLogs.slice(0, 10).map((l) => (
                    <li key={l.id} className="border-b border-border/40 last:border-0 pb-2 last:pb-0">
                      <div className="text-muted-foreground text-xs">
                        {l.createdAt ? format(new Date(l.createdAt), "MMM d, h:mm a") : "—"}
                      </div>
                      <div className="text-foreground font-medium">
                        {typeof l.details === "string" ? l.details : "Communication event"}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="text-sm text-muted-foreground mt-2">No communication events recorded yet.</div>
              )}
            </div>

            {tabletTaps && tabletTaps.length > 0 && (
              <div className="mt-6">
                <div className="text-sm font-semibold">Board pack taps (structured)</div>
                <ul className="mt-2 text-sm text-muted-foreground space-y-2">
                  {tabletTaps.slice(0, 8).map((tap) => (
                    <li key={tap.id} className="border-b border-border/40 last:border-0 pb-2 last:pb-0">
                      <div className="text-muted-foreground text-xs">
                        {tap.occurredAt ? format(new Date(tap.occurredAt), "MMM d, h:mm a") : "—"}
                      </div>
                      <div className="text-foreground font-medium">
                        {formatTabletTap(tap.payload as Record<string, unknown>)}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        {(patterns?.abcEventCount ?? 0) > 0 && (
          <section className="rounded-2xl border border-border/50 bg-card p-6">
            <h2 className="text-lg font-semibold flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-primary" aria-hidden />
              ABC pattern summary ({patterns?.windowDays} days)
            </h2>
            <p className="text-sm text-muted-foreground mt-2">
              Caregiver-logged antecedent-behavior-consequence entries and deterministic trend signals.
            </p>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">ABC entries</div>
                <div className="font-semibold">{patterns?.abcEventCount ?? 0}</div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">High severity</div>
                <div className="font-semibold">{patterns?.severityCounts.high ?? 0}</div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">Trigger loops</div>
                <div className="font-semibold">{patterns?.triggerLoops.length ?? 0}</div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="text-xs text-muted-foreground">Tablet comm. taps</div>
                <div className="font-semibold">{patterns?.tabletEngagement.communicationTaps ?? 0}</div>
              </div>
            </div>

            {patterns?.insights.length ? (
              <ul className="mt-4 text-sm space-y-2">
                {patterns.insights.slice(0, 5).map((insight) => (
                  <li key={insight.id} className="border-b border-border/40 last:border-0 pb-2 last:pb-0">
                    <div className="font-medium text-foreground">{insight.title}</div>
                    <div className="text-muted-foreground mt-0.5">{insight.summary}</div>
                  </li>
                ))}
              </ul>
            ) : null}

            {(abcEvents?.length ?? 0) > 0 && (
              <div className="mt-4">
                <div className="text-sm font-semibold">Recent ABC entries</div>
                <ul className="mt-2 text-sm text-muted-foreground space-y-2">
                  {(abcEvents ?? []).slice(0, 8).map((e) => (
                    <li key={e.id} className="border-b border-border/40 last:border-0 pb-2 last:pb-0">
                      <div className="text-xs">
                        {e.occurredAt ? format(new Date(e.occurredAt), "MMM d, h:mm a") : "—"}
                        {" · "}
                        <span className="capitalize">{e.severity}</span>
                      </div>
                      <div className="text-foreground">
                        <span className="font-medium">A:</span> {e.antecedent}
                        {" · "}
                        <span className="font-medium">B:</span> {e.behavior}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}

        <section className="rounded-2xl border border-amber-200/70 bg-amber-50/60 p-6">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-700" aria-hidden />
            Disclaimer & safe use
          </h2>
          <ul className="mt-3 text-sm text-amber-950/90 space-y-2 list-disc pl-5">
            <li>AuXel is a caregiver-organized support tool and does not diagnose autism or medical conditions.</li>
            <li>Use this packet for communication preparation with your clinician. Decisions should be made with licensed professionals.</li>
            <li>Caregiver-managed data may be incomplete; share context with your care team.</li>
          </ul>
        </section>
      </div>
    </DashboardLayout>
  );
}

