import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { ActivityOption } from "@shared/learn-and-play";
import { useGameFeel } from "./gameFeel/useGameFeel";
import { createParticleBurst } from "./gameFeel/particles";
import { gameFeelTransition } from "./gameFeel/motion";

interface TrialCanvasProps {
  choices: ActivityOption[];
  disabled?: boolean;
  childId?: number | null;
  onComplete: (result: {
    selectedOptionId: string;
    correct: boolean;
    firstResponseLatencyMs: number;
  }) => void;
}

/**
 * Renders an ActivityDefinition choice interaction — does not invent options.
 * GameFeel: framer-motion variants + capped particles on success.
 */
export function TrialCanvas({
  choices,
  disabled = false,
  childId,
  onComplete,
}: TrialCanvasProps) {
  const startedAt = useMemo(() => Date.now(), []);
  const [locked, setLocked] = useState(false);
  const [outcome, setOutcome] = useState<"success" | "failure" | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const feel = useGameFeel(childId);
  const particles = useMemo(
    () => (outcome === "success" ? createParticleBurst(feel.maxParticles, "steam") : []),
    [outcome, feel.maxParticles],
  );
  const inactive = locked || disabled;

  return (
    <div
      className="relative grid gap-3 sm:grid-cols-3"
      role="group"
      aria-label="Choose an answer"
      data-playtime-first-interactive=""
    >
      <AnimatePresence>
        {particles.map((p) => (
          <motion.span
            key={p.id}
            aria-hidden
            className="pointer-events-none absolute left-1/2 top-1/2 h-2 w-2 rounded-full bg-slate-300/70"
            initial={{ opacity: 0.8, x: 0, y: 0 }}
            animate={{ opacity: 0, x: p.dx, y: p.dy }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, delay: p.delay }}
            style={{ zIndex: 20 }}
          />
        ))}
      </AnimatePresence>
      {choices.map((choice, index) => {
        let animate: string = "idle";
        if (selectedId === choice.id) {
          animate = outcome === "success" ? "success" : outcome === "failure" ? "failure" : "press";
        }
        return (
          <motion.button
            key={choice.id}
            type="button"
            disabled={inactive}
            className="lap-trial-choice rounded-xl border border-slate-500 bg-slate-800/90 p-4 text-lg text-slate-50 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50"
            style={{ minWidth: 64, minHeight: 64 }}
            aria-label={choice.audio ?? choice.label}
            {...(index === 0 ? { "data-playtime-first-interactive": "" } : {})}
            variants={feel.variants}
            initial="enter"
            animate={animate}
            whileFocus={inactive ? undefined : "focus"}
            whileTap={inactive ? undefined : "press"}
            transition={gameFeelTransition}
            onClick={() => {
              if (inactive) return;
              setLocked(true);
              setSelectedId(choice.id);
              setOutcome(choice.correct ? "success" : "failure");
              onComplete({
                selectedOptionId: choice.id,
                correct: choice.correct,
                firstResponseLatencyMs: Date.now() - startedAt,
              });
            }}
          >
            {choice.image ? (
              <img
                src={choice.image}
                alt=""
                className="lap-trial-choice__image mb-2 mx-auto h-16 w-16 object-contain"
              />
            ) : null}
            {choice.label}
          </motion.button>
        );
      })}
    </div>
  );
}
