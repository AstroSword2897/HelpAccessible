import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import AbcLog from "./AbcLog";
import { server } from "../../../../test/setup";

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

const emptyPatterns = {
  childId: 1,
  computedAt: "2026-05-28T12:00:00.000Z",
  windowDays: 28,
  abcEventCount: 0,
  tabletEventCount: 0,
  severityCounts: { low: 0, medium: 0, high: 0 },
  weeklyAbcTrend: [],
  topAntecedents: [],
  topBehaviors: [],
  triggerLoops: [],
  topContextTags: [],
  tabletEngagement: {
    communicationTaps: 0,
    promptCompletions: 0,
    regulationRequests: 0,
    avgCommunicationsPerDay: null,
  },
  recoveryMinutesMedian: null,
  detectedPatterns: [],
  insights: [],
  measurementQuality: {
    status: "sufficient",
    analysisPeriod: "intervention",
    abstentionReasons: [],
    baselineObservationCount: 0,
    interventionObservationCount: 0,
    excludedBaselineObservationCount: 0,
    baselineComparison: "unavailable",
    skillStateUse: "context_only",
    promptLevelObservations: { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 },
  },
};

const emptyRecs = {
  childId: 1,
  computedAt: "2026-05-28T12:00:00.000Z",
  windowDays: 28,
  patterns: [],
  recommendations: [],
  suppressed: [],
  trace: [],
  metricsDigest: {
    abcEventCount: 0,
    tabletEventCount: 0,
    patternCount: 0,
  },
  clinicianReviewRequired: false,
  measurementQuality: {
    status: "sufficient",
    analysisPeriod: "intervention",
    abstentionReasons: [],
    baselineObservationCount: 0,
    interventionObservationCount: 0,
    excludedBaselineObservationCount: 0,
    baselineComparison: "unavailable",
    skillStateUse: "context_only",
    promptLevelObservations: { full: 0, partial: 0, gesture: 0, independent: 0, unknown: 0 },
  },
};

