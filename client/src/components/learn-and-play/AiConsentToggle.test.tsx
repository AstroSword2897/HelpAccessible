import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { storageKeyForChild } from "@shared/learn-and-play";
import { AiConsentToggle } from "./AiConsentToggle";

describe("AiConsentToggle", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("persists consent under a per-child storage key", () => {
    const childId = 42;
    render(<AiConsentToggle childId={childId} />);
    const checkbox = screen.getByRole("checkbox", {
      name: /Allow AI next-target suggestions/i,
    });
    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);

    expect(localStorage.getItem(storageKeyForChild(childId, "ai_consent"))).toBe("1");
    expect(localStorage.getItem("auxel_lap_ai_consent_v1:42")).toBeNull();
  });

  it("keeps consent isolated across children", () => {
    localStorage.setItem(storageKeyForChild(1, "ai_consent"), "1");
    localStorage.setItem(storageKeyForChild(2, "ai_consent"), "0");

    const { unmount } = render(<AiConsentToggle childId={1} />);
    expect(screen.getByRole("checkbox")).toBeChecked();
    unmount();

    render(<AiConsentToggle childId={2} />);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });
});
