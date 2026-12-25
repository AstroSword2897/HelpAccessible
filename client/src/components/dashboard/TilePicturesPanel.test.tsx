import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AAC_BOARD_CATALOG, getAacBoard } from "@shared/communicationBoards";
import { installFakeCamera, removeFakeCamera } from "./cameraTestDoubles";

// V1-9: the caregiver picks a tile, chooses a photo, previews it, then saves or removes it.
// V1-15 (docs/backlog/V1-15-typed-tiles.md): the tile is chosen by typing its words; new words add a typed tile.
const prepareTileIcon = vi.fn();
vi.mock("@/lib/tileIconImage", () => ({ prepareTileIcon: (...args: unknown[]) => prepareTileIcon(...args) }));

import { TilePicturesPanel } from "./TilePicturesPanel";

const VERSION = "b".repeat(64);
const tvLabel = getAacBoard("daily-activities")!.hotspots.find((t) => t.tileId === "tv-on")!.label;
type Call = { url: string; init?: RequestInit };
let calls: Call[];
type SavedRow = { tileId: string; version: string; updatedAt: string; boardId?: string; words?: string };
let saved: SavedRow[];
let putResponse: () => Response;
let deleteResponse: () => Response;

beforeEach(() => {
  calls = [];
  saved = [];
  putResponse = () => new Response(JSON.stringify({ tileId: "tv-on", version: VERSION, updatedAt: "now" }), { status: 200 });
  deleteResponse = () => new Response(null, { status: 204 });
  prepareTileIcon.mockReset();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const method = init?.method ?? "GET";
    if (method === "GET") return new Response(JSON.stringify(saved), { status: 200 });
    if (method === "PUT") {
      const res = putResponse();
      if (res.ok) {
        const tileId = decodeURIComponent(url.split("/").pop()!);
        const { boardId, words } = JSON.parse(String(init!.body)) as { boardId?: string; words?: string };
        saved = [...saved.filter((row) => row.tileId !== tileId), { tileId, version: VERSION, updatedAt: "now", ...(words ? { boardId, words } : {}) }];
      }
      return res;
    }
    const res = deleteResponse();
    saved = [];
    return res;
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  removeFakeCamera();
});

/** A phone or tablet: the primary pointer is a finger. jsdom has no matchMedia, which reads as a computer. */
function asPhoneOrTablet() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)",
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

/** A request that never reaches AuXel: fetch rejects, as browsers do with "Failed to fetch". */
function unreachable(): Response {
  throw new TypeError("Failed to fetch");
}

function typeWords(words: string, boardId = "daily-activities") {
  fireEvent.change(screen.getByLabelText("Board"), { target: { value: boardId } });
  fireEvent.change(screen.getByLabelText("Words on the tile"), { target: { value: words } });
}

async function chooseTvTile() {
  render(<TilePicturesPanel childId={7} />);
  typeWords(tvLabel);
}

function chooseFile() {
  const file = new File([new Uint8Array(10)], "photo.png", { type: "image/png" });
  fireEvent.change(screen.getByLabelText("Upload a photo or picture"), { target: { files: [file] } });
  return file;
}

