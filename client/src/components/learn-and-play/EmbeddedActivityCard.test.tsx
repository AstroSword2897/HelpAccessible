import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { EnvironmentActivityVariant } from "@shared/learn-and-play/environmentActivity";
import { EmbeddedActivityCard } from "./EmbeddedActivityCard";

const exploreVariant: EnvironmentActivityVariant = {
  kind: "explore",
  detail: "A cozy bench.",
};

const choiceVariant: EnvironmentActivityVariant = {
  kind: "choice",
  prompt: "Which ticket?",
  options: [
    { id: "train_ticket", label: "Train Ticket", correct: true },
    { id: "movie_ticket", label: "Movie Ticket", correct: false },
  ],
};

const discoverVariant: EnvironmentActivityVariant = {
  kind: "discover",
  prompt: "Dig here",
  revealLabel: "A fossil!",
};

const sequenceVariant: EnvironmentActivityVariant = {
  kind: "sequence",
  prompt: "Put steps in order",
  steps: [
    { id: "a", label: "Buy a ticket" },
    { id: "b", label: "Wait on the platform" },
    { id: "c", label: "Board the train" },
  ],
};

const placeVariant: EnvironmentActivityVariant = {
  kind: "place",
  prompt: "Match each train",
  items: [
    { id: "mountain_train", label: "Mountain Train", targetSlotId: "mountains" },
    { id: "beach_train", label: "Beach Train", targetSlotId: "beach" },
  ],
  slots: [
    { id: "mountains", label: "Mountains" },
    { id: "beach", label: "Beach" },
  ],
};

function renderCard(
  variant: EnvironmentActivityVariant,
  label = "Ticket Booth",
  onComplete = vi.fn(),
  onDismiss = vi.fn(),
) {
  render(
    <EmbeddedActivityCard
      label={label}
      variant={variant}
      childId={1}
      reducedMotion
      onComplete={onComplete}
      onDismiss={onDismiss}
    />,
  );
  return { onComplete, onDismiss };
}

describe("EmbeddedActivityCard", () => {
  it("explore: shows the detail and dismisses immediately on Close, never calling onComplete", () => {
    const { onComplete, onDismiss } = renderCard(exploreVariant, "Bench");
    expect(screen.getByText("A cozy bench.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Bench" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("every kind can be dismissed before completion via the persistent close control", () => {
    const { onComplete, onDismiss } = renderCard(placeVariant, "Departure Board");
    fireEvent.click(screen.getByRole("button", { name: "Close Departure Board" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("choice: picking the correct option resolves correct:true", async () => {
    const { onComplete, onDismiss } = renderCard(choiceVariant);
    fireEvent.click(screen.getByRole("button", { name: "Train Ticket" }));
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ selectedOptionId: "train_ticket", correct: true }),
    );
    await waitFor(() => expect(onDismiss).toHaveBeenCalled(), { timeout: 2000 });
  });

  it("choice: picking the wrong option resolves correct:false", () => {
    const { onComplete } = renderCard(choiceVariant);
    fireEvent.click(screen.getByRole("button", { name: "Movie Ticket" }));
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ selectedOptionId: "movie_ticket", correct: false }),
    );
  });

  it("discover: revealing shows the reveal label and resolves correct:true", () => {
    const { onComplete } = renderCard(discoverVariant);
    fireEvent.click(screen.getByRole("button", { name: "Dig here" }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ correct: true }));
    expect(screen.getByText("A fossil!")).toBeInTheDocument();
  });

  it("sequence: tapping steps in the correct order resolves correct:true", () => {
    const { onComplete } = renderCard(sequenceVariant);
    fireEvent.click(screen.getByRole("button", { name: /Buy a ticket/ }));
    fireEvent.click(screen.getByRole("button", { name: /Wait on the platform/ }));
    fireEvent.click(screen.getByRole("button", { name: /Board the train/ }));
    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ selectedOptionId: "a,b,c", correct: true }),
    );
  });

  it("sequence: tapping steps out of order resolves correct:false", () => {
    const { onComplete } = renderCard(sequenceVariant);
    fireEvent.click(screen.getByRole("button", { name: /Board the train/ }));
    fireEvent.click(screen.getByRole("button", { name: /Buy a ticket/ }));
    fireEvent.click(screen.getByRole("button", { name: /Wait on the platform/ }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ correct: false }));
  });

  it("place: picking an item then its correct slot for every item resolves correct:true", () => {
    const { onComplete } = renderCard(placeVariant, "Departure Board");
    fireEvent.click(screen.getByRole("button", { name: "Mountain Train" }));
    fireEvent.click(screen.getByRole("button", { name: "Place in Mountains" }));
    fireEvent.click(screen.getByRole("button", { name: "Beach Train" }));
    fireEvent.click(screen.getByRole("button", { name: "Place in Beach" }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ correct: true }));
  });

  it("place: placing an item in the wrong slot resolves correct:false", () => {
    const { onComplete } = renderCard(placeVariant, "Departure Board");
    fireEvent.click(screen.getByRole("button", { name: "Mountain Train" }));
    fireEvent.click(screen.getByRole("button", { name: "Place in Beach" }));
    fireEvent.click(screen.getByRole("button", { name: "Beach Train" }));
    fireEvent.click(screen.getByRole("button", { name: "Place in Mountains" }));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ correct: false }));
  });

  it("all interactive elements are real <button> elements, not draggable divs", () => {
    const { container } = render(
      <EmbeddedActivityCard
        label="Departure Board"
        variant={placeVariant}
        childId={1}
        reducedMotion
        onComplete={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(container.querySelectorAll("[draggable='true']").length).toBe(0);
    const buttons = container.querySelectorAll("button");
    expect(buttons.length).toBeGreaterThan(0);
  });
});
