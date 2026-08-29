import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PartnerMirror } from "./PartnerMirror";

const plan = {
  context: "transition" as const,
  approvedResponses: [{ id: "quiet", partnerResponse: "Give space and lower the volume." }],
};

describe("PartnerMirror", () => {
  it("PLAN_DRIVES_PARTNER_RESPONSE: shows only the plan partnerResponse", () => {
    render(
      <PartnerMirror
        latestEvent={{
          id: "12",
          childId: 7,
          sessionId: "s",
          contextId: "transition",
          responseId: "quiet",
          modality: "direct_touch",
          initiatedBy: "child",
          occurredAt: "2026-08-26T00:00:00.000Z",
        }}
        plans={[plan]}
      />,
    );
    expect(screen.getByTestId("partner-mirror-plan-copy")).toHaveTextContent(
      "Give space and lower the volume.",
    );
    expect(screen.queryByTestId("partner-mirror-idle")).toBeNull();
    expect(screen.queryByText(/ask them to say/i)).toBeNull();
    expect(screen.queryByText(/eye contact/i)).toBeNull();
  });

  it("idle state lists static prompts when no plan match exists", () => {
    render(<PartnerMirror />);
    expect(screen.getByTestId("partner-mirror-idle")).toBeInTheDocument();
    expect(screen.getByText("Wait without adding words.")).toBeInTheDocument();
  });

  it("acknowledge records a partner_response against the child event", () => {
    const onAcknowledge = vi.fn();
    const event = {
      id: "12",
      childId: 7,
      sessionId: "s",
      contextId: "transition",
      responseId: "quiet",
      modality: "direct_touch" as const,
      initiatedBy: "child" as const,
      occurredAt: "2026-08-26T00:00:00.000Z",
    };
    render(<PartnerMirror latestEvent={event} plans={[plan]} onAcknowledge={onAcknowledge} />);
    fireEvent.click(screen.getByRole("button", { name: /I followed this/i }));
    expect(onAcknowledge).toHaveBeenCalledWith(event);
  });
});
