/**
 * V1-6 spelling on the UI-refresh build (docs/UI_REFRESH.md, "Space key and spelled words"): spelled letters are
 * spoken as a word, and Space separates words. Renders the real ChildTablet against MSW.
 */
import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";

vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => false }));

const speakCommunicationPhrase = vi.fn().mockResolvedValue(undefined);
vi.mock("@/lib/voiceTts", async () => {
  const actual = await vi.importActual<typeof import("@/lib/voiceTts")>("@/lib/voiceTts");
  return {
    ...actual,
    speakCommunicationPhrase: (...args: unknown[]) => speakCommunicationPhrase(...args),
    warmVoiceService: vi.fn(),
  };
});

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

const spoken = () => speakCommunicationPhrase.mock.calls.map((call) => String(call[0]));

async function openAlphabet() {
  render(<ChildTablet />, { wrapper: createWrapper() });
  fireEvent.click(await screen.findByRole("button", { name: "Alphabet / Spell" }));
  await screen.findByRole("button", { name: "C" });
}

function press(keys: string[]) {
  for (const key of keys) fireEvent.click(screen.getByRole("button", { name: key }));
}

describe("spelled words on the UI-refresh build (V1-6)", () => {
  beforeEach(() => {
    speakCommunicationPhrase.mockReset();
    speakCommunicationPhrase.mockResolvedValue(undefined);
    localStorage.clear();
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", () => HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 })),
      http.post("/api/session-logs", () => HttpResponse.json({ id: 1 }, { status: 201 })),
    );
  });

  it("C-A-T then Speak speaks the word 'cat', not 'C A T'", async () => {
    await openAlphabet();
    press(["C", "A", "T", "Speak"]);
    await waitFor(() => expect(spoken()).toContain("cat"));
    expect(spoken()).not.toContain("CAT");
  });

  it("Space separates words; a doubled space is ignored", async () => {
    await openAlphabet();
    press(["C", "A", "T", "Space", "Space", "D", "O", "G", "Speak"]);
    await waitFor(() => expect(spoken()).toContain("cat dog"));
  });
});
