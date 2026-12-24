import { isFeatureEnabled } from "@shared/featureRegistry";

type UiRefreshEnv = {
  PROD?: boolean;
  VITE_ENABLE_UI_REFRESH?: string;
};

/** Vite compile-time flag for the UI refresh (docs/UI_REFRESH.md). Rules live in shared/featureRegistry.ts. */
export function isUiRefreshEnabled(env: UiRefreshEnv = import.meta.env): boolean {
  return isFeatureEnabled("uiRefresh", env, "client");
}
