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
  const ink = "hsl(var(--mascot-ink))";
  const body = "hsl(var(--mascot-body))";
  const eyeShift = pose === "look" ? 3 : 0;
  const happy = pose === "success";
  const resting = pose === "rest";
  return (
    <g>
      {pose === "point" ? <path d="M82 50l12-9" stroke={body} strokeWidth="8" strokeLinecap="round" /> : null}
      {happy ? (
        <g stroke={body} strokeWidth="8" strokeLinecap="round">
          <path d="M18 44l-9-12" />
          <path d="M82 44l9-12" />
        </g>
      ) : null}
      {/* A soft speech bubble: AuXel is about being heard. */}
      <path
        d="M40 14h20c14.4 0 26 11.6 26 26v8c0 14.4-11.6 26-26 26H45l-17 13 4-15.5C21 72 14 61 14 48v-8c0-14.4 11.6-26 26-26z"
        fill={body}
      />
      <ellipse cx="34" cy="20" rx="9" ry="3.5" fill="white" opacity="0.35" />
      <g fill="hsl(var(--mascot-cheek))" opacity="0.55">
        <circle cx="30" cy="52" r="5" />
        <circle cx="70" cy="52" r="5" />
      </g>
      {happy ? (
        <g stroke={ink} strokeWidth="3.5" strokeLinecap="round" fill="none">
          <path d="M35 44q5-6 10 0" />
          <path d="M55 44q5-6 10 0" />
        </g>
      ) : resting ? (
        <g stroke={ink} strokeWidth="3.5" strokeLinecap="round" fill="none">
          <path d="M35 43q5 4 10 0" />
          <path d="M55 43q5 4 10 0" />
        </g>
      ) : (
        <g>
          <ellipse cx={40 + eyeShift} cy="42" rx="4.5" ry="5.5" fill={ink} />
          <ellipse cx={60 + eyeShift} cy="42" rx="4.5" ry="5.5" fill={ink} />
          <circle cx={41.5 + eyeShift} cy="40" r="1.6" fill="white" />
          <circle cx={61.5 + eyeShift} cy="40" r="1.6" fill="white" />
        </g>
      )}
      {happy ? (
        <path d="M42 53q8 9 16 0z" fill={ink} />
      ) : (
        <path d={resting ? "M46 55q4 2 8 0" : "M43 54q7 6 14 0"} stroke={ink} strokeWidth="3.5" strokeLinecap="round" fill="none" />
      )}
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
