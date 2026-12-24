/**
 * V1-9 (docs/backlog/V1-9-tile-photo-icons.md): a caregiver's own photo or picture as a tile's icon.
 *
 * - GET    /api/tile-icons?childId=              the child's pictures: [{ tileId, version, updatedAt }]
 * - GET    /api/tile-icons/:tileId/image?childId= the JPEG (cached; the URL carries the version)
 * - PUT    /api/tile-icons/:tileId                { childId, imageBase64 } saves or replaces a picture
 *   V1-15 (docs/backlog/V1-15-typed-tiles.md): a typed tile (`custom-…` id) also sends { boardId, words }, and the
 *   list returns them. A built-in tile can't take words, so it can't be renamed.
 * - DELETE /api/tile-icons/:tileId?childId=       removes it; the tile shows its standard icon again
 *
 * Only the caregiver who owns the child may use these. In Child Mode the tablet may read its own child's pictures
 * (allowlisted GETs) and never write. Every upload is sanitised (sanitizeJpeg.ts) before it is stored.
 */
import type { Express, Request, Response } from "express";
import {
  MAX_TILE_ICONS_PER_CHILD,
  TILE_ICON_MIME,
  TILE_ICON_PATHS,
  isTileIconEligible,
  tileIconChildQuerySchema,
  tileIconSummarySchema,
  tileIconUploadSchema,
  type TileIconSummary,
} from "@shared/tileIcons/contract";
import { isTypedTileBoard, isTypedTileId } from "@shared/communicationBoards";
import type { ChildTileIconRow } from "@shared/schema";
import { logger } from "../log";
import { storage as defaultStorage } from "../storage";
import type { IStorage } from "../storage/types";
import { assertOwnsChild } from "../security/authMiddleware";
import { assertChildModeChild, assertNotChildMode } from "../security/childModeGate";
import { tileIconWriteLimit } from "../security/rateLimit";
import { sanitizeTileIconJpeg } from "../tileIcons/sanitizeJpeg";
import { requireAuth } from "./httpContext";

const toSummary = (row: ChildTileIconRow): TileIconSummary =>
  tileIconSummarySchema.parse({
    tileId: row.tileId,
    version: row.sha256,
    updatedAt: row.updatedAt.toISOString(),
    ...(row.words != null && row.boardId != null ? { boardId: row.boardId, words: row.words } : {}),
  });

/** V1-15: why this tile can't take this upload, or null. A typed tile needs its words and board; a built-in can't. */
function tileProblem(tileId: string, boardId: string | undefined, words: string | undefined): string | null {
  if (isTypedTileId(tileId)) {
    return words !== undefined && boardId !== undefined && isTypedTileBoard(boardId)
      ? null
      : "A typed tile needs its words and a board drawn as tiles.";
  }
  if (!isTileIconEligible(tileId)) return "This tile can't have a picture.";
  return words === undefined && boardId === undefined ? null : "Only a typed tile can have its own words.";
}

/** Auth, ownership and (in Child Mode) the pinned child. Answers the error itself and returns false. */
async function authorise(storage: IStorage, req: Request, res: Response, childId: number): Promise<boolean> {
  if (!requireAuth(req, res)) return false;
  if (!assertChildModeChild(req, res, childId)) return false;
  const child = await storage.getChildProfile(childId);
  if (!child) {
    res.status(404).json({ message: "Child not found" });
    return false;
  }
  return assertOwnsChild(req.sessionUser!.id, child.userId, res);
}

function childIdFromQuery(req: Request, res: Response): number | null {
  const parsed = tileIconChildQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "childId is required" });
    return null;
  }
  return parsed.data.childId;
}

/** The :tileId route segment, or "" (never eligible, never stored) when it isn't a single string. */
function tileIdParam(req: Request): string {
  const value = req.params.tileId;
  return typeof value === "string" ? value : "";
}