describe("AbcLog", () => {
  beforeEach(() => {
    localStorage.setItem("auxel_onboarding_complete_v1", "1");
    localStorage.setItem("auxel_active_child_id", "1");
    server.use(
      http.get("/api/behavior-events*", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/behavior-events/patterns*", () => HttpResponse.json(emptyPatterns, { status: 200 })),
      http.get("/api/behavior/recommendations*", () => HttpResponse.json(emptyRecs, { status: 200 })),
    );
  });

  // Owner review of #278 (2026-11-21): no ABC entries is a warning, not abstention; only a cut-off ABC history abstains.
  it("shows empty state when there are no ABC entries, without the 'more observations' notice", async () => {
    render(<AbcLog />, { wrapper: createWrapper() });
    expect(await screen.findByText("No ABC entries yet.")).toBeInTheDocument();
    expect(screen.queryByText("More observations are needed")).toBeNull();
  });

  it("shows the 'more observations' notice when the ABC history was cut off", async () => {
    server.use(
      http.get("/api/behavior/recommendations*", () =>
        HttpResponse.json(
          { ...emptyRecs, measurementQuality: { ...emptyRecs.measurementQuality, status: "abstained", abstentionReasons: ["EVENTS_TRUNCATED"] } },
          { status: 200 },
        ),
      ),
    );
    render(<AbcLog />, { wrapper: createWrapper() });
    expect(await screen.findByText("More observations are needed")).toBeInTheDocument();
    expect(screen.getByText(/history was incomplete/i)).toBeInTheDocument();
  });

  it("keeps Save disabled when antecedent is empty", async () => {
    render(<AbcLog />, { wrapper: createWrapper() });
    await screen.findByRole("heading", { name: /ABC quick log/i });

    fireEvent.change(screen.getByPlaceholderText(/What did you observe/i), {
      target: { value: "covering ears" },
    });
    fireEvent.change(screen.getByPlaceholderText(/What happened after/i), {
      target: { value: "quiet space" },
    });

    const save = screen.getByRole("button", { name: /Save entry/i });
    expect(save).toBeDisabled();
  });

  describe("suggestions the sign-off gate refused are never shown (SIGN-2, A-12)", () => {
    const pattern = {
      patternId: "A_B_HIGH_CORRELATION",
      severity: "watch",
      confidence: 0.8,
      title: "Often happens around transitions",
      summary: "s",
      evidence: { windowDays: 28 },
    };
    const suggestion = (over: Record<string, unknown>) => ({
      interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
      rank: 1,
      effectivePriority: 100,
      title: "Use a transition visual before changes",
      caregiverAction: "Show a simple first-then or countdown before the known trigger.",
      href: "/dashboard/config",
      triggeredByPatterns: ["A_B_HIGH_CORRELATION"],
      trace: [],
      requiresHumanReview: true,
      ...over,
    });
    const respond = (rec: Record<string, unknown>) =>
      server.use(
        http.get("/api/behavior/recommendations*", () =>
          HttpResponse.json({ ...emptyRecs, patterns: [pattern], recommendations: [rec] }, { status: 200 }),
        ),
      );

    it("a suggestion refused as unsigned (production) is not shown at all", async () => {
      respond(suggestion({ eligible: false, reason: "unsigned_rule" }));
      render(<AbcLog />, { wrapper: createWrapper() });
      await screen.findByText("No ABC entries yet.");
      // Give the recommendations query time to land before asserting absence.
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByText("Recommended next steps")).not.toBeInTheDocument();
      expect(screen.queryByText("Use a transition visual before changes")).not.toBeInTheDocument();
      expect(screen.queryByText(/first-then or countdown/)).not.toBeInTheDocument();
    });

    it("an eligible suggestion is shown with its pattern in plain words, never the pattern id", async () => {
      respond(suggestion({ eligible: true }));
      render(<AbcLog />, { wrapper: createWrapper() });
      expect(await screen.findByText("Recommended next steps")).toBeInTheDocument();
      expect(screen.getByText("Use a transition visual before changes")).toBeInTheDocument();
      // Plain pattern name (owner decision 2026-10-27), never the engine's title for it.
      expect(
        screen.getByText("Why we suggest this: you have logged the same thing happening before a hard moment several times"),
      ).toBeInTheDocument();
      expect(screen.queryByText(/Often happens around transitions/)).toBeNull();
      expect(screen.queryByText(/A_B_HIGH_CORRELATION/)).not.toBeInTheDocument();
    });

    // RAG-1 §2.4 (P5.8): with source evidence on, each idea shows its sources, apart from the idea.
    it("an idea with an approved source shows its sources, apart from the idea", async () => {
      const rec = suggestion({ eligible: true });
      server.use(
        http.get("/api/behavior/recommendations*", () =>
          HttpResponse.json(
            {
              ...emptyRecs,
              patterns: [pattern],
              recommendations: [rec],
              evidence: {
                rulesetVersion: "rag-annotate-1",
                byIntervention: { PRE_TRANSITION_VISUAL_SCHEDULE: {
                  rule: "E1",
                  records: [
                    {
                      evidenceId: "syn-ok:a:1",
                      sourceId: "syn-ok",
                      sourceTitle: "Synthetic guide",
                      sourceUrl: "https://example.invalid/guide",
                      sourceSection: "Transitions",
                      passage: "A synthetic passage about showing what comes next.",
                      topic: "PRE_TRANSITION_VISUAL_SCHEDULE",
                      retrievalScore: 1,
                      publicationDate: "2024-01-01",
                      retrievedAt: "2026-10-28T00:00:00.000Z",
                      limitations: null,
                    },
                  ],
                  cautions: [],
                } },
              },
            },
            { status: 200 },
          ),
        ),
      );
      render(<AbcLog />, { wrapper: createWrapper() });
      const sources = await screen.findByRole("region", { name: "Sources" });
      expect(sources).toHaveTextContent("A synthetic passage about showing what comes next.");
      expect(sources).toHaveTextContent("Synthetic guide");
    });

    it("an idea with no approved source shows no sources box (RAG-5)", async () => {
      const rec = suggestion({ eligible: true });
      server.use(
        http.get("/api/behavior/recommendations*", () =>
          HttpResponse.json(
            {
              ...emptyRecs,
              patterns: [pattern],
              recommendations: [rec],
              evidence: {
                rulesetVersion: "rag-annotate-1",
                byIntervention: { PRE_TRANSITION_VISUAL_SCHEDULE: { rule: "E3", records: [], cautions: [] } },
              },
            },
            { status: 200 },
          ),
        ),
      );
      render(<AbcLog />, { wrapper: createWrapper() });
      expect(await screen.findByText("Recommended next steps")).toBeInTheDocument();
      // RAG-5: an idea with no approved source shows no sources box and no "nothing yet" sentence.
      expect(screen.queryByRole("region", { name: "Sources" })).not.toBeInTheDocument();
      expect(screen.queryByText(/No published source/)).not.toBeInTheDocument();
    });

    it("shows no sources area while source evidence is off", async () => {
      respond(suggestion({ eligible: true }));
      render(<AbcLog />, { wrapper: createWrapper() });
      expect(await screen.findByText("Recommended next steps")).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Sources" })).not.toBeInTheDocument();
    });
  });

  // D-14: the entry keeps the time it happened; a time the server would refuse is stopped before sending; a refused
  // save says so and keeps what was typed.
  describe("when did it happen? (D-14)", () => {
    const fill = () => {
      fireEvent.change(screen.getByPlaceholderText(/What happened right before/i), { target: { value: "change of plan" } });
      fireEvent.change(screen.getByPlaceholderText(/What did you observe/i), { target: { value: "cried" } });
      fireEvent.change(screen.getByPlaceholderText(/What happened after/i), { target: { value: "comforted" } });
    };
    const capturePosts = (status = 201, json: Record<string, unknown> = { id: 1 }) => {
      const bodies: Array<Record<string, unknown>> = [];
      server.use(
        http.post("/api/behavior-events", async ({ request }) => {
          bodies.push((await request.json()) as Record<string, unknown>);
          return HttpResponse.json(json, { status });
        }),
      );
      return bodies;
    };

    it('"1 hour ago" sends the time an hour back, not the time of saving', async () => {
      const bodies = capturePosts();
      render(<AbcLog />, { wrapper: createWrapper() });
      await screen.findByRole("heading", { name: /ABC quick log/i });
      fill();
      fireEvent.click(screen.getByRole("button", { name: "1 hour ago" }));
      fireEvent.click(screen.getByRole("button", { name: /Save entry/i }));
      await waitFor(() => expect(bodies).toHaveLength(1));
      const ageMs = Date.now() - Date.parse(String(bodies[0].occurredAt));
      expect(ageMs).toBeGreaterThan(55 * 60_000);
      expect(ageMs).toBeLessThan(65 * 60_000);
    });

    it("a time in the future is stopped with a plain message and nothing is sent", async () => {
      const bodies = capturePosts();
      render(<AbcLog />, { wrapper: createWrapper() });
      await screen.findByRole("heading", { name: /ABC quick log/i });
      fill();
      const tomorrow = new Date(Date.now() + 24 * 3600_000);
      const local = new Date(tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
      fireEvent.change(screen.getByLabelText("When did it happen?"), { target: { value: local } });
      fireEvent.click(screen.getByRole("button", { name: /Save entry/i }));
      // Exact text: the caregiver's words, never a raw validation error.
      expect((await screen.findByRole("alert")).textContent).toBe("That time is in the future. Choose when it happened.");
      expect(bodies).toHaveLength(0);
    });

    it('a refused save says "Entry not saved" and keeps what was typed', async () => {
      capturePosts(400, { message: "That time is more than 90 days ago.", field: "occurredAt" });
      render(<AbcLog />, { wrapper: createWrapper() });
      await screen.findByRole("heading", { name: /ABC quick log/i });
      fill();
      fireEvent.click(screen.getByRole("button", { name: /Save entry/i }));
      expect((await screen.findByRole("alert")).textContent).toBe("Entry not saved: That time is more than 90 days ago.");
      expect(screen.getByPlaceholderText(/What did you observe/i)).toHaveValue("cried");
    });
  });

  // SIGN-2: a caregiver reads patterns in plain words; internal pattern ids never reach the page.
  it("detected patterns are listed by title and summary, never by pattern id", async () => {
    server.use(
      http.get("/api/behavior-events/patterns*", () =>
        HttpResponse.json(
          {
            ...emptyPatterns,
            abcEventCount: 20,
            detectedPatterns: [
              {
                patternId: "A_B_HIGH_CORRELATION_ESCALATING",
                severity: "watch",
                confidence: 0.8,
                title: "Escalating antecedent → behavior correlation",
                summary: '"Transition to tablet" often precedes "Elopement".',
                evidence: { windowDays: 28 },
              },
            ],
          },
          { status: 200 },
        ),
      ),
    );
    render(<AbcLog />, { wrapper: createWrapper() });
    expect(
      await screen.findByText(
        "You have logged the same thing happening before a hard moment several times, and you rated many of those moments high",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/antecedent|correlation/i)).toBeNull();
    expect(screen.getByText('"Transition to tablet" often precedes "Elopement".')).toBeInTheDocument();
    expect(screen.getByText("Found in 20 ABC entries from the last 28 days.")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/A_B_HIGH_CORRELATION|pattern ids?/i);
  });
});
