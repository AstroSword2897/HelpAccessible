import { useCallback, useEffect, useRef, useState } from "react";
import {
  clearDraft,
  draftHasContent,
  emptyDraft,
  flushDraftSave,
  loadDraft,
  scheduleSaveDraft,
  type PlayCommDraft,
} from "@/lib/learn-and-play/play-comm/draftStore";

export interface UsePlayCommDraftOptions {
  childId: string;
  sessionId: string;
  /** When false, hook is inert (feature gate / missing ids). */
  enabled?: boolean;
}

export interface UsePlayCommDraftResult {
  draft: PlayCommDraft;
  ready: boolean;
  hasContent: boolean;
  /** True when a persisted draft was restored on load. */
  restored: boolean;
  setTypedText: (text: string) => void;
  appendSymbol: (symbolId: string) => void;
  removeLastSymbol: () => void;
  /** Continue editing a restored draft (clears the chip affordance). */
  continueDraft: () => void;
  /** Persist immediately then clear — call after successful send. */
  clearAfterSuccessfulSend: () => Promise<void>;
  /** Explicit discard — clears IndexedDB draft. */
  discard: () => Promise<void>;
}

/**
 * Play-comm composer draft: loads from IndexedDB, debounces saves at 250ms.
 * Clears only via clearAfterSuccessfulSend or discard.
 */
export function usePlayCommDraft(
  options: UsePlayCommDraftOptions | null,
): UsePlayCommDraftResult | null {
  const enabled = Boolean(options?.enabled !== false && options?.childId && options?.sessionId);
  const childId = options?.childId ?? "";
  const sessionId = options?.sessionId ?? "";

  const [draft, setDraft] = useState<PlayCommDraft>(() => emptyDraft(childId, sessionId));
  const [ready, setReady] = useState(false);
  const [restored, setRestored] = useState(false);
  const [continueAccepted, setContinueAccepted] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (!enabled) {
      setReady(false);
      return;
    }
    let cancelled = false;
    setReady(false);
    setContinueAccepted(false);
    void (async () => {
      const loaded = await loadDraft(childId, sessionId);
      if (cancelled) return;
      if (loaded && draftHasContent(loaded)) {
        setDraft(loaded);
        setRestored(true);
      } else {
        setDraft(emptyDraft(childId, sessionId));
        setRestored(false);
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
      void flushDraftSave(childId, sessionId);
    };
  }, [enabled, childId, sessionId]);

  const persist = useCallback(
    (next: PlayCommDraft) => {
      setDraft(next);
      if (!enabled) return;
      scheduleSaveDraft(next);
    },
    [enabled],
  );

  const setTypedText = useCallback(
    (text: string) => {
      persist({
        ...draftRef.current,
        childId,
        sessionId,
        typedText: text,
        updatedAt: new Date().toISOString(),
      });
    },
    [persist, childId, sessionId],
  );

  const appendSymbol = useCallback(
    (symbolId: string) => {
      if (!symbolId) return;
      const cur = draftRef.current;
      persist({
        ...cur,
        childId,
        sessionId,
        symbolIds: [...cur.symbolIds, symbolId],
        updatedAt: new Date().toISOString(),
      });
    },
    [persist, childId, sessionId],
  );

  const removeLastSymbol = useCallback(() => {
    const cur = draftRef.current;
    if (!cur.symbolIds.length) return;
    persist({
      ...cur,
      childId,
      sessionId,
      symbolIds: cur.symbolIds.slice(0, -1),
      updatedAt: new Date().toISOString(),
    });
  }, [persist, childId, sessionId]);

  const continueDraft = useCallback(() => {
    setContinueAccepted(true);
  }, []);

  const discard = useCallback(async () => {
    await flushDraftSave(childId, sessionId);
    await clearDraft(childId, sessionId);
    setDraft(emptyDraft(childId, sessionId));
    setRestored(false);
    setContinueAccepted(false);
  }, [childId, sessionId]);

  const clearAfterSuccessfulSend = useCallback(async () => {
    await flushDraftSave(childId, sessionId);
    await clearDraft(childId, sessionId);
    setDraft(emptyDraft(childId, sessionId));
    setRestored(false);
    setContinueAccepted(false);
  }, [childId, sessionId]);

  if (!enabled) return null;

  return {
    draft,
    ready,
    hasContent: draftHasContent(draft),
    restored: restored && !continueAccepted && draftHasContent(draft),
    setTypedText,
    appendSymbol,
    removeLastSymbol,
    continueDraft,
    clearAfterSuccessfulSend,
    discard,
  };
}
