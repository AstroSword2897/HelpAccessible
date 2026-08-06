/**
 * Required once, before voice-api starts inserting rows independently
 * (i.e. before enabling VOICE_API_ENABLED).
 *
 * The ADR 003 dual-write path always mirrors a row's public-table id into
 * its voice-schema shadow row (see server/pronunciation/store.ts,
 * server/storage/db/voice.ts), so the shadow tables' own serial sequences
 * never advance through normal dual-write traffic. Once voice-api inserts
 * a row using the shadow table's default (sequence-generated) id, that
 * sequence can produce a value that collides with an id already mirrored
 * in from public — this script advances each sequence to MAX(id) so the
 * next generated id is guaranteed to be free. Idempotent and safe to
 * re-run; running it while dual-write is still active just re-syncs to
 * whatever the current max id is.
 */
import pg from "pg";

const SEQUENCES: ReadonlyArray<{ table: string; column: string }> = [
  { table: "voice.pronunciation_overrides", column: "id" },
  { table: "voice.voice_usage_events", column: "id" },
  { table: "voice.voice_system_events", column: "id" },
];

export async function syncVoiceSchemaSequences(
  client: pg.Client | pg.PoolClient,
): Promise<Array<{ table: string; syncedTo: number }>> {
  const results: Array<{ table: string; syncedTo: number }> = [];
  for (const { table, column } of SEQUENCES) {
    const result = await client.query<{ setval: number }>(
      `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE((SELECT MAX(${column}) FROM ${table}), 1)) AS setval`,
      [table, column],
    );
    results.push({ table, syncedTo: Number(result.rows[0]?.setval ?? 0) });
  }
  return results;
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL is required");
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const results = await syncVoiceSchemaSequences(client);
    for (const { table, syncedTo } of results) {
      console.log(`synced ${table} sequence to ${syncedTo}`);
    }
  } finally {
    await client.end();
  }
}

const isMain = process.argv[1]?.includes("sync-voice-schema-sequences");
if (isMain) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
