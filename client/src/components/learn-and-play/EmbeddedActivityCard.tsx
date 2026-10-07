import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import type { EnvironmentActivityVariant } from "@shared/learn-and-play/environmentActivity";
import { useGameFeel } from "./gameFeel/useGameFeel";
import { gameFeelTransition } from "./gameFeel/motion";

export type EmbeddedActivityResult = {
  selectedOptionId: string;
  correct: boolean;
  firstResponseLatencyMs: number;
};

type Props = {
  /** Hotspot label — names the dialog and its close control. */
  label: string;
  /** Which turn's content to show; the caller rotates this across openings. */
  variant: EnvironmentActivityVariant;
  childId: number | null;
  reducedMotion: boolean;
  /** No success burst: the caller sets this for calm intensity or the combined reduced-motion
   *  setting (OS or caregiver), on top of this card's own OS / Quiet Mode gating. */
  disableParticles?: boolean;
  /** Called once, the moment the interaction resolves — never for "explore". */
  onComplete: (result: EmbeddedActivityResult) => void;
  /** Called when the card should close: after the outcome pause, or from the close control. */
  onDismiss: () => void;
};

const OUTCOME_PAUSE_MS = 900;
/** Long enough to read (or hear) the right answer before the card closes. */
const FAILURE_PAUSE_MS = 2500;

/** The corrective cue shown after a wrong answer: what the right answer was. */
function correctAnswerText(variant: EnvironmentActivityVariant): string {
  switch (variant.kind) {
    case "choice": {
      const right = variant.options.find((option) => option.correct);
      return right ? `The right one is ${right.label}.` : "";
    }
    case "sequence":
      return `The order is: ${variant.steps.map((step) => step.label).join(", then ")}.`;
    case "place":
      return variant.items
        .map((item) => {
          const slot = variant.slots.find((s) => s.id === item.targetSlotId);
          return `${item.label} goes to ${slot?.label ?? item.targetSlotId}.`;
        })
        .join(" ");
    default:
      return "";
  }
}

const cardButtonClass =
  "rounded-xl border border-slate-500 bg-slate-800/90 p-3 text-base text-slate-50 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:opacity-50";

/**
 * Renders one embedded, in-scene activity (choice/sequence/place/discover/explore) as an
 * overlay card. Never navigates — completion submits through the caller's completeActivityTrial,
 * kept out of this component so it stays a pure interaction + trial-result-shape module.
 */
export function EmbeddedActivityCard({
  label,
  variant,
  childId,
  reducedMotion,
  disableParticles = false,
  onComplete,
  onDismiss,
}: Props) {
  const startedAt = useMemo(() => Date.now(), [variant]);
  const [outcome, setOutcome] = useState<"success" | "failure" | null>(null);
  const feel = useGameFeel(childId);
  const particles = useMemo(
    () =>
      outcome === "success" && !disableParticles
        ? feel.createBurst(feel.maxParticles, label)
        : [],
    [outcome, disableParticles, feel, label],
  );

  useEffect(() => {
    if (!outcome) return;
    const t = window.setTimeout(onDismiss, outcome === "failure" ? FAILURE_PAUSE_MS : OUTCOME_PAUSE_MS);
    return () => window.clearTimeout(t);
  }, [outcome, onDismiss]);

  function resolve(selectedOptionId: string, correct: boolean) {
    if (outcome) return;
    setOutcome(correct ? "success" : "failure");
    onComplete({ selectedOptionId, correct, firstResponseLatencyMs: Date.now() - startedAt });
  }

  return (
    <motion.div
      role="dialog"
      aria-label={label}
      className="lap-embedded-activity-card relative overflow-hidden rounded-2xl border-2 border-slate-500 bg-slate-950/90 p-4 text-slate-50 shadow-xl"
      initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12, scale: 0.97 }}
      transition={gameFeelTransition}
    >
      <AnimatePresence>
        {particles.map((p) => (
          <motion.span
            key={p.id}
            aria-hidden
            className="pointer-events-none absolute h-2 w-2 rounded-full bg-slate-300/70"
            style={{ left: "50%", top: "50%", zIndex: 20 }}
            initial={{ opacity: 0.8, x: 0, y: 0 }}
            animate={{ opacity: 0, x: p.dx, y: p.dy }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.7, delay: p.delay }}
          />
        ))}
      </AnimatePresence>
      <button
        type="button"
        aria-label={`Close ${label}`}
        onClick={onDismiss}
        className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-slate-500 bg-slate-800/90 text-lg leading-none text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
      >
        ×
      </button>
      <div className="pr-10">
        {variant.kind === "explore" ? (
          <ExploreCard detail={variant.detail} />
        ) : variant.kind === "choice" ? (
          <ChoiceCard prompt={variant.prompt} options={variant.options} outcome={outcome} onChoose={resolve} />
        ) : variant.kind === "discover" ? (
          <DiscoverCard
            prompt={variant.prompt}
            revealLabel={variant.revealLabel}
            outcome={outcome}
            onReveal={() => resolve("revealed", true)}
          />
        ) : variant.kind === "sequence" ? (
          <SequenceCard prompt={variant.prompt} steps={variant.steps} outcome={outcome} onResolve={resolve} />
        ) : (
          <PlaceCard
            prompt={variant.prompt}
            items={variant.items}
            slots={variant.slots}
            outcome={outcome}
            onResolve={resolve}
          />
        )}
        {/* Announced result for every answered activity (discover already announces its reveal):
            a wrong answer says so and shows the right one before the card closes. */}
        {outcome && variant.kind !== "discover" && variant.kind !== "explore" ? (
          <p role="status" data-testid="embedded-activity-outcome" className="mt-3 text-lg font-semibold">
            {outcome === "success" ? "You got it!" : `Almost! ${correctAnswerText(variant)}`.trim()}
          </p>
        ) : null}
      </div>
    </motion.div>
  );
}

