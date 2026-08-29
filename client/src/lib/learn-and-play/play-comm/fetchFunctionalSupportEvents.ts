import { api } from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export interface PlayCommFunctionalSupportEventView {
  id: string;
  childId: number;
  sessionId: string;
  contextId: string | null;
  responseId: string;
  modality: string;
  initiatedBy: "child" | "partner_assisted";
  occurredAt: string;
}

export async function fetchLatestFunctionalSupportEvents(
  childId: number,
  limit = 20,
): Promise<PlayCommFunctionalSupportEventView[]> {
  const qs = new URLSearchParams({ childId: String(childId), limit: String(limit) });
  const body = await apiFetch<{ events?: PlayCommFunctionalSupportEventView[] }>(
    `${api.playComm.listFunctionalSupportEvents.path}?${qs}`,
    { on401: "throw" },
  );
  return body.events ?? [];
}
