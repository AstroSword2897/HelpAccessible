import type { ReactNode } from "react";
import {
  CORE40_CATALOG,
  buildHelpMeSayMoreSuggestions,
  type FunctionalSupportPlan,
  type MessageSegment,
  type QuietModeDelta,
} from "@shared/learn-and-play/play-comm";
import { draftToMessageSegments } from "@/lib/learn-and-play/play-comm/draftToMessageSegments";
import { usePlayCommDraft } from "@/hooks/learn-and-play/usePlayCommDraft";
import { usePlayCommSpeech } from "@/hooks/learn-and-play/usePlayCommSpeech";
import { useAacShadow } from "@/hooks/learn-and-play/useAacShadow";
import { CommunicationComposer } from "./CommunicationComposer";
import { Core40Drawer } from "./Core40Drawer";
import { AacShadowRow } from "./AacShadowRow";
import { HelpMeSayMoreTray } from "./HelpMeSayMoreTray";
import { TranscriptChip } from "./TranscriptChip";

export interface PlayCommComposeSlotsArgs {
  childId: string;
  sessionId: string;
  /**
   * AAC gate. When true the Core 40 drawer is returned regardless of composer
   * visibility (AAC_ALWAYS_AVAILABLE).
   */
  enabled: boolean;
  /**
   * Composer/transcript visibility only. Never gates `core40Slot`.
   * Defaults to true so existing callers keep their behaviour.
   */
  composerVisible?: boolean;
  quietModeDelta?: QuietModeDelta | null;
  /** Explicit More words path — show the full Core 40 while Quiet Mode stays on. */
  fullVocabulary?: boolean;
  activeSupportContext?: string;
  plan?: FunctionalSupportPlan;
  /** When false, Core 40 is omitted — Fast Support is the always-on surface. */
  showCore40?: boolean;
  onSymbolTapped?: () => void;
  onSend?: (payload: {
    typedText: string;
    symbolIds: string[];
    segments: MessageSegment[];
  }) => boolean | Promise<boolean>;
}

/**
 * Shared draft + speech session for compose, Core 40, AAC shadow, and help_me_say_more.
 *
 * The Core 40 drawer is intentionally independent of `composerVisible`: a child
 * must be able to reach vocabulary without first opening the composer.
 */
export function usePlayCommComposeSlots({
  childId,
  sessionId,
  enabled,
  composerVisible = true,
  quietModeDelta = null,
  fullVocabulary = false,
  activeSupportContext,
  plan,
  showCore40 = false,
  onSymbolTapped,
  onSend,
}: PlayCommComposeSlotsArgs): {
  composeSlot: ReactNode;
  core40Slot: ReactNode;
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
    return { composeSlot: null, core40Slot: null, helpMeSayMoreSlot: null };
  }

  const hasChildSpeech = speech.session.segments.some((s) => s.author === "child");

  const core40Slot = showCore40 ? (
    <Core40Drawer
      onSelectSymbol={(id) => {
        // An explicit symbol tap is the child continuing a restored draft, and it
        // reveals the composer so nothing is appended to an invisible message.
        if (draftApi.restored) draftApi.continueDraft();
        onSymbolTapped?.();
        draftApi.appendSymbol(id);
        if (speech.session.state !== "idle" || speech.session.segments.length > 0) {
          speech.tapAac(id);
        }
      }}
      top12Only={top12Only}
      selectedSymbolIds={draftApi.draft.symbolIds}
      // Only the pre-load window disables taps; a tap before loadDraft resolves
      // would be overwritten by the restored draft.
      disabled={!draftApi.ready}
    />
  ) : null;

  if (!composerVisible) {
    return { composeSlot: null, core40Slot, helpMeSayMoreSlot: null };
  }

  return {
    core40Slot,
    composeSlot: (
      <CommunicationComposer
        draftApi={draftApi}
        extraSendEnabled={hasChildSpeech}
        onMic={speech.tapMic}
        onDiscardExtra={speech.reset}
        transcriptSlot={
          showSpeechUi ? (
            <TranscriptChip
              state={speech.transcriptState}
              text={speech.spokenText}
              onConfirm={() => {
                speech.confirmForSend();
              }}
            />
          ) : null
        }
        aacShadowSlot={
          showSpeechUi ? (
            <AacShadowRow symbols={shadowSymbols} onSelect={speech.tapAac} />
          ) : null
        }
        onSend={async (payload) => {
          const confirmed = speech.confirmForSend();
          const draftSegs = draftToMessageSegments(payload);
          const byId = new Map(draftSegs.map((seg) => [seg.id, seg]));
          for (const seg of confirmed.segments) {
            if (!byId.has(seg.id)) byId.set(seg.id, seg);
          }
          const segments = [...byId.values()];
          const ok = onSend ? await onSend({ ...payload, segments }) : true;
          if (ok) speech.reset();
          return ok;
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
