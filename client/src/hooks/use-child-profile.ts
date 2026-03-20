import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type ChildProfileResponse, type ChildProfileUpdateInput } from "@shared/routes";
import { apiFetch, ApiError } from "@/lib/apiFetch";

const CHILD_PROFILE_QUERY_KEY = ["childProfile"] as const;

export function useChildProfile() {
  return useQuery({
    queryKey: CHILD_PROFILE_QUERY_KEY,
    queryFn: async () => {
      // Do not redirect on 401: this hook runs from ThemeSync on public routes (/,
      // /login, /signup). Redirecting to /login while already there caused a reload loop
      // and a flood of API requests.
      const res = await fetch(api.childProfile.get.path, { credentials: "include" });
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
    mutationFn: async (updates: ChildProfileUpdateInput) => {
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
      await queryClient.cancelQueries({ queryKey: CHILD_PROFILE_QUERY_KEY });
      const previous = queryClient.getQueryData<ChildProfileResponse | null>(CHILD_PROFILE_QUERY_KEY);

      if (previous) {
        queryClient.setQueryData(CHILD_PROFILE_QUERY_KEY, {
          ...previous,
          ...updates,
          sensoryPreferences:
            (updates as any).sensoryPreferences ?? previous.sensoryPreferences ?? null,
        });
      }

      return { previous };
    },
    onError: (_err, _updates, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(CHILD_PROFILE_QUERY_KEY, context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: CHILD_PROFILE_QUERY_KEY });
    },
  });
}
