import type { ReactNode } from "react";
import type { QuietModeDelta } from "@shared/learn-and-play/play-comm";
import { usePlayCommDraft } from "@/hooks/learn-and-play/usePlayCommDraft";
import { CommunicationComposer } from "./CommunicationComposer";
import { Core40Drawer } from "./Core40Drawer";

export interface PlayCommComposeSlotsArgs {
  childId: string;
  sessionId: string;
  enabled: boolean;
  quietModeDelta?: QuietModeDelta | null;
  onSend?: (payload: { typedText: string; symbolIds: string[] }) => boolean | Promise<boolean>;
}

/**
 * Shared draft state for compose + Core 40 slots.
 * Pass enabled=false (feature gate) to keep the hook inert.
 */
export function usePlayCommComposeSlots({
  childId,
  sessionId,
  enabled,
  quietModeDelta = null,
  onSend,
}: PlayCommComposeSlotsArgs): { composeSlot: ReactNode; core40Slot: ReactNode } {
  const draftApi = usePlayCommDraft(enabled ? { childId, sessionId, enabled: true } : null);
  const top12Only = quietModeDelta?.symbolSetSize === "top12";

  if (!enabled || !draftApi) {
    return { composeSlot: null, core40Slot: null };
  }

  return {
    composeSlot: <CommunicationComposer draftApi={draftApi} onSend={onSend} />,
    core40Slot: (
      <Core40Drawer
        onSelectSymbol={draftApi.appendSymbol}
        top12Only={top12Only}
        selectedSymbolIds={draftApi.draft.symbolIds}
        disabled={!draftApi.ready || draftApi.restored}
      />
    ),
  };
}
