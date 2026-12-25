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
import { useBehaviorOutcomes } from "@/hooks/use-behavior-phase3";
import { useCarePlanItems, useOutcomeReports } from "@/hooks/use-outcome-reports";
import { useGuidanceActions } from "@/hooks/use-guidance-actions";
import { useCaregiverReviews, useDecideReview, useRequestReview } from "@/hooks/use-therapist-reviews";
import { awaitingDecision, openRequestFor } from "@/lib/therapistReviews";
import { useToast } from "@/hooks/use-toast";
import { CrisisBanner } from "@/components/CrisisBanner";
import { ReviewQueueCard } from "@/components/instructional/ReviewQueueCard";
import { CaregiverGuidance } from "@/components/guidance/CaregiverGuidance";
import { ObservedPart } from "@/components/guidance/ObservedPart";
import { PlanPart, ReviewPart } from "@/components/guidance/PlanParts";
import { NextPart } from "@/components/guidance/NextPart";
import {
  complexityMismatch,
  latestCompletionByIntervention,
  newIdeas,
  nextEmptyMessage,
  placePlanItems,
  previousPlanSuggestionFor,
} from "@/lib/caregiverGuidance";
import { patternPlainName } from "@shared/behavior/patternTaxonomy";
import { ideasDoneSentence, isAwaitingClinicalReview, visibleRecommendations } from "@/lib/recommendationDisclosure";
import { useTabletEventsList } from "@/hooks/use-tablet-events-list";
import { recentSupportRequests } from "@/lib/activityLogCopy";
import { useTriggerSos } from "@/hooks/use-crisis-events";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from "recharts";
import {
  Activity,
  MessageSquare,
  Target,
  Clock,
  BrainCircuit,
  LifeBuoy,
} from "lucide-react";
import { format, subDays } from "date-fns";
import { useState } from "react";
import { specificAction } from "@/lib/specificSuggestion";
import { crisisSosToastCopy } from "@shared/behavior/crisisDeliveryCopy";

