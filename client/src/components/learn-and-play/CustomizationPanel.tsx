import { motion } from "framer-motion";
import {
  customizationOptionsForLocation,
  type CustomizationOption,
} from "@shared/learn-and-play/worldCustomization";
import type { LapThemeId } from "@shared/learn-and-play/themeRegistry";
import { gameFeelTransition } from "./gameFeel/motion";

type Props = {
  locationId: LapThemeId;
  /** Resolved server-side from the caregiver's settings; empty means customization is off. */
  allowedOptionIds: string[];
  choices: Record<string, string>;
  reducedMotion: boolean;
  onChoose: (optionId: string, valueId: string) => void;
  onClose: () => void;
};

/**
 * Lets a child dress their own corner of the world.
 *
 * Only shows options the caregiver has allowed — the component renders nothing at all when the
 * allowed list is empty, so a child is never shown a control they cannot use. Every choice is a
 * preset: there is no free text, and nothing here is suggested based on how the child plays.
 */
export function CustomizationPanel({
  locationId,
  allowedOptionIds,
  choices,
  reducedMotion,
  onChoose,
  onClose,
}: Props) {
  const options: CustomizationOption[] = customizationOptionsForLocation(locationId).filter((option) =>
    allowedOptionIds.includes(option.id),
  );
  if (options.length === 0) return null;

  return (
    <motion.div
      role="dialog"
      aria-label="Decorate"
      data-testid="customization-panel"
      className="relative overflow-hidden rounded-2xl border-2 border-slate-500 bg-slate-950/90 p-4 text-slate-50 shadow-xl"
      initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.97 }}
      transition={gameFeelTransition}
    >
      <button
        type="button"
        aria-label="Close Decorate"
        onClick={onClose}
        className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-slate-500 bg-slate-800/90 text-lg leading-none text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
      >
        ×
      </button>
      <div className="pr-10">
        <p className="mb-3 text-lg">Make it yours.</p>
        <div className="grid gap-3">
          {options.map((option) => {
            const current = choices[option.id];
            return (
              <div key={option.id} role="group" aria-label={option.label}>
                <p className="mb-1 text-sm text-slate-300">{option.label}</p>
                <div className="flex flex-wrap gap-2">
                  {option.values.map((value) => {
                    const selected = current === value.id;
                    return (
                      <button
                        key={value.id}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`customization-${option.id}-${value.id}`}
                        onClick={() => onChoose(option.id, value.id)}
                        style={{ minWidth: 64, minHeight: 64 }}
                        className={`rounded-xl border p-3 text-base text-slate-50 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${
                          selected
                            ? "border-sky-300 bg-slate-800/90 ring-2 ring-sky-300"
                            : "border-slate-500 bg-slate-800/60"
                        }`}
                      >
                        {value.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </motion.div>
  );
}
