/**
 * V1-9 (docs/backlog/V1-9-tile-photo-icons.md): turn a caregiver's photo into a tile picture in the browser. It
 * crops the centre square, draws it at 256 px and saves JPEG, stepping the quality down until it is at most 50 KB.
 * Drawing on a canvas drops the file's metadata (for example EXIF location).
 */
import { TILE_ICON_MAX_BYTES, TILE_ICON_MIME, TILE_ICON_TARGET_SIZE } from "@shared/tileIcons/contract";

export const TILE_ICON_QUALITY_STEPS = [0.85, 0.75, 0.65, 0.55, 0.4] as const;

export type SquareCrop = { sx: number; sy: number; size: number };
export type TileIconSource = { width: number; height: number };
export type PrepareTileIconResult =
  | { ok: true; base64: string; bytes: number; quality: number }
  | { ok: false; reason: "unreadable" | "too_large" };

type PrepareDeps<S extends TileIconSource> = {
  load: (file: Blob) => Promise<S>;
  render: (source: S, crop: SquareCrop, size: number, quality: number) => Promise<Blob | null>;
};

export function centerSquare(width: number, height: number): SquareCrop {
  const size = Math.min(width, height);
  return { sx: Math.floor((width - size) / 2), sy: Math.floor((height - size) / 2), size };
}

const BASE64_CHUNK = 0x8000;

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += BASE64_CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + BASE64_CHUNK));
  }
  return btoa(binary);
}

async function loadBitmap(file: Blob): Promise<ImageBitmap> {
  return createImageBitmap(file);
}

function renderJpeg(source: ImageBitmap, crop: SquareCrop, size: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return Promise.resolve(null);
  // JPEG has no transparency: paint white first so transparent pictures don't turn black.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size, size);
  context.drawImage(source, crop.sx, crop.sy, crop.size, crop.size, 0, 0, size, size);
  return new Promise((resolve) => canvas.toBlob(resolve, TILE_ICON_MIME, quality));
}

const browserDeps: PrepareDeps<ImageBitmap> = { load: loadBitmap, render: renderJpeg };

export async function prepareTileIcon<S extends TileIconSource = ImageBitmap>(
  file: Blob,
  deps: PrepareDeps<S> = browserDeps as unknown as PrepareDeps<S>,
): Promise<PrepareTileIconResult> {
  let source: S;
  try {
    source = await deps.load(file);
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  const crop = centerSquare(source.width, source.height);
  for (const quality of TILE_ICON_QUALITY_STEPS) {
    const blob = await deps.render(source, crop, TILE_ICON_TARGET_SIZE, quality);
    if (!blob) return { ok: false, reason: "unreadable" };
    if (blob.size <= TILE_ICON_MAX_BYTES) {
      return { ok: true, base64: await blobToBase64(blob), bytes: blob.size, quality };
    }
  }
  return { ok: false, reason: "too_large" };
}
