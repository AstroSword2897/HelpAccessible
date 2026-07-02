import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

export type CrisisDeliverySummary = {
  inApp: "pending" | "delivered";
  email: "pending" | "delivered" | "failed" | "failed_permanent" | "not_configured";
};

export type CrisisEventItem = {
  id: number;
  childId: number;
  triggerType: string;
  severity: "warning" | "urgent" | "critical";
  status: string;
  title: string;
  description: string;
  firedAt: string;
  deliverySummary?: CrisisDeliverySummary;
};

export type CrisisEventsResponse = {
  schemaVersion: string;
  childId: number;
  open: CrisisEventItem[];
  recent: CrisisEventItem[];
};

export function useCrisisEvents(childId?: number | null) {
  const cid = childId ?? null;
  return useQuery({
    queryKey: ["crisisEvents", cid],
    queryFn: async () => {
      const params = new URLSearchParams({ childId: String(cid) });
      const res = await fetch(`/api/crisis/events?${params}`, { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load crisis events");
      return (await res.json()) as CrisisEventsResponse;
    },
    enabled: cid != null,
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

export function useTriggerSos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { childId?: number; note?: string }) => {
      const res = await fetch("/api/crisis/sos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: { message?: string }; message?: string };
        throw new Error(json.error?.message ?? json.message ?? "SOS failed");
      }
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["crisisEvents", vars.childId ?? null] });
    },
  });
}

export function useCrisisTransition() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: {
      eventId: number;
      action: "acknowledge" | "escalate" | "resolve";
      body?: Record<string, unknown>;
      childId?: number;
    }) => {
      const res = await fetch(`/api/crisis/events/${args.eventId}/${args.action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(args.body ?? {}),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
        throw new Error(json.error?.message ?? "Request failed");
      }
      return res.json();
    },
    onSuccess: (_d, vars) => {
      qc.invalidateQueries({ queryKey: ["crisisEvents", vars.childId ?? null] });
    },
  });
}