function ExploreCard({ detail }: { detail: string }) {
  return <p className="text-lg">{detail}</p>;
}

function ChoiceCard({
  prompt,
  options,
  outcome,
  onChoose,
}: {
  prompt: string;
  options: { id: string; label: string; correct: boolean }[];
  outcome: "success" | "failure" | null;
  onChoose: (selectedOptionId: string, correct: boolean) => void;
}) {
  return (
    <div role="group" aria-label={prompt}>
      <p className="mb-3 text-lg">{prompt}</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            disabled={outcome !== null}
            className={cardButtonClass}
            style={{ minWidth: 64, minHeight: 64 }}
            onClick={() => onChoose(option.id, option.correct)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function DiscoverCard({
  prompt,
  revealLabel,
  outcome,
  onReveal,
}: {
  prompt: string;
  revealLabel: string;
  outcome: "success" | "failure" | null;
  onReveal: () => void;
}) {
  return (
    <div>
      {outcome ? (
        <p className="text-lg" role="status">
          {revealLabel}
        </p>
      ) : (
        <button type="button" className={cardButtonClass} style={{ minWidth: 64, minHeight: 64 }} onClick={onReveal}>
          {prompt}
        </button>
      )}
    </div>
  );
}

function SequenceCard({
  prompt,
  steps,
  outcome,
  onResolve,
}: {
  prompt: string;
  steps: { id: string; label: string }[];
  outcome: "success" | "failure" | null;
  onResolve: (selectedOptionId: string, correct: boolean) => void;
}) {
  const [tapped, setTapped] = useState<string[]>([]);
  const display = useMemo(() => [...steps].reverse(), [steps]);

  function tapStep(id: string) {
    if (outcome || tapped.includes(id)) return;
    const next = [...tapped, id];
    setTapped(next);
    if (next.length === steps.length) {
      const correct = next.join(",") === steps.map((s) => s.id).join(",");
      onResolve(next.join(","), correct);
    }
  }

  return (
    <div role="group" aria-label={prompt}>
      <p className="mb-1 text-lg">{prompt}</p>
      <p className="mb-3 text-sm text-slate-300" aria-live="polite">
        {tapped.length} of {steps.length} steps picked
      </p>
      <div className="grid gap-2">
        {display.map((step) => {
          const picked = tapped.includes(step.id);
          return (
            <button
              key={step.id}
              type="button"
              aria-pressed={picked}
              disabled={outcome !== null || picked}
              className={cardButtonClass}
              onClick={() => tapStep(step.id)}
            >
              {picked ? `${tapped.indexOf(step.id) + 1}. ` : ""}
              {step.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PlaceCard({
  prompt,
  items,
  slots,
  outcome,
  onResolve,
}: {
  prompt: string;
  items: { id: string; label: string; targetSlotId: string }[];
  slots: { id: string; label: string }[];
  outcome: "success" | "failure" | null;
  onResolve: (selectedOptionId: string, correct: boolean) => void;
}) {
  const [placements, setPlacements] = useState<Record<string, string>>({});
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  function pickItem(id: string) {
    if (outcome || placements[id]) return;
    setSelectedItemId((current) => (current === id ? null : id));
  }

  function placeInSlot(slotId: string) {
    if (outcome || !selectedItemId) return;
    const next = { ...placements, [selectedItemId]: slotId };
    setPlacements(next);
    setSelectedItemId(null);
    if (Object.keys(next).length === items.length) {
      const correct = items.every((item) => next[item.id] === item.targetSlotId);
      const selectedOptionId = items.map((item) => `${item.id}:${next[item.id]}`).join(",");
      onResolve(selectedOptionId, correct);
    }
  }

  return (
    <div role="group" aria-label={prompt}>
      <p className="mb-3 text-lg">{prompt}</p>
      <p className="mb-2 text-sm text-slate-300">Pick one, then tap where it goes.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        {items
          .filter((item) => !placements[item.id])
          .map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={selectedItemId === item.id}
              disabled={outcome !== null}
              className={`${cardButtonClass} ${selectedItemId === item.id ? "ring-2 ring-sky-300" : ""}`}
              onClick={() => pickItem(item.id)}
            >
              {item.label}
            </button>
          ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {slots.map((slot) => {
          const filledItem = items.find((item) => placements[item.id] === slot.id);
          return (
            <button
              key={slot.id}
              type="button"
              aria-label={`Place in ${slot.label}`}
              disabled={outcome !== null || !!filledItem || !selectedItemId}
              className={`${cardButtonClass} border-dashed`}
              onClick={() => placeInSlot(slot.id)}
            >
              {slot.label}
              {filledItem ? `: ${filledItem.label}` : ""}
            </button>
          );
        })}
      </div>
    </div>
  );
}
