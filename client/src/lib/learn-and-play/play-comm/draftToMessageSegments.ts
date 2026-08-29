import {
  getCore40Symbol,
  messageHasChildConfirmedSegment,
  messageSegmentSchema,
  type MessageSegment,
} from "@shared/learn-and-play/play-comm";

/**
 * Build child-authored confirmed segments from the typed + Core 40 draft.
 * Send is allowed only when at least one confirmed child segment exists.
 */
export function draftToMessageSegments(draft: {
  typedText: string;
  symbolIds: string[];
}): MessageSegment[] {
  const capturedAt = new Date().toISOString();
  const segments: MessageSegment[] = [];
  const typed = draft.typedText.trim();
  if (typed) {
    segments.push(
      messageSegmentSchema.parse({
        id: `typed:${capturedAt}`,
        modality: "typed",
        content: typed,
        author: "child",
        status: "confirmed",
        capturedAt,
      }),
    );
  }
  if (draft.symbolIds.length > 0) {
    segments.push(
      messageSegmentSchema.parse({
        id: `aac:${capturedAt}`,
        modality: "aac_symbol",
        symbolIds: [...draft.symbolIds],
        author: "child",
        status: "confirmed",
        capturedAt,
      }),
    );
  }
  return segments;
}

export function draftSendSpeech(draft: { typedText: string; symbolIds: string[] }): string {
  const symbols = draft.symbolIds
    .map((id) => getCore40Symbol(id)?.label ?? id)
    .join(" ");
  return [symbols, draft.typedText.trim()].filter(Boolean).join(". ");
}

export function draftCanSend(draft: { typedText: string; symbolIds: string[] }): boolean {
  return messageHasChildConfirmedSegment(draftToMessageSegments(draft));
}
