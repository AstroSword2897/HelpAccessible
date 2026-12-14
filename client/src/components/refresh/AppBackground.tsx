import type { ReactNode } from "react";
import { PolkaBackground } from "@/components/PolkaBackground";
import { isUiRefreshEnabled } from "@/lib/uiRefreshFlag";

/**
 * Page background. With uiRefresh on, pages sit on a flat background and draw their own area band
 * (docs/UI_REFRESH.md); the blurred polka layers are not rendered. With it off, unchanged.
 */
export function AppBackground({ children }: { children: ReactNode }) {
  if (isUiRefreshEnabled()) {
    return (
      <div data-background="flat" className="min-h-screen bg-background">
        {children}
      </div>
    );
  }
  return (
    <PolkaBackground scrollEffect variant="dots">
      {children}
    </PolkaBackground>
  );
}
