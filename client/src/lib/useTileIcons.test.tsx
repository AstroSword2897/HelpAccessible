import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useTileIcons } from "./useTileIcons";

// V1-9: the tablet fetches only tile ids and versions; each picture is its own cached image URL.
// V1-15 (docs/backlog/V1-15-typed-tiles.md): the list also carries typed tiles, and the device keeps the last list.
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

const TYPED = `custom-${"a".repeat(32)}`;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
const typedRow = { tileId: TYPED, version: "c".repeat(64), updatedAt: "2026-12-22T00:00:00Z", boardId: "daily-activities", words: "Grandma's house" };
const offline = () => vi.fn(async () => {
  throw new TypeError("Failed to fetch");
});

describe("useTileIcons", () => {
  it("maps each tile to a versioned image URL for the child", async () => {
    const fetchMock = vi.fn(async () => json([{ tileId: "tv-on", version: "a".repeat(64), updatedAt: "2026-12-21T00:00:00Z" }]));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useTileIcons(7));
    await waitFor(() => expect(result.current.pictures.size).toBe(1));
    expect(result.current.pictures.get("tv-on")).toBe(`/api/tile-icons/tv-on/image?childId=7&v=${"a".repeat(64)}`);
    expect(result.current.typedTiles).toEqual([]);
    expect(fetchMock).toHaveBeenCalledWith("/api/tile-icons?childId=7", expect.objectContaining({ credentials: "include" }));
  });

  it("asks for nothing without a child, and stays empty when the list fails", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);
    const { result: none } = renderHook(() => useTileIcons(null));
    expect(none.current.pictures.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();

    const { result } = renderHook(() => useTileIcons(3));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(result.current.pictures.size).toBe(0);
    expect(result.current.typedTiles).toEqual([]);
  });

  it("ignores rows that don't match the contract", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json([{ tileId: "tv-on", version: "x" }])));
    const { result } = renderHook(() => useTileIcons(7));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current.pictures.size).toBe(0);
  });

  it("returns the child's typed tiles, each with its picture", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json([typedRow, { tileId: "tv-on", version: "a".repeat(64), updatedAt: "now" }])));
    const { result } = renderHook(() => useTileIcons(7));
    await waitFor(() => expect(result.current.pictures.size).toBe(2));
    expect(result.current.typedTiles).toEqual([{ tileId: TYPED, boardId: "daily-activities", words: "Grandma's house" }]);
    expect(result.current.pictures.get(TYPED)).toBe(`/api/tile-icons/${TYPED}/image?childId=7&v=${"c".repeat(64)}`);
  });

  it("with no connection, uses this device's last list for the child, and never another child's", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json([typedRow])));
    const online = renderHook(() => useTileIcons(7));
    await waitFor(() => expect(online.result.current.typedTiles).toHaveLength(1));
    online.unmount();

    vi.stubGlobal("fetch", offline());
    const again = renderHook(() => useTileIcons(7));
    expect(again.result.current.typedTiles).toEqual([{ tileId: TYPED, boardId: "daily-activities", words: "Grandma's house" }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(again.result.current.typedTiles).toHaveLength(1);
    expect(again.result.current.pictures.get(TYPED)).toContain(`v=${"c".repeat(64)}`);

    const other = renderHook(() => useTileIcons(8));
    await new Promise((r) => setTimeout(r, 20));
    expect(other.result.current.typedTiles).toEqual([]);
    expect(other.result.current.pictures.size).toBe(0);
  });
});
