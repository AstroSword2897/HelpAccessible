/**
 * V1-9 (docs/backlog/V1-9-tile-photo-icons.md): the caregiver picks a tile, chooses a photo or picture, previews it
 * and saves it. The tablet then shows it in place of that tile's standard icon. Remove brings the icon back.
 * V1-15 (docs/backlog/V1-15-typed-tiles.md): the tile is chosen by typing its words. Words that match a tile on the
 * board use that tile; new words add a typed tile that says them. Removing a typed tile removes the tile.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { z } from "zod";
import {
  AAC_BOARD_CATALOG,
  TYPED_TILE_MAX_LENGTH,
  newTypedTileId,
  normalizeTileWords,
  tileWordsProblem,
  type AacHotspot,
} from "@shared/communicationBoards";
import {
  TILE_ICON_PATHS,
  isTileIconEligible,
  tileIconImageUrl,
  tileIconSummarySchema,
  type TileIconSummary,
} from "@shared/tileIcons/contract";
import { Camera, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { prepareTileIcon } from "@/lib/tileIconImage";
import { CameraCaptureDialog } from "./CameraCaptureDialog";

type Props = { childId: number };
/** Where a picture goes. `typed` is set for a typed tile: its board and words are saved with the picture. */
type Target = { tileId: string; label: string; typed?: { boardId: string; words: string } };
type Prepared = Target & { base64: string };

const listSchema = z.array(tileIconSummarySchema);

const PREPARE_MESSAGES = {
  unreadable: "That file couldn't be opened as a picture. Try a JPEG or PNG photo.",
  too_large: "That picture is too detailed to make small enough. Try a simpler picture or a cropped photo.",
} as const;

type BoardChoice = { id: string; name: string; tiles: AacHotspot[] };

function eligibleTiles(hotspots: readonly AacHotspot[]): AacHotspot[] {
  const seen = new Set<string>();
  return hotspots.filter((tile) => {
    if (tile.kind !== "phrase" || !isTileIconEligible(tile.tileId) || seen.has(tile.tileId)) return false;
    seen.add(tile.tileId);
    return true;
  });
}

const BOARD_CHOICES: BoardChoice[] = AAC_BOARD_CATALOG.filter((board) => board.layout === "tiles")
  .map((board) => ({ id: board.id, name: board.title, tiles: eligibleTiles(board.hotspots) }))
  .filter((board) => board.tiles.length > 0);

const LABEL_BY_TILE: ReadonlyMap<string, string> = new Map(
  [...BOARD_CHOICES].reverse().flatMap((board) => board.tiles.map((tile) => [tile.tileId, tile.label] as const)),
);

const BOARD_NAME: ReadonlyMap<string, string> = new Map(BOARD_CHOICES.map((board) => [board.id, board.name]));

/** The board (or boards) each tile is on, for the list of saved icons. */
const BOARDS_BY_TILE: ReadonlyMap<string, string> = new Map(
  [...LABEL_BY_TILE.keys()].map((tileId) => [
    tileId,
    BOARD_CHOICES.filter((board) => board.tiles.some((tile) => tile.tileId === tileId))
      .map((board) => board.name)
      .join(", "),
  ]),
);

/** The tile the typed words mean on this board: a tile already there (ignoring case), or a new typed tile. */
function targetFor(board: BoardChoice, words: string, saved: readonly TileIconSummary[]): Target {
  const key = words.toLowerCase();
  const builtIn = board.tiles.find((tile) => normalizeTileWords(tile.label).toLowerCase() === key);
  if (builtIn) return { tileId: builtIn.tileId, label: builtIn.label };
  const typed = saved.find((row) => row.boardId === board.id && row.words?.toLowerCase() === key);
  if (typed?.words) return { tileId: typed.tileId, label: typed.words, typed: { boardId: board.id, words: typed.words } };
  return { tileId: newTypedTileId(), label: words, typed: { boardId: board.id, words } };
}

/** The request never reached AuXel (no connection, server down): the browser's fetch rejected. */
class ConnectionError extends Error {}

async function request(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { credentials: "include", ...init });
  } catch {
    throw new ConnectionError();
  }
}

const UNREACHABLE = {
  load: "Couldn't reach AuXel to load your icons. Check the connection, then reload the page.",
  save: "Couldn't reach AuXel, so the picture wasn't saved. Check the connection, then press Save picture again.",
  remove: "Couldn't reach AuXel, so the picture wasn't removed. Check the connection, then try again.",
} as const;

