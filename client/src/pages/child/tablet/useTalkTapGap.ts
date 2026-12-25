import { useCallback, useEffect, useRef, useState } from "react";
import { createTalkTapGap, TALK_TAP_GAP_MS, type TalkTapGap } from "./talkTapGap";

/**
 * V1-6 §3.1: the tablet's one shared tap gap. `acceptPress()` is true for a covered press outside the gap (and
 * starts it); `gapActive` drives the paused look and clears on its own when the gap ends.
 */
export function useTalkTapGap(): {
  gapActive: boolean;
  acceptPress: () => boolean;
  acceptExemptPress: (word: string) => boolean;
} {
  const gap = useRef(createTalkTapGap());
  // V1-16: Help and Stop skip the shared gap; each word has its own 2.5 s repeat guard, wherever it is pressed.
  const ownGaps = useRef(new Map<string, TalkTapGap>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [gapActive, setGapActive] = useState(false);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const showGap = useCallback(() => {
    setGapActive(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setGapActive(false), TALK_TAP_GAP_MS);
  }, []);

  const acceptPress = useCallback(() => {
    if (!gap.current.tryPress()) return false;
    showGap();
    return true;
  }, [showGap]);

  const acceptExemptPress = useCallback(
    (word: string) => {
      let own = ownGaps.current.get(word);
      if (!own) {
        own = createTalkTapGap();
        ownGaps.current.set(word, own);
      }
      if (!own.tryPress()) return false;
      gap.current.startNow();
      showGap();
      return true;
    },
    [showGap],
  );

  return { gapActive, acceptPress, acceptExemptPress };
}
