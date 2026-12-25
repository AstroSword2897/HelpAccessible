/** @vitest-environment node */
/** V1-9 (docs/backlog/V1-9-tile-photo-icons.md): a caregiver's own photo or picture as a tile icon. */
import express from "express";
import http from "node:http";
import type { Server } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage, resetStorageForTests } from "../storage";
import { seedFamily, type SessionUser } from "./behaviorTestHarness";
import { registerTileIconRoutes } from "./registerTileIconRoutes";
import { MAX_TILE_ICONS_PER_CHILD } from "@shared/tileIcons/contract";
import { matchesAllowedRoute } from "../security/childModeGate";

beforeAll(() => mswServer.close());
afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => resetStorageForTests());

const FIXTURE = readFileSync(path.join(__dirname, "../tileIcons/__fixtures__/tiny.jpg"));
const B64 = FIXTURE.toString("base64");
const OTHER_B64 = readFileSync(path.join(__dirname, "../tileIcons/__fixtures__/tiny-other.jpg")).toString("base64");
type Raw = { status: number; headers: http.IncomingHttpHeaders; body: Buffer; json: Record<string, unknown> & { version?: string; updatedAt?: string; reason?: string } };
type Childmode = { active: true; childId: number } | undefined;

async function withApp(user: SessionUser | undefined, run: (req: (m: string, p: string, b?: unknown) => Promise<Raw>) => Promise<void>, childMode?: Childmode) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.use((req, _res, next) => {
    Object.assign(req, { sessionUser: user, childMode });
    next();
  });
  registerTileIconRoutes(app, storage);
  const srv = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const { port } = srv.address() as { port: number };
  const request = (method: string, p: string, body?: unknown) =>
    new Promise<Raw>((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const r = http.request(
        { hostname: "127.0.0.1", port, path: p, method, headers: payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : undefined },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const buf = Buffer.concat(chunks);
            const isJson = String(res.headers["content-type"] ?? "").includes("json");
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: buf, json: isJson && buf.length ? JSON.parse(buf.toString("utf8")) : undefined });
          });
        },
      );
      r.on("error", reject);
      r.end(payload);
    });
  try {
    await run(request);
  } finally {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
}

function padded(extra: number): string {
  const segment = Buffer.concat([Buffer.from([0xff, 0xe2, (extra + 2) >> 8, (extra + 2) & 0xff]), Buffer.alloc(extra)]);
  return Buffer.concat([FIXTURE.subarray(0, 2), segment, FIXTURE.subarray(2)]).toString("base64");
}

