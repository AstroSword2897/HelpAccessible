import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Activity, AudioLines, Clock3, ShieldAlert, TrendingUp, Waves } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useVoiceAnalyticsEvents, useVoiceAnalyticsSummary } from "@/hooks/use-voice-analytics";
import { useActiveChild } from "@/hooks/use-active-child";
import { Link } from "wouter";

function pct(success: number, total: number): string {
  if (total <= 0) return "0%";
  return `${Math.round((success / total) * 100)}%`;
}

export default function VoiceAnalytics() {
  const PAGE_SIZE = 25;
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const [page, setPage] = useState(0);
  const offset = page * PAGE_SIZE;
  const { data: summary, isLoading: summaryLoading } = useVoiceAnalyticsSummary(activeChildId);
  const { data: events, isLoading: eventsLoading } = useVoiceAnalyticsEvents({
    childId: activeChildId,
    limit: PAGE_SIZE,
    offset,
  });

  useEffect(() => {
    setPage(0);
  }, [activeChildId]);

  const hasPrev = page > 0;
  const hasNext = (events?.length ?? 0) === PAGE_SIZE;
  const rangeLabel = useMemo(() => {
    const start = offset + 1;
    const end = offset + (events?.length ?? 0);
    return end >= start ? `${start}–${end}` : "0";
  }, [events?.length, offset]);

  const childVoiceSummary = summary?.childVoiceSummary;
  const systemHealthSummary = summary?.systemHealthSummary;

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-display font-bold text-foreground">Voice Analytics</h1>
            <p className="text-muted-foreground max-w-3xl">
              Privacy-safe telemetry for voice enrollment and TTS reliability. No raw text, phrase content, or voice audio is shown here.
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

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            {
              title: "Sample status",
              value: childVoiceSummary?.sampleEnrolled ? "Enrolled" : "Not enrolled",
              description: activeChild ? `${activeChild.name}'s current voice sample state` : "Current child voice sample state",
              icon: AudioLines,
            },
            {
              title: "TTS requests",
              value: String(childVoiceSummary?.requestCount ?? 0),
              description: `Success rate ${pct(childVoiceSummary?.successCount ?? 0, childVoiceSummary?.requestCount ?? 0)}`,
              icon: Activity,
            },
            {
              title: "Fallbacks",
              value: String(childVoiceSummary?.fallbackCount ?? 0),
              description: "Buffered fallback after stream issues",
              icon: Waves,
            },
            {
              title: "Server latency",
              value: childVoiceSummary?.serverLatencyP50Ms != null ? `${childVoiceSummary.serverLatencyP50Ms} ms` : "n/a",
              description: childVoiceSummary?.serverLatencyP95Ms != null ? `p95 ${childVoiceSummary.serverLatencyP95Ms} ms` : "No server samples yet",
              icon: Clock3,
            },
          ].map((card) => (
            <div key={card.title} className="rounded-2xl border bg-card p-5 shadow-sm ring-1 ring-border/50">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-sm text-muted-foreground">{card.title}</div>
                  <div className="mt-2 text-2xl font-semibold text-foreground">{summaryLoading ? "…" : card.value}</div>
                </div>
                <div className="rounded-lg bg-primary/10 p-2">
                  <card.icon className="h-5 w-5 text-primary" />
                </div>
              </div>
              <div className="mt-3 text-sm text-muted-foreground">{card.description}</div>
            </div>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-[2fr,1fr]">
          <div className="rounded-2xl border bg-card shadow-sm ring-1 ring-border/50 overflow-hidden">
            <div className="border-b bg-muted/30 px-6 py-4 flex items-center justify-between gap-4">
              <div>
                <h2 className="font-semibold text-lg">Recent voice events</h2>
                <p className="text-sm text-muted-foreground">
                  {activeChild ? `${activeChild.name}: ` : ""}showing {rangeLabel}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!hasPrev}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  className="px-3 py-2 rounded-xl border bg-card text-sm font-medium disabled:opacity-50"
                >
                  Prev
                </button>
                <button
                  type="button"
                  disabled={!hasNext}
                  onClick={() => setPage((p) => p + 1)}
                  className="px-3 py-2 rounded-xl border bg-card text-sm font-medium disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
            {eventsLoading ? (
              <div className="p-8 flex justify-center"><div className="animate-spin w-8 h-8 border-2 border-primary rounded-full"></div></div>
            ) : !events || events.length === 0 ? (
              <div className="p-8 text-center text-muted-foreground">
                <p className="text-base font-medium text-foreground">No voice telemetry events yet.</p>
                <p className="mt-2 text-sm">
                  Enable voice features in Configuration, confirm caregiver consent, and use the Speak action on the child tablet to
                  generate privacy-safe telemetry here.
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <Link href="/dashboard/config" className="rounded-2xl bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">
                    Open configuration
                  </Link>
                  <Link href="/child" className="rounded-2xl border border-border px-4 py-2 font-medium text-foreground hover:bg-muted">
                    Open tablet
                  </Link>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-muted/50 border-b">
                      <th className="px-6 py-4 text-sm font-semibold">Time</th>
                      <th className="px-6 py-4 text-sm font-semibold">Event</th>
                      <th className="px-6 py-4 text-sm font-semibold">Provider</th>
                      <th className="px-6 py-4 text-sm font-semibold">Latency</th>
                      <th className="px-6 py-4 text-sm font-semibold">Failure code</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {events.map((event) => (
                      <tr key={event.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-6 py-4 text-sm text-muted-foreground whitespace-nowrap">
                          {event.createdAt ? format(new Date(event.createdAt), "MMM d, h:mm:ss a") : "Unknown"}
                        </td>
                        <td className="px-6 py-4 text-sm font-medium">{event.eventType.replaceAll("_", " ")}</td>
                        <td className="px-6 py-4 text-sm">{event.provider}</td>
                        <td className="px-6 py-4 text-sm">{event.latencyMs != null ? `${event.latencyMs} ms` : "—"}</td>
                        <td className="px-6 py-4 text-sm text-muted-foreground">{event.failureCode ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border bg-card p-6 shadow-sm ring-1 ring-border/50 space-y-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">System health</h2>
            </div>
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Completed proxy requests</span>
                <span className="font-medium">{systemHealthSummary?.requestCompletedCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Provider unavailable</span>
                <span className="font-medium">{systemHealthSummary?.providerUnavailableCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Upstream failures</span>
                <span className="font-medium">{systemHealthSummary?.upstreamFailureCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Consent-blocked attempts</span>
                <span className="font-medium">{systemHealthSummary?.consentBlockedCount ?? 0}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-muted-foreground">Stream failures</span>
                <span className="font-medium">{systemHealthSummary?.streamFailedCount ?? 0}</span>
              </div>
            </div>
            <div className="rounded-xl border bg-muted/20 p-4 text-sm text-muted-foreground">
              <div className="font-medium text-foreground flex items-center gap-2 mb-2">
                <TrendingUp className="h-4 w-4 text-primary" /> Provider split
              </div>
              <div>Browser: {childVoiceSummary?.providerCounts.browser ?? 0}</div>
              <div>Server: {childVoiceSummary?.providerCounts.server ?? 0}</div>
              <div>Unknown: {childVoiceSummary?.providerCounts.unknown ?? 0}</div>
              <div className="mt-3">
                Last child event: {childVoiceSummary?.lastEventAt ? format(new Date(childVoiceSummary.lastEventAt), "MMM d, h:mm a") : "n/a"}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm text-slate-700 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200">
              This dashboard shows privacy-safe operational telemetry only. It does not surface raw spoken phrases or stored audio.
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