function failureText(err: unknown, fallback: string, unreachable: string): string {
  if (err instanceof ConnectionError) return unreachable;
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Phones and tablets (a finger is the main pointer) open their own camera from a file input; computers ignore that. */
function prefersNativeCamera(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

async function messageFrom(res: Response, fallback: string): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { message?: unknown };
  return typeof body.message === "string" ? body.message : fallback;
}

/**
 * A file picker that looks like a button. With `capture`, phones and iPads open the camera; computers show the file
 * picker. The input stays in the label, so it keeps keyboard focus and its accessible name.
 */
function PictureButton({
  label,
  icon,
  capture,
  disabled,
  onFile,
}: {
  label: string;
  icon: ReactNode;
  capture?: "environment";
  disabled: boolean;
  onFile: (file: File | undefined) => void;
}) {
  return (
    <label
      className={`inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium focus-within:ring-2 focus-within:ring-primary ${
        disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer hover:bg-muted"
      }`}
    >
      {icon}
      <span>{label}</span>
      <input
        type="file"
        accept="image/*"
        capture={capture}
        disabled={disabled}
        aria-label={label}
        className="sr-only"
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </label>
  );
}

export function TilePicturesPanel({ childId }: Props) {
  const ids = useId();
  const [boardId, setBoardId] = useState(BOARD_CHOICES[0]?.id ?? "");
  const board = BOARD_CHOICES.find((choice) => choice.id === boardId) ?? BOARD_CHOICES[0];
  const [words, setWords] = useState("");
  const hasWords = normalizeTileWords(words) !== "";
  const [saved, setSaved] = useState<TileIconSummary[]>([]);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nativeCamera] = useState(prefersNativeCamera);
  const [cameraOpen, setCameraOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await request(`${TILE_ICON_PATHS.list}?childId=${childId}`);
      if (!res.ok) throw new Error(await messageFrom(res, "Could not load tile pictures"));
      const parsed = listSchema.safeParse(await res.json());
      if (!parsed.success) throw new Error("Could not load tile pictures");
      setSaved(parsed.data);
    } catch (err) {
      setError(failureText(err, "Could not load tile pictures", UNREACHABLE.load));
    }
  }, [childId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectBoard = (nextId: string) => {
    setBoardId(nextId);
    setPrepared(null);
  };

  const typeWords = (next: string) => {
    setWords(next);
    setPrepared(null);
  };

  const choosePicture = async (file: File | undefined) => {
    setError(null);
    setPrepared(null);
    const cleaned = normalizeTileWords(words);
    if (!file || !board || !cleaned) return;
    const problem = tileWordsProblem(cleaned);
    if (problem) {
      setError(problem);
      return;
    }
    const target = targetFor(board, cleaned, saved);
    setBusy(true);
    try {
      const result = await prepareTileIcon(file);
      if (result.ok) setPrepared({ ...target, base64: result.base64 });
      else setError(PREPARE_MESSAGES[result.reason]);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!prepared) return;
    setBusy(true);
    setError(null);
    try {
      const res = await request(TILE_ICON_PATHS.item.replace(":tileId", encodeURIComponent(prepared.tileId)), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ childId, imageBase64: prepared.base64, ...prepared.typed }),
      });
      if (!res.ok) throw new Error(await messageFrom(res, "The picture could not be saved."));
      setPrepared(null);
      await refresh();
    } catch (err) {
      setError(failureText(err, "The picture could not be saved.", UNREACHABLE.save));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (removeId: string) => {
    setBusy(true);
    setError(null);
    try {
      const path = TILE_ICON_PATHS.item.replace(":tileId", encodeURIComponent(removeId));
      const res = await request(`${path}?childId=${childId}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await messageFrom(res, "The picture could not be removed."));
      await refresh();
    } catch (err) {
      setError(failureText(err, "The picture could not be removed.", UNREACHABLE.remove));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-background/80 p-4 space-y-3">
      <div>
        <p className="max-w-prose type-support">
          Use your own photo or picture on a tile. Type the tile&apos;s words: pick a suggestion to put the picture on
          a tile that&apos;s already there, or type new words to add a tile that says them. Pictures are shrunk to a
          small square before they are saved.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${ids}-board`} className="type-detail">Board</label>
          <select
            id={`${ids}-board`}
            className="rounded-xl border px-3 py-2 text-sm"
            value={board?.id ?? ""}
            onChange={(e) => selectBoard(e.target.value)}
          >
            {BOARD_CHOICES.map((choice) => (
              <option key={choice.id} value={choice.id}>{choice.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1 min-w-[10rem] flex-1">
          <label htmlFor={`${ids}-words`} className="type-detail">Words on the tile</label>
          <input
            id={`${ids}-words`}
            type="text"
            list={`${ids}-suggestions`}
            maxLength={TYPED_TILE_MAX_LENGTH}
            autoComplete="off"
            className="rounded-xl border px-3 py-2 text-sm"
            value={words}
            onChange={(e) => typeWords(e.target.value)}
          />
          <datalist id={`${ids}-suggestions`}>
            {(board?.tiles ?? []).map((tile) => (
              <option key={tile.tileId} value={tile.label} />
            ))}
          </datalist>
        </div>
        <div className="flex flex-wrap gap-2">
          <PictureButton
            label="Upload a photo or picture"
            icon={<Upload className="h-4 w-4" aria-hidden />}
            disabled={busy || !hasWords}
            onFile={(file) => void choosePicture(file)}
          />
          {nativeCamera ? (
            <PictureButton
              label="Take a photo"
              icon={<Camera className="h-4 w-4" aria-hidden />}
              capture="environment"
              disabled={busy || !hasWords}
              onFile={(file) => void choosePicture(file)}
            />
          ) : (
            <Button
              type="button"
              variant="outline"
              className="h-auto gap-2 rounded-xl px-4 py-2"
              disabled={busy || !hasWords}
              onClick={() => setCameraOpen(true)}
            >
              <Camera className="h-4 w-4" aria-hidden />
              Take a photo
            </Button>
          )}
        </div>
      </div>

      {nativeCamera ? null : (
        <CameraCaptureDialog
          open={cameraOpen}
          onOpenChange={setCameraOpen}
          onPhoto={(file) => void choosePicture(file)}
          uploadFallback={
            <PictureButton
              label="Upload a photo instead"
              icon={<Upload className="h-4 w-4" aria-hidden />}
              disabled={busy}
              onFile={(file) => {
                setCameraOpen(false);
                void choosePicture(file);
              }}
            />
          }
        />
      )}

      {prepared ? (
        <div className="flex items-center gap-3">
          <img
            src={`data:image/jpeg;base64,${prepared.base64}`}
            alt={`Preview of the picture for ${prepared.label}`}
            className="h-16 w-16 rounded-xl object-cover border"
          />
          <Button type="button" size="sm" className="rounded-xl" disabled={busy} onClick={() => void save()}>
            Save picture
          </Button>
          <Button type="button" size="sm" variant="ghost" className="rounded-xl" onClick={() => setPrepared(null)}>
            Cancel
          </Button>
        </div>
      ) : null}

      {error ? <p role="alert" className="type-support text-destructive">{error}</p> : null}
      {busy ? <p className="type-support">Working…</p> : null}

      <h3 id={`${ids}-saved`} className="type-body font-semibold">
        Your icons ({saved.length})
      </h3>
      {saved.length > 0 ? (
        <ul className="space-y-1.5 max-h-56 overflow-y-auto" aria-labelledby={`${ids}-saved`}>
          {saved.map((row) => {
            const label = row.words ?? LABEL_BY_TILE.get(row.tileId) ?? row.tileId;
            const boards = row.boardId ? BOARD_NAME.get(row.boardId) ?? row.boardId : BOARDS_BY_TILE.get(row.tileId);
            return (
              <li key={row.tileId} className="flex items-center gap-3 text-sm rounded-lg border border-border px-3 py-1.5">
                <img
                  src={tileIconImageUrl(childId, row.tileId, row.version)}
                  alt=""
                  loading="lazy"
                  className="h-10 w-10 rounded-lg object-cover border"
                />
                <span className="flex-1 min-w-0">
                  <span className="block font-medium">{label}</span>
                  {boards ? <span className="block type-detail">{boards}</span> : null}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-xl"
                  disabled={busy}
                  aria-label={row.words ? `Remove the tile ${label}` : `Remove the picture for ${label}`}
                  onClick={() => void remove(row.tileId)}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="type-support">No tile pictures yet. Tiles show their standard icons.</p>
      )}
    </div>
  );
}
