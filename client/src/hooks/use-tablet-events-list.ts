import { useQuery } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";
import { isAacViaService } from "@/lib/aac/viaService";
import type { TabletEvent, TabletEventType } from "@shared/schema";

export function useTabletEventsList(
  childId?: number | null,
  opts?: { eventType?: TabletEventType; limit?: number },
) {
  const cid = childId ?? null;
  const limit = opts?.limit ?? 50;
  const eventType = opts?.eventType;

  return useQuery({
    queryKey: ["tabletEventsList", cid, limit, eventType],
    queryFn: async () => {
      const params = new URLSearchParams({
        childId: String(cid),
        limit: String(limit),
        offset: "0",
      });
      if (eventType) params.set("eventType", eventType);
      const base = isAacViaService() ? "/api/aac/v1/tablet-events" : api.tabletEvents.list.path;
      const path = `${base}?${params}`;
      return apiFetch<TabletEvent[]>(path);
    },
    enabled: cid != null,
  });
}
