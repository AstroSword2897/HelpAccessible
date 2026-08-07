import type { ReactNode } from "react";
import type { LapThemeId } from "@shared/learn-and-play";

interface ThemeEngineProps {
  theme: LapThemeId;
  children: ReactNode;
}

const THEME_CLASS: Record<LapThemeId, string> = {
  train_station: "lap-theme-train_station",
  dino_dig: "lap-theme-dino_dig",
  default: "lap-theme-default",
};

/**
 * Visual skin only. Must never change scoring — calculateStars has no theme arg.
 * Assets live under /assets/themes/{id}/ with CSS fallbacks if missing.
 */
export function ThemeEngine({ theme, children }: ThemeEngineProps) {
  return (
    <div
      className={`lap-theme-engine ${THEME_CLASS[theme]}`}
      data-theme={theme}
      style={{
        backgroundImage: `url(/assets/themes/${theme}/background.svg), linear-gradient(160deg, #0f172a, #1e293b)`,
        backgroundSize: "cover",
        minHeight: "60vh",
        borderRadius: "1rem",
        padding: "1rem",
      }}
    >
      {children}
    </div>
  );
}
