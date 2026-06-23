import { useState, useEffect } from "react";
import { AlertTriangle } from "lucide-react";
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

  const open = data?.open ?? [];
  if (open.length === 0) return null;

  const primary = open[0];

  useEffect(() => {
    if (!primary) return;
    fetch(`/api/crisis/events/${primary.id}/viewed`, {
      method: "POST",
      credentials: "include",
    }).catch(() => {});
  }, [primary?.id]);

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
            <button
              type="button"
              className="rounded-lg bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground"
              onClick={() => setEscalateId(escalateId === primary.id ? null : primary.id)}
            >
              Get help
            </button>
          </div>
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
