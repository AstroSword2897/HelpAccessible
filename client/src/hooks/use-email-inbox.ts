import { useQuery } from "@tanstack/react-query";
import {
  api,
  buildUrl,
  type EmailInboxDetailResponse,
  type EmailInboxListResponse,
} from "@shared/routes";
import { apiFetch } from "@/lib/apiFetch";

export function useEmailTestInbox(limit = 25) {
  return useQuery({
    queryKey: ["emailTestInbox", limit],
    queryFn: async () => {
      const qs = new URLSearchParams({ limit: String(limit) }).toString();
      const data = await apiFetch<unknown>(`${api.email.testInboxList.path}?${qs}`, { on401: "redirect" });
      return api.email.testInboxList.responses[200].parse(data);
    },
    staleTime: 15 * 1000,
    retry: 1,
  });
}

export function useEmailTestInboxMessage(messageId?: number | null) {
  return useQuery({
    queryKey: ["emailTestInboxMessage", messageId ?? null],
    queryFn: async () => {
      const url = buildUrl(api.email.testInboxDetail.path, { id: messageId as number });
      const data = await apiFetch<unknown>(url, { on401: "redirect" });
      return api.email.testInboxDetail.responses[200].parse(data);
    },
    enabled: messageId != null,
    staleTime: 15 * 1000,
    retry: 1,
  });
}

export type { EmailInboxListResponse, EmailInboxDetailResponse };
