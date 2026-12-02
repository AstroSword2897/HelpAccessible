/**
 * Child Progress (owner decision 2026-10-27): what a caregiver needs to know about their child's last weeks, said
 * plainly. Each area leads with one sentence (this week against last week) and why it matters; the 4-week chart only
 * backs the sentence up. Replaces "Adaptive Engine" in the caregiver menu (that page stays at /dashboard/adaptive).
 * Every number comes from an existing endpoint, bucketed into the outcome weeks so all pages agree.
 */
import { MedicalNotice } from "@/components/legal/MedicalNotice";
import { MetricSource } from "@/components/metrics/MetricSource";
import type { MetricId } from "@shared/metrics/metricDefinitions";
import { format, parseISO } from "date-fns";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useActiveChild } from "@/hooks/use-active-child";
import { useBehaviorOutcomes } from "@/hooks/use-behavior-phase3";
import { useBehaviorPatterns } from "@/hooks/use-behavior-patterns";
import { useSessionLogDailyCounts } from "@/hooks/use-session-logs";
import { useTabletEventsList } from "@/hooks/use-tablet-events-list";
import {
  calmBreakSentence,
  countByWeek,
  hardMomentsSentence,
  supportSentence,
  tabletHardMomentsSentence,
  talkSentence,
  type ProgressWeek,
} from "@/lib/activityLogCopy";

const DAYS_COVERED = 28;
const EVENTS_PER_KIND = 200;

type Series = { key: string; label: string; values: number[]; color: string };

/** The window every Progress chart covers (the outcome weeks). */
const PROGRESS_WINDOW_LABEL = "by week, last 4 weeks";

export default function Progress() {
  const { children, activeChildId } = useActiveChild();
  const name = children.find((c) => c.id === activeChildId)?.name ?? "Your child";
  const outcomes = useBehaviorOutcomes(activeChildId);
  const { data: patterns } = useBehaviorPatterns(activeChildId);
  const { data: talkDays } = useSessionLogDailyCounts({ childId: activeChildId, days: DAYS_COVERED, eventType: "communication" });
  const help = useTabletEventsList(activeChildId, { eventType: "help_requested", limit: EVENTS_PER_KIND });
  const breaks = useTabletEventsList(activeChildId, { eventType: "break_requested", limit: EVENTS_PER_KIND });
  const moreTime = useTabletEventsList(activeChildId, { eventType: "more_time_requested", limit: EVENTS_PER_KIND });
  const stops = useTabletEventsList(activeChildId, { eventType: "stop_requested", limit: EVENTS_PER_KIND });
  // 2026-10-28 (V1-3 §3): hard moments the child reported on the board (distress tiles, pain messages).
  const distress = useTabletEventsList(activeChildId, { eventType: "distress_reported", limit: EVENTS_PER_KIND });

  const weeks: ProgressWeek[] = outcomes.data?.frequencyTrend.weeks ?? [];
  const last = weeks.length - 1;
  const thisAndLast = (values: number[]) => [values[last] ?? 0, values[last - 1] ?? 0] as const;

  const talk = countByWeek(talkDays ?? [], weeks, (d) => d.day, (d) => d.count);
  const hard = outcomes.data?.frequencyTrend.weeks.map((w) => w.abcCount) ?? [];
  const high = outcomes.data?.frequencyTrend.weeks.map((w) => w.highCount) ?? [];
  const calm = outcomes.data?.regulationTrend.weeks.map((w) => w.enterCount) ?? [];
  const reported = countByWeek(distress.data ?? [], weeks, (e) => e.occurredAt as unknown as string);
  const support = {
    help_requested: countByWeek(help.data ?? [], weeks, (e) => e.occurredAt as unknown as string),
    break_requested: countByWeek(breaks.data ?? [], weeks, (e) => e.occurredAt as unknown as string),
    more_time_requested: countByWeek(moreTime.data ?? [], weeks, (e) => e.occurredAt as unknown as string),
    stop_requested: countByWeek(stops.data ?? [], weeks, (e) => e.occurredAt as unknown as string),
  };
  const supportThisWeek = Object.fromEntries(Object.entries(support).map(([type, v]) => [type, v[last] ?? 0]));
  const supportTotals = weeks.map((_, i) => Object.values(support).reduce((sum, v) => sum + (v[i] ?? 0), 0));
  const topTag = patterns?.topContextTags[0]?.tag;

  return (
    <DashboardLayout>
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <h1 className="text-3xl font-display font-bold text-foreground">Progress for {name}</h1>
          <p className="mt-1 text-muted-foreground">
            The last 4 weeks, from the tablet and the moments you logged. Each part compares this week with last week.
          </p>
          <div className="mt-2">
            <MedicalNotice variant="component" component="progress" />
          </div>
        </header>

        {outcomes.isError ? (
          <p role="alert" className="rounded-2xl border bg-card p-6 text-foreground">
            Progress couldn't load. Try again in a moment.
          </p>
        ) : outcomes.isLoading || weeks.length < 2 ? (
          <p className="text-muted-foreground">Loading progress…</p>
        ) : (
          <>
            <ProgressArea
              title="Talk"
              sentence={talkSentence(name, ...thisAndLast(talk))}
              why={`Talk is how ${name} tells you what they need. More use means more chances to be understood.`}
              weeks={weeks}
              chartLabel="Talk uses per week"
              series={[{ key: "talk", label: "Talk uses", values: talk, color: "hsl(var(--primary))" }]}
              sources={[{ metric: "talk_uses" }]}
            />
            <ProgressArea
              title="Hard moments"
              sentence={hardMomentsSentence(...thisAndLast(hard), high[last] ?? 0)}
              extra={[tabletHardMomentsSentence(name, ...thisAndLast(reported)), topTag ? `Most often tagged: ${topTag}.` : null]}
              sources={[{ metric: "hard_moments_logged", missingNote: true }, { metric: "hard_moments_said" }]}
              why="Seeing when hard moments happen, and what comes before them, helps you and your BCBA plan for them."
              weeks={weeks}
              chartLabel="Hard moments per week, logged and said on the tablet"
              series={[
                { key: "other", label: "Logged", values: hard.map((n, i) => n - (high[i] ?? 0)), color: "hsl(var(--primary))" },
                { key: "high", label: "Logged, high intensity", values: high, color: "#d97706" },
                { key: "reported", label: "Said on the tablet", values: reported, color: "#7c3aed" },
              ]}
              totals={hard.map((n, i) => n + (reported[i] ?? 0))}
            />
            <ProgressArea
              title="Calm breaks"
              sentence={calmBreakSentence(name, ...thisAndLast(calm))}
              why={`The calm break gives ${name} a way to settle before a moment gets hard.`}
              weeks={weeks}
              chartLabel="Calm breaks per week"
              series={[{ key: "calm", label: "Calm breaks", values: calm, color: "hsl(var(--primary))" }]}
              sources={[{ metric: "calm_breaks" }]}
            />
            <ProgressArea
              title="Asking for support"
              sentence={supportSentence(name, supportThisWeek)}
              why={`Each request is ${name} telling you what they need with the tablet, in words you can act on.`}
              weeks={weeks}
              chartLabel="Requests for help, a break, more time, or to stop, per week"
              series={[{ key: "support", label: "Requests", values: supportTotals, color: "hsl(var(--primary))" }]}
              sources={[{ metric: "support_requests" }]}
            />
          </>
        )}
      </div>
    </DashboardLayout>
  );
}

