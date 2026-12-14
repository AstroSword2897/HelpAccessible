import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useTier } from "@/lib/motion/MotionTierContext";
import { MOTION } from "@/lib/motion/limits";

export type MascotPose = "idle" | "look" | "point" | "success" | "rest";

interface MascotProps {
  pose: MascotPose;
  size?: number;
  className?: string;
}

/**
 * Placeholder AuXel character (docs/UI_REFRESH.md): an original soft, rounded shape with gentle
 * expressions. Still in Calm; slow breathing in Standard and Lively, paused while the tab is hidden.
 * Decorative (aria-hidden). Never used on Talk. Final art replaces this in Phase 5.
 */
export function Mascot({ pose, size = 96, className }: MascotProps) {
  const tier = useTier();
  const visible = useDocumentVisible();
  const animated = tier !== "calm";
  const shared = {
    width: size,
    height: size,
    viewBox: "0 0 100 100",
    role: "img" as const,
    "aria-hidden": true,
    "data-animated": animated ? "true" : "false",
    "data-pose": pose,
    className,
  };
  const body = <MascotShape pose={pose} />;
  if (!animated) return <svg {...shared}>{body}</svg>;
  const breathe = pose === "rest" ? MOTION.breathingMs * 1.5 : MOTION.breathingMs;
  return (
    <motion.svg
      {...shared}
      style={{ originX: 0.5, originY: 1 }}
      animate={visible ? { scale: [1, 1.02, 1] } : { scale: 1 }}
      transition={visible ? { duration: breathe / 1000, ease: "easeInOut", repeat: Number.POSITIVE_INFINITY } : { duration: 0 }}
    >
      {body}
    </motion.svg>
  );
}

function MascotShape({ pose }: { pose: MascotPose }) {
  const eyeShift = pose === "look" ? 3 : 0;
  return (
    <g>
      <path d="M50 12c22 0 36 18 36 42 0 22-16 34-36 34S14 76 14 54c0-24 14-42 36-42z" fill="hsl(var(--area-care))" />
      {pose === "rest" ? (
        <g stroke="hsl(var(--foreground))" strokeWidth="3" strokeLinecap="round" fill="none">
          <path d="M34 50q5 4 10 0" />
          <path d="M56 50q5 4 10 0" />
        </g>
      ) : (
        <g fill="hsl(var(--foreground))">
          <circle cx={39 + eyeShift} cy="49" r="4" />
          <circle cx={61 + eyeShift} cy="49" r="4" />
        </g>
      )}
      <path
        d={pose === "success" ? "M38 62q12 10 24 0" : "M41 63q9 6 18 0"}
        stroke="hsl(var(--foreground))"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      {pose === "point" ? (
        <path d="M84 56l10-8" stroke="hsl(var(--area-care))" strokeWidth="7" strokeLinecap="round" />
      ) : null}
      {pose === "success" ? (
        <g stroke="hsl(var(--area-care))" strokeWidth="7" strokeLinecap="round">
          <path d="M16 46l-8-10" />
          <path d="M84 46l8-10" />
        </g>
      ) : null}
    </g>
  );
}

function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onChange = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}
