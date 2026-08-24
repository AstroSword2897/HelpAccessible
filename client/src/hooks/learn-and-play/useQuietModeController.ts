import { useCallback, useEffect, useMemo, useState } from "react";
import {
  applyQuietMode,
  applyQuietModeAction,
  captureDefaultQuietBaseline,
  quietModeCssVars,
  restoreQuietMode,
  type QuietModeBaselineSnapshot,
  type QuietModeDelta,
} from "@shared/learn-and-play/play-comm";
import {
  loadQuietModePersisted,
  saveQuietModePersisted,
} from "@/lib/learn-and-play/play-comm/quietModePersist";

export interface QuietModeController {
  active: boolean;
  delta: QuietModeDelta | null;
  baseline: QuietModeBaselineSnapshot | null;
  cssVars: Record<string, string> | undefined;
  toggle: () => void;
  restore: () => void;
}

/**
 * Client-controlled Quiet Mode. Reversible overlay only —
 * never emits SENSORY_OVERLOAD_DETECTED or any adaptive event.
 */
export function useQuietModeController(
  childId: number | null,
  enabled: boolean,
): QuietModeController {
  const [delta, setDelta] = useState<QuietModeDelta | null>(null);
  const [baseline, setBaseline] = useState<QuietModeBaselineSnapshot | null>(null);

  useEffect(() => {
    if (!enabled || childId == null) {
      setDelta(null);
      setBaseline(null);
      return;
    }
    const persisted = loadQuietModePersisted(childId);
    if (persisted?.active && persisted.delta) {
      setDelta(persisted.delta);
      setBaseline(persisted.baseline);
    } else {
      setDelta(null);
      setBaseline(persisted?.baseline ?? null);
    }
  }, [childId, enabled]);

  const persist = useCallback(
    (nextActive: boolean, nextDelta: QuietModeDelta | null, nextBaseline: QuietModeBaselineSnapshot) => {
      if (childId == null) return;
      saveQuietModePersisted(childId, {
        active: nextActive,
        delta: nextDelta,
        baseline: nextBaseline,
      });
    },
    [childId],
  );

  const toggle = useCallback(() => {
    if (!enabled || childId == null) return;
    if (delta) {
      const restored = baseline ? restoreQuietMode(baseline) : captureDefaultQuietBaseline(`quiet:${childId}`);
      setDelta(null);
      setBaseline(restored);
      persist(false, null, restored);
      return;
    }
    const snap = captureDefaultQuietBaseline(`quiet:${childId}:${Date.now()}`);
    const next = applyQuietMode(snap.id);
    setBaseline(snap);
    setDelta(next);
    persist(true, next, snap);
  }, [enabled, childId, delta, baseline, persist]);

  const restore = useCallback(() => {
    if (!enabled || childId == null) return;
    applyQuietModeAction("restore_baseline", baseline?.id ?? `quiet:${childId}`);
    const restored = baseline ? restoreQuietMode(baseline) : captureDefaultQuietBaseline(`quiet:${childId}`);
    setDelta(null);
    setBaseline(restored);
    persist(false, null, restored);
  }, [enabled, childId, baseline, persist]);

  const cssVars = useMemo(
    () => (delta ? quietModeCssVars(delta) : undefined),
    [delta],
  );

  return {
    active: delta != null,
    delta,
    baseline,
    cssVars,
    toggle,
    restore,
  };
}
