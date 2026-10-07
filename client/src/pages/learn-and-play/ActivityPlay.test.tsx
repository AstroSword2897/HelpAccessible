import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FALLBACK_THEME_ID, themeLabel, type LapThemeId } from "@shared/learn-and-play";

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
    source: "default" as "default" | "override" | "ia_affinity" | "kid_preference",
    themeLabel: "Train Station",
    override: "auto" as "auto" | LapThemeId,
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
const transitionMock = vi.fn();
vi.mock("@/lib/learn-and-play/playtimeRum", async () => {
  const actual = await vi.importActual<typeof import("@/lib/learn-and-play/playtimeRum")>(
    "@/lib/learn-and-play/playtimeRum",
  );
  return {
    ...actual,
    schedulePlaytimeRum: (...args: unknown[]) => scheduleMock(...args),
    reportTrialResultTransition: (...args: unknown[]) => transitionMock(...args),
  };
});

import ActivityPlay from "./ActivityPlay";

function renderPlay() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ActivityPlay />
    </QueryClientProvider>,
  );
}

describe("ActivityPlay pin, next activity, interact, fallback", () => {
  beforeEach(() => {
    useActiveChildMock.mockReturnValue({ activeChildId: 7 });
    themeState.status = "ready";
    themeState.data = {
      themeId: "train_station",
      source: "default",
      themeLabel: "Train Station",
      override: "auto",
      kidPreference: null,
      version: 1,
      illustratedWorld: false,
    };
    completeMock.mockReset();
    transitionMock.mockReset();
    scheduleMock.mockReset();
    setLocation.mockReset();
    localStorage.clear();
  });

  it("keeps pinned theme on the same mount when incoming resolution changes", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <ActivityPlay />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Train Station Challenge")).toBeInTheDocument();

    themeState.data = {
      ...themeState.data,
      themeId: "dino_dig",
      themeLabel: "Dino Dig",
      source: "override",
      override: "dino_dig",
    };
    rerender(
      <QueryClientProvider client={qc}>
        <ActivityPlay />
      </QueryClientProvider>,
    );
    expect(screen.getByText("Train Station Challenge")).toBeInTheDocument();
    expect(screen.queryByText("Dino Dig Challenge")).toBeNull();
  });

  it("next activity (fresh mount) uses the new theme", () => {
    themeState.data = {
      ...themeState.data,
      themeId: "dino_dig",
      themeLabel: "Dino Dig",
      source: "override",
      override: "dino_dig",
    };
    renderPlay();
    expect(screen.getByText("Dino Dig Challenge")).toBeInTheDocument();
  });

  it("completes correct and incorrect selections without crashing", async () => {
    completeMock.mockResolvedValue({
      starsTotal: 3,
      starsAwarded: 3,
      steppedDown: false,
      finalHelp: "INDEPENDENT",
      promptStepCount: 0,
      levelUp: null,
      capabilityUpdate: null,
      achievement: null,
      rewardEvent: {
        type: "independent_success",
        stars: 3,
        message: "Nice",
        reasonLabel: "Independent Choice",
      },
    });
    renderPlay();
    fireEvent.click(screen.getByRole("button", { name: "Train" }));
    await waitFor(() => expect(completeMock).toHaveBeenCalled());
    expect(completeMock.mock.calls[0][0]).toMatchObject({ choice: { correct: true } });
    await waitFor(() => expect(screen.getByText("Nice")).toBeInTheDocument());

    completeMock.mockClear();
    // locked after first click — second choice does not double-complete
    fireEvent.click(screen.getByRole("button", { name: "Cloud" }));
    expect(completeMock).toHaveBeenCalledTimes(0);
  });

  it("completes an incorrect selection with feedback", async () => {
    completeMock.mockResolvedValue({
      starsTotal: 0,
      starsAwarded: 0,
      steppedDown: false,
      finalHelp: "INDEPENDENT",
      promptStepCount: 0,
      levelUp: null,
      capabilityUpdate: null,
      achievement: null,
      rewardEvent: {
        type: "incorrect",
        stars: 0,
        message: "Try again",
        reasonLabel: "Keep going",
      },
    });
    renderPlay();
    fireEvent.click(screen.getByRole("button", { name: "Cloud" }));
    await waitFor(() => expect(completeMock).toHaveBeenCalled());
    expect(completeMock.mock.calls[0][0]).toMatchObject({ choice: { correct: false } });
    await waitFor(() => expect(screen.getByText("Try again")).toBeInTheDocument());
  });

  it("theme-resolution error UI is recoverable without crashing", () => {
    themeState.status = "error";
    themeState.data = null as unknown as typeof themeState.data;
    renderPlay();
    expect(screen.getByRole("alert")).toHaveTextContent(/Couldn’t load play world/i);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Train Station/i }));
    expect(screen.getByText(/fallback/i)).toBeInTheDocument();
    expect(screen.getByText(`${themeLabel(FALLBACK_THEME_ID)} Challenge`)).toBeInTheDocument();
  });

  it("offline fallback UI is recoverable", () => {
    themeState.status = "offline";
    themeState.data = null as unknown as typeof themeState.data;
    renderPlay();
    expect(screen.getByRole("alert")).toHaveTextContent(/offline/i);
    fireEvent.click(screen.getByRole("button", { name: /Continue with Train Station/i }));
    expect(screen.getByText(/fallback/i)).toBeInTheDocument();
    expect(screen.getByText(`${themeLabel(FALLBACK_THEME_ID)} Challenge`)).toBeInTheDocument();
  });

  it("schedules household RUM without childId", () => {
    renderPlay();
    expect(scheduleMock).toHaveBeenCalled();
    const arg = scheduleMock.mock.calls[0][0] as Record<string, unknown>;
    expect(arg).not.toHaveProperty("childId");
    expect(arg.themeId).toBe("train_station");
    expect(arg.trafficType).toBe("household");
    expect(arg.visualVariant).toBe("css_fallback");
  });

  it("RUM schedule throw does not crash the UI", () => {
    scheduleMock.mockImplementation(() => {
      throw new Error("rum exploded");
    });
    expect(() => renderPlay()).not.toThrow();
    expect(screen.getByText("Train Station Challenge")).toBeInTheDocument();
  });

  it("reports one trial-result transition with the mount's sampling decision and RUM session (AUX-146)", async () => {
    completeMock.mockResolvedValue({
      starsTotal: 3,
      starsAwarded: 3,
      steppedDown: false,
      finalHelp: "INDEPENDENT",
      promptStepCount: 0,
      levelUp: null,
      capabilityUpdate: null,
      achievement: null,
      rewardEvent: { type: "independent_success", stars: 3, message: "Nice", reasonLabel: "Independent Choice" },
    });
    renderPlay();
    const mount = scheduleMock.mock.calls[0][0] as { sampled: boolean; rumSessionId: string };

    fireEvent.click(screen.getByRole("button", { name: "Train" }));
    await waitFor(() => expect(screen.getByText("Nice")).toBeInTheDocument());

    await waitFor(() => expect(transitionMock).toHaveBeenCalledTimes(1));
    const report = transitionMock.mock.calls[0][0] as Record<string, unknown>;
    expect(report).toMatchObject({
      status: "ok",
      sampled: mount.sampled,
      rumSessionId: mount.rumSessionId,
      themeId: "train_station",
      visualVariant: "css_fallback",
    });
    expect(report.endedAt as number).toBeGreaterThanOrEqual(report.startedAt as number);
    expect(report).not.toHaveProperty("childId");
  });

  it("reports the transition as an error when the trial does not save (AUX-146)", async () => {
    completeMock.mockRejectedValue(new Error("Trial failed"));
    renderPlay();

    fireEvent.click(screen.getByRole("button", { name: "Train" }));

    await waitFor(() => expect(transitionMock).toHaveBeenCalledTimes(1));
    expect(transitionMock.mock.calls[0][0]).toMatchObject({ status: "error" });
  });
});
