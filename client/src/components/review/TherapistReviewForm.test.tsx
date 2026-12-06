// Package 5: the therapist's review form sends a finding, an optional idea and a note; answering a request keeps its idea.
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TherapistReviewForm } from "./TherapistReviewPanel";

const planItems = [{ id: 9, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", goalText: "g" }];

describe("TherapistReviewForm", () => {
  it("needs a finding, then sends the finding, the chosen plan item and the note", () => {
    const onSubmit = vi.fn();
    render(<TherapistReviewForm planItems={planItems} pending={false} error={null} onSubmit={onSubmit} />);
    const send = screen.getByRole("button", { name: "Send review" });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Concern"));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "9" } });
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  Watch for hunger.  " } });
    fireEvent.click(send);
    expect(onSubmit).toHaveBeenCalledWith({ finding: "concern", interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", carePlanItemId: 9, note: "Watch for hunger." });
  });

  it("answering a request sends its id and no idea of its own", () => {
    const onSubmit = vi.fn();
    const request = { id: 3, interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE" } as never;
    render(<TherapistReviewForm request={request} planItems={planItems} pending={false} error={null} onSubmit={onSubmit} />);
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByLabelText("No concern"));
    fireEvent.click(screen.getByRole("button", { name: "Send review" }));
    expect(onSubmit).toHaveBeenCalledWith({ finding: "no_concern", requestId: 3 });
  });

  it("caps the note at 1000 characters", () => {
    render(<TherapistReviewForm planItems={planItems} pending={false} error={null} onSubmit={vi.fn()} />);
    expect(screen.getByRole("textbox").getAttribute("maxLength")).toBe("1000");
  });
});