describe("V1-9 tile icon routes", () => {
  it("the owner saves, lists, reads and removes a picture", async () => {
    const { caregiver, childId } = await seedFamily("own");
    await withApp(caregiver, async (req) => {
      const saved = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64 });
      expect(saved.status).toBe(200);
      expect(saved.json).toMatchObject({ tileId: "tv-on", version: expect.stringMatching(/^[0-9a-f]{64}$/) });

      const list = await req("GET", `/api/tile-icons?childId=${childId}`);
      expect(list.status).toBe(200);
      expect(list.json).toEqual([{ tileId: "tv-on", version: saved.json.version, updatedAt: saved.json.updatedAt }]);

      const image = await req("GET", `/api/tile-icons/tv-on/image?childId=${childId}`);
      expect(image.status).toBe(200);
      expect(image.headers["content-type"]).toBe("image/jpeg");
      expect(image.headers["x-content-type-options"]).toBe("nosniff");
      // Only the versioned URL the tablet uses may be cached for good; anything else is re-checked each time,
      // so a removed or replaced picture never lingers in the browser.
      expect(image.headers["cache-control"]).toBe("private, no-cache");
      const versioned = await req("GET", `/api/tile-icons/tv-on/image?childId=${childId}&v=${saved.json.version}`);
      expect(versioned.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
      const stale = await req("GET", `/api/tile-icons/tv-on/image?childId=${childId}&v=${"0".repeat(64)}`);
      expect(stale.status).toBe(200);
      expect(stale.headers["cache-control"]).toBe("private, no-cache");
      expect([...image.body.subarray(0, 2)]).toEqual([0xff, 0xd8]);
      // Stored sanitised: the EXIF block from the upload is gone.
      expect(image.body.includes(Buffer.from("Exif"))).toBe(false);
      expect(image.body.length).toBeLessThan(FIXTURE.length);

      expect((await req("DELETE", `/api/tile-icons/tv-on?childId=${childId}`)).json).toEqual({ ok: true });
      expect((await req("GET", `/api/tile-icons?childId=${childId}`)).json).toEqual([]);
      expect((await req("GET", `/api/tile-icons/tv-on/image?childId=${childId}`)).status).toBe(404);
      expect((await req("DELETE", `/api/tile-icons/tv-on?childId=${childId}`)).status).toBe(404);
    });
  });

  it("another caregiver gets 403 on every route; no session gets 401", async () => {
    const { childId } = await seedFamily("owner");
    const { caregiver: other } = await seedFamily("other");
    await withApp(other, async (req) => {
      expect((await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64 })).status).toBe(403);
      expect((await req("GET", `/api/tile-icons?childId=${childId}`)).status).toBe(403);
      expect((await req("GET", `/api/tile-icons/tv-on/image?childId=${childId}`)).status).toBe(403);
      expect((await req("DELETE", `/api/tile-icons/tv-on?childId=${childId}`)).status).toBe(403);
    });
    await withApp(undefined, async (req) => {
      expect((await req("GET", `/api/tile-icons?childId=${childId}`)).status).toBe(401);
      expect((await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64 })).status).toBe(401);
    });
  });

  it("refuses unknown and non-phrase tiles, bad base64, a PNG and an oversized picture", async () => {
    const { caregiver, childId } = await seedFamily("bad");
    await withApp(caregiver, async (req) => {
      expect((await req("PUT", "/api/tile-icons/not-a-tile", { childId, imageBase64: B64 })).status).toBe(400);
      expect((await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: "not base64!" })).status).toBe(400);
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
      const pngRes = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: png });
      expect(pngRes.status).toBe(400);
      expect(pngRes.json.reason).toBe("not_jpeg");
      // One byte over 50 KB: within the base64 limit, refused by the size check.
      const big = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: padded(51_201 - FIXTURE.length - 4) });
      expect(big.status).toBe(413);
      expect(big.json.reason).toBe("too_large");
      // Far over: refused by the base64 limit before decoding.
      expect((await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: padded(60_000) })).status).toBe(400);
      expect((await req("GET", `/api/tile-icons?childId=${childId}`)).json).toEqual([]);
    });
  });

  it("caps pictures per child; replacing one at the cap is allowed and gets a new version", async () => {
    const { caregiver, childId } = await seedFamily("cap");
    for (let i = 0; i < MAX_TILE_ICONS_PER_CHILD; i++) {
      await storage.upsertTileIcon({ childId, tileId: `seed-${i}`, image: new Uint8Array(FIXTURE), width: 24, height: 24, sha256: `${i}`.padStart(64, "0") });
    }
    await withApp(caregiver, async (req) => {
      const over = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64 });
      expect(over.status).toBe(409);
    });
    await storage.deleteTileIcon(childId, "seed-0");
    await withApp(caregiver, async (req) => {
      const first = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64 });
      expect(first.status).toBe(200);
      // Only a metadata block added: the stored picture is the same, so is its version.
      const sameAfterStrip = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: padded(16) });
      expect(sameAfterStrip.json.version).toBe(first.json.version);
      const replaced = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: OTHER_B64 });
      expect(replaced.status).toBe(200);
      expect(replaced.json.version).not.toBe(first.json.version);
    });
  });

  it("in Child Mode the tablet may read its own child's pictures only, and never write", async () => {
    const { caregiver, childId } = await seedFamily("tablet");
    await storage.upsertTileIcon({ childId, tileId: "tv-on", image: new Uint8Array(FIXTURE), width: 24, height: 24, sha256: "a".repeat(64) });
    const sibling = await storage.createChildProfile({ userId: caregiver.id, name: "sib", avatar: "a.png", theme: "calm", complexityLevel: 1, interfaceType: "hybrid" });
    await withApp(caregiver, async (req) => {
      expect((await req("GET", `/api/tile-icons?childId=${childId}`)).status).toBe(200);
      expect((await req("GET", `/api/tile-icons/tv-on/image?childId=${childId}`)).status).toBe(200);
      expect((await req("GET", `/api/tile-icons?childId=${sibling.id}`)).status).toBe(403);
      expect((await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64 })).status).toBe(403);
      expect((await req("DELETE", `/api/tile-icons/tv-on?childId=${childId}`)).status).toBe(403);
    }, { active: true, childId });

    expect(matchesAllowedRoute("GET", "/api/tile-icons")).toBe(true);
    expect(matchesAllowedRoute("GET", "/api/tile-icons/tv-on/image")).toBe(true);
    expect(matchesAllowedRoute("PUT", "/api/tile-icons/tv-on")).toBe(false);
    expect(matchesAllowedRoute("DELETE", "/api/tile-icons/tv-on")).toBe(false);
  });
});

