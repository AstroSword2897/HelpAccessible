import type { ReactNode } from "react";
import {
  CORE40_CATALOG,
  buildHelpMeSayMoreSuggestions,
  type FunctionalSupportPlan,
  type MessageSegment,
  type QuietModeDelta,
} from "@shared/learn-and-play/play-comm";
import { usePlayCommDraft } from "@/hooks/learn-and-play/usePlayCommDraft";
import { usePlayCommSpeech } from "@/hooks/learn-and-play/usePlayCommSpeech";
import { useAacShadow } from "@/hooks/learn-and-play/useAacShadow";
import { AacShadowRow } from "./AacShadowRow";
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
 * AAC shadow + help-me-say-more. Compose tile-picker / Core 40 drawer removed (ADR 006).
 */
export function usePlayCommComposeSlots({
  childId,
  sessionId,
  enabled,
  quietModeDelta = null,
  fullVocabulary = false,
  activeSupportContext,
  plan,
}: PlayCommComposeSlotsArgs): {
  composeSlot: ReactNode;
  aacShadowSlot: ReactNode;
  helpMeSayMoreSlot: ReactNode;
} {
  const draftApi = usePlayCommDraft(enabled ? { childId, sessionId, enabled: true } : null);
  const speech = usePlayCommSpeech();
  const top12Only = quietModeDelta?.symbolSetSize === "top12" && !fullVocabulary;
  const allowlist = top12Only
    ? [...CORE40_CATALOG].sort((a, b) => a.corePriority - b.corePriority).slice(0, 12).map((s) => s.id)
    : undefined;

  const spoken = (speech.spokenText ?? draftApi?.draft.typedText ?? "").trim();
  const recency = CORE40_CATALOG.filter((s) =>
    spoken.toLowerCase().includes(s.label.toLowerCase()),
  ).map((s, i) => ({ symbolId: s.id, recencyScore: 1 - i * 0.05 }));

  const shadowSymbols = useAacShadow({
    contextTagIds: activeSupportContext ? [activeSupportContext] : [],
    recency,
    symbolIdAllowlist: allowlist,
  });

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
    aacShadowSlot: (
      <AacShadowRow
        symbols={shadowSymbols}
        onSelect={(id) => {
          speech.tapAac(id);
        }}
      />
    ),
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
