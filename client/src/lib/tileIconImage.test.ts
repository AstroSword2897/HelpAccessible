import { describe, expect, it, vi } from "vitest";
import { TILE_ICON_MAX_BYTES, TILE_ICON_TARGET_SIZE } from "@shared/tileIcons/contract";
import { TILE_ICON_QUALITY_STEPS, blobToBase64, centerSquare, prepareTileIcon } from "./tileIconImage";

// V1-9 (docs/backlog/V1-9-tile-photo-icons.md): the browser crops, shrinks and fits each picture under 50 KB.
const blobOf = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: "image/jpeg" });

describe("centerSquare", () => {
  it("crops the centre square of a wide picture", () => {
    expect(centerSquare(400, 100)).toEqual({ sx: 150, sy: 0, size: 100 });
  });
  it("crops the centre square of a tall picture", () => {
    expect(centerSquare(90, 300)).toEqual({ sx: 0, sy: 105, size: 90 });
  });
});

describe("prepareTileIcon", () => {
  const source = { width: 640, height: 480 };

  it("uses the first quality that fits and draws the centre square at 256 px", async () => {
    const render = vi.fn(async (_s: unknown, _crop: unknown, _size: number, quality: number) =>
      blobOf(quality > 0.7 ? TILE_ICON_MAX_BYTES + 1 : TILE_ICON_MAX_BYTES),
    );
    const result = await prepareTileIcon(blobOf(10), { load: async () => source, render });
    expect(result).toMatchObject({ ok: true, bytes: TILE_ICON_MAX_BYTES, quality: 0.65 });
    expect(render.mock.calls.map((c) => c[3])).toEqual([0.85, 0.75, 0.65]);
    expect(render.mock.calls[0][1]).toEqual({ sx: 80, sy: 0, size: 480 });
    expect(render.mock.calls[0][2]).toBe(TILE_ICON_TARGET_SIZE);
  });

  it("refuses a picture that never fits, after trying down to quality 0.4", async () => {
    const render = vi.fn(async () => blobOf(TILE_ICON_MAX_BYTES + 1));
    const result = await prepareTileIcon(blobOf(10), { load: async () => source, render });
    expect(result).toEqual({ ok: false, reason: "too_large" });
    expect(render.mock.calls.map((c) => c[3])).toEqual([...TILE_ICON_QUALITY_STEPS]);
    expect(TILE_ICON_QUALITY_STEPS.at(-1)).toBe(0.4);
  });

  it("refuses a file the browser can't read as a picture", async () => {
    const render = vi.fn();
    const result = await prepareTileIcon(blobOf(10), { load: async () => { throw new Error("bad"); }, render });
    expect(result).toEqual({ ok: false, reason: "unreadable" });
    expect(render).not.toHaveBeenCalled();
  });

  it("refuses when the browser can't encode JPEG", async () => {
    const result = await prepareTileIcon(blobOf(10), { load: async () => source, render: async () => null });
    expect(result).toEqual({ ok: false, reason: "unreadable" });
  });

  it("returns the encoded bytes as base64", async () => {
    const result = await prepareTileIcon(blobOf(10), {
      load: async () => source,
      render: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }),
    });
    expect(result).toMatchObject({ ok: true, base64: "/9j/2Q==", bytes: 4 });
  });
});

describe("blobToBase64", () => {
  it("encodes large blobs without overflowing the call stack", async () => {
    const bytes = new Uint8Array(TILE_ICON_MAX_BYTES).map((_, i) => i % 256);
    const encoded = await blobToBase64(new Blob([bytes]));
    expect(Buffer.from(encoded, "base64").equals(Buffer.from(bytes))).toBe(true);
  });
});
