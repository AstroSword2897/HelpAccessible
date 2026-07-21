import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { Activity, AudioLines, Clock3, ShieldAlert, TrendingUp, Waves } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useVoiceAnalyticsEvents, useVoiceAnalyticsSummary } from "@/hooks/use-voice-analytics";
import { useActiveChild } from "@/hooks/use-active-child";
import { Link } from "wouter";
import { humanizeVoiceUiAction } from "@/lib/voiceTts";
import type { VoiceUsageEvent } from "@shared/schema";

function pct(success: number, total: number): string {
  if (total <= 0) return "0%";
  return `${Math.round((success / total) * 100)}%`;
}

function humanizeFailureCode(code: string): string {
  const map: Record<string, string> = {
    browser_tts_failed: "Browser speech failed",
    server_tts_failed: "Server voice failed",
    stream_decode_failed: "Stream audio decode failed",
    voice_service_not_configured: "Voice service not configured",
    enroll_fetch_failed: "Enrollment upstream failed",
  };
  return map[code] ?? code.replaceAll("_", " ");
}

function providerLabel(provider: string): string {
  if (provider === "browser") return "Device speech";
  if (provider === "server") return "Cloned voice (server)";
  return "Unknown";
}

function latencyScopeLabel(_provider: string): string {
  return "time to first sound";
}

type DisplayRow = {
  id: number;
  at: Date | string | null;
  label: string;
  source: string;
  status: "succeeded" | "failed" | "pending" | "info";
  provider: string;
  latencyMs: number | null;
  detail: string | null;
};

function rowFromEvent(
  ev: VoiceUsageEvent,
  overrides: Partial<DisplayRow> & Pick<DisplayRow, "status" | "label">,
  req?: VoiceUsageEvent | null,
): DisplayRow {
  return {
    id: ev.id,
    at: overrides.at ?? ev.createdAt ?? req?.createdAt ?? null,
    label: overrides.label,
    source: overrides.source ?? humanizeVoiceUiAction(req?.uiActionId ?? ev.uiActionId),
    status: overrides.status,
    provider: overrides.provider ?? ev.provider ?? req?.provider ?? "unknown",
    latencyMs: overrides.latencyMs !== undefined ? overrides.latencyMs : (ev.latencyMs ?? null),
    detail: overrides.detail !== undefined
      ? overrides.detail
      : ev.failureCode
        ? humanizeFailureCode(ev.failureCode)
        : null,
  };
}

/** Collapse tts_requested + result into one speak row (newest-first input/output). */
export function collapseVoiceEvents(events: VoiceUsageEvent[]): DisplayRow[] {
  const chrono = [...events].reverse();
  const rows: DisplayRow[] = [];
  let pendingRequest: VoiceUsageEvent | null = null;

  const flushPending = () => {
    if (!pendingRequest) return;
    rows.push(
      rowFromEvent(pendingRequest, {
        label: "Speak",
        status: "pending",
        detail: "No result recorded",
        latencyMs: null,
      }),
    );
    pendingRequest = null;
  };

  for (const ev of chrono) {
    if (ev.eventType === "tts_requested") {
      flushPending();
      pendingRequest = ev;
      continue;
    }

    if (ev.eventType === "tts_succeeded" || ev.eventType === "tts_failed") {
      const req = pendingRequest;
      pendingRequest = null;
      rows.push(
        rowFromEvent(
          ev,
          {
            label: "Speak",
            status: ev.eventType === "tts_succeeded" ? "succeeded" : "failed",
            source: humanizeVoiceUiAction(req?.uiActionId ?? ev.uiActionId),
            provider: ev.provider || req?.provider || "unknown",
          },
          req,
        ),
      );
      continue;
    }

    flushPending();

    if (ev.eventType === "fallback_used") {
      rows.push(
        rowFromEvent(ev, {
          label: "Fallback",
          status: "info",
          detail: ev.failureCode ? humanizeFailureCode(ev.failureCode) : "Used fallback path",
        }),
      );
      continue;
    }

    if (ev.eventType === "voice_sample_enrolled") {
      rows.push(rowFromEvent(ev, { label: "Voice enrolled", status: "info", latencyMs: null, detail: null }));
      continue;
    }

    if (ev.eventType === "voice_sample_removed") {
      rows.push(rowFromEvent(ev, { label: "Voice removed", status: "info", latencyMs: null, detail: null }));
    }
  }

  flushPending();
  return rows.reverse();
}

function StatusBadge({ status }: { status: DisplayRow["status"] }) {
  const styles =
    status === "succeeded"
      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/20"
      : status === "failed"
        ? "bg-destructive/10 text-destructive border-destructive/20"
        : status === "pending"
          ? "bg-amber-500/10 text-amber-800 dark:text-amber-200 border-amber-500/20"
          : "bg-muted text-muted-foreground border-border";
  const text =
    status === "succeeded"
      ? "Succeeded"
      : status === "failed"
        ? "Failed"
        : status === "pending"
          ? "Pending"
          : "Info";
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${styles}`}>
      {text}
    </span>
  );
}

export default function VoiceAnalytics() {
  const PAGE_SIZE = 40;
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

  const displayRows = useMemo(() => collapseVoiceEvents(events ?? []), [events]);

  const hasPrev = page > 0;
  const hasNext = (events?.length ?? 0) === PAGE_SIZE;
  const rangeLabel = useMemo(() => {
    if (displayRows.length === 0) return "0";
    return `${displayRows.length} speak attempts`;
  }, [displayRows.length]);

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
                <h2 className="font-semibold text-lg">Speak activity</h2>
                <p className="text-sm text-muted-foreground">
                  {activeChild ? `${activeChild.name}: ` : ""}
                  {rangeLabel}
                  <span className="text-muted-foreground/80">
                    {" "}
                    · duration is time-to-first-audio (not full phrase length)
                  </span>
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
                      <th className="px-6 py-4 text-sm font-semibold">Triggered by</th>
                      <th className="px-6 py-4 text-sm font-semibold">Status</th>
                      <th className="px-6 py-4 text-sm font-semibold">Voice path</th>
                      <th className="px-6 py-4 text-sm font-semibold">
                        Latency
                        <span className="block text-xs font-normal text-muted-foreground">to first sound</span>
                      </th>
                      <th className="px-6 py-4 text-sm font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {displayRows.map((row) => (
                      <tr key={row.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-6 py-4 text-sm text-muted-foreground whitespace-nowrap">
                          {row.at ? format(new Date(row.at), "MMM d, h:mm:ss a") : "Unknown"}
                        </td>
                        <td className="px-6 py-4 text-sm font-medium">{row.source}</td>
                        <td className="px-6 py-4"><StatusBadge status={row.status} /></td>
                        <td className="px-6 py-4 text-sm">{providerLabel(row.provider)}</td>
                        <td className="px-6 py-4 text-sm">
                          {row.latencyMs != null ? (
                            <div>
                              <div className="tabular-nums font-medium">{row.latencyMs} ms</div>
                              <div className="text-xs text-muted-foreground">{latencyScopeLabel(row.provider)}</div>
                            </div>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-6 py-4 text-sm text-muted-foreground">{row.detail ?? "—"}</td>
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
