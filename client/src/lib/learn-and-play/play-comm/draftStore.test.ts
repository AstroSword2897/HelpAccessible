import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDraft,
  draftHasContent,
  draftKey,
  emptyDraft,
  flushDraftSave,
  loadDraft,
  resetDraftStoreForTests,
  saveDraftNow,
  scheduleSaveDraft,
} from "./draftStore";

describe("draftStore", () => {
  beforeEach(() => {
    resetDraftStoreForTests();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    resetDraftStoreForTests();
  });

  it("builds draft:{childId}:{sessionId} keys", () => {
    expect(draftKey("12", "99")).toBe("draft:12:99");
  });

  it("debounces scheduleSaveDraft at 250ms", async () => {
    const draft = { ...emptyDraft("1", "s1"), typedText: "hi" };
    scheduleSaveDraft(draft, 250);
    scheduleSaveDraft({ ...draft, typedText: "hello" }, 250);
    await vi.advanceTimersByTimeAsync(249);
    expect(await loadDraft("1", "s1")).toMatchObject({ typedText: "hello" });
    await vi.advanceTimersByTimeAsync(1);
    await flushDraftSave("1", "s1");
    const loaded = await loadDraft("1", "s1");
    expect(loaded?.typedText).toBe("hello");
  });

  it("clears only via clearDraft", async () => {
    await saveDraftNow({ ...emptyDraft("2", "s2"), typedText: "x", symbolIds: ["help"] });
    expect(draftHasContent(await loadDraft("2", "s2"))).toBe(true);
    await clearDraft("2", "s2");
    expect(await loadDraft("2", "s2")).toBeNull();
  });
});
