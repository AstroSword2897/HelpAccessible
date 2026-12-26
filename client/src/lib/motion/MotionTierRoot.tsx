import { useEffect, type ReactNode } from "react";
import { useMotionTier } from "@/hooks/use-motion-tier";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";
import { MotionTierProvider } from "./MotionTierContext";
import type { MotionTier } from "./tier";

const TIER_CLASSES: Record<MotionTier, string> = {
  calm: "tier-calm",
  standard: "tier-standard",
  lively: "tier-lively",
};

/**
 * Applies the intensity tier (docs/UI_REFRESH.md). With uiRefresh off it sets no class and provides
 * Standard, so existing rendering is unchanged.
 */
export function MotionTierRoot({ children }: { children: ReactNode }) {
  const resolved = useMotionTier();
  const enabled = isUiRefreshEnabled();
  const tier: MotionTier = enabled ? resolved : "standard";

  useEffect(() => {
    const root = document.documentElement;
    for (const [name, cls] of Object.entries(TIER_CLASSES)) {
      root.classList.toggle(cls, enabled && name === tier);
    }
  }, [enabled, tier]);

  return <MotionTierProvider tier={tier}>{children}</MotionTierProvider>;
}