function ProgressArea({
  title,
  sentence,
  extra,
  sources,
  why,
  weeks,
  chartLabel,
  series,
  totals,
}: {
  title: string;
  sentence: string;
  /** Further sentences, one paragraph each; null entries are skipped. */
  extra?: Array<string | null>;
  /** Package 5: where each number comes from (shared metric definitions); missingNote adds the "not everything" line. */
  sources: Array<{ metric: MetricId; missingNote?: boolean }>;
  why: string;
  weeks: readonly ProgressWeek[];
  chartLabel: string;
  series: Series[];
  /** Per-week totals for the chart's description when the bars are stacked. */
  totals?: number[];
}) {
  const labels = weeks.map((w) => format(parseISO(w.weekStart), "MMM d"));
  const data = labels.map((label, i) => ({ label, ...Object.fromEntries(series.map((s) => [s.key, s.values[i] ?? 0])) }));
  const sums = totals ?? labels.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0));
  const description = `${chartLabel}: ${labels.map((label, i) => `${label}: ${sums[i]}`).join(", ")}`;

  return (
    <section className="rounded-2xl border bg-card p-6 shadow-sm">
      <h2 className="text-lg font-semibold font-display">{title}</h2>
      <p className="mt-2 text-base text-foreground">{sentence}</p>
      {(extra ?? []).filter((line): line is string => Boolean(line)).map((line) => (
        <p key={line} className="mt-1 text-sm text-foreground">
          {line}
        </p>
      ))}
      <p className="mt-2 text-sm text-muted-foreground">Why it matters: {why}</p>
      {sources.map((s) => (
        <MetricSource key={s.metric} metric={s.metric} window={PROGRESS_WINDOW_LABEL} showMissingNote={s.missingNote} />
      ))}
      <div className="mt-4 h-48 w-full" role="img" aria-label={description}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} />
            <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={32} />
            <Tooltip />
            {series.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} stackId="week" fill={s.color} radius={[4, 4, 0, 0]} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
