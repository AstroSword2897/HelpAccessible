import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  DEFAULT_FAST_SUPPORT_TRAY,
  repairActionById,
  type DefaultSupportResponseId,
  type ExplicitContextSelection,
  type FunctionalSupportContext,
} from "@shared/learn-and-play/play-comm";
import type { LearnerSupportAction } from "@shared/instructional-safety/learnerSupportActions";
import { useAdaptiveUiContract } from "@/hooks/use-adaptive-state";
import { useQuietModeController } from "@/hooks/learn-and-play/useQuietModeController";
import { useToast } from "@/hooks/use-toast";
import { dispatchFastSupport } from "@/lib/learn-and-play/play-comm/dispatchFastSupport";
import {
  draftSendSpeech,
  draftToMessageSegments,
} from "@/lib/learn-and-play/play-comm/draftToMessageSegments";
import { postRepairEvent } from "@/lib/learn-and-play/play-comm/postRepairEvent";
import { postFunctionalSupportEvent } from "@/lib/learn-and-play/play-comm/postFunctionalSupportEvent";
import { sendPlayCommMessage } from "@/lib/learn-and-play/play-comm/sendPlayCommMessage";
import { mergeQuietModeWithAdaptive } from "@/lib/learn-and-play/play-comm/mergeQuietModeWithAdaptive";
import { getOrCreateLapSessionId } from "@/lib/learn-and-play/play-comm/sessionId";
import { flushDraftSave } from "@/lib/learn-and-play/play-comm/draftStore";
import {
  applyStopRequested,
  resolveNeutralStopOption,
} from "@/lib/learn-and-play/play-comm/stopWorkflow";
import { speakBrowserText } from "@/lib/voiceTts";
import { usePlayCommComposeSlots } from "@/components/learn-and-play/play-comm/usePlayCommComposeSlots";
import { useFunctionalSupportPlan } from "@/hooks/learn-and-play/useFunctionalSupportPlan";
import type { NeutralStopOption } from "@shared/learn-and-play/play-comm";

const LEARNER_SUPPORT_COPY: Record<LearnerSupportAction, string> = {
  break_requested: "Break",
  stop_requested: "Stopped",
  help_requested: "Help",
  more_time_requested: "More time",
  simpler_activity_requested: "Something simpler",
  different_activity_requested: "Something different",
  repeat_requested: "Again",
};

export interface UsePlayCommChromeArgs {
  childId: number | null;
  enabled: boolean;
  /** When true, composer starts open (PlayLayout). Galaxy starts closed. */
  composeOpenDefault?: boolean;
  /**
   * Parent already handles Stop (ChildTablet). When omitted, this hook runs
   * Neutral Stop itself so /play/* Fast Support is not a no-op.
   */
  onLearnerSupport?: (action: LearnerSupportAction) => void;
  handleStopLocally?: boolean;
}

/**
 * Shared Playtime chrome: Quiet Mode, compose slots, Fast Support dispatch,
 * and a spoken/visible acknowledgement so taps are never silent.
 */
