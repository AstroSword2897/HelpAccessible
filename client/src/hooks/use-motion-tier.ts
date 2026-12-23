import { useActiveChild } from "@/hooks/use-active-child";
import { useChildProfile } from "@/hooks/use-child-profile";
import { usePlaytimeSettings } from "@/hooks/use-playtime-settings";
import { usePrefersReducedMotion } from "@/hooks/use-prefers-reduced-motion";
import { isLearnAndPlayUiEnabled } from "@/lib/learn-and-play/featureFlag";
import { resolveMotionTier, type MotionTier, type SensoryIntensity } from "@/lib/motion/tier";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";

/**
 * Resolves the intensity tier from existing settings (docs/UI_REFRESH.md). Playtime settings are read
 * only when both uiRefresh and Playtime are on, so production makes no new request. Never throws:
 * missing or failed settings fall back to the other signals.
 */
export function useMotionTier(options: { quietMode?: boolean } = {}): MotionTier {
  const prefersReducedMotion = usePrefersReducedMotion();
  const { activeChildId } = useActiveChild();
  const { data: profile } = useChildProfile(activeChildId);
  const readPlaytime = isUiRefreshEnabled() && isLearnAndPlayUiEnabled();
  const settings = usePlaytimeSettings(readPlaytime ? activeChildId : null);
  const intensity = readPlaytime && !settings.isError ? readIntensity(settings.data) : null;
  return resolveMotionTier({
    prefersReducedMotion,
    quietMode: options.quietMode === true,
    profileTheme: profile?.theme,
    sensoryIntensity: intensity,
  });
}

function readIntensity(data: unknown): SensoryIntensity | null {
  const value = (data as { sensoryIntensity?: unknown } | null | undefined)?.sensoryIntensity;
  return value === "calm" || value === "standard" || value === "high" ? value : null;
}