// V1-15 (docs/backlog/V1-15-typed-tiles.md): a tile the caregiver adds by typing its words.
describe("V1-15 typed tiles", () => {
  const TYPED = `custom-${"0123456789abcdef".repeat(2)}`;
  const list = async (req: (m: string, p: string, b?: unknown) => Promise<Raw>, childId: number) =>
    (await req("GET", `/api/tile-icons?childId=${childId}`)).json as unknown as Array<Record<string, unknown>>;

  it("saves, lists and replaces a typed tile with its board and cleaned-up words", async () => {
    const { caregiver, childId } = await seedFamily("typed");
    await withApp(caregiver, async (req) => {
      const saved = await req("PUT", `/api/tile-icons/${TYPED}`, { childId, imageBase64: B64, boardId: "daily-activities", words: "  Grandma's   house " });
      expect(saved.status).toBe(200);
      expect(saved.json).toMatchObject({ tileId: TYPED, boardId: "daily-activities", words: "Grandma's house" });
      expect(await list(req, childId)).toEqual([expect.objectContaining({ tileId: TYPED, boardId: "daily-activities", words: "Grandma's house" })]);

      const again = await req("PUT", `/api/tile-icons/${TYPED}`, { childId, imageBase64: OTHER_B64, boardId: "daily-activities", words: "Grandma's home" });
      expect(again.status).toBe(200);
      expect(again.json.version).not.toBe(saved.json.version);
      expect(await list(req, childId)).toEqual([expect.objectContaining({ tileId: TYPED, words: "Grandma's home" })]);

      // A built-in tile's row carries neither.
      expect((await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64 })).status).toBe(200);
      const builtIn = (await list(req, childId)).find((row) => row.tileId === "tv-on")!;
      expect(builtIn).not.toHaveProperty("words");
      expect(builtIn).not.toHaveProperty("boardId");
    });
  });

  it("refuses a typed tile without words or a board, on a board not drawn as tiles, with bad words or a bad id", async () => {
    const { caregiver, childId } = await seedFamily("typed-bad");
    await withApp(caregiver, async (req) => {
      const cases: Array<{ path: string; body: Record<string, unknown>; message?: string }> = [
        { path: TYPED, body: { boardId: "daily-activities" }, message: "A typed tile needs its words and a board drawn as tiles." },
        { path: TYPED, body: { words: "Grandma's house" }, message: "A typed tile needs its words and a board drawn as tiles." },
        { path: TYPED, body: { boardId: "alphabet", words: "Grandma's house" } },
        { path: TYPED, body: { boardId: "pain-scale", words: "Grandma's house" } },
        { path: TYPED, body: { boardId: "no-such-board", words: "Grandma's house" } },
        { path: TYPED, body: { boardId: "daily-activities", words: "a".repeat(61) }, message: "Use up to 60 characters for the tile's words." },
        { path: TYPED, body: { boardId: "daily-activities", words: "Hi\u0007there" } },
        { path: "custom-xyz", body: { boardId: "daily-activities", words: "Grandma's house" } },
      ];
      for (const { path: tileId, body, message } of cases) {
        const res = await req("PUT", `/api/tile-icons/${tileId}`, { childId, imageBase64: B64, ...body });
        expect(res.status, JSON.stringify(body)).toBe(400);
        if (message) expect(res.json.message).toBe(message);
      }
      expect(await list(req, childId)).toEqual([]);
    });
  });

  it("refuses words or a board on a built-in tile, so a built-in tile can't be renamed", async () => {
    const { caregiver, childId } = await seedFamily("typed-builtin");
    await withApp(caregiver, async (req) => {
      const words = await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64, boardId: "daily-activities", words: "Cartoons" });
      expect(words.status).toBe(400);
      expect(words.json.message).toBe("Only a typed tile can have its own words.");
      expect((await req("PUT", "/api/tile-icons/tv-on", { childId, imageBase64: B64, boardId: "daily-activities" })).status).toBe(400);
      expect(await list(req, childId)).toEqual([]);
    });
  });
});
