import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { usePlayCommDraft } from "@/hooks/learn-and-play/usePlayCommDraft";
import {
  clearDraft,
  emptyDraft,
  resetDraftStoreForTests,
  saveDraftNow,
} from "@/lib/learn-and-play/play-comm/draftStore";
import { CommunicationComposer } from "./CommunicationComposer";

const CHILD_ID = "42";
const SESSION_ID = "session-1";

function Harness({ onSend }: { onSend?: () => boolean }) {
  const draftApi = usePlayCommDraft({ childId: CHILD_ID, sessionId: SESSION_ID, enabled: true });
  if (!draftApi) return null;
  return <CommunicationComposer draftApi={draftApi} onSend={onSend} />;
}

describe("CommunicationComposer", () => {
  beforeEach(() => {
    resetDraftStoreForTests();
  });

  afterEach(async () => {
    await clearDraft(CHILD_ID, SESSION_ID);
    resetDraftStoreForTests();
  });

  it("sends typed text without a compose chip or Core 40 drawer", async () => {
    await saveDraftNow({ ...emptyDraft(CHILD_ID, SESSION_ID), typedText: "hello", symbolIds: [] });
    resetDraftStoreForTests();
    const onSend = vi.fn(() => true);
    render(<Harness onSend={onSend} />);
    await screen.findByTestId("communication-composer");
    expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await waitFor(() => {
      expect((screen.getByLabelText("Type your message") as HTMLTextAreaElement).value).toBe("");
    });
  });
});
