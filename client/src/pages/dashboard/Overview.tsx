import { RECOMMENDATION_DISCLOSURE } from "@/lib/recommendationDisclosure";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useSessionLogs, useSessionLogDailyCounts } from "@/hooks/use-session-logs";
import { useChildProfile } from "@/hooks/use-child-profile";
import { useAdaptiveState } from "@/hooks/use-adaptive-state";
import { useActiveChild } from "@/hooks/use-active-child";
import { useSkillAssessment } from "@/hooks/use-skill-assessment";
import { useBehaviorRecommendations } from "@/hooks/use-behavior-recommendations";
import { useLearnerJourney } from "@/hooks/use-learner-journey";
import {
  useDecideInstructionalReview,
  useInstructionalReviewQueue,
} from "@/hooks/use-instructional-safety";
import {
  useApplyCarePlanRecommendations,
  useBehaviorOutcomes,
  useCompleteIntervention,
} from "@/hooks/use-behavior-phase3";
import { useToast } from "@/hooks/use-toast";
import { CrisisBanner } from "@/components/CrisisBanner";
import { ReviewQueueCard } from "@/components/instructional/ReviewQueueCard";
import { RecommendationCard } from "@/components/behavior/RecommendationCard";
import { ideasDoneSentence, isAwaitingClinicalReview, visibleRecommendations } from "@/lib/recommendationDisclosure";
import { useTabletEventsList } from "@/hooks/use-tablet-events-list";
import { recentSupportRequests } from "@/lib/activityLogCopy";
import { useTriggerSos } from "@/hooks/use-crisis-events";
import { Link } from "wouter";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from "recharts";
import {
  Activity,
  MessageSquare,
  Target,
  Clock,
  BrainCircuit,
  ListChecks,
  CheckCircle2,
  LifeBuoy,
  Circle,
  ArrowRight,
} from "lucide-react";
import { format, subDays } from "date-fns";
import { useState } from "react";
import { crisisSosToastCopy } from "@shared/behavior/crisisDeliveryCopy";
import { useActionCooldown } from "@/hooks/use-action-cooldown";

