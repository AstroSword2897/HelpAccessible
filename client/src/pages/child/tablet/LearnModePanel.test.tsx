import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Router } from "wouter";
import { LearnModePanel } from "./LearnModePanel";
import type { Prompt } from "@shared/schema";
import { DEFAULT_INSTRUCTIONAL_SUPPORT } from "@shared/instructional-safety/instructionalSupport";

const prompt: Prompt = {
  id: 1,
  skillCategory: "communication",
  promptText: "Ask for help",
  options: ["Help", "Stop", "Hello"],
  expectedResponse: "Help",
  complexityLevel: 1,
  isActive: true,
};

describe("LearnModePanel ladder", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("skip does not submit an incorrect answer", () => {
    const onSubmitAnswer = vi.fn();
    const onLadderSkip = vi.fn();
    render(
      <Router>
        <LearnModePanel
          reduceMotion
          hasAssessment
          lessonActive
          activePrompt={prompt}
          lessonPrompts={[prompt]}
          lessonIndex={0}
          lessonFeedback={null}
          isBusy={false}
          canStartPrompts
          instructionalSupport={{
            ...DEFAULT_INSTRUCTIONAL_SUPPORT,
            waitTimeMsBeforePrompt: 20,
            maxPromptsPerItem: 8,
          }}
          onStartLesson={() => undefined}
          onSubmitAnswer={onSubmitAnswer}
          onAdvance={() => undefined}
          onLearnerSupport={() => undefined}
          onLadderSkip={onLadderSkip}
        />
      </Router>,
    );

    act(() => {
      vi.advanceTimersByTime(25);
    });
    fireEvent.click(screen.getByRole("button", { name: /Skip hint/i }));

    expect(onLadderSkip).toHaveBeenCalled();
    expect(onSubmitAnswer).not.toHaveBeenCalled();
  });

  it("hides worked examples when the profile disallows them", () => {
    render(
      <Router>
        <LearnModePanel
          reduceMotion
          hasAssessment
          lessonActive
          activePrompt={prompt}
          lessonPrompts={[prompt]}
          lessonIndex={0}
          lessonFeedback={null}
          isBusy={false}
          canStartPrompts
          instructionalSupport={{
            ...DEFAULT_INSTRUCTIONAL_SUPPORT,
            waitTimeMsBeforePrompt: 20,
            workedExamplesAllowed: false,
            promptModalities: ["visual", "text"],
          }}
          onStartLesson={() => undefined}
          onSubmitAnswer={() => undefined}
          onAdvance={() => undefined}
        />
      </Router>,
    );
    act(() => {
      vi.advanceTimersByTime(25);
    });
    fireEvent.click(screen.getByRole("button", { name: /Skip hint/i }));
    expect(screen.queryByText("Example")).toBeNull();
  });

  it("limits answer choices while keeping the expected response available", () => {
    const crowdedPrompt: Prompt = {
      ...prompt,
      options: ["Stop", "Hello", "More", "Help"],
    };

    render(
      <Router>
        <LearnModePanel
          reduceMotion
          hasAssessment
          lessonActive
          activePrompt={crowdedPrompt}
          lessonPrompts={[crowdedPrompt]}
          lessonIndex={0}
          lessonFeedback={null}
          isBusy={false}
          canStartPrompts
          maxSimultaneousChoices={2}
          onStartLesson={() => undefined}
          onSubmitAnswer={() => undefined}
          onAdvance={() => undefined}
        />
      </Router>,
    );

    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Help" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hello" })).toBeNull();
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });
});
