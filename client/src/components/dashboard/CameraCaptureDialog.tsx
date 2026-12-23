/**
 * V1-9 follow-up (docs/backlog/V1-9-tile-photo-icons.md, "Follow-ups"): the camera window used on a computer, where
 * browsers ignore `capture` on a file input. Live picture → Capture → Retake or Use photo. It hands back a JPEG file
 * and knows nothing about tiles or saving. The camera is switched off whenever the window closes and after Use photo.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPhoto: (file: File) => void;
  /** Shown when the camera can't start, so the caregiver can still choose a picture. */
  uploadFallback: ReactNode;
};

type CameraState = { kind: "starting" } | { kind: "live" } | { kind: "captured" } | { kind: "failed"; message: string; canRetry: boolean };

const UNSUPPORTED = "This browser can't open the camera on this page. Upload a photo instead.";
const FAILURE_BY_NAME: Readonly<Record<string, string>> = {
  NotAllowedError: "The camera is blocked for this site. Allow it in the browser's address bar and press Try again, or upload a photo instead.",
  SecurityError: "The camera is blocked for this site. Allow it in the browser's address bar and press Try again, or upload a photo instead.",
  NotFoundError: "No camera was found. Upload a photo instead.",
  OverconstrainedError: "No camera was found. Upload a photo instead.",
  NotReadableError: "The camera is being used by another app. Close that app and press Try again, or upload a photo instead.",
};
const GENERIC_FAILURE = "The camera couldn't start. Press Try again, or upload a photo instead.";

function failureFor(err: unknown): CameraState {
  const name = err instanceof Error || err instanceof DOMException ? err.name : "";
  return { kind: "failed", message: FAILURE_BY_NAME[name] ?? GENERIC_FAILURE, canRetry: true };
}

export function CameraCaptureDialog({ open, onOpenChange, onPhoto, uploadFallback }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const openRef = useRef(open);
  const [state, setState] = useState<CameraState>({ kind: "starting" });

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const start = useCallback(async () => {
    stop();
    const media = typeof navigator === "undefined" ? undefined : navigator.mediaDevices;
    if (!media?.getUserMedia) {
      setState({ kind: "failed", message: UNSUPPORTED, canRetry: false });
      return;
    }
    setState({ kind: "starting" });
    try {
      const stream = await media.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      if (!openRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setState({ kind: "live" });
    } catch (err) {
      setState(failureFor(err));
    }
  }, [stop]);

  useEffect(() => {
    openRef.current = open;
    if (!open) return undefined;
    void start();
    return () => {
      openRef.current = false;
      stop();
    };
  }, [open, start, stop]);

  const capture = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || !video.videoWidth) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
    setState({ kind: "captured" });
  };

  const usePhoto = () => {
    canvasRef.current?.toBlob(
      (blob) => {
        if (!blob) {
          setState({ kind: "failed", message: GENERIC_FAILURE, canRetry: true });
          return;
        }
        stop();
        onPhoto(new File([blob], "camera-photo.jpg", { type: "image/jpeg" }));
        onOpenChange(false);
      },
      "image/jpeg",
      0.92,
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Take a photo</DialogTitle>
          <DialogDescription>Point the camera at what you want on the tile, then press Capture.</DialogDescription>
        </DialogHeader>
        <video
          ref={videoRef}
          aria-label="Live camera picture"
          playsInline
          muted
          hidden={state.kind !== "live"}
          className="w-full rounded-xl border bg-black"
        />
        <canvas ref={canvasRef} role="img" aria-label="Your photo" hidden={state.kind !== "captured"} className="w-full rounded-xl border" />
        {state.kind === "starting" ? <p role="status" className="type-support">Starting the camera…</p> : null}
        {state.kind === "failed" ? (
          <div className="space-y-3">
            <p role="alert" className="type-support">{state.message}</p>
            <div className="flex flex-wrap gap-2">
              {state.canRetry ? (
                <Button type="button" variant="outline" className="rounded-xl" onClick={() => void start()}>
                  Try again
                </Button>
              ) : null}
              {uploadFallback}
            </div>
          </div>
        ) : null}
        <DialogFooter>
          {state.kind === "live" ? (
            <Button type="button" className="rounded-xl" onClick={capture}>
              Capture
            </Button>
          ) : null}
          {state.kind === "captured" ? (
            <>
              <Button type="button" variant="outline" className="rounded-xl" onClick={() => setState({ kind: "live" })}>
                Retake
              </Button>
              <Button type="button" className="rounded-xl" onClick={usePhoto}>
                Use photo
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
