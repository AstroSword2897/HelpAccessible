import { Link } from "wouter";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useSessionLogs } from "@/hooks/use-session-logs";
import { useActiveChild } from "@/hooks/use-active-child";
import { format } from "date-fns";
import { MessageSquare, Star, Gamepad2, AlertCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTabletEventsList } from "@/hooks/use-tablet-events-list";
import { getAacBoard } from "@shared/communicationBoards";

export default function Logs() {
  const PAGE_SIZE = 50;
  const { children, activeChildId, activeChild, setActiveChildId } = useActiveChild();
  const [page, setPage] = useState(0);
  const offset = page * PAGE_SIZE;
  const { data: logs, isLoading } = useSessionLogs({ childId: activeChildId, limit: PAGE_SIZE, offset });

  useEffect(() => {
    setPage(0);
  }, [activeChildId]);

  const hasPrev = page > 0;
  const hasNext = (logs?.length ?? 0) === PAGE_SIZE;
  const rangeLabel = useMemo(() => {
    const start = offset + 1;
    const end = offset + (logs?.length ?? 0);
    return end >= start ? `${start}–${end}` : "0";
  }, [logs?.length, offset]);

  const { data: tabletTaps } = useTabletEventsList(activeChildId, {
    eventType: "communication_tap",
    limit: 20,
  });

  function formatTabletTap(payload: Record<string, unknown> | null | undefined): string {
    if (!payload) return "Communication";
    const boardId = typeof payload.boardId === "string" ? payload.boardId : undefined;
    const text = typeof payload.text === "string" ? payload.text : undefined;
    const intent = typeof payload.intent === "string" ? payload.intent : undefined;
    const boardTitle = boardId ? getAacBoard(boardId)?.title ?? boardId : undefined;
    if (boardTitle && text) return `${boardTitle}: ${text}`;
    if (intent && text) return `Core Talk: ${text}`;
    return text ?? intent ?? "Communication";
  }

  const getIcon = (type: string) => {
    if (type === 'communication') return <MessageSquare className="w-4 h-4 text-blue-500" />;
    if (type.includes('prompt')) return <Star className="w-4 h-4 text-yellow-500" />;
    if (type.includes('game')) return <Gamepad2 className="w-4 h-4 text-purple-500" />;
    return <AlertCircle className="w-4 h-4 text-gray-500" />;
  };

  return (
    <DashboardLayout>
      <div className="mb-8 flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4">
        <div>
          <h1 className="text-3xl font-display font-bold text-foreground">Activity Logs</h1>
          <p className="text-muted-foreground mt-1">
            History of AAC communications, ABA lesson responses, and game rounds for {activeChild?.name ?? "the active child"}.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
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

      {tabletTaps && tabletTaps.length > 0 && (
        <div className="mb-6 bg-card border rounded-2xl shadow-sm p-6">
          <h2 className="text-lg font-semibold mb-2">Recent board taps</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Structured communication taps from the child tablet board packs.
          </p>
          <ul className="space-y-2 text-sm">
            {tabletTaps.slice(0, 10).map((tap) => (
              <li key={tap.id} className="flex justify-between gap-4 border-b border-border/40 pb-2 last:border-0">
                <span className="text-foreground font-medium">
                  {formatTabletTap(tap.payload as Record<string, unknown>)}
                </span>
                <span className="text-muted-foreground shrink-0">
                  {tap.occurredAt ? format(new Date(tap.occurredAt), "MMM d, h:mm a") : "—"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-card border rounded-2xl shadow-sm overflow-hidden">
        {isLoading ? (
          <div className="p-8 flex justify-center"><div className="animate-spin w-8 h-8 border-2 border-primary rounded-full"></div></div>
        ) : !logs || logs.length === 0 ? (
          <div className="p-12 text-center text-muted-foreground">
            <p className="text-base font-medium text-foreground">
              No activity logs yet for {activeChild?.name ?? "this child"}.
            </p>
            <p className="mt-2 text-sm">
              Launch the child tablet, run the assessment, or interact with learning activities to create a visible history here.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/child" className="rounded-2xl bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">
                Open tablet
              </Link>
              <Link href="/assessment" className="rounded-2xl border border-border px-4 py-2 font-medium text-foreground hover:bg-muted">
                Run assessment
              </Link>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-muted/50 border-b">
                  <th className="px-6 py-4 font-semibold text-sm">Time</th>
                  <th className="px-6 py-4 font-semibold text-sm">Event Type</th>
                  <th className="px-6 py-4 font-semibold text-sm">Details</th>
                  <th className="px-6 py-4 font-semibold text-sm">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-6 py-4 text-sm text-muted-foreground whitespace-nowrap">
                      {log.createdAt ? format(new Date(log.createdAt), 'MMM d, h:mm:ss a') : 'Unknown'}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center">
                          {getIcon(log.eventType)}
                        </div>
                        <span className="font-medium capitalize">{log.eventType.replace('_', ' ')}</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {log.details}
                    </td>
                    <td className="px-6 py-4">
                      {log.isCorrect !== null && (
                        <span className={`px-2 py-1 text-xs rounded-full font-medium ${log.isCorrect ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                          {log.isCorrect ? 'Correct' : 'Needs Practice'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}
