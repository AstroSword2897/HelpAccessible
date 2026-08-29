import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { TRANSCRIPT_CHIP_COPY } from "@shared/learn-and-play/play-comm";
import { TranscriptChip } from "./TranscriptChip";

describe("TranscriptChip", () => {
  it("listening has no text label", () => {
    render(<TranscriptChip state="listening" />);
    expect(screen.getByTestId("transcript-chip")).toHaveAttribute("data-state", "listening");
    expect(screen.queryByText(TRANSCRIPT_CHIP_COPY.unconfirmed)).toBeNull();
  });

  it("unconfirmed shows not sent yet", () => {
    render(<TranscriptChip state="unconfirmed" text="Dog" />);
    expect(screen.getByText("Dog")).toBeInTheDocument();
    expect(screen.getByText(TRANSCRIPT_CHIP_COPY.unconfirmed)).toBeInTheDocument();
  });

  it("confirmed removes the tag", () => {
    render(<TranscriptChip state="confirmed" text="Dog" />);
    expect(screen.getByText("Dog")).toBeInTheDocument();
    expect(screen.queryByText(TRANSCRIPT_CHIP_COPY.unconfirmed)).toBeNull();
  });

  it("low-confidence shows the exact check-it copy", () => {
    render(<TranscriptChip state="low-confidence" text="Dog" />);
    expect(screen.getByText(TRANSCRIPT_CHIP_COPY.lowConfidence)).toBeInTheDocument();
  });
});
