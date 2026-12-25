/**
 * V1-9: checks an uploaded tile picture is a JPEG within the limits, reads its size from the frame header, and
 * removes metadata segments (APP1–APP15: EXIF, XMP, ICC, maker notes; COM: comments). APP0 (JFIF) is kept. The browser
 * already re-encodes the picture, which drops metadata; this keeps the server safe whatever the client sends.
 */
import { createHash } from "node:crypto";
import { TILE_ICON_MAX_BYTES, TILE_ICON_MAX_DIMENSION } from "@shared/tileIcons/contract";

export type SanitizeRefusal = "not_jpeg" | "malformed" | "too_large" | "too_big_dimensions";
export type SanitizeResult =
  | { ok: true; bytes: Uint8Array; width: number; height: number; sha256: string }
  | { ok: false; reason: SanitizeRefusal };

const SOI = 0xd8;
const EOI = 0xd9;
const SOS = 0xda;
const APP0 = 0xe0;
const COM = 0xfe;

/** Start-of-frame markers (baseline, progressive, lossless, arithmetic); not DHT (C4), JPG (C8) or DAC (CC). */
function isStartOfFrame(marker: number): boolean {
  return marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
}

function isMetadata(marker: number): boolean {
  return (marker > APP0 && marker <= 0xef) || marker === COM;
}

const refuse = (reason: SanitizeRefusal): SanitizeResult => ({ ok: false, reason });

export function sanitizeTileIconJpeg(input: Uint8Array): SanitizeResult {
  if (input.length > TILE_ICON_MAX_BYTES) return refuse("too_large");
  if (input.length < 2 || input[0] !== 0xff || input[1] !== SOI) return refuse("not_jpeg");

  const kept: Uint8Array[] = [input.subarray(0, 2)];
  let width = 0;
  let height = 0;
  let i = 2;
  for (;;) {
    if (i + 4 > input.length || input[i] !== 0xff) return refuse("malformed");
    const marker = input[i + 1];
    if (marker === SOS) break;
    if (marker === EOI || marker === SOI) return refuse("malformed");
    const length = (input[i + 2] << 8) | input[i + 3];
    const end = i + 2 + length;
    if (length < 2 || end > input.length) return refuse("malformed");
    if (isStartOfFrame(marker)) {
      if (length < 7) return refuse("malformed");
      height = (input[i + 5] << 8) | input[i + 6];
      width = (input[i + 7] << 8) | input[i + 8];
    }
    if (!isMetadata(marker)) kept.push(input.subarray(i, end));
    i = end;
  }

  if (width === 0 || height === 0) return refuse("malformed");
  if (width > TILE_ICON_MAX_DIMENSION || height > TILE_ICON_MAX_DIMENSION) return refuse("too_big_dimensions");
  if (input[input.length - 2] !== 0xff || input[input.length - 1] !== EOI) return refuse("malformed");

  kept.push(input.subarray(i));
  const bytes = new Uint8Array(kept.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of kept) {
    bytes.set(part, offset);
    offset += part.length;
  }
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return { ok: true, bytes, width, height, sha256 };
}
