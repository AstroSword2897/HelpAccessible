/**
 * Header Break/Stop are delegated to the play-comm Fast Support path.
 * Stop must surface neutral options only — never auto-navigate to /support.
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";

const flags = { lapEnabled: true };
vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

function createWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

async function renderTablet() {
  render(<ChildTablet />, { wrapper: createWrapper() });
  await screen.findByTestId("learner-stop");
}

describe("ChildTablet header Fast Support delegation", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/child");
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.post("/api/tablet/events", async () =>
        HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
      ),
      http.post("/api/session-logs", async () => HttpResponse.json({ id: 1 }, { status: 201 })),
    );
  });

  afterEach(() => {
    flags.lapEnabled = true;
  });

  it("header Stop shows neutral options and never navigates to /support", async () => {
    await renderTablet();

    fireEvent.click(screen.getByTestId("learner-stop"));

    const options = await screen.findByTestId("neutral-stop-options");
    expect(within(options).getByText("Stay quietly")).toBeInTheDocument();
    expect(within(options).getByText("Open support")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/child");
  });

  it("choosing stay quietly dismisses the options without leaving the tablet", async () => {
    await renderTablet();

    fireEvent.click(screen.getByTestId("learner-stop"));
    const options = await screen.findByTestId("neutral-stop-options");
    fireEvent.click(within(options).getByText("Stay quietly"));

    await waitFor(() => {
      expect(screen.queryByTestId("neutral-stop-options")).not.toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/child");
  });

  it("header Break does not open the neutral stop options", async () => {
    await renderTablet();

    fireEvent.click(screen.getByTestId("learner-break"));

    await waitFor(() => {
      expect(screen.getByTestId("learner-break")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("neutral-stop-options")).not.toBeInTheDocument();
    expect(window.location.pathname).toBe("/child");
  });

  it("Break/Stop are absent from the DOM when the Learn & Play UI flag is disabled", async () => {
    flags.lapEnabled = false;
    render(<ChildTablet />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(screen.queryByLabelText("Loading child profile")).not.toBeInTheDocument();
    });

    expect(screen.queryByTestId("learner-break")).not.toBeInTheDocument();
    expect(screen.queryByTestId("learner-stop")).not.toBeInTheDocument();
  });

  it("Break/Stop are absent from the DOM when the per-child playtime flag is disabled", async () => {
    server.use(
      http.get("/api/child-profile", () =>
        HttpResponse.json(
          {
            id: 1,
            userId: 1,
            name: "My child",
            avatar: "default-avatar.png",
            theme: "playful",
            complexityLevel: 1,
            interfaceType: "hybrid",
            sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
            communicationBoard: { icons: {} },
            playtimeEnabled: false,
          },
          { status: 200 },
        ),
      ),
    );
    render(<ChildTablet />, { wrapper: createWrapper() });
    await waitFor(() => {
      expect(screen.queryByLabelText("Loading child profile")).not.toBeInTheDocument();
    });

    expect(screen.queryByTestId("learner-break")).not.toBeInTheDocument();
    expect(screen.queryByTestId("learner-stop")).not.toBeInTheDocument();
  });
});
