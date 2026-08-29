import { describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { rankAacShadowSlots } from "@shared/learn-and-play/play-comm";
import { useAacShadow } from "./useAacShadow";

describe("useAacShadow", () => {
  it("matches the shared pure ranking function", () => {
    const input = { contextTagIds: ["support"], recency: [{ symbolId: "help", recencyScore: 1 }] };
    const { result } = renderHook(() => useAacShadow(input));
    expect(result.current.map((s) => s.id)).toEqual(rankAacShadowSlots(input).map((s) => s.id));
  });
});
