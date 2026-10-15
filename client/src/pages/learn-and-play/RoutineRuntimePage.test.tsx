/**
 * V1-2: finishing a routine is not evidence of skill — no trials, no stars.
 * See docs/backlog/V1-2-routine-completion-no-skill-data.md §5.
 *
 * Intended function: drive the routine screen the way a child would (Next, then Finish) and
 * check what gets recorded:
 *  - no request to /api/learn-and-play/trials;
 *  - nothing in the child's device star ledger (`earns`, `stars`);
 *  - only the non-clinical `routine_completed` event, never `stars_awarded`.
 * Overall: before the fix, Finish wrote one "correct, INDEPENDENT, 0 ms" skill trial per step,
 * which fed levels, world unlocks and star totals. On a6e4ce5 the Finish test fails and shows
 * those fabricated trials; it passes after the fix.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import { storageKeyForChild } from "@shared/learn-and-play";
import RoutineRuntimePage from "./RoutineRuntimePage";

const CHILD_ID = 1;

vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => true,
}));

vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => ({ activeChildId: CHILD_ID, setActiveChildId: vi.fn() }),
}));

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ children: [{ id: CHILD_ID, name: "Ada" }] }),
}));

vi.mock("@/hooks/use-adaptive-state", () => ({
  useAdaptiveUiContract: () => ({ data: null }),
}));

vi.mock("@/lib/voiceTts", () => ({
  speakBrowserText: vi.fn().mockResolvedValue(undefined),
}));

const trackLapEvent = vi.fn();
vi.mock("@/lib/learn-and-play/analytics", () => ({
  trackLapEvent: (...args: unknown[]) => trackLapEvent(...args),
}));

const trialPosts: unknown[] = [];

function routineUrl(steps: Array<{ id: string; text: string }>): string {
  const payload = {
    name: "Morning",
    targetComplexity: 3,
    themeId: "train_station",
    domainId: "daily_living",
    steps: steps.map((s, i) => ({ ...s, imageUrl: `/assets/themes/train_station/steps/${i + 1}.svg` })),
  };
  return `/play/routine?data=${encodeURIComponent(JSON.stringify(payload))}`;
}

function renderAt(url: string) {
  window.history.replaceState(null, "", url);
  return render(
    <Router>
      <RoutineRuntimePage />
    </Router>,
  );
}

describe("RoutineRuntimePage (V1-2)", () => {
  beforeEach(() => {
    trialPosts.length = 0;
    trackLapEvent.mockReset();
    localStorage.removeItem(storageKeyForChild(CHILD_ID, "earns"));
    localStorage.removeItem(storageKeyForChild(CHILD_ID, "stars"));
    server.use(
      http.post("/api/learn-and-play/trials", async ({ request }) => {
        trialPosts.push(await request.json());
        return HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 });
      }),
    );
  });

  it("Finish records no trial, awards no stars, and returns to /play", async () => {
    renderAt(routineUrl([
      { id: "s1", text: "Brush teeth" },
      { id: "s2", text: "Get dressed" },
    ]));

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(await screen.findByRole("button", { name: "Finish" }));

    await waitFor(() => expect(window.location.pathname).toBe("/play"));
    expect(trialPosts).toEqual([]);
    expect(localStorage.getItem(storageKeyForChild(CHILD_ID, "earns"))).toBeNull();
    expect(localStorage.getItem(storageKeyForChild(CHILD_ID, "stars"))).toBeNull();
    const events = trackLapEvent.mock.calls.map((call) => call[0]);
    expect(events).toEqual(["routine_completed"]);
    expect(trackLapEvent.mock.calls[0]?.[1]).toEqual({ routineSessionId: expect.any(String) });
  });

  it("Next shows the following step and sends no trial", async () => {
    renderAt(routineUrl([
      { id: "s1", text: "Brush teeth" },
      { id: "s2", text: "Get dressed" },
    ]));

    expect(screen.getByText("Brush teeth")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(await screen.findByText("Get dressed")).toBeInTheDocument();
    expect(screen.queryByText("Brush teeth")).not.toBeInTheDocument();
    expect(trialPosts).toEqual([]);
    expect(trackLapEvent).not.toHaveBeenCalled();
  });

  it("missing routine data shows the missing-routine message", () => {
    renderAt("/play/routine");

    expect(screen.getByText("Missing routine.")).toBeInTheDocument();
  });

  // A link that parses as JSON but isn't a routine used to render a blank screen with no way out
  // but the browser's back button (review of PR #206).
  it.each([
    ["an empty object", {}],
    ["no steps", { name: "Morning", themeId: "train_station", steps: [] }],
    ["steps that aren't steps", { name: "Morning", themeId: "train_station", steps: [{ id: 1 }] }],
    ["a step with no text", { name: "Morning", themeId: "train_station", steps: [{ id: "a", text: "", imageUrl: "" }] }],
    ["a JSON array", []],
  ])("routine data with %s shows the missing-routine message", (_label, payload) => {
    renderAt(`/play/routine?data=${encodeURIComponent(JSON.stringify(payload))}`);

    expect(screen.getByText("Missing routine.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Home" })).toBeInTheDocument();
  });
});
