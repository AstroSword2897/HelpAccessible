import { useTier } from "@/lib/motion/MotionTierContext";
import { MOTION } from "@/lib/motion/limits";

interface ProgressStepsProps {
  current: number;
  total: number;
  label: string;
}

/** Step n of m, in words and as a bar. The bar fills over 300 ms, or jumps in Calm. */
export function ProgressSteps({ current, total, label }: ProgressStepsProps) {
  const tier = useTier();
  const animated = tier !== "calm";
  const safeTotal = Math.max(1, total);
  const step = Math.min(Math.max(0, current), safeTotal);
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-muted-foreground">{`Step ${step} of ${safeTotal}`}</p>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeTotal}
        aria-valuenow={step}
        data-animated={animated ? "true" : "false"}
        className="h-3 w-full overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-primary"
          style={{
            width: `${(step / safeTotal) * 100}%`,
            transition: animated ? `width ${MOTION.progressFillMs}ms ease-out` : "none",
          }}
        />
      </div>
    </div>
  );
}
