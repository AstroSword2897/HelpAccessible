import { describe, expect, it } from "vitest";
import {
  confirmChildSegmentsForSend,
  createSpeechSession,
  speechCaptured,
  speechCaptureEndedWithoutResult,
  tapAacSymbol,
  tapHelpMeSayMore,
  tapMic,
  transcriptChipState,
  rejectTranscript,
  LOW_CONFIDENCE_THRESHOLD,
  MIC_SILENCE_TIMEOUT_MS,
} from "./speechSession";

describe("Dog state machine", () => {
  it("IDLE → mic → LISTENING → speech 'Dog' → TRANSCRIPT_UNCONFIRMED", () => {
    let session = createSpeechSession();
    expect(session.state).toBe("idle");
    session = tapMic(session);
    expect(session.state).toBe("listening");
    expect(transcriptChipState({ sessionState: session.state })).toBe("listening");

    session = speechCaptured(session, {
      content: "Dog",
      confidence: 0.9,
      id: "seg_001",
      now: "2026-08-22T14:00:00.000Z",
    });
    expect(session.state).toBe("transcript_unconfirmed");
    expect(session.segments).toEqual([
      {
        id: "seg_001",
        modality: "spoken",
        content: "Dog",
        author: "child",
        status: "unconfirmed",
        confidence: 0.9,
        capturedAt: "2026-08-22T14:00:00.000Z",
      },
    ]);
    expect(
      transcriptChipState({ sessionState: session.state, segment: session.segments[0] }),
    ).toBe("unconfirmed");
  });

  it("Branch A: Send confirms the spoken child segment", () => {
    let session = speechCaptured(tapMic(createSpeechSession()), {
      content: "Dog",
      id: "seg_001",
    });
    session = confirmChildSegmentsForSend(session);
    expect(session.segments[0]?.status).toBe("confirmed");
    expect(session.state).toBe("idle");
  });

  it("Branch B: AAC 'Show' adds a second chip; Send confirms both", () => {
    let session = speechCaptured(tapMic(createSpeechSession()), {
      content: "Dog",
      id: "seg_001",
    });
    session = tapAacSymbol(session, "show", { id: "seg_002" });
    expect(session.segments).toHaveLength(2);
    expect(session.segments[1]).toMatchObject({
      id: "seg_002",
      modality: "aac_symbol",
      symbolIds: ["show"],
      author: "child",
      status: "unconfirmed",
    });
    session = confirmChildSegmentsForSend(session);
    expect(session.segments.every((s) => s.status === "confirmed")).toBe(true);
  });

  it("Branch C: expansion requires a second explicit tap; Dog is untouched", () => {
    let session = speechCaptured(tapMic(createSpeechSession()), {
      content: "Dog",
      id: "seg_001",
    });
    const suggestion = {
      id: "help_me_say_more:phrase:0:dog",
      text: "I want to show you my dog",
      fromFunctionalSupport: false,
    };
    session = tapHelpMeSayMore(session, suggestion);
    expect(session.segments[1]).toMatchObject({
      id: suggestion.id,
      author: "system_suggestion",
      status: "unconfirmed",
      modality: "precomposed_phrase",
    });
    expect(session.segments[0]?.status).toBe("unconfirmed");
    expect(session.segments[0]?.content).toBe("Dog");

    const afterSendWithoutSecondTap = confirmChildSegmentsForSend(session);
    expect(afterSendWithoutSecondTap.segments[1]?.status).toBe("unconfirmed");

    session = tapHelpMeSayMore(session, suggestion);
    expect(session.segments[1]?.status).toBe("confirmed");
    expect(session.segments[0]?.content).toBe("Dog");
    expect(session.segments[0]?.status).toBe("unconfirmed");
  });

  it("confidence below 0.4 never auto-retries or auto-sends", () => {
    let session = tapMic(createSpeechSession());
    session = speechCaptured(session, { content: "Dog", confidence: 0.2, id: "seg_low" });
    expect(session.state).toBe("transcript_unconfirmed");
    expect(session.segments[0]?.confidence).toBeLessThan(LOW_CONFIDENCE_THRESHOLD);
    expect(
      transcriptChipState({ sessionState: session.state, segment: session.segments[0] }),
    ).toBe("low-confidence");
    expect(session.segments[0]?.status).toBe("unconfirmed");

    const stillIdleIfNotListening = speechCaptured(createSpeechSession(), {
      content: "Dog",
      confidence: 0.1,
    });
    expect(stillIdleIfNotListening.state).toBe("idle");
    expect(stillIdleIfNotListening.segments).toHaveLength(0);

    const cancelled = speechCaptureEndedWithoutResult(tapMic(createSpeechSession()));
    expect(cancelled.state).toBe("idle");
    expect(cancelled.segments).toHaveLength(0);
  });

  it("silence timeout is 8s and returns LISTENING to IDLE without an error segment", () => {
    expect(MIC_SILENCE_TIMEOUT_MS).toBe(8000);
    const timedOut = speechCaptureEndedWithoutResult(tapMic(createSpeechSession()));
    expect(timedOut.state).toBe("idle");
    expect(timedOut.segments).toHaveLength(0);
    expect(timedOut.pendingSuggestionId).toBeNull();
  });

  it("rejecting an unconfirmed transcript drops it and returns to IDLE", () => {
    let session = speechCaptured(tapMic(createSpeechSession()), {
      content: "Dog",
      confidence: 0.2,
      id: "seg_low",
    });
    session = rejectTranscript(session);
    expect(session.state).toBe("idle");
    expect(session.segments).toHaveLength(0);

    const confirmed = confirmChildSegmentsForSend(
      speechCaptured(tapMic(createSpeechSession()), { content: "Dog", id: "seg_ok" }),
    );
    expect(rejectTranscript(confirmed).segments).toHaveLength(1);
  });
});
