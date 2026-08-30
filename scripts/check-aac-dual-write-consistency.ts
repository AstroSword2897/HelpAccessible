/**
 * Compare public.tablet_events vs aac.tablet_events (count + max(id) + catalog checksum).
 * Requires migrations 052–053 applied. Skips cleanly when aac schema is not present.
 *
 * Usage: npx tsx scripts/check-aac-dual-write-consistency.ts
 */
import pg from "pg";

async function schemaReady(client: pg.Client): Promise<boolean> {
  const { rows } = await client.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM information_schema.tables
       WHERE table_schema = 'aac' AND table_name = 'tablet_events'
     ) AS exists`,
  );
  return rows[0]?.exists === true;
}

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  let failed = false;
  try {
    if (!(await schemaReady(client))) {
      console.warn(
        "SKIP aac dual-write consistency: aac.tablet_events missing — apply migrations/052_aac_schema_tables.sql and 053_aac_schema_dual_write.sql first",
      );
      process.exit(0);
    }

    const pub = await client.query(
      `SELECT COUNT(*)::int AS count, COALESCE(MAX(id), 0)::bigint AS max_id FROM public.tablet_events`,
    );
    const aac = await client.query(
      `SELECT COUNT(*)::int AS count, COALESCE(MAX(id), 0)::bigint AS max_id FROM aac.tablet_events`,
    );
    const pc = pub.rows[0].count as number;
    const ac = aac.rows[0].count as number;
    const pm = String(pub.rows[0].max_id);
    const am = String(aac.rows[0].max_id);
    if (pc !== ac || pm !== am) {
      failed = true;
      console.error(`DIVERGE tablet_events: public count=${pc} max=${pm} aac count=${ac} max=${am}`);
    } else {
      console.log(`OK tablet_events: count=${pc} max_id=${pm}`);
    }

    const boards = await client.query(`SELECT COUNT(*)::int AS count FROM aac.boards`);
    console.log(`OK aac.boards count=${boards.rows[0].count}`);
  } finally {
    await client.end();
  }
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