function guarded(label: string, handler: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      await handler(req, res);
    } catch (err) {
      // The picture itself is never logged.
      logger.error({ err: err instanceof Error ? err.message : "unknown error", route: label }, "tile-icons request failed");
      if (!res.headersSent) res.status(500).json({ message: "Internal Server Error" });
    }
  };
}

const SANITIZE_STATUS = { not_jpeg: 400, malformed: 400, too_big_dimensions: 400, too_large: 413 } as const;
const SANITIZE_MESSAGE = {
  not_jpeg: "The picture must be a JPEG.",
  malformed: "The picture could not be read.",
  too_big_dimensions: "The picture is too large. Use a picture up to 512 × 512.",
  too_large: "The picture is over 50 KB.",
} as const;

export function registerTileIconRoutes(app: Express, storage: IStorage = defaultStorage): void {
  app.get(TILE_ICON_PATHS.list, guarded("list", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = childIdFromQuery(req, res);
    if (childId == null || !(await authorise(storage, req, res, childId))) return;
    const rows = await storage.listTileIcons(childId);
    res.setHeader("Cache-Control", "private, no-cache");
    res.json(rows.map(toSummary));
  }));

  app.get(TILE_ICON_PATHS.image, guarded("image", async (req, res) => {
    if (!requireAuth(req, res)) return;
    const childId = childIdFromQuery(req, res);
    if (childId == null || !(await authorise(storage, req, res, childId))) return;
    const row = await storage.getTileIcon(childId, tileIdParam(req));
    if (!row) return res.status(404).json({ message: "No picture for this tile" });
    res.setHeader("Content-Type", TILE_ICON_MIME);
    res.setHeader("X-Content-Type-Options", "nosniff");
    // Cache for good only at the versioned URL the tablet uses (v = this picture's sha256). Any other URL is
    // re-checked each time, so a removed or replaced picture never lingers in the browser.
    const versioned = req.query.v === row.sha256;
    res.setHeader("Cache-Control", versioned ? "private, max-age=31536000, immutable" : "private, no-cache");
    res.setHeader("ETag", `"${row.sha256}"`);
    res.end(Buffer.from(row.image));
  }));

  app.put(TILE_ICON_PATHS.item, tileIconWriteLimit, guarded("save", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!assertNotChildMode(req, res)) return;
    const parsed = tileIconUploadSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message ?? "Invalid input" });
    const { childId, imageBase64, boardId, words } = parsed.data;
    const tileId = tileIdParam(req);
    const problem = tileProblem(tileId, boardId, words);
    if (problem) return res.status(400).json({ message: problem });
    if (!(await authorise(storage, req, res, childId))) return;

    const result = sanitizeTileIconJpeg(new Uint8Array(Buffer.from(imageBase64, "base64")));
    if (!result.ok) return res.status(SANITIZE_STATUS[result.reason]).json({ message: SANITIZE_MESSAGE[result.reason], reason: result.reason });

    const replacing = await storage.getTileIcon(childId, tileId);
    if (!replacing && (await storage.countTileIcons(childId)) >= MAX_TILE_ICONS_PER_CHILD) {
      return res.status(409).json({ message: `A child can have up to ${MAX_TILE_ICONS_PER_CHILD} tile pictures. Remove one first.` });
    }
    const row = await storage.upsertTileIcon({
      childId,
      tileId,
      image: result.bytes,
      width: result.width,
      height: result.height,
      sha256: result.sha256,
      boardId: boardId ?? null,
      words: words ?? null,
    });
    res.json(toSummary(row));
  }));

  app.delete(TILE_ICON_PATHS.item, tileIconWriteLimit, guarded("remove", async (req, res) => {
    if (!requireAuth(req, res)) return;
    if (!assertNotChildMode(req, res)) return;
    const childId = childIdFromQuery(req, res);
    if (childId == null || !(await authorise(storage, req, res, childId))) return;
    const removed = await storage.deleteTileIcon(childId, tileIdParam(req));
    if (!removed) return res.status(404).json({ message: "No picture for this tile" });
    res.json({ ok: true as const });
  }));
}
