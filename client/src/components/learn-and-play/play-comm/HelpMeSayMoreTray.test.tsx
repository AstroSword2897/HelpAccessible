import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import {
  buildHelpMeSayMoreSuggestions,
  HELP_ME_SAY_MORE_ANALYTICS_PREFIX,
  HELP_ME_SAY_MORE_EVENTS,
} from "@shared/learn-and-play/play-comm";
import { HelpMeSayMoreTray } from "./HelpMeSayMoreTray";

describe("HelpMeSayMoreTray", () => {
  it("FUNCTIONAL_RESPONSE_REQUIRES_NO_EXPANSION: plan chips only, max 3", () => {
    const suggestions = buildHelpMeSayMoreSuggestions({
      segmentText: "Dog",
      activeSupportContext: "transition",
      plan: {
        approvedResponses: [
          { id: "more_time", label: "More time", priority: "primary" },
          { id: "take_dog", label: "Take dog", priority: "primary" },
          { id: "show_me", label: "Show me where", priority: "secondary" },
          { id: "help", label: "Help", priority: "secondary" },
        ],
      },
    });
    render(<HelpMeSayMoreTray suggestions={suggestions} onSelect={vi.fn()} />);
    expect(screen.getByTestId("help_me_say_more")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(3);
    expect(screen.queryByText(/I want to show you my dog/i)).toBeNull();
  });

  it("requires a second explicit tap to confirm a system_suggestion", () => {
    const onSelect = vi.fn();
    const suggestion = {
      id: "help_me_say_more:phrase:0:dog",
      text: "I want to show you my dog",
      fromFunctionalSupport: false,
    };
    render(<HelpMeSayMoreTray suggestions={[suggestion]} onSelect={onSelect} />);
    const chip = screen.getByRole("button", { name: suggestion.text });
    fireEvent.click(chip);
    expect(onSelect).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: `Use this: ${suggestion.text}` }));
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("emits only help_me_say_more_ prefixed analytics events", () => {
    for (const name of Object.values(HELP_ME_SAY_MORE_EVENTS)) {
      expect(name.startsWith(HELP_ME_SAY_MORE_ANALYTICS_PREFIX)).toBe(true);
      expect(name).not.toMatch(/correction|fix|improve/i);
    }

    const onEvent = vi.fn();
    const suggestion = {
      id: "help_me_say_more:phrase:0:dog",
      text: "I want to show you my dog",
      fromFunctionalSupport: false,
    };
    render(<HelpMeSayMoreTray suggestions={[suggestion]} onSelect={vi.fn()} onEvent={onEvent} />);
    fireEvent.click(screen.getByRole("button", { name: suggestion.text }));
    fireEvent.click(screen.getByRole("button", { name: `Use this: ${suggestion.text}` }));

    const emitted = onEvent.mock.calls.map((call) => call[0] as string);
    expect(emitted).toContain(HELP_ME_SAY_MORE_EVENTS.shown);
    expect(emitted).toContain(HELP_ME_SAY_MORE_EVENTS.offered);
    expect(emitted).toContain(HELP_ME_SAY_MORE_EVENTS.confirmed);
    expect(emitted.every((name) => name.startsWith(HELP_ME_SAY_MORE_ANALYTICS_PREFIX))).toBe(true);
  });
});
