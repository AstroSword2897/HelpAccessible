/**
 * Skill check v2 flow (docs/assessment/SKILL_CHECK_V2.md "Flow"): one question per screen, Back keeps the answer,
 * "Not sure" is never sent, questions above the child's age are skipped, notes are bounded, results show what the
 * server saved, and a refused save never says "complete" (2026-10-27 regression) and never leaves a blank page.
 */
import React from "react";
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import SkillAssessment from "./SkillAssessment";
import { server } from "../../../../test/setup";
import { FIXED_FORM_ITEMS } from "@shared/assessment/fixedForm";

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

type Posted = { itemResponses?: Array<{ itemCode: string; response: number }>; freeResponseData?: Record<string, string> } & Record<string, unknown>;

let posted: Posted[] = [];

function savedRow(domainScores: Record<string, number | null>, supportLevel = 2) {
  return {
    id: 1,
    childId: 1,
    domainScores,
    supportLevel,
    recommendedComplexity: 4 - supportLevel,
    freeResponseData: null,
    ageMonths: null,
    aiSummary: null,
    completedAt: new Date().toISOString(),
  };
}

beforeEach(() => {
  posted = [];
  localStorage.setItem("auxel_onboarding_complete_v1", "1");
  localStorage.setItem("auxel_active_child_id", "1");
  server.use(
    http.get("/api/skill-assessment", () => HttpResponse.json(null, { status: 200 })),
    http.post("/api/skill-assessment", async ({ request }) => {
      posted.push((await request.json()) as Posted);
      return HttpResponse.json(
        savedRow({ communication: 2, social: 2, adaptive: 2, play: 2, physical: 2, advanced: 2 }),
        { status: 201 },
      );
    }),
  );
});

async function start() {
  render(<SkillAssessment />, { wrapper: createWrapper() });
  await screen.findByRole("heading", { name: /Skill assessment/i });
  // Wait for the profile so the age-based question list is known before starting.
  await waitFor(() => expect(screen.getByRole("button", { name: /Start questionnaire/i })).not.toBeDisabled());
  fireEvent.click(screen.getByRole("button", { name: /Start questionnaire/i }));
}

/** Walk every screen: start each area, answer each question with `answer`, add a note, continue. */
async function walkAll(answer: RegExp, opts: { note?: string } = {}) {
  for (let guard = 0; guard < 200; guard++) {
    if (screen.queryByRole("heading", { name: /Setup questionnaire saved/i })) return;
    const startArea = screen.queryByRole("button", { name: /^Start this area/ });
    if (startArea) {
      fireEvent.click(startArea);
      continue;
    }
    const option = screen.queryByRole("button", { name: answer });
    if (option) {
      fireEvent.click(option);
      continue;
    }
    const notes = screen.queryByRole("textbox", { name: /Notes/i });
    if (notes) {
      if (opts.note) fireEvent.change(notes, { target: { value: opts.note } });
      const finish = screen.queryByRole("button", { name: /^See results/ });
      if (finish) {
        fireEvent.click(finish);
        return;
      }
      fireEvent.click(screen.getByRole("button", { name: /^Continue/ }));
      continue;
    }
    throw new Error(`blank or unknown screen: ${document.body.textContent?.slice(0, 200)}`);
  }
  throw new Error("did not finish within 200 screens");
}

