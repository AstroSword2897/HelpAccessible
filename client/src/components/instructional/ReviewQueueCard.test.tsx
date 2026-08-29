import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ReviewQueueCard } from "./ReviewQueueCard";
import type { InstructionalReviewQueueRow } from "@shared/instructional-safety";

const item: InstructionalReviewQueueRow = {
  id: 3,
  childId: 7,
  kind: "functional_support_plan",
  status: "open",
  decidedBy: null,
  decidedAt: null,
  createdAt: "2026-08-26T00:00:00.000Z",
  payload: {
    whatHappened: "The same support response was selected 5 times in 7 days.",
    proposed: "Review the functional support plan for this context.",
    why: "Repeated identical selections can mean the current plan cells need a team look.",
    evidenceTier: "count",
    source: "play_comm_triage",
  },
};

describe("ReviewQueueCard", () => {
  it("renders What happened / Proposed / Why / Evidence tier / Source", () => {
    render(<ReviewQueueCard item={item} />);
    expect(screen.getByText("What happened")).toBeInTheDocument();
    expect(screen.getByText(String(item.payload.whatHappened))).toBeInTheDocument();
    expect(screen.getByText("Proposed")).toBeInTheDocument();
    expect(screen.getByText(String(item.payload.proposed))).toBeInTheDocument();
    expect(screen.getByText("Why")).toBeInTheDocument();
    expect(screen.getByText(String(item.payload.why))).toBeInTheDocument();
    expect(screen.getByText("Evidence tier")).toBeInTheDocument();
    expect(screen.getByText("count")).toBeInTheDocument();
    expect(screen.getByText("Source")).toBeInTheDocument();
    expect(screen.getByText("play_comm_triage")).toBeInTheDocument();
    expect(screen.queryByText(/anxious|meltdown|noncompliant/i)).toBeNull();
  });
});
