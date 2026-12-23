/**
 * Test doubles for the browser camera (V1-9 follow-up). jsdom has no camera, video playback or canvas, so tests install
 * these. Only tests import this file.
 */
import { vi } from "vitest";

export type FakeCamera = {
  getUserMedia: ReturnType<typeof vi.fn>;
  /** How many camera tracks have been stopped so far. */
  stops: () => number;
};

/** A camera that starts (or fails with `failure`), plays, and captures a 640 × 480 JPEG. */
export function installFakeCamera(failure?: DOMException): FakeCamera {
  let stopped = 0;
  const getUserMedia = vi.fn(async () => {
    if (failure) throw failure;
    const track = { kind: "video", stop: () => void (stopped += 1) };
    return { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;
  });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(640);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(480);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation((done: BlobCallback) => done(new Blob(["jpeg"], { type: "image/jpeg" })));
  return { getUserMedia, stops: () => stopped };
}

/** Back to a browser with no camera support (jsdom's default). */
export function removeFakeCamera(): void {
  Reflect.deleteProperty(navigator, "mediaDevices");
  vi.restoreAllMocks();
}