export default function Overview() {
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const applyCooldown = useActionCooldown(1000);
  const completeCooldown = useActionCooldown(1000);
  const sevenDaysAgo = subDays(new Date(), 6);
  sevenDaysAgo.setHours(0, 0, 0, 0);
  const { data: logs, isLoading: logsLoading } = useSessionLogs({
    childId: activeChildId,
    limit: 200,
    since: sevenDaysAgo,
  });
  const { data: dailyCommCounts } = useSessionLogDailyCounts({
    childId: activeChildId,
    days: 7,
    eventType: "communication",
  });
  const { data: profile, isLoading: profileLoading } = useChildProfile(activeChildId);
  const { data: adaptiveState, isLoading: adaptiveLoading } = useAdaptiveState(activeChildId);
  const { data: assessment, isLoading: assessmentLoading } = useSkillAssessment(activeChildId);
  const { data: recommendations, isLoading: recommendationsLoading } = useBehaviorRecommendations(activeChildId);
  // Plan 2.1 (A-12), A-13: refused unsigned and feature-off ideas are not shown to parents (SIGN-2: one rule for every page).
  const allRecommendations = recommendations?.recommendations ?? [];
  const shownRecommendations = visibleRecommendations(allRecommendations);
  const awaitingClinicalReview = isAwaitingClinicalReview(allRecommendations, shownRecommendations);
  const { data: recentTabletEvents } = useTabletEventsList(activeChildId, { limit: 100 });
  const supportRequests = recentSupportRequests(recentTabletEvents ?? []);
  const { data: journey, isLoading: journeyLoading } = useLearnerJourney(activeChildId);
  const { data: reviewQueue = [] } = useInstructionalReviewQueue(activeChildId);
  const decideReview = useDecideInstructionalReview(activeChildId);
  const { data: outcomes } = useBehaviorOutcomes(activeChildId);
  // The card list shows the first 3; the sentence counts exactly those.
  const ideasDone = ideasDoneSentence(
    shownRecommendations.slice(0, 3).map((r) => r.interventionId),
    outcomes?.adherence7d.byIntervention ?? {},
  );
  const applyRecommendations = useApplyCarePlanRecommendations();
  const completeIntervention = useCompleteIntervention();
  const { toast } = useToast();
  const triggerSos = useTriggerSos();
  const [sosNote, setSosNote] = useState("");

  if (logsLoading || profileLoading || adaptiveLoading || assessmentLoading || recommendationsLoading || journeyLoading) {
    return (
      <DashboardLayout>
        <div className="flex h-[50vh] items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
        </div>
      </DashboardLayout>
    );
  }

  // Data processing for charts
  const communicationLogs = logs?.filter(l => l.eventType === 'communication') || [];
  const promptLogs = logs?.filter(l => l.eventType === 'prompt_started' || l.eventType === 'prompt_response') || [];

  // Prefer SQL daily aggregates when available; otherwise bucket the expanded log page
  // (default list limit 50 was truncating busy recent days off the 7-day chart).
  const countByDay = new Map((dailyCommCounts || []).map((r) => [r.day, r.count]));
  const useDailyAgg = (dailyCommCounts?.length ?? 0) > 0;

  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = subDays(new Date(), 6 - i);
    return {
      name: format(d, "MMM dd"),
      dayKey: format(d, "yyyy-MM-dd"),
    };
  });

  const chartData = last7Days.map(({ name, dayKey }) => {
    if (useDailyAgg) {
      return { name, value: countByDay.get(dayKey) ?? 0 };
    }
    const value = communicationLogs.filter(
      (l) => format(new Date(l.createdAt || Date.now()), "MMM dd") === name,
    ).length;
    return { name, value };
  });

  // Intent distribution
  const intentCounts = communicationLogs.reduce((acc, log) => {
    acc[log.details] = (acc[log.details] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
  
  const pieData = Object.entries(intentCounts).map(([name, value], index) => ({
    name, value, fill: ['hsl(172 45% 42%)', 'hsl(0 65% 55%)', 'hsl(22 45% 48%)', 'hsl(208 45% 48%)'][index % 4]
  })).sort((a,b) => b.value - a.value).slice(0, 4);

  const now = new Date();
  const todayKey = format(now, "MMM dd");
  const yesterdayKey = format(subDays(now, 1), "MMM dd");
  const todayInteractions = (logs || []).filter(
    (log) => format(new Date(log.createdAt || Date.now()), "MMM dd") === todayKey,
  ).length;
  const yesterdayInteractions = (logs || []).filter(
    (log) => format(new Date(log.createdAt || Date.now()), "MMM dd") === yesterdayKey,
  ).length;
  const interactionTrend =
    yesterdayInteractions === 0
      ? todayInteractions > 0
        ? "New activity today"
        : "No activity yet"
      : `${todayInteractions - yesterdayInteractions >= 0 ? "+" : ""}${todayInteractions - yesterdayInteractions} vs yesterday`;
  const communicationTrend = communicationLogs.length
    ? `${communicationLogs.length} communication events logged`
    : "Waiting for the first communication";
  const promptTrend = promptLogs.length
    ? `${promptLogs.length} lesson actions recorded`
    : "No lessons completed yet";
  const lastActiveTrend = logs?.[0]
    ? format(new Date(logs[0].createdAt || Date.now()), "MMM d")
    : "No sessions yet";

  const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const createdAtMs = (value: unknown): number => {
    const ms = new Date(String(value ?? "")).getTime();
    return Number.isFinite(ms) ? ms : 0;
  };

  const recentCommunicationCount = communicationLogs.filter((l) => createdAtMs(l.createdAt) >= sevenDaysAgoMs).length;
  const recentPromptCount = promptLogs.filter((l) => createdAtMs(l.createdAt) >= sevenDaysAgoMs).length;

  const supportTierMap: Record<number, { title: string; hint: string }> = {
    1: { title: "Requiring support — minimal", hint: "Focus on maintaining independence and rewarding new skills." },
    2: { title: "Requiring substantial support", hint: "Use consistent structure and supportive prompts." },
    3: { title: "Requiring very substantial support", hint: "Aim for highly structured steps and clear sensory access supports." },
  };

  const domainLabel: Record<string, string> = {
    communication: "communication and requesting",
    social: "social interaction",
    adaptive: "daily routine flexibility",
    play: "engagement and motivation",
    physical: "movement and sensory-motor access",
    advanced: "executive function and readiness",
  };

  const lowestDomain = (() => {
    const scores = assessment?.domainScores;
    if (!scores) return null;
    const entries = Object.entries(scores) as Array<[keyof typeof scores, number]>;
    const normalized = entries
      .filter(([, v]) => typeof v === "number")
      .sort((a, b) => a[1] - b[1])[0];
    if (!normalized) return null;
    const [k, v] = normalized;
    return { key: String(k), score: v };
  })();

  const whyText = (() => {
    if (!assessment) return "Run the assessment to tailor the tablet and generate a focused weekly plan.";
    const tier = supportTierMap[assessment.supportLevel] ?? supportTierMap[2];
    if (!lowestDomain) return `${tier.title}. Complete this week’s first practice step in the tablet.`;
    return `${tier.title}. Most support is needed in ${domainLabel[lowestDomain.key] ?? lowestDomain.key}. This week, start with the tablet actions that strengthen that area.`;
  })();

  const actions: Array<{ href: string; title: string; description: string }> = [];

  if (!assessment) {
    actions.push({
      href: "/assessment",
      title: "Run the skill assessment",
      description: "So the tablet supports match your child’s current profile.",
    });
  } else {
    if (recentCommunicationCount < 2) {
      actions.push({
        href: "/child",
        title: "Practice Talk with quick phrases",
        description: "Use the Talk buttons to capture communication opportunities (aim for 2–3 uses this week).",
      });
    }

    const canLearn = Boolean(adaptiveState?.uiContract.visibleModes.includes("prompts") || adaptiveState?.uiContract.allowedActions.includes("startPrompts"));
    if (recentPromptCount < 1 && canLearn) {
      actions.push({
        href: "/child",
        title: "Start a short Learn lesson",
        description: "Tap Learn and complete one short practice cycle tailored by the assessment.",
      });
    }

    if (profile && assessment.recommendedComplexity !== profile.complexityLevel) {
      actions.push({
        href: "/dashboard/config",
        title: "Tune tablet complexity",
        description: `Assessment recommends complexity ${assessment.recommendedComplexity}. Apply it in Configuration.`,
      });
    }

    if (actions.length < 3) {
      actions.push({
        href: "/dashboard/config",
        title: "Review configuration",
        description: "Confirm theme, interface type, and sensory preferences match your child’s needs.",
      });
    }
  }

  // When there is no session data at all, the plan should nudge activity creation.
  if ((logs?.length ?? 0) === 0) {
    actions.unshift({
      href: "/child",
      title: "Generate live tablet activity",
      description: "Use the tablet to create communication and practice events that power this dashboard.",
    });
  }

  return (
    <DashboardLayout>
      <div className="mb-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="text-3xl font-display font-bold text-foreground">Dashboard Overview</h1>
            <p className="text-muted-foreground mt-1">
              Tablet taps appear in Logs. ABC entries power patterns and recommendations.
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
        {activeChildId != null && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-2">
            <label className="flex-1 text-sm">
              <span className="mb-1 block text-muted-foreground">Optional note for SOS</span>
              <input
                type="text"
                className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm"
                placeholder="What's happening? (sent with SOS)"
                value={sosNote}
                onChange={(e) => setSosNote(e.target.value)}
                maxLength={500}
                aria-describedby="sos-note-hint"
              />
              <span id="sos-note-hint" className="sr-only">
                Included in the caregiver SOS alert when you press SOS — need help now
              </span>
            </label>
            <button
              type="button"
              disabled={triggerSos.isPending}
              onClick={() => {
                triggerSos.mutate(
                  {
                    childId: activeChildId,
                    ...(sosNote.trim() ? { note: sosNote.trim() } : {}),
                  },
                  {
                    onSuccess: (data) => {
                      const copy = crisisSosToastCopy(data as Parameters<typeof crisisSosToastCopy>[0]);
                      toast(copy);
                      setSosNote("");
                    },
                    onError: (e) =>
                      toast({ title: "SOS failed", description: e.message, variant: "destructive" }),
                  },
                );
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-2 text-sm font-semibold text-destructive shrink-0"
            >
              <LifeBuoy className="w-4 h-4" aria-hidden />
              {triggerSos.isPending ? "Sending…" : "SOS — need help now"}
            </button>
          </div>
        )}
      </div>

      {activeChildId != null && <CrisisBanner childId={activeChildId} />}

      {/* V1-3 §7: what the child asked for with a support word (not a crisis alert: the safety tile is). */}
      {supportRequests.length > 0 && (
        <div className="mb-8 rounded-2xl border border-border/60 bg-card p-5 shadow-sm" role="status" aria-label="From the tablet">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">From the tablet</h2>
          <ul className="mt-3 space-y-2 text-sm text-foreground">
            {supportRequests.slice(0, 5).map((r, i) => (
              <li key={`${r.label}-${r.at.getTime()}-${i}`} className="flex justify-between gap-4">
                <span>{r.label}</span>
                <span className="text-muted-foreground">{format(r.at, "h:mm a")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {children.length > 0 && (
        <div className="mb-8 rounded-2xl border border-border/60 bg-card p-5 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Getting started</h2>
          <ul className="mt-4 space-y-3">
            {[
              {
                done: (logs?.length ?? 0) > 0,
                label: "Try Talk on the tablet",
                hint: "Communication taps show up here within a few seconds.",
                href: "/child",
              },
              {
                done: Boolean(assessment),
                label: "Run the skill assessment",
                hint: "Unlocks Learn and Play lessons tailored to your child.",
                href: "/assessment",
              },
              {
                done: (recommendations?.recommendations.length ?? 0) > 0 || (logs?.length ?? 0) >= 3,
                label: "Review patterns and next steps",
                hint: "Based on tablet use and ABC logs from the last 28 days.",
                href: "/dashboard/abc-log",
              },
            ].map((step) => (
              <li key={step.label}>
                <Link
                  href={step.href}
                  className="flex items-start gap-3 rounded-xl border border-border/50 bg-muted/20 px-4 py-3 transition-colors hover:bg-muted/40"
                >
                  {step.done ? (
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                  ) : (
                    <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-foreground">{step.label}</div>
                    <div className="text-sm text-muted-foreground">{step.hint}</div>
                  </div>
                  <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {reviewQueue.length > 0 && (
        <div className="mb-8 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-6">
          <h2 className="text-lg font-semibold text-foreground">Instructional review queue</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Goal changes and emerging strategies wait here. Approving a row does not write skill targets by itself.
          </p>
          <ul className="mt-4 space-y-3">
            {reviewQueue.map((item) => (
              <li key={item.id}>
                <ReviewQueueCard
                  item={item}
                  pending={decideReview.isPending}
                  onDecide={
                    item.status === "open"
                      ? (status) => decideReview.mutate({ id: item.id, status })
                      : undefined
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      )}

      {(journey?.feedback.nextStepRecommendations?.length ||
        journey?.feedback.skillFeedback?.length ||
        journey?.feedback.journeyStats) && (
        <div className="mb-8 rounded-2xl border border-sky-200/80 bg-sky-50/50 p-6 dark:border-sky-900/50 dark:bg-sky-950/20">
          <h2 className="text-lg font-semibold text-foreground">Learner journey</h2>
          <p className="mt-1 text-sm text-muted-foreground">{journey?.feedback.windowSummary}</p>
          {journey?.feedback.windowSummary?.includes("Complete the learner profile") ? (
            <p className="mt-2 text-sm">
              <Link href="/dashboard/config" className="text-primary font-medium underline-offset-2 hover:underline">
                Open Configuration → Learner profile
              </Link>
            </p>
          ) : null}
          {journey?.feedback.journeyStats ? (
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm md:grid-cols-3">
              <div>
                <dt className="text-muted-foreground">Independent correct</dt>
                <dd className="font-semibold">
                  {journey.feedback.journeyStats.independentCorrectRate == null
                    ? "—"
                    : `${Math.round(journey.feedback.journeyStats.independentCorrectRate * 100)}%`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Prompt rate</dt>
                <dd className="font-semibold">
                  {journey.feedback.journeyStats.promptRate == null
                    ? "—"
                    : `${Math.round(journey.feedback.journeyStats.promptRate * 100)}%`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Sessions</dt>
                <dd className="font-semibold">{journey.feedback.journeyStats.sessionCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Novel settings</dt>
                <dd className="font-semibold">{journey.feedback.journeyStats.novelSettingCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Novel people</dt>
                <dd className="font-semibold">{journey.feedback.journeyStats.novelPersonCount}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Incorrect trials</dt>
                <dd className="font-semibold">{journey.feedback.journeyStats.incorrectTrialCount}</dd>
              </div>
            </dl>
          ) : null}
          {journey?.feedback.skillFeedback && journey.feedback.skillFeedback.length > 0 ? (
            <ul className="mt-4 space-y-2">
              {journey.feedback.skillFeedback.slice(0, 6).map((skill) => (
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
          <ul className="mt-4 space-y-3">
            {(journey?.feedback.nextStepRecommendations ?? []).slice(0, 2).map((step) => (
              <li
                key={step.stepId}
                className="rounded-xl border border-border/60 bg-card/80 px-4 py-3"
              >
                <div className="font-medium text-foreground">{step.label}</div>
                <p className="mt-1 text-sm text-muted-foreground">{step.rationale}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Caregiver action plan */}
      {children.length > 0 && (
        <div className="mb-8 rounded-2xl border border-border/50 bg-card p-6 shadow-sm hover:shadow-md transition-shadow">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold">Your weekly support plan</h2>
              <p className="text-sm text-muted-foreground mt-1">Generated from the latest assessment and your child’s activity.</p>
            </div>
            {assessment?.completedAt ? (
              <div className="text-sm text-muted-foreground">
                Last updated:{" "}
                {format(new Date(assessment.completedAt), "MMM d, yyyy")}
              </div>
            ) : (
              <div className="text-sm text-muted-foreground">Assessment not completed yet</div>
            )}
          </div>

          <p className="text-sm text-muted-foreground mb-5">{whyText}</p>

          {assessment?.aiSummary ? (
            <div className="mb-5 rounded-xl border border-border/60 bg-muted/30 p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                AI summary (saved)
              </div>
              <p className="text-sm text-foreground mt-2 whitespace-pre-wrap">
                {assessment.aiSummary.length > 280 ? `${assessment.aiSummary.slice(0, 280)}…` : assessment.aiSummary}
              </p>
            </div>
          ) : null}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {actions.slice(0, 3).map((a) => (
              <Link
                key={a.href + a.title}
                href={a.href}
                className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:shadow-md"
              >
                <div className="text-base font-semibold text-foreground">{a.title}</div>
                <div className="mt-2 text-sm leading-6 text-muted-foreground">{a.description}</div>
              </Link>
            ))}
          </div>
        </div>
      )}

      {recommendations && shownRecommendations.length > 0 && (
        <div className="mb-8 rounded-2xl border border-primary/30 bg-card p-6 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-semibold flex items-center gap-2">
                <ListChecks className="w-5 h-5 text-primary" aria-hidden />
                What to do next
              </h2>
              <p className="text-sm text-muted-foreground mt-1">
                {RECOMMENDATION_DISCLOSURE}
              </p>
              {/* Owner decision 2026-10-27: a sentence about the ideas shown, not "7-day adherence: N%". */}
              {outcomes && ideasDone ? <p className="text-sm text-foreground mt-2">{ideasDone}</p> : null}
            </div>
            <button
              type="button"
              disabled={
                applyRecommendations.isPending ||
                applyCooldown.coolingDown ||
                activeChildId == null
              }
              onClick={() => {
                applyCooldown.trigger(() => {
                  if (activeChildId == null) return;
                  applyRecommendations.mutate(
                    { childId: activeChildId },
                    {
                      onSuccess: (data) => {
                        const n = data.inserted.length;
                        const skipped = data.skipped.length;
                        const held = data.skipped.filter((s) => s.reason === "gate_refused").length;
                        const heldNote = held > 0 ? ` ${held} on hold by the safety check.` : "";
                        toast({
                          title: n > 0 ? "Added to care plan" : "Care plan unchanged",
                          description:
                            n > 0
                              ? `${n} goal(s) added${skipped > 0 ? `; ${skipped} not added.` : "."}${heldNote}`
                              : skipped > 0
                                ? `Nothing new to add: already in your plan, recently done, or on hold.${heldNote}`
                                : "No new goals to add.",
                        });
                      },
                      onError: (e) => {
                        toast({ title: "Could not update care plan", description: e.message, variant: "destructive" });
                      },
                    },
                  );
                });
              }}
              className="inline-flex shrink-0 items-center justify-center rounded-xl border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary disabled:opacity-50"
            >
              {applyRecommendations.isPending ? "Adding…" : "Add to care plan"}
            </button>
          </div>

          <ul className="space-y-3">
            {shownRecommendations.slice(0, 3).map((rec) => (
              <RecommendationCard
                key={rec.interventionId}
                rec={rec}
                doneDisabled={completeIntervention.isPending || completeCooldown.coolingDown || activeChildId == null}
                onDone={() => {
                  completeCooldown.trigger(() => {
                    if (activeChildId == null) return;
                    completeIntervention.mutate(
                      { childId: activeChildId, interventionId: rec.interventionId },
                      {
                        onSuccess: (data) => {
                          toast({
                            title: data.isDuplicate ? "Already marked done" : "Marked done",
                            description: data.cooldownExpiresAt
                              ? `We won't suggest this again until ${format(new Date(data.cooldownExpiresAt), "EEE, MMM d")}.`
                              : "Your suggestions update the next time this page loads.",
                          });
                        },
                        onError: (e) => {
                          toast({
                            title: "Could not log completion",
                            description: e.message,
                            variant: "destructive",
                          });
                        },
                      },
                    );
                  });
                }}
              />
            ))}
          </ul>

          {recommendations.suppressed.length > 0 && (
            <p className="text-xs text-muted-foreground mt-4">
              {recommendations.suppressed.length === 1
                ? "One idea is resting for now: it was tried recently, or it isn't a good fit at the moment."
                : `${recommendations.suppressed.length} ideas are resting for now: they were tried recently, or aren't a good fit at the moment.`}
            </p>
          )}
        </div>
      )}

      {/* 2.4: plain-language empty states; no internal ids or jargon shown to parents. */}
      {recommendations && shownRecommendations.length === 0 && (
        <div className="mb-8 rounded-2xl border border-border/50 bg-card p-6 text-sm text-muted-foreground" role="status">
          {awaitingClinicalReview
            ? "Suggestions will appear here once our clinical team has reviewed them. You can still log moments and use your care plan."
            : recommendations.patterns.length > 0
            ? "We've noticed some patterns, but there's nothing new to suggest right now. Keep logging moments, and suggestions will update as we learn more."
            : "Not enough observations yet. Log a few moments (what happened before, what your child did, and what happened after), and suggestions will appear here."}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard 
          title="Total Interactions" 
          value={logs?.length || 0} 
          icon={<Activity className="text-primary w-6 h-6" />}
          trend={interactionTrend}
        />
        <StatCard 
          title="Communications" 
          value={communicationLogs.length} 
          icon={<MessageSquare className="text-accent w-6 h-6" />}
          trend={communicationTrend}
        />
        <StatCard 
          title="Prompts Completed" 
          value={promptLogs.length} 
          icon={<Target className="text-secondary w-6 h-6" />}
          trend={promptTrend}
        />
        <StatCard 
          title="Last Active" 
          value={logs?.[0] ? format(new Date(logs[0].createdAt || Date.now()), 'h:mm a') : 'N/A'} 
          icon={<Clock className="text-muted-foreground w-6 h-6" />}
          trend={lastActiveTrend}
        />
        <StatCard
          title="Adaptive Landscape"
          value={adaptiveState?.uiContract.landscape.replaceAll("_", " ") || "Pending"}
          icon={<BrainCircuit className="text-primary w-6 h-6" />}
          trend={adaptiveState
            ? `${adaptiveState.uiContract.visibleModes.join(", ")} available`
            : "No adaptive contract yet"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Chart */}
        <div className="lg:col-span-2 bg-card border border-border/50 rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow">
          <h2 className="text-lg font-semibold mb-6 font-display">Communication Frequency (7 Days)</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#64748b'}} />
                <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b'}} />
                <Tooltip 
                  cursor={{fill: '#f1f5f9'}}
                  contentStyle={{borderRadius: '0.75rem', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)'}}
                />
                <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                  {chartData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill="hsl(var(--primary))" />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Secondary Chart */}
        <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow flex flex-col">
          <h2 className="text-lg font-semibold mb-6 font-display">Top Requests</h2>
          <div className="flex-1 flex items-center justify-center">
            {pieData.length > 0 ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {pieData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="text-muted-foreground flex flex-col items-center text-center">
                <MessageSquare className="w-12 h-12 mb-3 opacity-20" />
                <p>Not enough data yet</p>
              </div>
            )}
          </div>
          
          {/* Legend */}
          <div className="mt-4 space-y-2">
            {pieData.map((item, i) => (
              <div key={i} className="flex items-center justify-between text-sm">
                <div className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded-full" style={{backgroundColor: item.fill}}></div>
                  <span className="truncate max-w-[150px]">{item.name}</span>
                </div>
                <span className="font-semibold">{item.value}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

function StatCard({ title, value, icon, trend }: { title: string, value: string | number, icon: React.ReactNode, trend: string }) {
  return (
    <div className="bg-card border border-border/50 rounded-2xl p-6 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-muted-foreground font-medium text-sm">{title}</h3>
        <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center">
          {icon}
        </div>
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-bold font-display">{value}</span>
      </div>
      <p className="text-xs text-muted-foreground mt-2">{trend}</p>
    </div>
  );
}
