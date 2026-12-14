import { useEffect, useState } from "react";
import { useTier } from "@/lib/motion/MotionTierContext";
import { cn } from "@/lib/utils";

export const TALK_DEMO_STEP_MS = 900;
const TILES = ["I want", "more", "help", "play", "all done", "stop"] as const;
/** Tile indexes pressed in the one demo pass: "I want" → "more" → "play". */
const SEQUENCE = [0, 1, 3] as const;

/**
 * Front-door product picture (docs/UI_REFRESH.md, Phase 2): a framed tablet with a Talk board. Plays one
 * pass of three presses in Standard and Lively, then stops; still in Calm. Decorative only.
 */
export function TalkDemo({ className }: { className?: string }) {
  const tier = useTier();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (tier === "calm" || step > SEQUENCE.length) return;
    const id = window.setTimeout(() => setStep((s) => s + 1), TALK_DEMO_STEP_MS);
    return () => window.clearTimeout(id);
  }, [tier, step]);

  const active = tier !== "calm" && step >= 1 && step <= SEQUENCE.length;
  const pressedIndex = active ? SEQUENCE[step - 1] : -1;
  const spoken = tier === "calm" ? [] : SEQUENCE.slice(0, Math.min(step, SEQUENCE.length)).map((i) => TILES[i]);

  return (
    <div aria-hidden="true" className={cn("rounded-[2rem] border-8 border-slate-800 bg-white p-4 shadow-xl", className)}>
      <div className="mb-3 min-h-10 rounded-xl border border-border bg-muted/40 px-3 py-2 text-base font-semibold text-foreground">
        {spoken.join(" ")}
      </div>
      <div className="grid grid-cols-3 gap-2">
        {TILES.map((word, i) => (
          <div
            key={word}
            data-demo-tile
            className={cn(
              "ui-pressable flex min-h-16 items-center justify-center rounded-[var(--radius-card)] border border-border bg-card px-2 text-center text-sm font-semibold text-foreground",
              i === pressedIndex && "is-pressed",
            )}
          >
            {word}
          </div>
        ))}
      </div>
    </div>
  );
}
