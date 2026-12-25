import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sanitizeTileIconJpeg } from "./sanitizeJpeg";

// V1-9: the server validates every upload and strips metadata segments, even though the browser re-encodes.
const FIXTURE = new Uint8Array(readFileSync(path.join(__dirname, "__fixtures__/tiny.jpg")));

function markers(bytes: Uint8Array): number[] {
  const found: number[] = [];
  let i = 2;
  while (i < bytes.length && bytes[i] === 0xff) {
    const marker = bytes[i + 1];
    found.push(marker);
    if (marker === 0xda) break;
    i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
  }
  return found;
}

function withSegment(bytes: Uint8Array, marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2;
  const segment = new Uint8Array([0xff, marker, length >> 8, length & 0xff, ...payload]);
  return new Uint8Array([...bytes.slice(0, 2), ...segment, ...bytes.slice(2)]);
}

describe("sanitizeTileIconJpeg", () => {
  it("accepts a real JPEG, reports its size, and strips EXIF and Photoshop blocks", () => {
    expect(markers(FIXTURE)).toEqual(expect.arrayContaining([0xe1, 0xed]));
    const result = sanitizeTileIconJpeg(FIXTURE);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.width).toBe(24);
    expect(result.height).toBe(24);
    const kept = markers(result.bytes);
    expect(kept[0]).toBe(0xe0);
    expect(kept.filter((m) => m >= 0xe1 && m <= 0xef)).toEqual([]);
    expect(kept.at(-1)).toBe(0xda);
    expect([...result.bytes.slice(-2)]).toEqual([0xff, 0xd9]);
    expect(result.bytes.length).toBeLessThan(FIXTURE.length);
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is idempotent", () => {
    const once = sanitizeTileIconJpeg(FIXTURE);
    if (!once.ok) throw new Error("fixture refused");
    const twice = sanitizeTileIconJpeg(once.bytes);
    expect(twice.ok && Buffer.from(twice.bytes).equals(Buffer.from(once.bytes))).toBe(true);
  });

  it("strips a comment segment", () => {
    const withComment = withSegment(FIXTURE, 0xfe, new TextEncoder().encode("taken at home, 12 Main St"));
    const result = sanitizeTileIconJpeg(withComment);
    expect(result.ok && markers(result.bytes).includes(0xfe)).toBe(false);
    expect(result.ok && Buffer.from(result.bytes).includes(Buffer.from("Main St"))).toBe(false);
  });

  it("refuses a PNG", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    expect(sanitizeTileIconJpeg(png)).toEqual({ ok: false, reason: "not_jpeg" });
  });

  it("refuses truncated data", () => {
    expect(sanitizeTileIconJpeg(FIXTURE.slice(0, FIXTURE.length - 40))).toEqual({ ok: false, reason: "malformed" });
    expect(sanitizeTileIconJpeg(FIXTURE.slice(0, 30))).toEqual({ ok: false, reason: "malformed" });
    expect(sanitizeTileIconJpeg(new Uint8Array([0xff, 0xd8]))).toEqual({ ok: false, reason: "malformed" });
  });

  it("refuses more than 50 KB", () => {
    const big = withSegment(FIXTURE, 0xe2, new Uint8Array(51_200));
    expect(sanitizeTileIconJpeg(big)).toEqual({ ok: false, reason: "too_large" });
  });

  it("refuses more than 512 px on a side", () => {
    const wide = new Uint8Array(FIXTURE);
    let i = 2;
    while (wide[i + 1] !== 0xc0) i += 2 + ((wide[i + 2] << 8) | wide[i + 3]);
    wide[i + 7] = 600 >> 8;
    wide[i + 8] = 600 & 0xff;
    expect(sanitizeTileIconJpeg(wide)).toEqual({ ok: false, reason: "too_big_dimensions" });
  });
});
