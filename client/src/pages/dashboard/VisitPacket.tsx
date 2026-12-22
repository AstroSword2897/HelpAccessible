import { useMemo } from "react";
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useActiveChild } from "@/hooks/use-active-child";
import { useChildProfile } from "@/hooks/use-child-profile";
import { useSessionLogDailyCounts, useSessionLogs } from "@/hooks/use-session-logs";
import { MetricSource } from "@/components/metrics/MetricSource";
import { AppliedSetting } from "@/components/assessment/AppliedSetting";
import { sumDailyCountsInWindow } from "@shared/metrics/metricDefinitions";
import { useSkillAssessment } from "@/hooks/use-skill-assessment";
import { useBehaviorPatterns } from "@/hooks/use-behavior-patterns";
import { useTabletEventsList } from "@/hooks/use-tablet-events-list";
import { getAacBoard } from "@shared/communicationBoards";
import { useBehaviorEvents } from "@/hooks/use-behavior-events";
import { format } from "date-fns";
import { FileText, Activity, Stethoscope, AlertTriangle, Printer, TrendingUp } from "lucide-react";
import { Link } from "wouter";
import { Stack } from "@/components/ui/stack";
import { supportLevelLabel } from "@/lib/supportLevelCopy";

/** Package 5: the window the packet's Talk number covers, the same daily counts Progress uses. */
const TALK_WINDOW_DAYS = 28;
/** The log page the packet lists (its lesson count covers only these entries, and says so). */
const LOG_PAGE = 60;

