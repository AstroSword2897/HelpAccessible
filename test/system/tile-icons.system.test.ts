/**
 * V1-9 (docs/backlog/V1-9-tile-photo-icons.md): tile pictures in real Postgres. The bytes round-trip unchanged, a save
 * replaces the child's existing picture, the database refuses what the limits forbid, and deleting the child deletes
 * its pictures. Needs DATABASE_URL (skipped otherwise).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";

const hasDb = Boolean(process.env.DATABASE_URL?.trim());
const describeSystem = hasDb ? describe : describe.skip;
const FIXTURE = new Uint8Array(readFileSync(path.join(__dirname, "../../server/tileIcons/__fixtures__/tiny.jpg")));

describeSystem("V1-9 child_tile_icons (Postgres)", () => {
  let db: typeof import("../../server/db").db;
  let tiles: typeof import("../../server/storage/db/tileIcons");
  let childId = 0;
  let userId = 0;

  beforeAll(async () => {
    ({ db } = await import("../../server/db"));
    tiles = await import("../../server/storage/db/tileIcons");
    const email = `tile-icons-${Date.now()}@example.test`;
    const user = await db!.execute(sql`INSERT INTO users (email, password_hash, name) VALUES (${email}, 'x', 'T') RETURNING id`);
    userId = Number((user.rows[0] as { id: number }).id);
    const child = await db!.execute(sql`
      INSERT INTO child_profiles (user_id, name, avatar, theme, complexity_level, interface_type)
      VALUES (${userId}, 'K', 'a.png', 'calm', 1, 'hybrid') RETURNING id`);
    childId = Number((child.rows[0] as { id: number }).id);
  });

  afterAll(async () => {
    if (userId) await db!.execute(sql`DELETE FROM users WHERE id = ${userId}`);
  });

  const write = (overrides: Partial<Parameters<typeof tiles.upsertTileIcon>[0]> = {}) => ({
    childId, tileId: "tv-on", image: FIXTURE, width: 24, height: 24, sha256: "a".repeat(64), ...overrides,
  });

  it("round-trips the bytes, replaces on a second save, counts and deletes", async () => {
    const first = await tiles.upsertTileIcon(write());
    expect(Buffer.from(first.image).equals(Buffer.from(FIXTURE))).toBe(true);
    const second = await tiles.upsertTileIcon(write({ sha256: "b".repeat(64), image: FIXTURE.slice(0, 600) }));
    expect(second.id).toBe(first.id);
    expect(second.sha256).toBe("b".repeat(64));
    expect(await tiles.countTileIcons(childId)).toBe(1);
    const read = await tiles.getTileIcon(childId, "tv-on");
    expect(read?.image.length).toBe(600);
    expect((await tiles.listTileIcons(childId)).map((r) => r.tileId)).toEqual(["tv-on"]);
    expect(await tiles.deleteTileIcon(childId, "tv-on")).toBe(true);
    expect(await tiles.deleteTileIcon(childId, "tv-on")).toBe(false);
  });

  it("the database refuses an oversized picture, a bad size or version, and a bad tile id", async () => {
    await expect(tiles.upsertTileIcon(write({ image: new Uint8Array(51_201) }))).rejects.toThrow();
    await expect(tiles.upsertTileIcon(write({ width: 513 }))).rejects.toThrow();
    await expect(tiles.upsertTileIcon(write({ sha256: "not-a-hash" }))).rejects.toThrow();
    await expect(tiles.upsertTileIcon(write({ tileId: "Bad Id" }))).rejects.toThrow();
  });

  // V1-15 (docs/backlog/V1-15-typed-tiles.md): a typed tile keeps its board and words; a built-in tile has neither.
  it("a typed tile round-trips its board and words, and the database refuses mixed rows", async () => {
    const typed = `custom-${"0".repeat(32)}`;
    const row = await tiles.upsertTileIcon(write({ tileId: typed, boardId: "daily-activities", words: "Grandma's house" }));
    expect(row).toMatchObject({ boardId: "daily-activities", words: "Grandma's house" });
    const replaced = await tiles.upsertTileIcon(write({ tileId: typed, boardId: "daily-activities", words: "Grandma's home" }));
    expect(replaced.id).toBe(row.id);
    expect((await tiles.getTileIcon(childId, typed))?.words).toBe("Grandma's home");
    expect((await tiles.upsertTileIcon(write({ tileId: "tv-on" })))).toMatchObject({ boardId: null, words: null });

    await expect(tiles.upsertTileIcon(write({ tileId: "tv-off", boardId: "daily-activities", words: "Cartoons" }))).rejects.toThrow();
    await expect(tiles.upsertTileIcon(write({ tileId: `custom-${"1".repeat(32)}` }))).rejects.toThrow();
    await expect(tiles.upsertTileIcon(write({ tileId: `custom-${"2".repeat(32)}`, boardId: "daily-activities", words: "a".repeat(61) }))).rejects.toThrow();
    await expect(tiles.upsertTileIcon(write({ tileId: `custom-${"3".repeat(32)}`, boardId: "daily-activities", words: "" }))).rejects.toThrow();
    await tiles.deleteTileIcon(childId, typed);
    await tiles.deleteTileIcon(childId, "tv-on");
  });

  it("deleting the child deletes its pictures", async () => {
    await tiles.upsertTileIcon(write({ tileId: "tv-off" }));
    await db!.execute(sql`DELETE FROM child_profiles WHERE id = ${childId}`);
    const left = await db!.execute(sql`SELECT count(*)::int AS n FROM child_tile_icons WHERE child_id = ${childId}`);
    expect((left.rows[0] as { n: number }).n).toBe(0);
  });
});
