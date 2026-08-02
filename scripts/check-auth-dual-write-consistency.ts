/**
 * Compare public vs auth identity tables (v1: count + max(id)).
 * Optional --sample hashes a few critical columns during soak.
 *
 * Usage: npx tsx scripts/check-auth-dual-write-consistency.ts [--sample]
 */
import pg from "pg";

const tables = [
  "users",
  "sessions",
  "therapist_invites",
  "therapist_child_links",
] as const;

const sampleHashes: Record<(typeof tables)[number], string> = {
  users: `md5(COALESCE(email,'') || '|' || COALESCE(role,'') || '|' || COALESCE(password_hash,''))`,
  sessions: `md5(COALESCE(token,'') || '|' || user_id::text || '|' || expires_at::text)`,
  therapist_invites: `md5(COALESCE(token_hash,'') || '|' || COALESCE(status,'') || '|' || caregiver_id::text)`,
  therapist_child_links: `md5(therapist_id::text || '|' || child_id::text || '|' || COALESCE(status,''))`,
};

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }
  const sample = process.argv.includes("--sample");
  const client = new pg.Client({ connectionString: url });
  await client.connect();

  let failed = false;
  try {
    for (const table of tables) {
      const pub = await client.query(
        `SELECT COUNT(*)::int AS count, COALESCE(MAX(id), 0)::int AS max_id FROM public.${table}`,
      );
      const auth = await client.query(
        `SELECT COUNT(*)::int AS count, COALESCE(MAX(id), 0)::int AS max_id FROM auth.${table}`,
      );
      const pc = pub.rows[0].count as number;
      const ac = auth.rows[0].count as number;
      const pm = pub.rows[0].max_id as number;
      const am = auth.rows[0].max_id as number;
      if (pc !== ac || pm !== am) {
        failed = true;
        console.error(
          `DIVERGE ${table}: public count=${pc} max=${pm} auth count=${ac} max=${am}`,
        );
      } else {
        console.log(`OK ${table}: count=${pc} max_id=${pm}`);
      }

      if (sample) {
        const expr = sampleHashes[table];
        const diff = await client.query(
          `SELECT p.id
           FROM (
             SELECT id, ${expr} AS h FROM public.${table} ORDER BY id DESC LIMIT 50
           ) p
           FULL OUTER JOIN (
             SELECT id, ${expr} AS h FROM auth.${table} ORDER BY id DESC LIMIT 50
           ) a USING (id)
           WHERE p.h IS DISTINCT FROM a.h
           LIMIT 10`,
        );
        if (diff.rows.length) {
          failed = true;
          console.error(
            `SAMPLE HASH DIVERGE ${table}: ids ${diff.rows.map((r) => r.id).join(", ")}`,
          );
        } else {
          console.log(`OK ${table}: sample hashes match (up to 50 recent)`);
        }
      }
    }
  } finally {
    await client.end();
  }

  if (failed) process.exit(1);
  console.log("auth dual-write consistency OK");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
