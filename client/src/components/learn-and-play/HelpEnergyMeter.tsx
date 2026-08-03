import { HELP_LEVELS, type HelpLevel } from "@shared/learn-and-play";
import { HELP_ICONS } from "./helpIcons";

interface HelpEnergyMeterProps {
  currentLevel: HelpLevel;
}

/** Icon + text segments — color is secondary for accessibility. */
export function HelpEnergyMeter({ currentLevel }: HelpEnergyMeterProps) {
  return (
    <div
      className="lap-help-meter"
      role="meter"
      aria-label={`Help energy: ${HELP_ICONS[currentLevel].label}`}
      aria-valuetext={HELP_ICONS[currentLevel].label}
    >
      {HELP_LEVELS.map((level) => {
        const meta = HELP_ICONS[level];
        const active = level === currentLevel;
        return (
          <div
            key={level}
            className={`lap-help-meter__segment ${active ? "lap-help-meter__segment--active" : ""}`}
            aria-current={active ? "true" : undefined}
          >
            <span aria-hidden="true">{meta.icon}</span>
            <span>{meta.label}</span>
          </div>
        );
      })}
    </div>
  );
}
