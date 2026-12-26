import { createContext, useContext, type ReactNode } from "react";
import type { MotionTier } from "./tier";

const MotionTierContext = createContext<MotionTier>("standard");

/** Supplies the resolved tier to UI refresh primitives. Outside a provider the tier is Standard. */
export function MotionTierProvider({ tier, children }: { tier: MotionTier; children: ReactNode }) {
  return <MotionTierContext.Provider value={tier}>{children}</MotionTierContext.Provider>;
}

export function useTier(): MotionTier {
  return useContext(MotionTierContext);
}