function toMs(value: unknown): number {
  const ms = new Date(String(value ?? "")).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

export default function VisitPacket() {
  const { activeChildId, activeChild } = useActiveChild();
  const { data: profile, isLoading: profileLoading } = useChildProfile(activeChildId);
  const { data: assessment, isLoading: assessmentLoading } = useSkillAssessment(activeChildId);
  const { data: logs, isLoading: logsLoading } = useSessionLogs({ childId: activeChildId, limit: LOG_PAGE });
  const { data: talkDays } = useSessionLogDailyCounts({ childId: activeChildId, days: TALK_WINDOW_DAYS, eventType: "communication" });
  const talkUses = sumDailyCountsInWindow(talkDays ?? [], TALK_WINDOW_DAYS);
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

      <Stack space="section" className="max-w-4xl mx-auto">
        <div className="no-print flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-display font-bold text-foreground flex items-center gap-2">
              <FileText className="w-7 h-7 text-primary" aria-hidden />
              Visit packet for clinician handoff
            </h1>
            <p className="type-body mt-2 max-w-prose text-muted-foreground">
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
              <div className="type-detail font-semibold uppercase tracking-wide">Child</div>
              <div className="text-lg font-semibold mt-1">{profile?.name || activeChild?.name || "—"}</div>
              <div className="type-support mt-1">
                Complexity: {profile?.complexityLevel ?? "—"} • Interface: {profile?.interfaceType ?? "—"} • Theme:{" "}
                {profile?.theme ?? "—"}
              </div>
            </div>
            <div>
              <div className="type-detail font-semibold uppercase tracking-wide">Packet time</div>
              <div className="type-support mt-1 font-medium text-foreground">{format(new Date(), "MMM d, yyyy • h:mm a")}</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="rounded-2xl border border-border/50 bg-card p-6">
            <h2 className="type-section-title flex items-center gap-2">
              <Stethoscope className="w-5 h-5 text-primary" aria-hidden />
              Latest assessment snapshot
            </h2>
            <p className="type-support mt-2 max-w-prose">
              Not a diagnosis. Use for structured preparation and caregiver-clinician communication.
            </p>
            <div className="mt-2">
              <MedicalNotice variant="component" component="visitPacket" />
            </div>

            {assessment ? (
              <>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                    <div className="type-detail">Completed</div>
                    <div className="font-semibold">{completedAtLabel ?? "—"}</div>
                  </div>
                </div>
                <div className="mt-3">
                  <AppliedSetting recommended={assessment.recommendedComplexity} applied={profile?.complexityLevel} />
                </div>

                {aiSummaryText ? (
                  <div className="mt-4 rounded-xl border border-border/60 bg-muted/20 p-4">
                    <div className="type-detail font-semibold uppercase tracking-wide">AI caregiver summary</div>
                    <p className="type-body mt-2 max-w-prose whitespace-pre-wrap">{aiSummaryText}</p>
                  </div>
                ) : (
                  <div className="mt-4 type-support">No AI summary saved yet for this assessment.</div>
                )}

                <div className="mt-4">
                  <div className="type-label">Areas needing the most support (from the skill check)</div>
                  {domainScoresSorted.length ? (
                    <ul className="mt-2 type-support list-disc pl-5 space-y-2">
                      {domainScoresSorted.slice(0, 4).map(([k, v]) => (
                        <li key={k}>
                          <span className="text-foreground font-medium">{k}</span> (score {v})
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="type-support mt-2">No area scores yet.</div>
                  )}
                </div>

                <div className="mt-4 type-support">
                  Support setting (from the caregiver's answers): {supportLevelLabel(assessment.supportLevel) ?? assessment.supportLevel}
                </div>
              </>
            ) : (
              <div className="mt-4 type-support max-w-prose">
                No skill check saved for this child yet. You can still print the activity below. The skill check part will be empty.
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-border/50 bg-card p-6">
            <h2 className="type-section-title flex items-center gap-2">
              <Activity className="w-5 h-5 text-primary" aria-hidden />
              Recent caregiver activity logs
            </h2>
            <p className="type-support mt-2 max-w-prose">
              What your child did on the tablet: talking and lessons.
            </p>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="type-detail">Talk uses</div>
                <div className="font-semibold">{talkUses}</div>
                <MetricSource metric="talk_uses" window={`last ${TALK_WINDOW_DAYS} days`} />
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="type-detail">Lesson actions</div>
                <div className="font-semibold">{promptLogs.length}</div>
                <MetricSource metric="lesson_actions" window={`in the latest ${LOG_PAGE} log entries`} />
              </div>
            </div>

            <div className="mt-4">
              <div className="type-label">Latest communication events</div>
              {communicationLogs.length ? (
                <ul className="mt-2 type-support space-y-3">
                  {communicationLogs.slice(0, 10).map((l) => (
                    <li key={l.id} className="border-b border-border/40 last:border-0 pb-2 last:pb-0">
                      <div className="type-detail">
                        {l.createdAt ? format(new Date(l.createdAt), "MMM d, h:mm a") : "—"}
                      </div>
                      <div className="text-foreground font-medium">
                        {typeof l.details === "string" ? l.details : "Communication event"}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="type-support mt-2">No communication events recorded yet.</div>
              )}
            </div>

            {tabletTaps && tabletTaps.length > 0 && (
              <div className="mt-6">
                <div className="type-label">Board taps</div>
                <ul className="mt-2 type-support space-y-3">
                  {tabletTaps.slice(0, 8).map((tap) => (
                    <li key={tap.id} className="border-b border-border/40 last:border-0 pb-2 last:pb-0">
                      <div className="type-detail">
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
            <h2 className="type-section-title flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-primary" aria-hidden />
              ABC pattern summary ({patterns?.windowDays} days)
            </h2>
            <p className="type-support mt-2 max-w-prose">
              Hard moments you logged (before, behavior, after) and patterns found by fixed rules.
            </p>

            <div className="mt-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="type-detail">ABC entries</div>
                <div className="font-semibold">{patterns?.abcEventCount ?? 0}</div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="type-detail">High severity</div>
                <div className="font-semibold">{patterns?.severityCounts.high ?? 0}</div>
              </div>
              <div className="rounded-xl border border-border/60 bg-muted/30 p-4">
                <div className="type-detail">Trigger loops</div>
                <div className="font-semibold">{patterns?.triggerLoops.length ?? 0}</div>
              </div>
            </div>
            {/* Package 5: one Talk number per page (Talk uses, above); the BLM's own tap count is an engine input. */}
            <MetricSource metric="hard_moments_logged" window={`last ${patterns?.windowDays ?? 0} days`} showMissingNote />

            {patterns?.insights.length ? (
              <ul className="mt-4 type-support space-y-3">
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
                <div className="type-label">Recent ABC entries</div>
                <ul className="mt-2 type-support space-y-3">
                  {(abcEvents ?? []).slice(0, 8).map((e) => (
                    <li key={e.id} className="border-b border-border/40 last:border-0 pb-2 last:pb-0">
                      <div className="type-detail">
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
          <h2 className="type-section-title flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-700" aria-hidden />
            Disclaimer & safe use
          </h2>
          <ul className="mt-3 type-support text-amber-950 space-y-2 list-disc pl-5 max-w-prose">
            <li>AuXel is a caregiver-organized support tool and does not diagnose autism or medical conditions.</li>
            <li>Use this packet for communication preparation with your clinician. Decisions should be made with licensed professionals.</li>
            <li>Caregiver-managed data may be incomplete; share context with your care team.</li>
          </ul>
        </section>
      </Stack>
    </DashboardLayout>
  );
}
