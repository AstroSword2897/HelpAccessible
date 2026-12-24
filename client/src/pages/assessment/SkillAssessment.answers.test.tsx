// Investigation 2026-12-22 (docs/audit/ASSESSMENT_AND_IDEAS_INVESTIGATION_2026-12-22.md): nothing is pre-selected,
// an unanswered question blocks Next, restart clears every answer, and the page sends exactly what was tapped.
import React from "react";
import { beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import SkillAssessment from "./SkillAssessment";
import { server } from "../../../../test/setup";
import { ASSESSMENT_DOMAIN_KEYS, itemCodeForAnswerKey, type AssessmentFixedDomainKey } from "@shared/assessment/fixedForm";
import { domainScoresFromAnswers, type DomainAnswerMap } from "@shared/assessment/deterministicScoring";

const LABELS = ["Limited / rarely", "Sometimes / emerging", "Often / consistently"] as const;
const repeat = (v: number, n: number) => Array.from({ length: n }, () => v);
/** One pattern per domain, in page order: all 1s, all 2s, all 3s, then three mixed ones. */
const PATTERNS: Record<AssessmentFixedDomainKey, number[]> = {
  communication: repeat(1, 12),
  social: repeat(2, 12),
  adaptive: repeat(3, 12),
  play: [1, 3, 1, 3, 1, 3, 1, 3, 1, 3, 1, 3],
  physical: [...repeat(3, 9), ...repeat(1, 3)],
  advanced: [...repeat(1, 7), ...repeat(2, 5)],
};
const EXPECTED: Record<AssessmentFixedDomainKey, number> = { communication: 1, social: 2, adaptive: 3, play: 2, physical: 3, advanced: 1 };

function createWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

/** The radio for question `i` (0-based, in page order) with answer `value` (1–3). */
const radioFor = (i: number, value: number) => screen.getAllByRole("radio", { name: LABELS[value - 1] })[i] as HTMLInputElement;
const answerDomain = (values: readonly number[]) => values.forEach((v, i) => fireEvent.click(radioFor(i, v)));
const checkedCount = () => (screen.getAllByRole("radio") as HTMLInputElement[]).filter((r) => r.checked).length;

describe("SkillAssessment answers (investigation 2026-12-22)", () => {
  let posted: { itemResponses: { itemCode: string; response: number }[]; domainScores: Record<string, number> } | null;

  beforeEach(() => {
    posted = null;
    localStorage.setItem("auxel_onboarding_complete_v1", "1");
    localStorage.setItem("auxel_active_child_id", "1");
    server.use(
      http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
      http.post("/api/skill-assessment", async ({ request }) => {
        posted = (await request.json()) as typeof posted;
        return HttpResponse.json(
          { id: 1, childId: 1, domainScores: posted?.domainScores ?? {}, supportLevel: 2, recommendedComplexity: 2, completedAt: new Date().toISOString() },
          { status: 201 },
        );
      }),
    );
  });

  const start = async () => {
    render(<SkillAssessment />, { wrapper: createWrapper() });
    fireEvent.click(await screen.findByRole("button", { name: /Start questionnaire/i }));
    await screen.findByText(/Domain 1 of/i);
  };

  it("starts with no answer selected and Next disabled", async () => {
    await start();
    expect(screen.getAllByRole("radio")).toHaveLength(36);
    expect(checkedCount()).toBe(0);
    expect(screen.getByRole("button", { name: /Next domain/i })).toBeDisabled();
  });

  it("keeps Next disabled with one question unanswered, and enables it when the last is answered", async () => {
    await start();
    answerDomain(PATTERNS.communication.slice(0, 11));
    expect(checkedCount()).toBe(11);
    expect(screen.getByRole("button", { name: /Next domain/i })).toBeDisabled();
    fireEvent.click(radioFor(11, 2));
    expect(screen.getByRole("button", { name: /Next domain/i })).not.toBeDisabled();
  });

  it("shows exactly the tapped answer as selected, and a second tap moves the selection", async () => {
    await start();
    fireEvent.click(radioFor(0, 3));
    expect(radioFor(0, 3).checked).toBe(true);
    expect(radioFor(0, 2).checked).toBe(false);
    fireEvent.click(radioFor(0, 1));
    expect(radioFor(0, 1).checked).toBe(true);
    expect(radioFor(0, 3).checked).toBe(false);
    expect(checkedCount()).toBe(1);
  });

  it("sends exactly the 72 tapped answers, scores each domain from them, and Restart clears everything", { timeout: 30_000 }, async () => {
    await start();
    for (let d = 0; d < ASSESSMENT_DOMAIN_KEYS.length; d++) {
      const domain = ASSESSMENT_DOMAIN_KEYS[d];
      await screen.findByText(new RegExp(`Domain ${d + 1} of`, "i"));
      expect(checkedCount()).toBe(0); // a new domain never carries answers over
      answerDomain(PATTERNS[domain]);
      const last = d === ASSESSMENT_DOMAIN_KEYS.length - 1;
      fireEvent.click(screen.getByRole("button", { name: last ? /See results/i : /Next domain/i }));
      if (!last) fireEvent.click(await screen.findByRole("button", { name: /Continue to/i }));
    }
    await waitFor(() => expect(posted).not.toBeNull());

    const expectedAnswers: DomainAnswerMap = Object.assign(
      {},
      ...ASSESSMENT_DOMAIN_KEYS.map((d) => Object.fromEntries(PATTERNS[d].map((v, i) => [`${d}-${i}`, v]))),
    );
    const expectedItems = ASSESSMENT_DOMAIN_KEYS.flatMap((d) =>
      PATTERNS[d].map((v, i) => ({ itemCode: itemCodeForAnswerKey(d, i), response: v })),
    );
    const byCode = (a: { itemCode: string }, b: { itemCode: string }) => a.itemCode.localeCompare(b.itemCode);
    expect([...posted!.itemResponses].sort(byCode)).toEqual([...expectedItems].sort(byCode));
    expect(posted!.domainScores).toEqual(domainScoresFromAnswers(expectedAnswers));
    for (const d of ASSESSMENT_DOMAIN_KEYS) expect(posted!.domainScores[d]).toBe(EXPECTED[d]);

    fireEvent.click(await screen.findByRole("button", { name: /Correct or retake answers/i }));
    fireEvent.click(await screen.findByRole("button", { name: /Start questionnaire/i }));
    await screen.findByText(/Domain 1 of/i);
    expect(checkedCount()).toBe(0);
    expect(screen.getByRole("button", { name: /Next domain/i })).toBeDisabled();
  });
});
