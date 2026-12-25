/**
 * C-2 §3.1: each recommendation card shows its own feedback in plain words for a parent: status, the goal,
 * the next check-in, and, when stalled, a gentle "what's getting in the way" prompt. No internal codes.
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { RankedIntervention } from "@shared/behavior/interventionRules";
import { INTERVENTION_CATALOG, type InterventionId } from "@shared/behavior/interventionCatalog";
import { GOAL_TEXT_TEMPLATES } from "@shared/behavior/carePlanPatch";
import { RecommendationCard } from "./RecommendationCard";
import { EVIDENCE_COPY } from "@shared/rag/evidence";
import { ideasDoneSentence, isAwaitingClinicalReview, visibleRecommendations } from "@/lib/recommendationDisclosure";

const base: RankedIntervention = {
  interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE",
  rank: 1,
  effectivePriority: 54,
  title: "Use a visual schedule before transitions",
  caregiverAction: "Show the picture schedule a minute before each change.",
  href: "/dashboard/talk",
  triggeredByPatterns: ["A_B_HIGH_CORRELATION"],
  trace: [],
  eligible: true,
  requiresHumanReview: true,
};

function renderCard(rec: Partial<RankedIntervention>) {
  return render(
    <ul>
      <RecommendationCard
        rec={{ ...base, ...rec }}
        onDone={vi.fn()}
        doneDisabled={false}
      />
    </ul>,
  );
}

function renderCardWithEvidence(evidence: ComponentProps<typeof RecommendationCard>["evidence"]) {
  return render(
    <ul>
      <RecommendationCard
        rec={base}
        evidence={evidence}
        onDone={vi.fn()}
        doneDisabled={false}
      />
    </ul>,
  );
}

describe("RecommendationCard (C-2)", () => {
  // Owner decision 2026-10-27: plain words for caregivers, and a reason they can understand.
  it("a goal saved with the old clinical wording is shown in today's plain wording", () => {
    renderCard({
      feedback: {
        status: "in_plan",
        suggestedTarget:
          "Use a visual schedule or first-then board before known transitions to reduce antecedent-driven escape behavior.",
      },
    });
    expect(screen.getByText(GOAL_TEXT_TEMPLATES.PRE_TRANSITION_VISUAL_SCHEDULE)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/antecedent|escape behavior/i);
  });

  it("no catalog entry, goal or reason uses clinical terms on the card", () => {
    const CLINICAL = /antecedent|escape|regulation mode|reinforce|correlation|adherence|episode|[A-Z]{2,}_[A-Z]/i;
    for (const id of Object.keys(INTERVENTION_CATALOG) as InterventionId[]) {
      const entry = INTERVENTION_CATALOG[id];
      const { unmount } = renderCard({
        interventionId: id,
        title: entry.title,
        caregiverAction: entry.caregiverAction,
        triggeredByPatterns: ["A_B_HIGH_CORRELATION_ESCALATING", "LOW_RECOVERY_RATE"],
        reason: "unsigned_rule",
        feedback: { status: "new", suggestedTarget: GOAL_TEXT_TEMPLATES[id] },
      });
      expect(document.body.textContent, id).not.toMatch(CLINICAL);
      unmount();
    }
  });

  it("shows a new idea with its goal and why it is suggested, in plain words", () => {
    renderCard({ feedback: { status: "new", suggestedTarget: "Use the picture schedule at 4 of 5 transitions." } });
    expect(screen.getByText("Suggested")).toBeInTheDocument();
    expect(screen.getByText("Use the picture schedule at 4 of 5 transitions.")).toBeInTheDocument();
    expect(
      screen.getByText("Why we suggest this: you have logged the same thing happening before a hard moment several times"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/A_B_HIGH_CORRELATION|PRE_TRANSITION|Priority \d/)).toBeNull();
  });

  // D-13: never imply something was saved. A new idea is not in the plan, so its goal is only a suggestion.
  it("a new idea's goal reads 'Suggested goal'; an idea in the plan reads 'Your goal'", () => {
    const { unmount } = renderCard({ feedback: { status: "new", suggestedTarget: "Goal text" } });
    expect(screen.getByText("Suggested goal:")).toBeInTheDocument();
    expect(screen.queryByText("Your goal:")).toBeNull();
    unmount();
    for (const status of ["in_plan", "practising", "stalled"] as const) {
      const view = renderCard({ feedback: { status, suggestedTarget: "Goal text" } });
      expect(screen.getByText("Your goal:")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("shows when the next check-in is for an intervention in the plan", () => {
    renderCard({ feedback: { status: "in_plan", suggestedTarget: "Goal", nextReviewAt: "2026-10-23" } });
    expect(screen.getByText("In your plan")).toBeInTheDocument();
    expect(screen.getByText(/Next check-in/)).toHaveTextContent(/Oct 23/);
  });

  // ADR-019: a completion records an attempt, not a result, so the card never says "Going well".
  it("says it was tried recently and when it was last done, never 'Going well'", () => {
    renderCard({ feedback: { status: "practising", lastCompletedAt: "2026-10-14T10:00:00.000Z" } });
    expect(screen.getByText("Tried recently")).toBeInTheDocument();
    expect(screen.queryByText("Going well")).toBeNull();
    expect(screen.getByText(/Last done/)).toHaveTextContent(/Oct 14/);
  });

  it("when stalled, asks gently what is getting in the way and suggests a smaller step or the BCBA", () => {
    renderCard({ feedback: { status: "stalled", reviewPrompt: "barriers", suggestedTarget: "Goal", nextReviewAt: "2026-10-01" } });
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    expect(screen.getByText(/What's getting in the way\?/)).toBeInTheDocument();
    expect(screen.getByText(/smaller first step/)).toBeInTheDocument();
    expect(screen.getByText(/BCBA/)).toBeInTheDocument();
  });

  it("says when the safety check is holding an idea back, and offers no Done button for it", () => {
    renderCard({ eligible: false, feedback: { status: "new" } });
    expect(screen.getByText(/On hold right now/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /done/i })).toBeNull();
  });

  it("plan 2.1: outside production an unsigned rule is labelled a draft and stays usable", () => {
    renderCard({ eligible: true, reason: "unsigned_rule" });
    expect(screen.getByText("Not yet checked by a behavior specialist")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /done/i })).toBeInTheDocument();
  });

  it("plan 2.1: a signed rule carries no draft label", () => {
    renderCard({ eligible: true, reason: "approved" });
    expect(screen.queryByText(/behavior specialist/)).toBeNull();
  });

  it("plan 2.1: a refused unsigned rule shows as on hold, not as a draft", () => {
    renderCard({ eligible: false, reason: "unsigned_rule" });
    expect(screen.getByText(/On hold right now/)).toBeInTheDocument();
    expect(screen.queryByText(/behavior specialist/)).toBeNull();
  });

  it("Done asks 'Are you sure?' naming the idea; No records nothing, Yes records once (owner request 2026-12-08)", () => {
    const onDone = vi.fn();
    render(<ul><RecommendationCard rec={base} onDone={onDone} doneDisabled={false} /></ul>);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    const ask = () => screen.getByRole("alertdialog", { name: "Are you sure?" });
    expect(within(ask()).getByText(`Mark “${base.title}” as done?`)).toBeInTheDocument();
    fireEvent.click(within(ask()).getByRole("button", { name: "No" }));
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(within(ask()).getByRole("button", { name: "Yes" }));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("works with no feedback (older server): just the idea and its actions", () => {
    renderCard({ interventionId: "REDUCE_TABLET_COMPLEXITY", href: "/dashboard/config" });
    expect(screen.getByText(base.title)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /done/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /do this/i })).toHaveAttribute("href", "/dashboard/config");
  });

  // H2: "Do this" must lead somewhere the step can actually be done.
  it.each(["CELEBRATE_STEADY_COMMUNICATION", "PREPARE_QUIET_SPACE", "PRE_TRANSITION_VISUAL_SCHEDULE", "REVIEW_SENSORY_ENVIRONMENT"] as const)(
    "%s happens away from the app: no 'Do this' link, the step is said, and Done stays",
    (interventionId) => {
      renderCard({ interventionId, href: "/child" });
      expect(screen.queryByRole("link", { name: /do this/i })).toBeNull();
      expect(screen.getByText("Do this with your child, away from the app.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /done/i })).toBeInTheDocument();
    },
  );

  it("every in-app step links to a caregiver route that exists in V1 with Learn & Play off", () => {
    const v1Routes = new Set(["/child", "/dashboard/config", "/dashboard/abc-log"]);
    const inApp = Object.entries(INTERVENTION_CATALOG).filter(([id, entry]) => !entry.offline && id !== "START_SHORT_LEARN_LESSON");
    for (const [id, entry] of inApp) expect(v1Routes.has(entry.href), `${id} -> ${entry.href}`).toBe(true);
  });
});

// SIGN-2: what a parent may see from a recommendations response (moved from its own file; one module, one test home).
const rec = (id: string, over: { eligible?: boolean; reason?: string } = {}) => ({ id, ...over });

describe("visibleRecommendations (SIGN-2)", () => {
  it("hides refusals parents must not see: unsigned (A-12) and feature off (A-13)", () => {
    const all = [rec("a", { eligible: false, reason: "unsigned_rule" }), rec("b", { eligible: false, reason: "feature_off" })];
    expect(visibleRecommendations(all)).toEqual([]);
  });

  it("keeps eligible items, items with no gate decision, and other refusals (the card explains those)", () => {
    const all = [rec("a", { eligible: true }), rec("b"), rec("c", { eligible: false, reason: "requires_review" })];
    expect(visibleRecommendations(all).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("an eligible item that carries an unsigned reason is still shown (only refusals are hidden)", () => {
    expect(visibleRecommendations([rec("a", { eligible: true, reason: "unsigned_rule" })]).map((r) => r.id)).toEqual(["a"]);
  });

  it("awaits clinical review only when nothing is visible and something was refused as unsigned", () => {
    const unsigned = [rec("a", { eligible: false, reason: "unsigned_rule" })];
    expect(isAwaitingClinicalReview(unsigned, visibleRecommendations(unsigned))).toBe(true);
    const featureOff = [rec("a", { eligible: false, reason: "feature_off" })];
    expect(isAwaitingClinicalReview(featureOff, visibleRecommendations(featureOff))).toBe(false);
    const mixed = [...unsigned, rec("b", { eligible: true })];
    expect(isAwaitingClinicalReview(mixed, visibleRecommendations(mixed))).toBe(false);
  });
});

// Owner decision 2026-10-27: "7-day adherence: 40%" becomes a sentence a caregiver can act on, counting only the ideas
// on the page (auditor F10: the server's count includes ideas hidden by the sign-off gate).
describe("ideasDoneSentence", () => {
  const done = (n: number) => ({ completed: n });

  it("says how many of the shown ideas were marked done in the last 7 days", () => {
    expect(ideasDoneSentence(["A", "B", "C"], { A: done(2), B: done(0), C: done(1), HIDDEN: done(3) })).toBe(
      "In the last 7 days you marked 2 of these 3 ideas done.",
    );
  });

  it("with one idea, and with none done, it says what to do", () => {
    expect(ideasDoneSentence(["A"], { A: done(1) })).toBe("In the last 7 days you marked this idea done.");
    expect(ideasDoneSentence(["A", "B"], {})).toBe(
      "You haven't marked any of these ideas done in the last 7 days. Tap Done when you try one.",
    );
  });

  it("says nothing when no idea is shown", () => {
    expect(ideasDoneSentence([], { A: done(1) })).toBeNull();
  });
});

// RAG-1 §2.4 (P5.8, 2026-10-28): sources sit apart from the idea; nothing is shown while RAG is off.
describe("RecommendationCard specific sentence (GUIDE-2)", () => {
  it("shows the sentence built from what was logged in place of the catalog sentence", () => {
    render(
      <ul>
        <RecommendationCard rec={base} onDone={vi.fn()} doneDisabled={false} action="The calm break was opened on Alex's tablet 5 times." />
      </ul>,
    );
    expect(screen.getByText("The calm break was opened on Alex's tablet 5 times.")).toBeInTheDocument();
    expect(screen.queryByText(base.caregiverAction)).not.toBeInTheDocument();
  });

  it("without one, the catalog sentence shows", () => {
    renderCard({});
    expect(screen.getByText(base.caregiverAction)).toBeInTheDocument();
  });
});

describe("RecommendationCard sources (RAG-1)", () => {
  const record = {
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
  };
  const withEvidence = (evidence: Parameters<typeof RecommendationCard>[0]["evidence"]) =>
    render(
      <ul>
        <RecommendationCard rec={base} onDone={vi.fn()} doneDisabled={false} evidence={evidence} />
      </ul>,
    );

  it("shows no sources area without evidence", () => {
    renderCard({});
    expect(screen.queryByRole("region", { name: "Sources" })).not.toBeInTheDocument();
  });

  it("E1: the excerpt, and the source as a link with its section and date", () => {
    withEvidence({ rule: "E1", records: [record], cautions: [] });
    const sources = screen.getByRole("region", { name: "Sources" });
    expect(sources).toHaveTextContent(record.passage);
    expect(screen.getByRole("link", { name: "Synthetic guide" })).toHaveAttribute("href", record.sourceUrl);
    expect(sources).toHaveTextContent("Synthetic guide, Transitions (2024-01-01)");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("E2: the clinician caution is shown with the passage", () => {
    withEvidence({ rule: "E2", records: [record], cautions: [EVIDENCE_COPY.caution, "Synthetic limitation"] });
    const note = screen.getByRole("note");
    expect(note).toHaveTextContent(EVIDENCE_COPY.caution);
    expect(note).toHaveTextContent("Synthetic limitation");
  });

  it("E3: says the library has nothing yet", () => {
    withEvidence({ rule: "E3", records: [], cautions: [] });
    expect(screen.getByRole("region", { name: "Sources" })).toHaveTextContent(EVIDENCE_COPY.noSourceEvidence);
  });

  it("a non-web source address is never a link", () => {
    withEvidence({ rule: "E1", records: [{ ...record, sourceUrl: "javascript:alert(1)" }], cautions: [] });
    expect(screen.queryByRole("link", { name: "Synthetic guide" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Sources" })).toHaveTextContent("Synthetic guide");
  });

  it("shows reviewed source context and safety information in plain language", () => {
    renderCardWithEvidence({
      rule: "E2",
      cautions: ["Review this with a clinician before using it"],
      records: [{
        evidenceId: "source:section:1",
        sourceId: "source",
        sourceTitle: "Reviewed guide",
        sourceUrl: "https://example.org/guide",
        sourceSection: "Transitions",
        passage: "Original passage",
        topic: base.interventionId,
        retrievalScore: 1,
        publicationDate: "2026-01-01",
        retrievedAt: "2026-10-17T12:00:00.000Z",
        limitations: null,
        claims: [{
          claimId: 1,
          relationship: "limits",
          interventionId: base.interventionId,
          patternId: "A_B_HIGH_CORRELATION",
          claimText: "Results varied between settings.",
          ageGroups: ["school age"],
          communicationMethods: ["AAC"],
          limitations: "Small sample",
          safetyConsiderations: ["Stop if distress increases."],
          contextualInformation: "Classroom setting",
          reviewedBy: "Clinical reviewer",
          reviewerRole: "multidisciplinary",
          reviewedOn: "2026-10-17",
        }],
      }],
    });
    expect(screen.getByText(/Published evidence and safety information/)).toBeInTheDocument();
    expect(screen.getByText(/Review this with a clinician/)).toBeInTheDocument();
    expect(screen.getByText(/Results varied between settings/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reviewed guide" })).toHaveAttribute("href", "https://example.org/guide");
  });

  it("clearly says when the approved library has no source for an idea", () => {
    renderCardWithEvidence({ rule: "E3", records: [], cautions: [] });
    expect(screen.getByText(/No published source in AuXel's library covers this yet/)).toBeInTheDocument();
  });
});
