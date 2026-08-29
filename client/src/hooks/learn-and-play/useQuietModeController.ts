import { useCallback, useEffect, useMemo, useState } from "react";
import {
  applyQuietMode,
  captureDefaultQuietBaseline,
  quietModeCssVars,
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

  useEffect(() => {
    if (!enabled || childId == null) {
      setDelta(null);
      setBaseline(null);
      return;
    }
    const persisted = loadQuietModePersisted(childId);
    const snap = persisted?.baseline ?? captureDefaultQuietBaseline(`quiet:${childId}`);
    // Calm-by-default: LAP surfaces always open in Quiet Mode. The toggle is a
    // status indicator only — turning "off" would raise sensory load without a
    // caregiver review path.
    const next = applyQuietMode(snap.id);
    setBaseline(snap);
    setDelta(next);
    if (!persisted?.active || !persisted.delta) {
      persist(true, next, snap);
    }
  }, [childId, enabled, persist]);

  const toggle = useCallback(() => {
    if (!enabled || childId == null) return;
    // Calm mode stays on; re-apply if state was cleared without persisting off.
    if (delta) return;
    const snap = baseline ?? captureDefaultQuietBaseline(`quiet:${childId}:${Date.now()}`);
    const next = applyQuietMode(snap.id);
    setBaseline(snap);
    setDelta(next);
    persist(true, next, snap);
  }, [enabled, childId, delta, baseline, persist]);

  const restore = useCallback(() => {
    if (!enabled || childId == null) return;
    // No-op: calm-by-default cannot be cleared from the learner shell.
  }, [enabled, childId]);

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
