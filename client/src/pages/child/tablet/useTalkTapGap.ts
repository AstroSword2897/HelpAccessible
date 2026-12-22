import { useCallback, useEffect, useRef, useState } from "react";
import { createTalkTapGap, TALK_TAP_GAP_MS } from "./talkTapGap";

/**
 * V1-6 §3.1: the tablet's one shared tap gap. `acceptPress()` is true for a covered press outside the gap (and
 * starts it); `gapActive` drives the paused look and clears on its own when the gap ends.
 */
export function useTalkTapGap(): { gapActive: boolean; acceptPress: () => boolean } {
  const gap = useRef(createTalkTapGap());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [gapActive, setGapActive] = useState(false);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const acceptPress = useCallback(() => {
    if (!gap.current.tryPress()) return false;
    setGapActive(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setGapActive(false), TALK_TAP_GAP_MS);
    return true;
  }, []);

  return { gapActive, acceptPress };
}
