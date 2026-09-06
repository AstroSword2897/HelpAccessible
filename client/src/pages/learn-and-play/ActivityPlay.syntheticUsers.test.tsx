import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { chooseLikeKid, createRng, scriptForPersona, type KidTap } from "@shared/learn-and-play/syntheticUsers";
import type { LapThemeId } from "@shared/learn-and-play";

const setLocation = vi.fn();
vi.mock("wouter", () => ({
  useLocation: () => ["/play/communication/comm_request", setLocation],
  useParams: () => ({ domainId: "communication", subdomainId: "comm_request" }),
  Link: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const useActiveChildMock = vi.fn();
vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => useActiveChildMock(),
}));

const themeState = {
  status: "ready" as "loading" | "ready" | "error" | "offline",
  data: {
    themeId: "train_station" as LapThemeId,
    source: "override" as "default" | "override" | "ia_affinity" | "kid_preference",
    themeLabel: "Train Station",
    override: "train_station" as "auto" | LapThemeId,
    kidPreference: null,
    version: 1,
    illustratedWorld: false,
  },
  refetch: vi.fn(),
  isFetching: false,
};

vi.mock("@/hooks/learn-and-play/useResolvedLapTheme", async () => {
  const actual = await vi.importActual<typeof import("@/hooks/learn-and-play/useResolvedLapTheme")>(
    "@/hooks/learn-and-play/useResolvedLapTheme",
  );
  return {
    ...actual,
    useResolvedLapTheme: () => themeState,
  };
});

vi.mock("@/components/learn-and-play/PlayLayout", () => ({
  PlayLayout: ({ children }: { children: React.ReactNode }) => <div data-testid="play-layout">{children}</div>,
}));

const completeMock = vi.fn();
vi.mock("@/services/learn-and-play/completeActivityTrial", () => ({
  completeActivityTrial: (...args: unknown[]) => completeMock(...args),
}));

const scheduleMock = vi.fn();
vi.mock("@/lib/learn-and-play/playtimeRum", async () => {
  const actual = await vi.importActual<typeof import("@/lib/learn-and-play/playtimeRum")>(
    "@/lib/learn-and-play/playtimeRum",
  );
  return {
    ...actual,
    schedulePlaytimeRum: (...args: unknown[]) => scheduleMock(...args),
  };
});

import ActivityPlay from "./ActivityPlay";

function growth(tap: KidTap) {
  return {
    starsTotal: tap.correct ? 3 : 0,
    starsAwarded: tap.correct ? 3 : 0,
    steppedDown: !tap.correct,
    finalHelp: tap.correct ? "INDEPENDENT" : "VISUAL",
    promptStepCount: tap.promptStepCount,
    levelUp: null,
    capabilityUpdate: null,
    achievement: null,
    rewardEvent: {
      type: tap.correct ? "independent_success" : "incorrect",
      stars: tap.correct ? 3 : 0,
      message: tap.correct ? "Nice work" : "Try the next one",
      reasonLabel: tap.correct ? "Independent Choice" : "Keep going",
    },
  };
}

function renderPlay() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ActivityPlay />
    </QueryClientProvider>,
  );
}

describe("ActivityPlay synthetic kid + caregiver", () => {
  beforeEach(() => {
    useActiveChildMock.mockReturnValue({ activeChildId: 76 });
    themeState.status = "ready";
    themeState.data = {
      themeId: "train_station",
      source: "override",
      themeLabel: "Train Station",
      override: "train_station",
      kidPreference: null,
      version: 1,
      illustratedWorld: false,
    };
    completeMock.mockReset();
    scheduleMock.mockReset();
    setLocation.mockReset();
    localStorage.clear();
  });

  it("returning household: kid taps from the persona script, pin holds, next mount is Dino", async () => {
    const script = scriptForPersona("returning", "SU-008", 8);
    const rng = createRng(8);
    const firstTap = chooseLikeKid(
      [
        { id: "cargo", label: "Train", correct: true },
        { id: "cloud", label: "Cloud", correct: false },
        { id: "chair", label: "Chair", correct: false },
      ],
      script.kidStyle,
      rng,
    );
    completeMock.mockResolvedValue(growth(firstTap));

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ActivityPlay />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Train Station Challenge")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: firstTap.label }));
    await waitFor(() => expect(completeMock).toHaveBeenCalled());
    expect(completeMock.mock.calls[0][0]).toMatchObject({
      choice: { correct: firstTap.correct },
    });
    await waitFor(() =>
      expect(screen.getByText(firstTap.correct ? "Nice work" : "Try the next one")).toBeInTheDocument(),
    );

    themeState.data = {
      ...themeState.data,
      themeId: "dino_dig",
      themeLabel: "Dino Dig",
      override: "dino_dig",
    };
    rerender(
      <QueryClientProvider client={qc}>
        <ActivityPlay />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Train Station Challenge")).toBeInTheDocument();

    themeState.data = {
      ...themeState.data,
      themeId: "dino_dig",
      themeLabel: "Dino Dig",
      override: "dino_dig",
    };
    renderPlay();
    expect(screen.getByText("Dino Dig Challenge")).toBeInTheDocument();
  });

  it("hesitant new-caregiver kid uses a hint and still finishes", async () => {
    const script = scriptForPersona("new_caregiver", "SU-001", 4);
    expect(script.wantsHint).toBe(true);
    completeMock.mockResolvedValue(
      growth({
        optionId: "cargo",
        label: "Train",
        correct: true,
        firstResponseLatencyMs: 2600,
        promptStepCount: 1,
      }),
    );
    renderPlay();
    fireEvent.click(screen.getByRole("button", { name: "Need a hint" }));
    fireEvent.click(screen.getByRole("button", { name: "Train" }));
    await waitFor(() => expect(completeMock).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByText("Nice work")).toBeInTheDocument());
  });
});
