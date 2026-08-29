import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { rankAacShadowSlots } from "@shared/learn-and-play/play-comm";
import { AacShadowRow } from "./AacShadowRow";

describe("AacShadowRow", () => {
  it("renders at most 6 deterministic slots", () => {
    const symbols = rankAacShadowSlots({ contextTagIds: ["support"] });
    const onSelect = vi.fn();
    render(<AacShadowRow symbols={symbols} onSelect={onSelect} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(6);
    fireEvent.click(buttons[0]!);
    expect(onSelect).toHaveBeenCalledWith(symbols[0]!.id);
  });
});
