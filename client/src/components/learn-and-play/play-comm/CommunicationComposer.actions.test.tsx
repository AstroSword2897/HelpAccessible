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

const CHILD_ID = "9";
const SESSION_ID = "compose-actions";

function Harness({ onSend }: { onSend?: () => boolean }) {
  const draftApi = usePlayCommDraft({ childId: CHILD_ID, sessionId: SESSION_ID, enabled: true });
  if (!draftApi) return null;
  return <CommunicationComposer draftApi={draftApi} onSend={onSend} />;
}

describe("CommunicationComposer actions", () => {
  beforeEach(() => {
    resetDraftStoreForTests();
  });

  afterEach(async () => {
    await clearDraft(CHILD_ID, SESSION_ID);
    resetDraftStoreForTests();
  });

  it("type text and send → draft cleared", async () => {
    const onSend = vi.fn(() => true);
    render(<Harness onSend={onSend} />);
    const textarea = await screen.findByLabelText("Type your message");
    await waitFor(() => {
      expect(textarea).not.toBeDisabled();
    });

    fireEvent.change(textarea, { target: { value: "hello" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(onSend).toHaveBeenCalledWith({ typedText: "hello", symbolIds: [] });
    });
    await waitFor(() => {
      expect((screen.getByLabelText("Type your message") as HTMLTextAreaElement).value).toBe("");
    });
  });

  it("Discard → draft cleared", async () => {
    render(<Harness />);
    const textarea = await screen.findByLabelText("Type your message");
    await waitFor(() => {
      expect(textarea).not.toBeDisabled();
    });
    fireEvent.change(textarea, { target: { value: "scratch" } });

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));

    await waitFor(() => {
      expect((screen.getByLabelText("Type your message") as HTMLTextAreaElement).value).toBe("");
    });
  });

  it("restored draft shows chip and locks editing until Continue", async () => {
    await saveDraftNow({
      ...emptyDraft(CHILD_ID, SESSION_ID),
      typedText: "saved",
      symbolIds: ["help"],
    });

    render(<Harness />);
    await screen.findByTestId("continue-draft-chip");

    const textarea = screen.getByLabelText("Type your message") as HTMLTextAreaElement;
    expect(textarea).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => {
      expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
    });
    expect(textarea).not.toBeDisabled();
    expect(textarea.value).toBe("saved");
  });
});
