/**
 * 2026-10-28 (docs/ADAPTIVE_UI_NOTES.md): on a locked tablet the assessment route is refused, so the adaptive baseline
 * fell back to 2 for every child. The tablet now takes the assessed level from the adaptive state, and opening Talk
 * starts a session, which lets session demand and sensory load reset.
 */
import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { adaptiveReadModel, server } from "../../../../test/setup";
import ChildTablet from "./ChildTablet";

function renderTablet() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Router>
        <ChildTablet />
      </Router>
    </QueryClientProvider>,
  );
}

// Signals that move help neither up nor down, so the level shown is the baseline itself.
const NEUTRAL_METRICS = { sessionLoadScore: 0.6, stabilityIndex: 0.5, adaptationConsistencyScore: 0.5, communicationSuccessRate: 0.6, safetyViolationCount: 0 };
const adaptiveEvents: string[] = [];

function neutralState() {
  const base = adaptiveReadModel(1);
  return { ...base, uiContract: { ...base.uiContract, metrics: NEUTRAL_METRICS }, assessmentSupportLevel: 3 };
}

describe("the tablet's adaptive baseline and session start", () => {
  beforeEach(() => {
    adaptiveEvents.length = 0;
    localStorage.setItem("auxel_active_child_id", "1");
    server.use(
      // What a locked tablet gets from the assessment route.
      http.get("/api/skill-assessment", () =>
        HttpResponse.json({ error: { code: "CHILD_MODE_LOCKED", message: "Not available while a child is using this tablet." } }, { status: 403 }),
      ),
      http.get("/api/adaptive/state", () => HttpResponse.json(neutralState())),
      // The server answers SESSION_STARTED with the same state, so nothing but the baseline sets the level.
      http.post("/api/adaptive/event", async ({ request }) => {
        adaptiveEvents.push(((await request.json()) as { eventType: string }).eventType);
        return HttpResponse.json(neutralState(), { status: 201 });
      }),
    );
  });

  it("uses the assessed level from the adaptive state even though the assessment route is refused", async () => {
    renderTablet();
    const row = await screen.findByTestId("talk-support-row");
    await waitFor(() => expect(row).toHaveAttribute("data-adaptive-support-level", "3"));
    // Level 3 is the baseline itself, not help added on top of a level-2 fallback.
    expect(document.querySelector("[data-adaptive-assistance]")).toHaveAttribute("data-adaptive-assistance", "baseline");
  });

  it("opening Talk starts a session once", async () => {
    renderTablet();
    await screen.findByTestId("talk-support-row");
    await waitFor(() => expect(adaptiveEvents).toContain("SESSION_STARTED"));
    expect(adaptiveEvents.filter((e) => e === "SESSION_STARTED")).toHaveLength(1);
  });
});
