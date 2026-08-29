import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Router } from "wouter";
import { PlayLayout } from "./PlayLayout";

const flags = { lapEnabled: true, childId: 1 as number | null };

vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => ({
    activeChildId: flags.childId,
    setActiveChildId: vi.fn(),
  }),
}));

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    children: [{ id: 1, name: "Ada" }],
  }),
}));

vi.mock("@/hooks/use-adaptive-state", () => ({
  useAdaptiveUiContract: () => ({ data: null }),
}));

vi.mock("@/lib/voiceTts", () => ({
  speakBrowserText: vi.fn().mockResolvedValue(undefined),
}));

describe("PlayLayout compose slots", () => {
  beforeEach(() => {
    flags.lapEnabled = true;
    flags.childId = 1;
    sessionStorage.clear();
  });

  it("with LAP UI enabled and an active child, Fast Support appears and composer starts closed", async () => {
    render(
      <Router>
        <PlayLayout>
          <div>galaxy</div>
        </PlayLayout>
      </Router>,
    );

    expect(screen.getByText("galaxy")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("fast-support-tray")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
  });

  it("with LAP disabled, children render without compose slots", () => {
    flags.lapEnabled = false;
    render(
      <Router>
        <PlayLayout>
          <div>galaxy-only</div>
        </PlayLayout>
      </Router>,
    );

    expect(screen.getByText("galaxy-only")).toBeInTheDocument();
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
  });

  it("the compose toggle hides and restores the composer", async () => {
    render(
      <Router>
        <PlayLayout>
          <div>galaxy</div>
        </PlayLayout>
      </Router>,
    );

    const toggle = await screen.findByTestId("play-comm-compose-toggle");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("communication-composer")).toBeNull();

    fireEvent.click(toggle);
    await screen.findByTestId("communication-composer");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
  });

  it("Fast Support Break acknowledges instead of no-op", async () => {
    render(
      <Router>
        <PlayLayout>
          <div>galaxy</div>
        </PlayLayout>
      </Router>,
    );

    await waitFor(() => {
      expect(screen.getByTestId("fast-support-tray")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("play-comm-compose-toggle"));
    await waitFor(() => {
      expect(screen.getByTestId("communication-composer")).toBeInTheDocument();
    });
    fireEvent.click(within(screen.getByTestId("fast-support-tray")).getByRole("button", { name: /^break$/i }));
    await waitFor(() => {
      expect(screen.getByTestId("play-comm-ack")).toHaveTextContent("Break");
    });
  });
});
