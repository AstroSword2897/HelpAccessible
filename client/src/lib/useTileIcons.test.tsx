import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTileIcons } from "./useTileIcons";

// V1-9: the tablet fetches only tile ids and versions; each picture is its own cached image URL.
afterEach(() => vi.unstubAllGlobals());

describe("useTileIcons", () => {
  it("maps each tile to a versioned image URL for the child", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify([{ tileId: "tv-on", version: "a".repeat(64), updatedAt: "2026-12-21T00:00:00Z" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useTileIcons(7));
    await waitFor(() => expect(result.current.size).toBe(1));
    expect(result.current.get("tv-on")).toBe(`/api/tile-icons/tv-on/image?childId=7&v=${"a".repeat(64)}`);
    expect(fetchMock).toHaveBeenCalledWith("/api/tile-icons?childId=7", expect.objectContaining({ credentials: "include" }));
  });

  it("asks for nothing without a child, and stays empty when the list fails", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const { result: none } = renderHook(() => useTileIcons(null));
    expect(none.current.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();

    const { result } = renderHook(() => useTileIcons(3));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(result.current.size).toBe(0);
  });

  it("ignores rows that don't match the contract", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify([{ tileId: "tv-on", version: "x" }]), { status: 200 })));
    const { result } = renderHook(() => useTileIcons(7));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.size).toBe(0);
  });
});
