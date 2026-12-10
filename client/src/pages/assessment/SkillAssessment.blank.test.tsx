/**
 * Regression: Skill Assessment must show gateway (not blank) after free-response + Next domain.
 */
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import SkillAssessment from "./SkillAssessment";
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

async function answerAllVisibleScaleQuestions() {
  // Each question has 3 radios; pick the first option ("Limited / rarely") for every group.
  const radios = screen.getAllByRole("radio", { name: /Limited \/ rarely/i });
  for (const radio of radios) {
    fireEvent.click(radio);
  }
}

describe("SkillAssessment blank after Next domain", () => {
  beforeEach(() => {
    localStorage.setItem("auxel_onboarding_complete_v1", "1");
    localStorage.setItem("auxel_active_child_id", "1");
    server.use(
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/skill-assessment", () =>
        HttpResponse.json(
          {
            id: 1,
            childId: 1,
            domainScores: {},
            supportLevel: 2,
            recommendedComplexity: 2,
            completedAt: new Date().toISOString(),
          },
          { status: 201 },
        ),
      ),
    );
  });

  it("shows gateway (not blank) after free response + Next domain", async () => {
    render(<SkillAssessment />, { wrapper: createWrapper() });

    await screen.findByRole("heading", { name: /Skill assessment/i });
    fireEvent.click(screen.getByRole("button", { name: /Start questionnaire/i }));

    await screen.findByText(/Domain 1 of/i);
    await answerAllVisibleScaleQuestions();

    const notes = screen.getByPlaceholderText(/strengths in X/i);
    fireEvent.change(notes, {
      target: { value: "Optional free response about communication performance." },
    });

    const next = screen.getByRole("button", { name: /Next domain/i });
    expect(next).not.toBeDisabled();
    fireEvent.click(next);

    // Bug: blank page — neither gateway nor domain content appears.
    await waitFor(() => {
      const gateway = screen.queryByText(/Section complete/i);
      const stillDomain = screen.queryByText(/Domain 1 of/i);
      const blank =
        gateway == null &&
        stillDomain == null &&
        screen.queryByRole("heading", { name: /Skill assessment/i }) == null &&
        screen.queryByText(/Assessment complete/i) == null;
      // Prefer asserting gateway appears (healthy). If blank, fail with clear message.
      expect(
        gateway,
        blank
          ? "BLANK: no gateway/domain/results content after Next domain"
          : "expected Section complete gateway after Next domain",
      ).toBeTruthy();
    });

    expect(screen.getByText(/Next:/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Continue to/i })).toBeInTheDocument();
  });

  // Walks all six domains through the UI; under full-suite load it needs more than the 5 s default.
  it("survives free response + Next domain + Continue across all domains to results", { timeout: 20_000 }, async () => {
    render(<SkillAssessment />, { wrapper: createWrapper() });
    fireEvent.click(await screen.findByRole("button", { name: /Start questionnaire/i }));

    // 6 domains: for each, answer, free-response, next; continue through gateways.
    for (let d = 0; d < 6; d++) {
      await screen.findByText(new RegExp(`Domain ${d + 1} of`, "i"));
      await answerAllVisibleScaleQuestions();
      fireEvent.change(screen.getByPlaceholderText(/strengths in X/i), {
        target: { value: `Notes for domain ${d + 1}` },
      });

      const nextLabel = d === 5 ? /See results/i : /Next domain/i;
      fireEvent.click(screen.getByRole("button", { name: nextLabel }));

      if (d < 5) {
        await waitFor(() => {
          expect(
            screen.queryByText(/Section complete/i),
            `blank after Next domain at domain ${d + 1}`,
          ).toBeTruthy();
        });
        fireEvent.click(screen.getByRole("button", { name: /Continue to/i }));
      }
    }

    await waitFor(() => {
      expect(
        screen.queryByText(/Setup questionnaire saved/i),
        "blank or missing results after final domain",
      ).toBeTruthy();
    });
    expect(
      screen.getByRole("heading", { name: /Caregiver-reported responses/i }),
    ).toBeInTheDocument();
  });

  // 2026-10-27 (found by the repeated synthetic runs): the results claimed the questionnaire was saved before the
  // server had persisted anything. A caregiver must never be shown the saved state when the request failed.
  it("a refused save does not say complete: it says not saved, keeps the answers, and offers to try again", { timeout: 20_000 }, async () => {
    server.use(
      http.post("/api/skill-assessment", () => HttpResponse.json({ message: "Database unavailable" }, { status: 500 })),
    );
    render(<SkillAssessment />, { wrapper: createWrapper() });
    fireEvent.click(await screen.findByRole("button", { name: /Start questionnaire/i }));
    for (let d = 0; d < 6; d++) {
      await screen.findByText(new RegExp(`Domain ${d + 1} of`, "i"));
      await answerAllVisibleScaleQuestions();
      fireEvent.click(screen.getByRole("button", { name: d === 5 ? /See results/i : /Next domain/i }));
      if (d < 5) fireEvent.click(await screen.findByRole("button", { name: /Continue to/i }));
    }
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Assessment not saved. Your answers are still here. Try again in a moment.",
    );
    expect(screen.queryByText(/Setup questionnaire saved/i)).toBeNull();
    expect(screen.getByText(/Domain 6 of/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /See results/i })).not.toBeDisabled();
    expect(document.body.textContent).not.toMatch(/DATABASE_URL|db:push/);
  });
});