describe("TilePicturesPanel", () => {
  it("on a phone or tablet, offers an upload and the native camera", () => {
    asPhoneOrTablet();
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

  it("on a phone or tablet, a photo from the native camera is prepared and previewed like an upload", async () => {
    asPhoneOrTablet();
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    await chooseTvTile();
    const file = new File([new Uint8Array(10)], "camera.jpg", { type: "image/jpeg" });
    fireEvent.change(screen.getByLabelText("Take a photo"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByAltText(`Preview of the picture for ${tvLabel}`)).toBeInTheDocument());
    expect(prepareTileIcon).toHaveBeenCalledWith(file);
  });

  it("suggests the chosen board's phrase tiles while typing, never safety or letter tiles", async () => {
    render(<TilePicturesPanel childId={7} />);
    const boardOptions = Array.from((screen.getByLabelText("Board") as HTMLSelectElement).options).map((o) => o.value);
    expect(boardOptions).not.toContain("alphabet");
    expect(boardOptions).not.toContain("pain-scale");
    const input = screen.getByLabelText("Words on the tile");
    expect(input.tagName).toBe("INPUT");
    expect(input).toHaveAttribute("maxLength", "60");
    for (const boardId of boardOptions) {
      fireEvent.change(screen.getByLabelText("Board"), { target: { value: boardId } });
      const board = getAacBoard(boardId)!;
      const suggestions = Array.from(document.getElementById(input.getAttribute("list")!)!.querySelectorAll("option")).map((o) => o.value);
      expect(suggestions.length).toBeGreaterThan(0);
      for (const words of suggestions) {
        expect(board.hotspots.find((t) => t.label === words)?.kind, words).toBe("phrase");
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

  // Follow-ups (owner, 2026-12-22)
  it("on a computer, Take a photo opens the camera window, and the photo is previewed like an upload", async () => {
    installFakeCamera();
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    await chooseTvTile();
    const take = screen.getByRole("button", { name: "Take a photo" });
    expect(take).not.toHaveAttribute("type", "file");
    fireEvent.click(take);
    fireEvent.click(await screen.findByRole("button", { name: "Capture" }));
    fireEvent.click(screen.getByRole("button", { name: "Use photo" }));
    await waitFor(() => expect(screen.getByAltText(`Preview of the picture for ${tvLabel}`)).toBeInTheDocument());
    expect((prepareTileIcon.mock.calls[0]![0] as File).type).toBe("image/jpeg");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("on a computer whose camera is blocked, the window's upload fallback still gets the picture in", async () => {
    installFakeCamera(new DOMException("blocked", "NotAllowedError"));
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    await chooseTvTile();
    fireEvent.click(screen.getByRole("button", { name: "Take a photo" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("The camera is blocked for this site.");
    const file = new File([new Uint8Array(10)], "photo.png", { type: "image/png" });
    fireEvent.change(within(dialog).getByLabelText("Upload a photo instead"), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByAltText(`Preview of the picture for ${tvLabel}`)).toBeInTheDocument());
    expect(prepareTileIcon).toHaveBeenCalledWith(file);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a save that can't reach AuXel says so plainly and keeps the picture to try again", async () => {
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    putResponse = unreachable;
    await chooseTvTile();
    chooseFile();
    fireEvent.click(await screen.findByRole("button", { name: "Save picture" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "Couldn't reach AuXel, so the picture wasn't saved. Check the connection, then press Save picture again.",
    );
    expect(alert).not.toHaveTextContent("Failed to fetch");
    expect(screen.getByRole("button", { name: "Save picture" })).toBeEnabled();
  });

  it("loading the icons that can't reach AuXel says so plainly", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => unreachable()));
    render(<TilePicturesPanel childId={7} />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't reach AuXel to load your icons. Check the connection, then reload the page.");
    expect(alert).not.toHaveTextContent("Failed to fetch");
  });

  it("a removal that can't reach AuXel says so plainly and keeps the icon", async () => {
    saved = [{ tileId: "tv-on", version: VERSION, updatedAt: "now" }];
    deleteResponse = unreachable;
    render(<TilePicturesPanel childId={7} />);
    fireEvent.click(await screen.findByRole("button", { name: `Remove the picture for ${tvLabel}` }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't reach AuXel, so the picture wasn't removed. Check the connection, then try again.");
    expect(alert).not.toHaveTextContent("Failed to fetch");
    expect(screen.getByRole("button", { name: `Remove the picture for ${tvLabel}` })).toBeInTheDocument();
  });

  it("heads the list with the number of icons and names the board each tile is on", async () => {
    saved = [{ tileId: "tv-on", version: VERSION, updatedAt: "now" }];
    render(<TilePicturesPanel childId={7} />);
    expect(await screen.findByRole("heading", { name: "Your icons (1)" })).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Your icons (1)" });
    const boards = AAC_BOARD_CATALOG.filter(
      (board) => board.layout === "tiles" && board.hotspots.some((t) => t.tileId === "tv-on" && t.kind === "phrase"),
    ).map((board) => board.title);
    expect(boards.length).toBeGreaterThan(0);
    for (const title of boards) expect(within(list).getByText(title, { exact: false })).toBeInTheDocument();
  });

  // V1-15 (docs/backlog/V1-15-typed-tiles.md)
  const TYPED_PATH = /^\/api\/tile-icons\/custom-[0-9a-f]{32}$/;
  const EXISTING = `custom-${"e".repeat(32)}`;

  async function pictureAndSave(): Promise<Call> {
    chooseFile();
    fireEvent.click(await screen.findByRole("button", { name: "Save picture" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PUT")).toBe(true));
    return calls.find((c) => c.init?.method === "PUT")!;
  }

  it("words that match a tile on the board put the picture on that tile, ignoring case and extra spaces", async () => {
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    render(<TilePicturesPanel childId={7} />);
    typeWords(`  ${tvLabel.toUpperCase().replace(/ /g, "   ")} `);
    const put = await pictureAndSave();
    expect(put.url).toBe("/api/tile-icons/tv-on");
    expect(JSON.parse(String(put.init!.body))).toEqual({ childId: 7, imageBase64: "/9j/2Q==" });
  });

  it("new words add a typed tile on the chosen board that says them, listed with its board", async () => {
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    render(<TilePicturesPanel childId={7} />);
    typeWords("  Grandma's   house ");
    chooseFile();
    expect(await screen.findByAltText("Preview of the picture for Grandma's house")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Save picture" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.init?.method === "PUT")!;
    expect(put.url).toMatch(TYPED_PATH);
    expect(JSON.parse(String(put.init!.body))).toEqual({ childId: 7, imageBase64: "/9j/2Q==", boardId: "daily-activities", words: "Grandma's house" });

    const list = await screen.findByRole("list", { name: "Your icons (1)" });
    const row = within(list).getByText("Grandma's house").closest("li")!;
    expect(within(row).getByText("Daily Activities")).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Remove the tile Grandma's house" })).toBeInTheDocument();
  });

  it("words that match a typed tile on that board replace its picture; the same words on another board make a new tile", async () => {
    saved = [{ tileId: EXISTING, version: VERSION, updatedAt: "now", boardId: "daily-activities", words: "Grandma's house" }];
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    render(<TilePicturesPanel childId={7} />);
    await screen.findByRole("button", { name: "Remove the tile Grandma's house" });
    typeWords("grandma's HOUSE");
    const put = await pictureAndSave();
    expect(put.url).toBe(`/api/tile-icons/${EXISTING}`);
    expect(JSON.parse(String(put.init!.body))).toMatchObject({ boardId: "daily-activities", words: "Grandma's house" });

    calls = [];
    typeWords("Grandma's house", "feelings");
    const other = await pictureAndSave();
    expect(other.url).toMatch(TYPED_PATH);
    expect(other.url).not.toBe(`/api/tile-icons/${EXISTING}`);
    expect(JSON.parse(String(other.init!.body))).toMatchObject({ boardId: "feelings", words: "Grandma's house" });
  });

  it("removing a typed tile removes that tile", async () => {
    saved = [{ tileId: EXISTING, version: VERSION, updatedAt: "now", boardId: "daily-activities", words: "Grandma's house" }];
    render(<TilePicturesPanel childId={7} />);
    fireEvent.click(await screen.findByRole("button", { name: "Remove the tile Grandma's house" }));
    await waitFor(() => expect(calls.some((c) => c.init?.method === "DELETE")).toBe(true));
    expect(calls.find((c) => c.init?.method === "DELETE")!.url).toBe(`/api/tile-icons/${EXISTING}?childId=7`);
  });

  it("with no words the picture buttons are off; words that are too long are explained and nothing is sent", async () => {
    prepareTileIcon.mockResolvedValue({ ok: true, base64: "/9j/2Q==", bytes: 4, quality: 0.85 });
    render(<TilePicturesPanel childId={7} />);
    expect(screen.getByLabelText("Upload a photo or picture")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Take a photo" })).toBeDisabled();
    typeWords("   ");
    expect(screen.getByLabelText("Upload a photo or picture")).toBeDisabled();

    typeWords("a".repeat(61));
    chooseFile();
    expect(await screen.findByRole("alert")).toHaveTextContent("Use up to 60 characters for the tile's words.");
    expect(prepareTileIcon).not.toHaveBeenCalled();
    expect(calls.some((c) => c.init?.method === "PUT")).toBe(false);
  });
});
