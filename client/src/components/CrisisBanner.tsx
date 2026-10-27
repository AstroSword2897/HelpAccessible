import { useState, useEffect } from "react";
import { AlertTriangle } from "lucide-react";
import { crisisDeliveryStatusLine } from "@shared/behavior/crisisDeliveryCopy";
import { CRISIS_EMERGENCY_LINE } from "@shared/behavior/crisisCopy";
import { useCrisisEvents, useCrisisTransition } from "@/hooks/use-crisis-events";
import { useToast } from "@/hooks/use-toast";

const severityStyles: Record<string, string> = {
  warning: "border-amber-500/50 bg-amber-500/10",
  urgent: "border-orange-500/60 bg-orange-500/15",
  critical: "border-red-600/70 bg-red-600/15",
};

export function CrisisBanner({ childId }: { childId: number }) {
  const { data } = useCrisisEvents(childId);
  const transition = useCrisisTransition();
  const { toast } = useToast();
  const [handoffTo, setHandoffTo] = useState("");
  const [escalateId, setEscalateId] = useState<number | null>(null);
  const [resolveId, setResolveId] = useState<number | null>(null);
  const [resolutionNote, setResolutionNote] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  // D-4: the server lists the most important alert first; the others stay visible below and can be brought forward.
  const open = data?.open ?? [];
  const primary = open.find((e) => e.id === selectedId) ?? open[0];
  const others = open.filter((e) => e.id !== primary?.id);
  const openIds = open.map((e) => e.id).join(",");

  useEffect(() => {
    // Every alert on screen has been seen, not only the first.
    for (const id of openIds ? openIds.split(",") : []) {
      fetch(`/api/crisis/events/${id}/viewed`, {
        method: "POST",
        credentials: "include",
      }).catch(() => {});
    }
  }, [openIds]);

  if (open.length === 0 || !primary) return null;

  const moreAlerts =
    others.length > 0 ? (
      <div className="mt-3">
        <p className="text-xs font-semibold text-foreground">
          {others.length} more {others.length === 1 ? "alert" : "alerts"}
        </p>
        <ul className="mt-1 flex flex-wrap gap-2">
          {others.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className="rounded-lg bg-card border border-border px-3 py-1.5 text-sm font-medium"
                onClick={() => setSelectedId(e.id)}
              >
                {e.title}
              </button>
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  const isCompact = primary.status === "acknowledged" || primary.status === "escalated";
  const deliveryLine = crisisDeliveryStatusLine(primary.deliverySummary);

  const resolveButton = (
    <button
      type="button"
      className="rounded-lg bg-card border border-border px-3 py-1.5 text-sm font-medium"
      disabled={transition.isPending}
      onClick={() => {
        if (resolveId === primary.id) {
          transition.mutate(
            {
              eventId: primary.id,
              action: "resolve",
              childId,
              body: resolutionNote.trim() ? { resolutionNote: resolutionNote.trim() } : {},
            },
            {
              onSuccess: () => {
                toast({ title: "Resolved", description: "Crisis marked as resolved." });
                setResolveId(null);
                setResolutionNote("");
              },
              onError: (e) =>
                toast({ title: "Failed", description: e.message, variant: "destructive" }),
            },
          );
        } else {
          setResolveId(primary.id);
        }
      }}
    >
      {resolveId === primary.id ? "Confirm resolved" : "Mark resolved"}
    </button>
  );

  if (isCompact) {
    return (
      <div
        className={`mb-6 rounded-xl border px-4 py-3 shadow-sm ${severityStyles[primary.severity] ?? severityStyles.warning}`}
        role="alert"
      >
        <div className="flex flex-wrap items-center gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 text-red-600" aria-hidden />
          <p className="flex-1 min-w-0 text-sm font-semibold text-foreground">{primary.title}</p>
          <div className="flex flex-wrap gap-2">
            {resolveButton}
            {primary.status !== "escalated" && (
              <button
                type="button"
                className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground"
                onClick={() => setEscalateId(escalateId === primary.id ? null : primary.id)}
              >
                Get help
              </button>
            )}
          </div>
        </div>
        {primary.status === "escalated" && (
          <p className="mt-2 text-xs text-muted-foreground ml-8">Escalated — handoff recorded.</p>
        )}
        {deliveryLine && (
          <p className="mt-2 text-xs text-muted-foreground ml-8">{deliveryLine}</p>
        )}
        <p className="mt-2 text-xs font-medium text-foreground ml-8">{CRISIS_EMERGENCY_LINE}</p>
        {moreAlerts && <div className="ml-8">{moreAlerts}</div>}
        {resolveId === primary.id && (
          <div className="mt-3 ml-8">
            <input
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              placeholder="Optional note (what helped?)"
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
            />
          </div>
        )}
        {escalateId === primary.id && primary.status !== "escalated" && (
          <form
            className="mt-3 ml-8 flex flex-col sm:flex-row gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!handoffTo.trim()) return;
              transition.mutate(
                {
                  eventId: primary.id,
                  action: "escalate",
                  childId,
                  body: { handoffTo: handoffTo.trim() },
                },
                {
                  onSuccess: () => {
                    toast({ title: "Escalated", description: "Handoff recorded." });
                    setEscalateId(null);
                    setHandoffTo("");
                  },
                  onError: (err) =>
                    toast({ title: "Failed", description: err.message, variant: "destructive" }),
                },
              );
            }}
          >
            <input
              className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              placeholder="Who are you contacting? (name or role)"
              value={handoffTo}
              onChange={(e) => setHandoffTo(e.target.value)}
            />
            <button
              type="submit"
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              disabled={transition.isPending}
            >
              Escalate
            </button>
          </form>
        )}
      </div>
    );
  }

  return (
    <div
      className={`mb-6 rounded-2xl border p-4 shadow-sm ${severityStyles[primary.severity] ?? severityStyles.warning}`}
      role="alert"
    >
      <div className="flex gap-3">
        <AlertTriangle className="w-6 h-6 shrink-0 text-red-600" aria-hidden />
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-foreground">{primary.title}</p>
          <p className="text-sm text-muted-foreground mt-1">{primary.description}</p>
          {deliveryLine && (
            <p className="text-xs text-muted-foreground mt-2">{deliveryLine}</p>
          )}
          <p className="text-sm font-medium text-foreground mt-2">{CRISIS_EMERGENCY_LINE}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-lg bg-card border border-border px-3 py-1.5 text-sm font-medium"
              disabled={transition.isPending}
              onClick={() => {
                transition.mutate(
                  { eventId: primary.id, action: "acknowledge", childId },
                  {
                    onSuccess: () => toast({ title: "Acknowledged", description: "Alert marked as seen." }),
                    onError: (e) =>
                      toast({ title: "Failed", description: e.message, variant: "destructive" }),
                  },
                );
              }}
            >
              Acknowledge
            </button>
            {resolveButton}
            <button
              type="button"
              className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground"
              onClick={() => setEscalateId(escalateId === primary.id ? null : primary.id)}
            >
              Get help
            </button>
          </div>
          {moreAlerts}
          {resolveId === primary.id && (
            <div className="mt-3">
              <input
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
                placeholder="Optional note (what helped?)"
                value={resolutionNote}
                onChange={(e) => setResolutionNote(e.target.value)}
              />
            </div>
          )}
          {escalateId === primary.id && (
            <form
              className="mt-3 flex flex-col sm:flex-row gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!handoffTo.trim()) return;
                transition.mutate(
                  {
                    eventId: primary.id,
                    action: "escalate",
                    childId,
                    body: { handoffTo: handoffTo.trim() },
                  },
                  {
                    onSuccess: () => {
                      toast({ title: "Escalated", description: "Handoff recorded." });
                      setEscalateId(null);
                      setHandoffTo("");
                    },
                    onError: (err) =>
                      toast({ title: "Failed", description: err.message, variant: "destructive" }),
                  },
                );
              }}
            >
              <input
                className="flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                placeholder="Who are you contacting? (name or role)"
                value={handoffTo}
                onChange={(e) => setHandoffTo(e.target.value)}
              />
              <button
                type="submit"
                className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
                disabled={transition.isPending}
              >
                Escalate
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