describe("skill check v2 flow", () => {
  it("shows one question at a time with progress, and Back keeps the earlier answer", async () => {
    await start();
    fireEvent.click(await screen.findByRole("button", { name: /^Start this area/ }));

    const first = FIXED_FORM_ITEMS[0]!;
    expect(screen.getByRole("heading", { name: new RegExp(first.text.replace(/[?]/g, "\\?")) })).toBeInTheDocument();
    expect(screen.getByText(/Question 1 of 72/)).toBeInTheDocument();
    expect(screen.getByText(/Area 1 of 6/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^(Not yet|With help|On their own|Not sure)/ })).toHaveLength(4);

    fireEvent.click(screen.getByRole("button", { name: /^On their own/ }));
    expect(await screen.findByText(/Question 2 of 72/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Back/ }));
    expect(await screen.findByText(/Question 1 of 72/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^On their own/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^With help/ })).toHaveAttribute("aria-pressed", "false");
  });

  // #317 merge (docs/assessment/SKILL_CHECK_V2.md): saved answers are corrected by retaking, never by editing scores.
  it("the saved screen offers 'Correct or retake answers', which starts a fresh questionnaire", { timeout: 30_000 }, async () => {
    await start();
    await walkAll(/^With help/);
    await screen.findByRole("heading", { name: /Setup questionnaire saved/i });
    fireEvent.click(screen.getByRole("button", { name: /Correct or retake answers/i }));
    expect(screen.queryByRole("heading", { name: /Setup questionnaire saved/i })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: /^Start this area/ }));
    expect(await screen.findByText(/Question 1 of 72/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^With help/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("sends every answer as an item response with notes, no age, and shows what the server saved", { timeout: 30_000 }, async () => {
    await start();
    await walkAll(/^With help/, { note: "Loves trains." });

    await screen.findByRole("heading", { name: /Setup questionnaire saved/i });
    expect(posted).toHaveLength(1);
    const body = posted[0]!;
    expect(body.itemResponses).toHaveLength(72);
    expect(body.itemResponses!.every((r) => r.response === 2)).toBe(true);
    expect(body).not.toHaveProperty("ageMonths");
    expect(body.freeResponseData?.["communication-performance"]).toBe("Loves trains.");
    // Results come from the server's saved row: every area 2 → "Often with help".
    expect(screen.getAllByText(/Often with help/)).toHaveLength(6);
    expect(screen.getByText(/Skills .* is building with help/)).toBeInTheDocument();
  });

  it("never sends \"Not sure\", and refuses to save when no area has enough answers", { timeout: 30_000 }, async () => {
    await start();
    await walkAll(/^Not sure/);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Not enough answers to score any area/);
    expect(posted).toHaveLength(0);
    expect(screen.queryByRole("heading", { name: /Setup questionnaire saved/i })).toBeNull();
  });

  it("skips questions above the child's age", async () => {
    const twoYearsAgo = new Date();
    twoYearsAgo.setUTCFullYear(twoYearsAgo.getUTCFullYear() - 2);
    twoYearsAgo.setUTCDate(1);
    server.use(
      http.get("/api/child-profile", () =>
        HttpResponse.json({
          id: 1, userId: 1, name: "My child", avatar: "a.png", theme: "playful", complexityLevel: 1,
          interfaceType: "hybrid", sensoryPreferences: { sound: true, vibration: true, visualFeedback: true },
          communicationBoard: { icons: {} }, playtimeEnabled: true, dateOfBirth: twoYearsAgo.toISOString().slice(0, 10),
          behaviorDataRevision: 0, setupAcknowledgedAt: "2026-01-01T00:00:00.000Z",
        }),
      ),
    );
    await start();
    fireEvent.click(await screen.findByRole("button", { name: /^Start this area/ }));
    const total = Number(/Question 1 of (\d+)/.exec(document.body.textContent ?? "")?.[1]);
    const expected = FIXED_FORM_ITEMS.filter((i) => i.minAgeMonths <= 24).length;
    expect(total).toBe(expected);
    expect(total).toBeLessThan(72);
  });

  it("bounds notes to 500 characters and asks for no identifying details", async () => {
    await start();
    fireEvent.click(await screen.findByRole("button", { name: /^Start this area/ }));
    for (let i = 0; i < 12; i++) fireEvent.click(await screen.findByRole("button", { name: /^With help/ }));
    const notes = await screen.findByRole("textbox", { name: /Notes/i });
    expect(notes).toHaveAttribute("maxLength", "500");
    expect(screen.getByText(/don't include names, addresses, or medical record numbers/i)).toBeInTheDocument();
  });

  it("a refused save does not say complete: it says not saved, keeps the answers, and offers to try again", { timeout: 30_000 }, async () => {
    server.use(
      http.post("/api/skill-assessment", () => HttpResponse.json({ message: "Database unavailable" }, { status: 500 })),
    );
    await start();
    await walkAll(/^On their own/);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Assessment not saved. Your answers are still here. Try again in a moment.",
    );
    expect(screen.queryByRole("heading", { name: /Setup questionnaire saved/i })).toBeNull();
    expect(screen.getByRole("button", { name: /^See results/ })).not.toBeDisabled();
    expect(document.body.textContent).not.toMatch(/DATABASE_URL|db:push/);
  });
});
