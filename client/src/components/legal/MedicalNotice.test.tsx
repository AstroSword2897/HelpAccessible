// docs/legal/MEDICAL_NOTICE_AND_DELETION.md §1.1: the medical-professional notice, on every page and with each
// clinical-adjacent component. Pins the meaning (not the exact words, which a lawyer may revise).
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { COMPONENT_NOTICES, MEDICAL_NOTICE_ACKNOWLEDGEMENT, MEDICAL_NOTICE_FULL, MEDICAL_NOTICE_SHORT } from "@shared/legal/medicalNotice";
import { MedicalNotice } from "./MedicalNotice";
import { CaregiverGuidance } from "@/components/guidance/CaregiverGuidance";
import { PlanPart } from "@/components/guidance/PlanParts";
import { ReviewCard } from "@/components/review/ReviewCard";

vi.mock("wouter", () => ({ Link: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

const full = MEDICAL_NOTICE_FULL.join(" ");

describe("medical notice copy", () => {
  it("says AuXel is not medical care, to check with a qualified professional, who decides, and what to do in an emergency", () => {
    expect(full).toMatch(/not medical care/);
    expect(full).toMatch(/does not diagnose, treat/);
    expect(full).toMatch(/qualified professional/);
    expect(full).toMatch(/not responsible for decisions made using it/);
    expect(full).toMatch(/emergency, call 911/);
  });

  it("the short notice and the acknowledgement carry the same two points", () => {
    for (const text of [MEDICAL_NOTICE_SHORT, MEDICAL_NOTICE_ACKNOWLEDGEMENT]) {
      expect(text).toMatch(/not medical or emergency care/);
      expect(text).toMatch(/qualified professional/);
    }
  });

  it("every component notice points the caregiver to their child's professionals", () => {
    for (const [component, text] of Object.entries(COMPONENT_NOTICES)) {
      expect(text, component).toMatch(/professional|BCBA|therapist|doctor/);
    }
  });
});

describe("MedicalNotice", () => {
  it("renders the full notice as a labelled aside", () => {
    render(<MedicalNotice />);
    const aside = screen.getByRole("complementary", { name: "Medical notice" });
    for (const line of MEDICAL_NOTICE_FULL) expect(within(aside).getByText(line)).toBeTruthy();
  });

  it("renders one component's line", () => {
    render(<MedicalNotice variant="component" component="assessment" />);
    expect(screen.getByText(COMPONENT_NOTICES.assessment)).toBeTruthy();
  });
});

describe("component notices are shown with their components", () => {
  it("This week shows the guidance notice", () => {
    render(<CaregiverGuidance observed={null} plan={null} review={null} next={null} />);
    expect(screen.getByText(COMPONENT_NOTICES.guidance)).toBeTruthy();
  });

  it("the plan shows the outcome-reports notice when it has items", () => {
    const item = { id: 1, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", goalText: "g", reviewDate: null, lastCompletedAt: null, latestReport: null, reviewReason: null, previousPlanSuggestion: null };
    render(<PlanPart items={[item]} onDone={vi.fn()} onReport={vi.fn()} pending={false} />);
    expect(screen.getByText(COMPONENT_NOTICES.outcomeReports)).toBeTruthy();
  });

  it("a therapist review the caregiver decides on shows the therapist-review notice", () => {
    const review = {
      id: 1, childId: 1, openedBy: "therapist" as const, status: "reviewed" as const, interventionId: null, carePlanItemId: null,
      finding: "concern" as const, note: null, reviewedAt: "2026-11-20T00:00:00.000Z", decision: null, decidedAt: null, createdAt: "2026-11-20T00:00:00.000Z",
    };
    render(<ul><ReviewCard review={review} onDecide={vi.fn()} /></ul>);
    expect(screen.getByText(COMPONENT_NOTICES.therapistReview)).toBeTruthy();
  });
});
