import type { ReactNode } from "react";
import {
  buildHelpMeSayMoreSuggestions,
  type FunctionalSupportPlan,
  type MessageSegment,
  type QuietModeDelta,
} from "@shared/learn-and-play/play-comm";
import { usePlayCommDraft } from "@/hooks/learn-and-play/usePlayCommDraft";
import { usePlayCommSpeech } from "@/hooks/learn-and-play/usePlayCommSpeech";
import { HelpMeSayMoreTray } from "./HelpMeSayMoreTray";

export interface PlayCommComposeSlotsArgs {
  childId: string;
  sessionId: string;
  enabled: boolean;
  /** @deprecated Compose tile-picker removed (ADR 006). Ignored. */
  composerVisible?: boolean;
  quietModeDelta?: QuietModeDelta | null;
  fullVocabulary?: boolean;
  activeSupportContext?: string;
  plan?: FunctionalSupportPlan;
  onSymbolTapped?: () => void;
  onSend?: (payload: {
    typedText: string;
    symbolIds: string[];
    segments: MessageSegment[];
  }) => boolean | Promise<boolean>;
}

/**
 * Help-me-say-more tray only. Compose tile-picker / Core 40 drawer removed (ADR 006).
 * AAC shadow quick-word row removed from UI (ranking/API retained for parity).
 */
export function usePlayCommComposeSlots({
  childId,
  sessionId,
  enabled,
  activeSupportContext,
  plan,
}: PlayCommComposeSlotsArgs): {
  composeSlot: ReactNode;
  aacShadowSlot: ReactNode;
  helpMeSayMoreSlot: ReactNode;
} {
  const draftApi = usePlayCommDraft(enabled ? { childId, sessionId, enabled: true } : null);
  const speech = usePlayCommSpeech();

  const spoken = (speech.spokenText ?? draftApi?.draft.typedText ?? "").trim();

  const suggestions = buildHelpMeSayMoreSuggestions({
    segmentText: spoken,
    activeSupportContext,
    plan: plan ? { approvedResponses: plan.approvedResponses } : undefined,
  });

  const showSpeechUi =
    speech.session.state === "listening" || speech.session.segments.length > 0;

  if (!enabled || !draftApi) {
    return { composeSlot: null, aacShadowSlot: null, helpMeSayMoreSlot: null };
  }

  return {
    composeSlot: null,
    aacShadowSlot: null,
    helpMeSayMoreSlot:
      showSpeechUi && suggestions.length > 0 ? (
        <HelpMeSayMoreTray
          suggestions={suggestions}
          pendingSuggestionId={speech.session.pendingSuggestionId}
          onSelect={speech.tapSuggestion}
        />
      ) : null,
  };
}
