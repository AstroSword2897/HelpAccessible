/**
 * Simulated user flows on the child tablet: load profile, tap AAC buttons,
 * verify session logs. Results are written to test-results/ via flowLogger.
 */
import React from "react";
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import ChildTablet from "./ChildTablet";
import { server } from "../../../../test/setup";
import { clearFlowLogs, logFlowEvent, writeFlowSummary } from "../../../../test/lib/flowLogger";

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

const sessionLogRequests: { body: unknown; at: string }[] = [];
/** Survives beforeEach clears — used for final summary */
const allSessionLogRequests: { body: unknown; at: string; test: string }[] = [];

describe("ChildTablet user flows (functional)", () => {
  beforeEach(() => {
    clearFlowLogs();
    sessionLogRequests.length = 0;
    logFlowEvent({ phase: "setup", action: "reset MSW session log capture" });
    // Mode URL sync writes ?mode= into history; isolate tests from each other.
    window.history.replaceState(null, "", "/child");
  });

  afterAll(() => {
    writeFlowSummary({
      suite: "ChildTablet.functional.test.tsx",
      totalSessionLogRequestsThisRun: allSessionLogRequests.length,
      lastBodies: allSessionLogRequests.slice(-8),
      eventTypesSeen: Array.from(
        new Set(allSessionLogRequests.map((r) => (r.body as { eventType?: string })?.eventType)),
      ),
    });
  });

  it("user sees Talk tile grid and tapping a tile POSTs session log with childId 1", async () => {
    const t0 = performance.now();
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", async () =>
        HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
      ),
      http.post("/api/session-logs", async ({ request }) => {
        const body = await request.json();
        const row = { body, at: new Date().toISOString() };
        sessionLogRequests.push(row);
        allSessionLogRequests.push({ ...row, test: "tap_need_communication" });
        const b = body as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: sessionLogRequests.length,
            childId: b.childId,
            eventType: b.eventType,
            details: b.details,
            isCorrect: b.isCorrect ?? null,
            responseTimeMs: b.responseTimeMs ?? null,
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    // Wait until child profile query settled — otherwise createLog bails (no childId) and no POST runs
    await waitFor(() => {
      expect(decodeURIComponent(screen.getByAltText("Avatar").getAttribute("src") ?? "")).toMatch(/My child/i);
    });
    expect(screen.getByTestId("tablet-live-region")).toBeInTheDocument();
    logFlowEvent({
      phase: "communicate",
      action: "grid visible",
      outcome: "pass",
      detail: { buttonsFound: true },
      durationMs: Math.round(performance.now() - t0),
    });

    const tile = screen.getByRole("button", { name: /help me please/i });
    fireEvent.click(tile);

    await waitFor(() => expect(sessionLogRequests.length).toBeGreaterThan(0));
    const last = sessionLogRequests[sessionLogRequests.length - 1]?.body as Record<string, unknown>;
    expect(last?.eventType).toBe("communication");
    expect(last?.childId).toBe(1);
    expect(String(last?.details ?? "")).toMatch(/help me please/i);

    logFlowEvent({
      phase: "communicate",
      action: "tap need / want",
      outcome: "pass",
      detail: { eventType: last?.eventType, childId: last?.childId },
    });
  });

  it("user switches to Learn without assessment — sees locked state and assessment CTA", async () => {
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/tablet/events", async () =>
        HttpResponse.json({ accepted: 1, deduped: 0 }, { status: 201 }),
      ),
      http.post("/api/session-logs", async ({ request }) => {
        const body = await request.json();
        const row = { body, at: new Date().toISOString() };
        sessionLogRequests.push(row);
        allSessionLogRequests.push({ ...row, test: "learn_tab_other" });
        const b = body as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: sessionLogRequests.length,
            childId: b.childId,
            eventType: b.eventType,
            details: b.details,
            isCorrect: b.isCorrect ?? null,
            responseTimeMs: b.responseTimeMs ?? null,
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(decodeURIComponent(screen.getByAltText("Avatar").getAttribute("src") ?? "")).toMatch(/My child/i);
    });
    fireEvent.click(screen.getByRole("button", { name: /learn/i }));

    await waitFor(() => {
      expect(screen.getByText(/lessons unlock after assessment/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: /skill assessment/i })).toHaveAttribute("href", "/assessment");

    logFlowEvent({
      phase: "learn",
      action: "locked without assessment",
      outcome: "pass",
      detail: { hasCta: true },
    });
  });

  it("with assessment, Talk still shows the communication tile grid", async () => {
    server.use(
      http.get("/api/prompts", () => HttpResponse.json([], { status: 200 })),
      http.get("/api/skill-assessment", () =>
        HttpResponse.json(
          {
            id: 1,
            childId: 1,
            domainScores: {
              communication: 1,
              social: 2,
              adaptive: 3,
              play: 3,
            },
            supportLevel: 2,
            recommendedComplexity: 2,
            freeResponseData: null,
            aiSummary: null,
            completedAt: new Date().toISOString(),
          },
          { status: 200 },
        ),
      ),
      http.post("/api/session-logs", async ({ request }) => {
        const body = await request.json();
        const row = { body, at: new Date().toISOString() };
        sessionLogRequests.push(row);
        allSessionLogRequests.push({ ...row, test: "assessment_hint_view" });
        const b = body as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: sessionLogRequests.length,
            childId: b.childId,
            eventType: b.eventType,
            details: b.details,
            isCorrect: b.isCorrect ?? null,
            responseTimeMs: b.responseTimeMs ?? null,
            createdAt: new Date().toISOString(),
          },
          { status: 201 },
        );
      }),
    );

    render(<ChildTablet />, { wrapper: createWrapper() });

    await waitFor(() => {
      expect(decodeURIComponent(screen.getByAltText("Avatar").getAttribute("src") ?? "")).toMatch(/My child/i);
    });
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /help me please/i })).toBeInTheDocument();
    });
    logFlowEvent({
      phase: "communicate",
      action: "communication grid visible with assessment",
      outcome: "pass",
    });
  });
});
