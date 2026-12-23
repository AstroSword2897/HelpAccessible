import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { installFakeCamera, removeFakeCamera } from "./cameraTestDoubles";
import { CameraCaptureDialog } from "./CameraCaptureDialog";

// V1-9 follow-up (docs/backlog/V1-9-tile-photo-icons.md, "Follow-ups"): the camera window used on a computer.
afterEach(() => removeFakeCamera());

const fallback = <button type="button">Upload a photo instead</button>;

function renderDialog() {
  const onPhoto = vi.fn();
  const onOpenChange = vi.fn();
  const utils = render(<CameraCaptureDialog open onOpenChange={onOpenChange} onPhoto={onPhoto} uploadFallback={fallback} />);
  return { onPhoto, onOpenChange, ...utils };
}

describe("CameraCaptureDialog", () => {
  it("asks only for the camera, preferring the back camera, and shows the live picture", async () => {
    const camera = installFakeCamera();
    renderDialog();
    expect(await screen.findByRole("button", { name: "Capture" })).toBeEnabled();
    expect(camera.getUserMedia).toHaveBeenCalledWith({ video: { facingMode: "environment" }, audio: false });
    expect(screen.getByLabelText("Live camera picture")).toBeVisible();
  });

  it("Capture shows the photo with Retake and Use photo; Retake goes back to the live picture", async () => {
    installFakeCamera();
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Capture" }));
    expect(screen.getByRole("img", { name: "Your photo" })).toBeVisible();
    expect(screen.getByLabelText("Live camera picture")).not.toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Retake" }));
    expect(await screen.findByRole("button", { name: "Capture" })).toBeInTheDocument();
    expect(screen.getByLabelText("Live camera picture")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Use photo" })).toBeNull();
  });

  it("Use photo hands back a JPEG file, switches the camera off and closes the window", async () => {
    const camera = installFakeCamera();
    const { onPhoto, onOpenChange } = renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Capture" }));
    fireEvent.click(screen.getByRole("button", { name: "Use photo" }));
    await waitFor(() => expect(onPhoto).toHaveBeenCalledTimes(1));
    const file = onPhoto.mock.calls[0]![0] as File;
    expect(file).toBeInstanceOf(File);
    expect(file.type).toBe("image/jpeg");
    expect(camera.stops()).toBe(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("closing the window, or leaving the page, switches the camera off", async () => {
    const camera = installFakeCamera();
    const { rerender, onPhoto, onOpenChange } = renderDialog();
    await screen.findByRole("button", { name: "Capture" });
    rerender(<CameraCaptureDialog open={false} onOpenChange={onOpenChange} onPhoto={onPhoto} uploadFallback={fallback} />);
    expect(camera.stops()).toBe(1);

    const second = installFakeCamera();
    const view = render(<CameraCaptureDialog open onOpenChange={vi.fn()} onPhoto={vi.fn()} uploadFallback={fallback} />);
    await screen.findByRole("button", { name: "Capture" });
    view.unmount();
    expect(second.stops()).toBe(1);
  });

  it.each([
    ["NotAllowedError", "The camera is blocked for this site. Allow it in the browser's address bar and press Try again, or upload a photo instead."],
    ["NotFoundError", "No camera was found. Upload a photo instead."],
    ["NotReadableError", "The camera is being used by another app. Close that app and press Try again, or upload a photo instead."],
    ["UnexpectedError", "The camera couldn't start. Press Try again, or upload a photo instead."],
  ])("when the camera can't start (%s) it says why and offers Try again and the upload", async (name, message) => {
    installFakeCamera(new DOMException("camera", name));
    renderDialog();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Upload a photo instead" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Capture" })).toBeNull();
  });

  it("without camera support it says so and offers only the upload", async () => {
    renderDialog();
    expect(await screen.findByRole("alert")).toHaveTextContent("This browser can't open the camera on this page. Upload a photo instead.");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Upload a photo instead" })).toBeInTheDocument();
  });

  it("Try again starts the camera again", async () => {
    const camera = installFakeCamera();
    camera.getUserMedia.mockRejectedValueOnce(new DOMException("busy", "NotReadableError"));
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Capture" })).toBeInTheDocument();
    expect(camera.getUserMedia).toHaveBeenCalledTimes(2);
  });
});
