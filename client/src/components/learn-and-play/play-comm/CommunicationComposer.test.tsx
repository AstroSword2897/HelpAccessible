import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

/** Seeds IndexedDB then drops the cache so mount must read from the real store. */
async function seedStoredDraft(typedText: string, symbolIds: string[] = []) {
  await saveDraftNow({ ...emptyDraft(CHILD_ID, SESSION_ID), typedText, symbolIds });
  resetDraftStoreForTests();
}

function chipDiscardButton() {
  return within(screen.getByTestId("continue-draft-chip")).getByRole("button", { name: "Discard" });
}

describe("CommunicationComposer + ContinueDraftChip", () => {
  beforeEach(() => {
    resetDraftStoreForTests();
  });

  afterEach(async () => {
    await clearDraft(CHILD_ID, SESSION_ID);
    resetDraftStoreForTests();
  });

  it("renders no chip when no draft is stored", async () => {
    render(<Harness />);
    await screen.findByTestId("communication-composer");
    await waitFor(() => {
      expect(screen.getByLabelText("Type your message")).not.toBeDisabled();
    });
    expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
  });

  it("shows the chip for a restored draft and hides it after discard", async () => {
    await seedStoredDraft("I want", ["want"]);

    render(<Harness />);
    await screen.findByTestId("continue-draft-chip");
    expect(screen.getByLabelText("Type your message")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();

    fireEvent.click(chipDiscardButton());

    await waitFor(() => {
      expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
    });
    expect((screen.getByLabelText("Type your message") as HTMLTextAreaElement).value).toBe("");
  });

  it("hides the chip after Continue while keeping the draft content editable", async () => {
    await seedStoredDraft("more please");

    render(<Harness />);
    await screen.findByTestId("continue-draft-chip");

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => {
      expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
    });
    const textarea = screen.getByLabelText("Type your message") as HTMLTextAreaElement;
    expect(textarea.value).toBe("more please");
    expect(textarea).not.toBeDisabled();
  });

  it("clears the stored draft on successful send so the chip does not return", async () => {
    await seedStoredDraft("all done");

    const onSend = vi.fn(() => true);
    render(<Harness onSend={onSend} />);

    await screen.findByTestId("continue-draft-chip");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Send" })).not.toBeDisabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => {
      expect(onSend).toHaveBeenCalledWith({ typedText: "all done", symbolIds: [] });
    });
    await waitFor(() => {
      expect((screen.getByLabelText("Type your message") as HTMLTextAreaElement).value).toBe("");
    });

    // A remount must not resurrect the chip — the store row is gone.
    resetDraftStoreForTests();
    render(<Harness />);
    await waitFor(() => {
      expect(screen.queryByTestId("continue-draft-chip")).toBeNull();
    });
  });
});
