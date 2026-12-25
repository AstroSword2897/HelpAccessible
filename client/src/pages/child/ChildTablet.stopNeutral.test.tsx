/**
 * ChildTablet Stop shows NeutralStopOptions only — never auto-navigates to /support.
 */
import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";
import { withPlaytimeOn } from "../../../../test/support/playtimeOn";

// PLAY-OFF-1: these tests exercise Playtime itself, so they turn it on.
withPlaytimeOn();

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

describe("ChildTablet Stop → NeutralStopOptions", () => {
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

  it("Stop shows neutral options and never navigates to /support", async () => {
    render(<ChildTablet />, { wrapper: createWrapper() });
    await screen.findByTestId("learner-stop");
    fireEvent.click(screen.getByTestId("learner-stop"));

    const options = await screen.findByTestId("neutral-stop-options");
    expect(within(options).getByText("Stay quietly")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/child");
    expect(screen.queryByTestId("explicit-support-overlay")).not.toBeInTheDocument();
  });

  it("Open support is an explicit choice only", async () => {
    render(<ChildTablet />, { wrapper: createWrapper() });
    await screen.findByTestId("learner-stop");
    fireEvent.click(screen.getByTestId("learner-stop"));
    const options = await screen.findByTestId("neutral-stop-options");
    fireEvent.click(within(options).getByText("Open support"));

    await waitFor(() => {
      expect(screen.getByTestId("explicit-support-overlay")).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe("/child");
  });
});
