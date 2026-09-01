import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type ChildProfileResponse, type ChildProfileUpdateInput } from "@shared/routes";
import { apiFetch, ApiError } from "@/lib/apiFetch";

function childProfileQueryKey(childId?: number | null) {
  return ["childProfile", childId ?? null] as const;
}

export function useChildProfile(childId?: number | null) {
  return useQuery({
    queryKey: childProfileQueryKey(childId),
    queryFn: async () => {
      // Do not redirect on 401: this hook runs from ThemeSync on public routes (/,
      // /login, /signup). Redirecting to /login while already there caused a reload loop
      // and a flood of API requests.
      const qs =
        childId != null
          ? `?${new URLSearchParams({ childId: String(childId) }).toString()}`
          : "";
      const res = await fetch(`${api.childProfile.get.path}${qs}`, { credentials: "include" });
      if (res.status === 401) return null;
      if (res.status === 404) return null;
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const message =
          typeof body === "object" && body && "message" in body && typeof (body as { message?: string }).message === "string"
            ? (body as { message: string }).message
            : `Request failed: ${res.status}`;
        throw new Error(message);
      }
      const data = await res.json();
      return api.childProfile.get.responses[200].parse(data);
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

export function useUpdateChildProfile() {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: async (updates: ChildProfileUpdateInput & { childId?: number }) => {
      const validated = api.childProfile.update.input.parse(updates);
      try {
        const data = await apiFetch<unknown>(api.childProfile.update.path, {
        method: api.childProfile.update.method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(validated),
        on401: "redirect",
        });
        return api.childProfile.update.responses[200].parse(data);
      } catch (e) {
        // Preserve validation messages when server returns structured 400s
        if (e instanceof ApiError && e.status === 400) {
          throw new Error(e.message || "Invalid profile update");
        }
        throw e instanceof Error ? e : new Error("Failed to update profile");
      }
    },
    onMutate: async (updates) => {
      const childId = (updates as { childId?: number }).childId ?? null;
      const queryKey = childProfileQueryKey(childId);
      await queryClient.cancelQueries({ queryKey });
      const previous = queryClient.getQueryData<ChildProfileResponse | null>(queryKey);

      if (previous) {
        queryClient.setQueryData(queryKey, {
          ...previous,
          ...updates,
          sensoryPreferences:
            (updates as any).sensoryPreferences ?? previous.sensoryPreferences ?? null,
        });
      }

      return { previous, queryKey };
    },
    onError: (_err, _updates, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(context.queryKey, context.previous);
      }
    },
    onSettled: (_data, _error, updates) => {
      const childId = (updates as { childId?: number } | undefined)?.childId ?? null;
      queryClient.invalidateQueries({ queryKey: childProfileQueryKey(childId) });
      queryClient.invalidateQueries({ queryKey: ["adaptiveState", childId] });
    },
  });
}