export function usePlayCommChrome({
  childId,
  enabled,
  composeOpenDefault = false,
  onLearnerSupport,
  handleStopLocally,
}: UsePlayCommChromeArgs) {
  const ownStop = handleStopLocally ?? onLearnerSupport == null;
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const { data: uiContract } = useAdaptiveUiContract(childId);
  const quiet = useQuietModeController(childId, enabled);
  // Seeded synchronously so the first paint already has AAC instead of a frame
  // with no drawer while an effect resolves the session id.
  const [sessionId, setSessionId] = useState(() =>
    childId != null ? getOrCreateLapSessionId(childId) : "",
  );
  const [composeOpen, setComposeOpen] = useState(composeOpenDefault);
  const [fullVocabulary, setFullVocabulary] = useState(false);
  const [liveMessage, setLiveMessage] = useState("");
  const [showNeutralStop, setShowNeutralStop] = useState(false);

  useEffect(() => {
    if (childId == null) {
      setSessionId("");
      return;
    }
    setSessionId(getOrCreateLapSessionId(childId));
  }, [childId]);

  const presentation = useMemo(
    () => mergeQuietModeWithAdaptive(quiet.delta, uiContract),
    [quiet.delta, uiContract],
  );

  const audioOk = presentation.audioEnabled && presentation.nonessentialAudio !== "muted";

  const acknowledge = useCallback(
    (message: string) => {
      setLiveMessage(message);
      toast({ title: message, duration: 2200 });
      if (!audioOk) return;
      void speakBrowserText(message, { prepared: true, childId: childId ?? undefined }).catch(
        () => undefined,
      );
    },
    [audioOk, childId, toast],
  );

  /**
   * AAC_ALWAYS_AVAILABLE: the drawer gate is only "this surface is on and we
   * know who is talking". It must never include `composeOpen` (presentation) or
   * `presentation.composeAccess` (adaptive state).
   */
  const aacEnabled = enabled && childId != null && sessionId.length > 0;
  /** Composer/transcript visibility only. */
  const composerVisible = composeOpen && presentation.composeAccess;

  const supportPlan = useFunctionalSupportPlan(enabled ? childId : null);

  const { composeSlot, core40Slot, helpMeSayMoreSlot } = usePlayCommComposeSlots({
    childId: childId != null ? String(childId) : "",
    sessionId,
    enabled: aacEnabled,
    composerVisible,
    showCore40: false,
    quietModeDelta: quiet.delta,
    fullVocabulary,
    // Discoverability + feedback: a symbol tap reveals the draft it lands in.
    onSymbolTapped: () => setComposeOpen(true),
    activeSupportContext: supportPlan.activeContext ?? undefined,
    plan: supportPlan.activePlan,
    onSend: async (payload) => {
      if (childId == null || !sessionId) return false;
      const segments = payload.segments ?? draftToMessageSegments(payload);
      const result = await sendPlayCommMessage({
        childId,
        sessionId,
        segments,
      });
      if (result !== "sent") {
        acknowledge(
          result === "needs_confirmation"
            ? "Send needs a confirmed message"
            : "Message not sent",
        );
        return false;
      }
      acknowledge(draftSendSpeech(payload) || "Message sent");
      return true;
    },
  });

  const runLearnerSupport = useCallback(
    (action: LearnerSupportAction) => {
      onLearnerSupport?.(action);
      if (ownStop && action === "stop_requested") {
        const stop = applyStopRequested();
        if (stop.preserveDraft && childId != null && sessionId) {
          void flushDraftSave(String(childId), sessionId);
        }
        setShowNeutralStop(true);
      }
      // Always ack so tray taps are never silent (parent may also announce).
      acknowledge(LEARNER_SUPPORT_COPY[action] ?? action);
    },
    [acknowledge, childId, onLearnerSupport, ownStop, sessionId],
  );

  const onFastSupportAction = useCallback(
    (responseId: string) => {
      const item = DEFAULT_FAST_SUPPORT_TRAY.find((row) => row.id === responseId);
      if (!item || childId == null || !sessionId) return;
      void (async () => {
        const kind = await dispatchFastSupport({
          item,
          childId: String(childId),
          sessionId,
          contextId: supportPlan.activeContext ?? undefined,
          onLearnerSupport: runLearnerSupport,
        });
        if (kind === "functional_support") {
          acknowledge(item.label);
        }
      })();
    },
    [acknowledge, childId, runLearnerSupport, sessionId, supportPlan.activeContext],
  );

  const onRepairAction = useCallback(
    (actionId: string) => {
      const repair = repairActionById(actionId);
      if (childId != null && sessionId) {
        void postRepairEvent({
          actionId,
          childId: String(childId),
          sessionId,
        }).catch(() => undefined);
      }
      if (actionId === "i_need_quiet" && !quiet.active) {
        quiet.toggle();
      }
      if (actionId === "stop" && ownStop) {
        runLearnerSupport("stop_requested");
        return;
      }
      acknowledge(repair?.copy ?? actionId);
    },
    [acknowledge, childId, ownStop, quiet, runLearnerSupport, sessionId],
  );

  const onSupportGridSelect = useCallback(
    (responseId: string, label: string) => {
      if (childId == null || !sessionId) return;
      void postFunctionalSupportEvent({
        eventType: "functional_support_requested",
        childId: String(childId),
        sessionId,
        contextId: supportPlan.activeContext ?? undefined,
        responseId,
        modality: "direct_touch",
        initiatedBy: "child",
        timestamp: new Date().toISOString(),
      }).catch(() => undefined);
      acknowledge(label);
    },
    [acknowledge, childId, sessionId, supportPlan.activeContext],
  );

  const selectSupportContext = useCallback(
    (selection: ExplicitContextSelection, context: FunctionalSupportContext) => {
      supportPlan.selectContext(selection, context);
    },
    [supportPlan],
  );

  const onMoreWords = useCallback(() => {
    setFullVocabulary(true);
    setComposeOpen(true);
    acknowledge("More words");
  }, [acknowledge]);

  const onNeutralStopChoose = useCallback(
    (option: NeutralStopOption) => {
      const resolved = resolveNeutralStopOption(option);
      setShowNeutralStop(false);
      if (resolved.navigateTo) setLocation(resolved.navigateTo);
    },
    [setLocation],
  );

  return {
    quiet,
    presentation,
    sessionId,
    composeOpen,
    setComposeOpen,
    composeSlot,
    core40Slot,
    helpMeSayMoreSlot,
    liveMessage,
    showNeutralStop,
    supportPlan,
    selectSupportContext,
    onSupportGridSelect,
    onFastSupportAction,
    onRepairAction,
    onMoreWords,
    onNeutralStopChoose,
    onFastSupportById: (id: DefaultSupportResponseId) => onFastSupportAction(id),
  };
}
