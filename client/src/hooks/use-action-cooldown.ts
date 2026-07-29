import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Prevents double-firing action buttons (refresh / mutations) for `cooldownMs`.
 * Disable the button when `coolingDown || isPending`.
 */
export function useActionCooldown(cooldownMs = 1000) {
  const [coolingDown, setCoolingDown] = useState(false);
  const [remainingMs, setRemainingMs] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const untilRef = useRef(0);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const trigger = useCallback(
    <T,>(fn: () => T): T | undefined => {
      const now = Date.now();
      if (now < untilRef.current) {
        return undefined;
      }
      untilRef.current = now + cooldownMs;
      setCoolingDown(true);
      setRemainingMs(cooldownMs);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setCoolingDown(false);
        setRemainingMs(0);
        timerRef.current = null;
      }, cooldownMs);
      return fn();
    },
    [cooldownMs],
  );

  return {
    coolingDown,
    remainingMs,
    trigger,
    /** True while cooldown is active — combine with request pending: `coolingDown || isPending` */
    armed: coolingDown,
  };
}
