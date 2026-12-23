/**
 * V1-9 (docs/backlog/V1-9-tile-photo-icons.md): the caregiver picks a tile, chooses a photo or picture, previews it
 * and saves it. The tablet then shows it in place of that tile's standard icon. Remove brings the icon back.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { z } from "zod";
import { AAC_BOARD_CATALOG, type AacHotspot } from "@shared/communicationBoards";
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
type Prepared = { tileId: string; base64: string };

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

/** The board (or boards) each tile is on, for the list of saved icons. */
const BOARDS_BY_TILE: ReadonlyMap<string, string> = new Map(
  [...LABEL_BY_TILE.keys()].map((tileId) => [
    tileId,
    BOARD_CHOICES.filter((board) => board.tiles.some((tile) => tile.tileId === tileId))
      .map((board) => board.name)
      .join(", "),
  ]),
);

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
  const [tileId, setTileId] = useState(board?.tiles[0]?.tileId ?? "");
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
    const next = BOARD_CHOICES.find((choice) => choice.id === nextId);
    setBoardId(nextId);
    setTileId(next?.tiles[0]?.tileId ?? "");
    setPrepared(null);
  };

  const selectTile = (nextId: string) => {
    setTileId(nextId);
    setPrepared(null);
  };

  const choosePicture = async (file: File | undefined) => {
    setError(null);
    setPrepared(null);
    if (!file || !tileId) return;
    setBusy(true);
    try {
      const result = await prepareTileIcon(file);
      if (result.ok) setPrepared({ tileId, base64: result.base64 });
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
        body: JSON.stringify({ childId, imageBase64: prepared.base64 }),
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
          Use your own photo or picture on a tile. It shows on the tablet in place of the tile&apos;s icon, and the
          tile still says the same words. Pictures are shrunk to a small square before they are saved.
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
          <label htmlFor={`${ids}-tile`} className="type-detail">Tile</label>
          <select
            id={`${ids}-tile`}
            className="rounded-xl border px-3 py-2 text-sm"
            value={tileId}
            onChange={(e) => selectTile(e.target.value)}
          >
            {(board?.tiles ?? []).map((tile) => (
              <option key={tile.tileId} value={tile.tileId}>{tile.label}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <PictureButton
            label="Upload a photo or picture"
            icon={<Upload className="h-4 w-4" aria-hidden />}
            disabled={busy || !tileId}
            onFile={(file) => void choosePicture(file)}
          />
          {nativeCamera ? (
            <PictureButton
              label="Take a photo"
              icon={<Camera className="h-4 w-4" aria-hidden />}
              capture="environment"
              disabled={busy || !tileId}
              onFile={(file) => void choosePicture(file)}
            />
          ) : (
            <Button
              type="button"
              variant="outline"
              className="h-auto gap-2 rounded-xl px-4 py-2"
              disabled={busy || !tileId}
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
            alt={`Preview of the picture for ${LABEL_BY_TILE.get(prepared.tileId) ?? prepared.tileId}`}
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
            const label = LABEL_BY_TILE.get(row.tileId) ?? row.tileId;
            const boards = BOARDS_BY_TILE.get(row.tileId);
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
                  aria-label={`Remove the picture for ${label}`}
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
