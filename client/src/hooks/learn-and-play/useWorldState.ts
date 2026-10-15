import { useQuery, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "@shared/routes";
import { apiFetch, ApiError } from "@/lib/apiFetch";
import type { LapThemeId } from "@shared/learn-and-play";

function queryKey(childId: number | null) {
  return ["learnAndPlayWorldState", childId] as const;
}

/**
 * Every write answers with the whole world state. Writes can overlap (two quick taps), and an older
 * request may answer last, so only the most recently started write may replace the cached state;
 * an older answer triggers a refetch of the server's current state instead.
 */
const latestWriteByChild = new Map<number | null, number>();
let writeSeq = 0;

function beginWrite(childId: number | null): { seq: number } {
  writeSeq += 1;
  latestWriteByChild.set(childId, writeSeq);
  return { seq: writeSeq };
}

function applyWrite(queryClient: QueryClient, childId: number | null, seq: number | undefined, data: unknown) {
  if (seq !== undefined && latestWriteByChild.get(childId) === seq) {
    queryClient.setQueryData(queryKey(childId), data);
  } else {
    void queryClient.invalidateQueries({ queryKey: queryKey(childId) });
  }
}

/** Network errors, timeouts, throttling and 5xx are worth another try; any other 4xx never is. */
function isTemporary(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

const EARN_ATTEMPTS = 4;
const EARN_MAX_DELAY_MS = 8000;

export function useWorldState(childId: number | null) {
  return useQuery({
    queryKey: queryKey(childId),
    enabled: childId != null,
    queryFn: async () => {
      const res = await fetch(`${api.learnAndPlayWorldState.get.path}?childId=${childId}`, {
        credentials: "include",
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new Error(`Request failed: ${res.status}`);
      const data = await res.json();
      return api.learnAndPlayWorldState.get.responses[200].parse(data);
    },
    staleTime: 15 * 1000,
    retry: false,
  });
}

export function useVisitLocation(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (locationId: LapThemeId | null) => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.visit.input.parse({ childId, locationId });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.visit.path, {
        method: api.learnAndPlayWorldState.visit.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        // The child's tablet: an expired session must never navigate away from Talk.
        on401: "throw",
      });
      return api.learnAndPlayWorldState.visit.responses[200].parse(data);
    },
    onMutate: () => beginWrite(childId),
    onSuccess: (data, _vars, context) => applyWrite(queryClient, childId, context?.seq, data),
  });
}

/**
 * The child finished an interaction that earns a collectible (AU-PLAY-05).
 *
 * Sends only the item's identity — never the result of the activity — so nothing about how well
 * the child did can reach the progression ledger.
 */
export function useRecordProgress(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string) => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.progress.input.parse({ childId, itemId });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.progress.path, {
        method: api.learnAndPlayWorldState.progress.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        // The child's tablet: an expired session must never navigate away from Talk.
        on401: "throw",
      });
      return api.learnAndPlayWorldState.progress.responses[200].parse(data);
    },
    // An earned item is retried through temporary failures (earning twice is a no-op on the server).
    retry: (failureCount, error) => failureCount < EARN_ATTEMPTS - 1 && isTemporary(error),
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, EARN_MAX_DELAY_MS),
    onMutate: () => beginWrite(childId),
    onSuccess: (data, _vars, context) => applyWrite(queryClient, childId, context?.seq, data),
    // Still failing: show the server's state rather than anything assumed.
    onError: () => void queryClient.invalidateQueries({ queryKey: queryKey(childId) }),
  });
}

/** The child picked a cosmetic preset. The server refuses it unless the caregiver allows it. */
export function useSetCustomization(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (choice: { optionId: string; valueId: string }) => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.customization.input.parse({
        childId,
        ...choice,
      });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.customization.path, {
        method: api.learnAndPlayWorldState.customization.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        // The child's tablet: an expired session must never navigate away from Talk.
        on401: "throw",
      });
      return api.learnAndPlayWorldState.customization.responses[200].parse(data);
    },
    onMutate: () => beginWrite(childId),
    onSuccess: (data, _vars, context) => applyWrite(queryClient, childId, context?.seq, data),
  });
}

/** Caregiver-only world reset (AU-PLAY-05). Irreversible; never touches trials or stars. */
export function useResetWorld(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.reset.input.parse({ childId });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.reset.path, {
        method: api.learnAndPlayWorldState.reset.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
      });
      return api.learnAndPlayWorldState.reset.responses[200].parse(data);
    },
    onMutate: () => beginWrite(childId),
    onSuccess: (data, _vars, context) => applyWrite(queryClient, childId, context?.seq, data),
  });
}

/**
 * The child finished an interaction that earns a collectible (AU-PLAY-05).
 *
 * Sends only the item's identity — never the result of the activity — so nothing about how well
 * the child did can reach the progression ledger.
 */
export function useRecordProgress(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (itemId: string) => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.progress.input.parse({ childId, itemId });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.progress.path, {
        method: api.learnAndPlayWorldState.progress.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
      });
      return api.learnAndPlayWorldState.progress.responses[200].parse(data);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey(childId), data);
    },
  });
}

/** The child picked a cosmetic preset. The server refuses it unless the caregiver allows it. */
export function useSetCustomization(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (choice: { optionId: string; valueId: string }) => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.customization.input.parse({
        childId,
        ...choice,
      });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.customization.path, {
        method: api.learnAndPlayWorldState.customization.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
      });
      return api.learnAndPlayWorldState.customization.responses[200].parse(data);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey(childId), data);
    },
  });
}

/** Caregiver-only world reset (AU-PLAY-05). Irreversible; never touches trials or stars. */
export function useResetWorld(childId: number | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      if (childId == null) throw new Error("No child selected");
      const validated = api.learnAndPlayWorldState.reset.input.parse({ childId });
      const data = await apiFetch<unknown>(api.learnAndPlayWorldState.reset.path, {
        method: api.learnAndPlayWorldState.reset.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
      });
      return api.learnAndPlayWorldState.reset.responses[200].parse(data);
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey(childId), data);
    },
  });
}
