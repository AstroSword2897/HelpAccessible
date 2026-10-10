import { Link } from "wouter";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useSessionLogs } from "@/hooks/use-session-logs";
import { useActiveChild } from "@/hooks/use-active-child";
import { format } from "date-fns";
import { MessageSquare, Star, Gamepad2, AlertCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTabletEventsList } from "@/hooks/use-tablet-events-list";
import { BehaviorRecommendationsCard } from "@/components/dashboard/BehaviorRecommendationsCard";
import {
  type ActivityFamily,
  describeSessionLog,
  formatResponseTime,
  formatTabletEvent,
  labelForOutcome,
  matchesActivityFamily,
} from "@/lib/activityLogCopy";

const FILTERS: { id: ActivityFamily; label: string }[] = [
  { id: "all", label: "All" },
  { id: "talk", label: "Talk" },
  { id: "learn", label: "Learn" },
  { id: "play", label: "Play" },
];

export default function Logs() {
  const PAGE_SIZE = 50;
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const [page, setPage] = useState(0);
  const [family, setFamily] = useState<ActivityFamily>("all");
  const offset = page * PAGE_SIZE;
  const { data: logs, isLoading } = useSessionLogs({ childId: activeChildId, limit: PAGE_SIZE, offset });

  useEffect(() => {
    setPage(0);
  }, [activeChildId]);

  useEffect(() => {
    setPage(0);
  }, [family]);

  const filteredLogs = useMemo(
    () => (logs ?? []).filter((log) => matchesActivityFamily(log.eventType, family)),
    [logs, family],
  );

  const hasPrev = page > 0;
  const hasNext = (logs?.length ?? 0) === PAGE_SIZE;
  const rangeLabel = useMemo(() => {
    const start = offset + 1;
    const end = offset + (logs?.length ?? 0);
    return end >= start ? `${start}–${end}` : "0";
  }, [logs?.length, offset]);

  const { data: tabletEvents } = useTabletEventsList(activeChildId, {
    limit: 30,
  });

  const getIcon = (type: string) => {
    if (type === "communication") return <MessageSquare className="w-4 h-4 text-blue-500" />;
    if (type.includes("prompt")) return <Star className="w-4 h-4 text-yellow-500" />;
    if (type.includes("game")) return <Gamepad2 className="w-4 h-4 text-purple-500" />;
    return <AlertCircle className="w-4 h-4 text-gray-500" />;
  };

  const childName = activeChild?.name ?? "the active child";

  return (
    <DashboardLayout>
      <div className="mb-8 flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-foreground">Analytics</h1>
          <p className="text-muted-foreground mt-1">
            What to do next for {childName}, then everything they did on the tablet.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <label className="flex flex-col gap-2 text-sm text-muted-foreground min-w-56">
            <span>Child</span>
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
          <div className="flex items-center justify-between sm:justify-end gap-3">
            <span className="text-sm text-muted-foreground">Showing {rangeLabel}</span>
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
      </div>

      {/* Recommendations come first on Analytics, before the activity logs. */}
      <BehaviorRecommendationsCard activeChildId={activeChildId} />

      <h2 className="text-2xl font-display font-bold text-foreground mb-1">Activity Logs</h2>
      <p className="text-muted-foreground mb-4">
        What {childName} said on Talk, practiced in Learn, and did in Play.
      </p>

      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Filter by activity type">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFamily(f.id)}
            aria-pressed={family === f.id}
            className={`rounded-full px-3 py-1.5 text-sm font-medium border transition-colors ${
              family === f.id
                ? "bg-primary text-primary-foreground border-primary"
                : "bg-card text-foreground border-border hover:bg-muted"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="mb-6 bg-card border rounded-2xl shadow-sm p-6">
        <h2 className="text-lg font-semibold mb-1">Recent tablet activity</h2>
        <p className="text-sm text-muted-foreground mb-4">
          Latest taps, mode changes, Learn, and Play events from the child tablet.
        </p>
        {!tabletEvents || tabletEvents.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No tablet activity yet. Open the child tablet and use Talk, Learn, or Play to see events here.
          </p>
        ) : (
          <ul className="space-y-3 text-sm">
            {tabletEvents.map((event) => {
              const formatted = formatTabletEvent(event);
              return (
                <li
                  key={event.id}
                  className="flex flex-col sm:flex-row sm:justify-between sm:items-start gap-1 border-b border-border/40 pb-3 last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-foreground">{formatted.label}</p>
                    <p className="text-muted-foreground">{formatted.description}</p>
                  </div>
                  <span className="text-muted-foreground shrink-0 text-xs sm:text-sm">
                    {event.occurredAt ? format(new Date(event.occurredAt), "MMM d · h:mm a") : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="bg-card border rounded-2xl shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b bg-muted/30">
          <h2 className="text-lg font-semibold">Activity history</h2>
          <p className="text-sm text-muted-foreground">
            Caregiver-visible session history for Talk, Learn, and Play.
          </p>
        </div>
        {isLoading ? (
          <div className="p-8 flex justify-center">
            <div className="animate-spin w-8 h-8 border-2 border-primary rounded-full" />
          </div>
        ) : !logs || logs.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground">
            <p className="text-base font-medium text-foreground">
              No activity logs yet for {activeChild?.name ?? "this child"}.
            </p>
            <p className="mt-2 text-sm">
              Open the child tablet and use Talk, Learn, or Play — or run a skill assessment — to build a history here.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link
                href="/child"
                className="rounded-2xl bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90"
              >
                Open tablet
              </Link>
              <Link
                href="/assessment"
                className="rounded-2xl border border-border px-4 py-2 font-medium text-foreground hover:bg-muted"
              >
                Run assessment
              </Link>
            </div>
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            No {family === "all" ? "" : `${FILTERS.find((f) => f.id === family)?.label ?? family} `}
            activities on this page. Try another filter or page.
          </div>
        ) : (
          <ul className="divide-y">
            {filteredLogs.map((log) => {
              const { title, subtitle } = describeSessionLog(log);
              const responseTime = formatResponseTime(log.responseTimeMs);
              const outcome = labelForOutcome(log.isCorrect);
              const showOutcomeBadge = log.isCorrect !== null;
              return (
                <li
                  key={log.id}
                  className="px-4 sm:px-6 py-4 hover:bg-muted/30 transition-colors flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4"
                >
                  <div className="sm:w-36 shrink-0 text-sm text-muted-foreground whitespace-nowrap">
                    {log.createdAt ? format(new Date(log.createdAt), "MMM d · h:mm a") : "Unknown time"}
                  </div>
                  <div className="flex gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 rounded-full bg-muted flex items-center justify-center shrink-0">
                      {getIcon(log.eventType)}
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="font-medium text-foreground">{title}</p>
                      {/* Keep machine id available for tests/a11y but not as the primary title */}
                      <span className="sr-only">event type {log.eventType}</span>
                      {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {showOutcomeBadge ? (
                          <span
                            className={`px-2 py-0.5 text-xs rounded-full font-medium ${
                              log.isCorrect
                                ? "bg-green-100 text-green-800"
                                : "bg-amber-100 text-amber-900"
                            }`}
                          >
                            {outcome}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">{outcome}</span>
                        )}
                        {responseTime ? (
                          <span className="text-xs text-muted-foreground">{responseTime}</span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </DashboardLayout>
  );
}
