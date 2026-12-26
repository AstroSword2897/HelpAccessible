import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getAacBoard } from "@shared/communicationBoards";

// V1-9: the caregiver picks a tile, chooses a photo, previews it, then saves or removes it.
const prepareTileIcon = vi.fn();
vi.mock("@/lib/tileIconImage", () => ({ prepareTileIcon: (...args: unknown[]) => prepareTileIcon(...args) }));

import { TilePicturesPanel } from "./TilePicturesPanel";

const VERSION = "b".repeat(64);
const tvLabel = getAacBoard("daily-activities")!.hotspots.find((t) => t.tileId === "tv-on")!.label;
type Call = { url: string; init?: RequestInit };
let calls: Call[];
let saved: Array<{ tileId: string; version: string; updatedAt: string }>;
let putResponse: () => Response;

beforeEach(() => {
  calls = [];
  saved = [];
  putResponse = () => new Response(JSON.stringify({ tileId: "tv-on", version: VERSION, updatedAt: "now" }), { status: 200 });
  prepareTileIcon.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const method = init?.method ?? "GET";
    if (method === "GET") return new Response(JSON.stringify(saved), { status: 200 });
    if (method === "PUT") {
      const res = putResponse();
      if (res.ok) saved = [{ tileId: "tv-on", version: VERSION, updatedAt: "now" }];
      return res;
    }
    saved = [];
    return new Response(null, { status: 204 });
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function chooseTvTile() {
  render(<TilePicturesPanel childId={7} />);
  fireEvent.change(screen.getByLabelText("Board"), { target: { value: "daily-activities" } });
  fireEvent.change(screen.getByLabelText("Tile"), { target: { value: "tv-on" } });
}

function chooseFile() {
  const file = new File([new Uint8Array(10)], "photo.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Upload a photo or picture"), { target: { files: [file] } });
  return file;
}

describe("TilePicturesPanel", () => {
  it("offers an upload and a camera button for pictures", () => {
    render(<TilePicturesPanel childId={7} />);
    const upload = screen.getByLabelText("Upload a photo or picture");
    const camera = screen.getByLabelText("Take a photo");
    expect(upload).toHaveAttribute("type", "file");
    expect(upload).toHaveAttribute("accept", "image/*");
    expect(upload).not.toHaveAttribute("capture");
    expect(camera).toHaveAttribute("type", "file");
    expect(camera).toHaveAttribute("accept", "image/*");
    expect(camera).toHaveAttribute("capture", "environment");
  });

  it("a photo taken with the camera is prepared and previewed like an upload", async () => {
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    await chooseTvTile();
    const file = new File([new Uint8Array(10)], "camera.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Take a photo"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByAltText(`Preview of the picture for ${tvLabel}`)).toBeInTheDocument());
    expect(prepareTileIcon).toHaveBeenCalledWith(file);
  });

  it("offers only phrase tiles, never safety or letter tiles", async () => {
    render(<TilePicturesPanel childId={7} />);
    const boardOptions = Array.from((screen.getByLabelText("Board") as HTMLSelectElement).options).map((o) => o.value);
    expect(boardOptions).not.toContain("spell");
    for (const boardId of boardOptions) {
      fireEvent.change(screen.getByLabelText("Board"), { target: { value: boardId } });
      const board = getAacBoard(boardId)!;
      const tileIds = Array.from((screen.getByLabelText("Tile") as HTMLSelectElement).options).map((o) => o.value);
      for (const tileId of tileIds) {
        expect(board.hotspots.find((t) => t.tileId === tileId)?.kind).toBe("phrase");
      }
    }
  });

  it("previews the prepared picture, then saves it for the chosen tile", async () => {
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    await chooseTvTile();
    const file = chooseFile();
    await waitFor(() => expect(screen.getByAltText(`Preview of the picture for ${tvLabel}`)).toBeInTheDocument());
    expect(prepareTileIcon).toHaveBeenCalledWith(file);

    fireEvent.click(screen.getByRole("button", { name: "Save picture" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.init?.method === "PUT")!;
    expect(put.url).toBe("/api/tile-icons/tv-on");
    expect(JSON.parse(String(put.init!.body))).toEqual({ childId: 7, imageBase64: "/9j/2Q==" });
    await waitFor(() => expect(screen.getByRole("button", { name: `Remove the picture for ${tvLabel}` })).toBeInTheDocument());
  });

  it("explains a picture that can't be made small enough, and saves nothing", async () => {
    prepareTileIcon.mockResolvedValue({ ok: false, reason: "too_large" });
    await chooseTvTile();
    chooseFile();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/too detailed/i));
    expect(screen.queryByRole("button", { name: "Save picture" })).toBeNull();
    expect(calls.some((c) => c.init?.method === "PUT")).toBe(false);
  });

  it("shows the server's message when a save is refused", async () => {
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    putResponse = () => new Response(JSON.stringify({ message: "A child can have up to 100 tile pictures. Remove one first." }), { status: 409 });
    await chooseTvTile();
    chooseFile();
    await waitFor(() => screen.getByRole("button", { name: "Save picture" }));
    fireEvent.click(screen.getByRole("button", { name: "Save picture" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("up to 100 tile pictures"));
  });

  it("removes a saved picture for this child", async () => {
    saved = [{ tileId: "tv-on", version: VERSION, updatedAt: "now" }];
    render(<TilePicturesPanel childId={7} />);
    const remove = await screen.findByRole("button", { name: `Remove the picture for ${tvLabel}` });
    fireEvent.click(remove);
    await waitFor(() => expect(calls.some((c) => c.init?.method === "DELETE")).toBe(true));
    expect(calls.find((c) => c.init?.method === "DELETE")!.url).toBe("/api/tile-icons/tv-on?childId=7");
    await waitFor(() => expect(screen.queryByRole("button", { name: `Remove the picture for ${tvLabel}` })).toBeNull());
  });
});
