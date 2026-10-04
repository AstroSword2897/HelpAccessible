import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LapThemeId, LapThemeOverride, LapThemeResolutionSource } from "@shared/learn-and-play";
import { coerceLapThemeId, FALLBACK_THEME_ID, isLapThemeId, themeLabel } from "@shared/learn-and-play";

export type ResolvedLapThemeStatus = "loading" | "ready" | "error" | "offline";

export type ThemeResolutionPayload = {
  themeId: LapThemeId;
  source: LapThemeResolutionSource;
  themeLabel: string;
  override: LapThemeOverride;
  kidPreference: LapThemeId | null;
  version: number;
  illustratedWorld: boolean;
  /** false when the caregiver allows no worlds; Playtime then shows nothing playable. */
  worldsAvailable: boolean;
};

const RESOLUTION_SOURCES: readonly LapThemeResolutionSource[] = [
  "override",
  "kid_preference",
  "ia_affinity",
  "default",
  "allowed_worlds",
];

/**
 * Every Playtime surface renders from this shape, so it is normalized here
 * rather than trusted: a drifting server field must not put MissionCard,
 * the caregiver dashboard and ActivityPlay on different worlds.
 */
export function normalizeThemeResolution(raw: unknown): ThemeResolutionPayload {
  const r = (raw ?? {}) as Record<string, unknown>;
  const themeId = coerceLapThemeId(r.themeId);
  const source = RESOLUTION_SOURCES.find((s) => s === r.source) ?? "default";
  const override: LapThemeOverride = r.override === "auto" || isLapThemeId(r.override)
    ? (r.override as LapThemeOverride)
    : "auto";
  const version =
    typeof r.version === "number" && Number.isInteger(r.version) && r.version >= 0
      ? r.version
      : 0;

  return {
    themeId,
    source,
    // Derived, never echoed, so the label always matches the themeId.
    themeLabel: themeLabel(themeId),
    override,
    kidPreference: isLapThemeId(r.kidPreference) ? r.kidPreference : null,
    version,
    illustratedWorld: r.illustratedWorld === true,
    // Older servers don't send it; absence means worlds are available.
    worldsAvailable: r.worldsAvailable !== false,
  };
}

async function fetchThemeResolution(childId: number): Promise<ThemeResolutionPayload> {
  const res = await fetch(`/api/learn-and-play/theme-resolution?childId=${childId}`, {
    credentials: "include",
  });
  if (!res.ok) {
    throw new Error(`theme-resolution ${res.status}`);
  }
  return normalizeThemeResolution(await res.json());
}

export function useResolvedLapTheme(childId: number | null | undefined) {
  const query = useQuery({
    queryKey: ["lap-theme", childId],
    queryFn: () => fetchThemeResolution(childId!),
    enabled: childId != null && childId > 0,
    staleTime: 30_000,
    retry: 1,
  });

  const offline =
    typeof navigator !== "undefined" && navigator.onLine === false && query.isError;

  let status: ResolvedLapThemeStatus = "loading";
  if (childId == null) status = "loading";
  else if (query.isSuccess) status = "ready";
  else if (offline) status = "offline";
  else if (query.isError) status = "error";
  else if (query.isPending) status = "loading";

  return {
    status,
    data: query.data ?? null,
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
}

/** Explicit user-confirmed Train fallback when API failed. */
export function fallbackThemeResolution(): ThemeResolutionPayload {
  return {
    themeId: FALLBACK_THEME_ID,
    source: "default",
    themeLabel: themeLabel(FALLBACK_THEME_ID),
    override: "auto",
    kidPreference: null,
    version: 0,
    illustratedWorld: false,
    worldsAvailable: true,
  };
}

export function usePutLapThemePreference(childId: number | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { override: LapThemeOverride; version: number }) => {
      const res = await fetch("/api/learn-and-play/theme-preference", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          childId,
          override: input.override,
          version: input.version,
        }),
      });
      if (res.status === 409) {
        const body = (await res.json()) as { version?: number };
        throw Object.assign(new Error("version_conflict"), {
          code: "version_conflict",
          version: body.version,
        });
      }
      if (!res.ok) throw new Error(`theme-preference ${res.status}`);
      return res.json() as Promise<{
        override: LapThemeOverride;
        version: number;
        changed: boolean;
        resolved: { themeId: LapThemeId; source: string; themeLabel: string };
      }>;
    },
    onSuccess: () => {
      if (childId != null) {
        void qc.invalidateQueries({ queryKey: ["lap-theme", childId] });
      }
    },
  });
}