export default function Overview() {
  const { children, activeChildId, setActiveChildId } = useActiveChild();
  const activeChildName = children?.find((c) => c.id === activeChildId)?.name;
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
  const { data: carePlanItems = [] } = useCarePlanItems(activeChildId);
  const { data: outcomeReports } = useOutcomeReports(activeChildId);
  const actions = useGuidanceActions(activeChildId);
  const { data: reviewData } = useCaregiverReviews(activeChildId);
  const requestReview = useRequestReview();
  const decideTherapistReview = useDecideReview(activeChildId);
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
    ? `${communicationLogs.length} times your child used the board`
    : "Waiting for the first communication";
  const promptTrend = promptLogs.length
    ? `${promptLogs.length} lesson steps done`
    : "No lessons completed yet";
  const lastActiveTrend = logs?.[0]
    ? format(new Date(logs[0].createdAt || Date.now()), "MMM d")
    : "No sessions yet";

  // Package 4 (docs/behavior/CAREGIVER_GUIDANCE.md): one "This week" section; each plan item and idea appears once.
  // Only ideas a parent may see drive the plan's review prompts (a gate-hidden idea stays quiet everywhere).
  const feedbackByIntervention = Object.fromEntries(shownRecommendations.map((r) => [r.interventionId, r.feedback]));
  // "Last done" from every source we have: the BLM's feedback, the 7-day list (covers an idea resting after Done), and
  // the adherence map. A plan item whose idea is not recommended and was last done over 7 days ago shows none.
  const lastCompletedByIntervention = latestCompletionByIntervention([
    Object.fromEntries(shownRecommendations.map((r) => [r.interventionId, r.feedback?.lastCompletedAt])),
    Object.fromEntries(Object.entries(outcomes?.adherence7d.byIntervention ?? {}).map(([id, v]) => [id, v.lastCompletedAt])),
    ...(outcomes?.recentCompletions ?? []).map((c) => ({ [c.interventionId]: c.completedAt })),
  ]);
  const placed = placePlanItems({
    items: carePlanItems,
    feedbackByIntervention,
    reports: outcomeReports?.latest ?? [],
    lastCompletedByIntervention,
  });
  // Package 5: therapist reviews wait in "Needs review" until the caregiver decides; a decision changes nothing else.
  const reviews = reviewData?.reviews ?? [];
  const reviewChannel = {
    awaiting: awaitingDecision(reviews),
    requestFor: (item: (typeof placed.needsReview)[number]) => openRequestFor(item, reviews),
    pending: requestReview.isPending || decideTherapistReview.isPending,
    onAsk: (item: (typeof placed.needsReview)[number]) =>
      activeChildId != null &&
      item.interventionId &&
      requestReview.mutate(
        { childId: activeChildId, interventionId: item.interventionId, carePlanItemId: item.id },
        {
          onSuccess: () => toast({ title: "Sent to your therapist", description: "They'll see it on their dashboard." }),
          onError: (e) => toast({ title: "Could not send", description: e.message, variant: "destructive" }),
        },
      ),
    onDecide: (review: (typeof reviews)[number], decision: Parameters<typeof decideTherapistReview.mutate>[0]["decision"]) =>
      decideTherapistReview.mutate(
        { id: review.id, decision },
        {
          onSuccess: () => toast({ title: "Noted", description: "Your plan only changes if you change it." }),
          onError: (e) => toast({ title: "Could not save that", description: e.message, variant: "destructive" }),
        },
      ),
  };
  const recByIntervention = new Map(shownRecommendations.map((r) => [r.interventionId, r]));
  const unplannedIdeas = newIdeas(shownRecommendations, carePlanItems);
  const listedIdeas = unplannedIdeas.slice(0, 3);
  const ideasDone = ideasDoneSentence(
    listedIdeas.map((r) => r.interventionId),
    outcomes?.adherence7d.byIntervention ?? {},
  );
  const planActions = {
    onDone: (item: (typeof placed.inPlan)[number]) => item.interventionId && actions.completeIdea(item.interventionId, item.id),
    onReport: (item: (typeof placed.inPlan)[number], report: Parameters<typeof actions.report>[2]) =>
      item.interventionId && actions.report(item.interventionId, item.id, report),
    pending: actions.planPending,
    detailsFor: (id: string) => {
      const rec = recByIntervention.get(id as (typeof shownRecommendations)[number]["interventionId"]);
      if (!rec) return undefined;
      return { why: [...new Set(rec.triggeredByPatterns.map(patternPlainName))], evidence: recommendations?.evidence?.byIntervention[id] };
    },
  };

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

      {reviewQueue.length > 0 && (
        <div className="mb-8 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-6">
          <h2 className="type-section-title text-foreground">Waiting for your review</h2>
          <p className="mt-1 max-w-prose type-support">
            Suggested goal changes and new strategies wait here. Approving one doesn't change your child's skill targets on its own.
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

      {children.length > 0 && (
        <CaregiverGuidance
          observed={<ObservedPart journey={journey} assessment={assessment} />}
          plan={<PlanPart items={placed.inPlan} {...planActions} />}
          review={
            <ReviewPart
              items={placed.needsReview}
              complexity={complexityMismatch(assessment, profile)}
              channel={reviewChannel}
              {...planActions}
            />
          }
          next={
            recommendations ? (
              <NextPart
                ideas={listedIdeas}
                evidenceFor={(id) => recommendations.evidence?.byIntervention[id]}
                previousPlanFor={(id) => previousPlanSuggestionFor(id, outcomeReports?.latest ?? [])}
                ideasDone={outcomes ? ideasDone : null}
                suppressedCount={recommendations.suppressed.length}
                emptyMessage={nextEmptyMessage({
                  awaitingClinicalReview,
                  hasPatterns: recommendations.patterns.length > 0,
                  allInPlan: shownRecommendations.length > 0 && unplannedIdeas.length === 0,
                })}
                onApply={() => actions.applyIdeas(listedIdeas.map((r) => r.interventionId))}
                applyDisabled={actions.applyDisabled}
                applyPending={actions.applyPending}
                onDone={(rec) => actions.completeIdea(rec.interventionId)}
                doneDisabled={actions.doneDisabled}
                actionFor={(rec) => specificAction(rec, recommendations.patterns, activeChildName)}
              />
            ) : null
          }
        />
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <StatCard 
          title="All activity" 
          value={logs?.length || 0} 
          icon={<Activity className="text-primary w-6 h-6" />}
          trend={interactionTrend}
        />
        <StatCard 
          title="Board use" 
          value={communicationLogs.length} 
          icon={<MessageSquare className="text-accent w-6 h-6" />}
          trend={communicationTrend}
        />
        <StatCard 
          title="Lesson steps" 
          value={promptLogs.length} 
          icon={<Target className="text-secondary w-6 h-6" />}
          trend={promptTrend}
        />
        <StatCard 
          title="Last used" 
          value={logs?.[0] ? format(new Date(logs[0].createdAt || Date.now()), 'h:mm a') : 'N/A'} 
          icon={<Clock className="text-muted-foreground w-6 h-6" />}
          trend={lastActiveTrend}
        />
        <StatCard
          title="Tablet layout"
          value={adaptiveState?.uiContract.landscape.replaceAll("_", " ") || "Not set"}
          icon={<BrainCircuit className="text-primary w-6 h-6" />}
          trend={adaptiveState
            ? `Shows ${adaptiveState.uiContract.visibleModes.join(", ")}`
            : "Not set yet"}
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
      <p className="type-support mt-2">{trend}</p>
    </div>
  );
}
