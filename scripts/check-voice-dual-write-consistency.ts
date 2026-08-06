/**
 * Compare legacy public voice records with their voice-schema shadows.
 * Reports only table names, counts, and numeric record IDs; never audio or IDs
 * returned by the inference provider.
 */
import pg from "pg";

type MirroredTable = {
  name: "voice_usage_events" | "voice_system_events" | "pronunciation_overrides";
  columns: readonly string[];
};

const MIRRORED_TABLES: readonly MirroredTable[] = [
  {
    name: "voice_usage_events",
    columns: [
      "id", "child_id", "privacy_class", "event_type", "provider",
      "ui_action_id", "latency_ms", "failure_code", "created_at",
    ],
  },
  {
    name: "voice_system_events",
    columns: [
      "id", "privacy_class", "component", "event_type", "provider",
      "latency_ms", "status_code", "failure_code", "created_at",
    ],
  },
  {
    name: "pronunciation_overrides",
    columns: [
      "id", "child_id", "term", "spoken", "category", "verified",
      "source", "created_at", "updated_at",
    ],
  },
];

async function compareMirroredTable(
  client: pg.Client,
  table: MirroredTable,
): Promise<boolean> {
  const counts = await client.query<{
    public_count: number;
    voice_count: number;
  }>(`
    SELECT
      (SELECT COUNT(*)::int FROM public.${table.name}) AS public_count,
      (SELECT COUNT(*)::int FROM voice.${table.name}) AS voice_count
  `);
  const { public_count: publicCount, voice_count: voiceCount } = counts.rows[0]!;
  const publicRow = table.columns.map((column) => `p.${column}`).join(", ");
  const voiceRow = table.columns.map((column) => `v.${column}`).join(", ");
  const mismatch = await client.query<{ id: number }>(`
    SELECT COALESCE(p.id, v.id)::int AS id
    FROM public.${table.name} p
    FULL OUTER JOIN voice.${table.name} v USING (id)
    WHERE ROW(${publicRow}) IS DISTINCT FROM ROW(${voiceRow})
    ORDER BY COALESCE(p.id, v.id)
    LIMIT 10
  `);

  if (publicCount !== voiceCount || mismatch.rows.length > 0) {
    const ids = mismatch.rows.map((row) => row.id).join(", ") || "none sampled";
    console.error(
      `DIVERGE ${table.name}: public=${publicCount} voice=${voiceCount} record_ids=${ids}`,
    );
    return false;
  }
  console.log(`OK ${table.name}: ${publicCount} rows match`);
  return true;
}

async function compareEnrollments(client: pg.Client): Promise<boolean> {
  await client.query(`
    CREATE OR REPLACE FUNCTION pg_temp.voice_try_timestamptz(raw_value TEXT)
    RETURNS TIMESTAMPTZ
    LANGUAGE plpgsql
    IMMUTABLE
    AS $$
    BEGIN
      RETURN raw_value::TIMESTAMPTZ;
    EXCEPTION WHEN OTHERS THEN
      RETURN NULL;
    END;
    $$
  `);

  const result = await client.query<{ child_id: number }>(`
    WITH legacy AS (
      SELECT id AS child_id, communication_board->'voice' AS data
      FROM public.child_profiles
      WHERE jsonb_typeof(communication_board->'voice') = 'object'
    ), normalized AS (
      SELECT
        child_id,
        pg_temp.voice_try_timestamptz(data->>'caregiverConsentAt') AS caregiver_consent_at,
        CASE WHEN data->>'enrollmentStatus' = 'uploaded' THEN 'uploaded' ELSE 'none' END AS enrollment_status,
        NULLIF(data->>'referenceAudioUrl', '') AS reference_audio_url,
        CASE WHEN data->>'ttsMode' IN ('off', 'browser', 'server') THEN data->>'ttsMode' ELSE 'browser' END AS tts_mode,
        NULLIF(data->>'enrollmentId', '') AS enrollment_id,
        CASE
          WHEN data->>'enrollmentClipCount' ~ '^[1-9][0-9]*$'
            THEN LEAST((data->>'enrollmentClipCount')::integer, 12)
          ELSE NULL
        END AS enrollment_clip_count,
        CASE
          WHEN data->>'defaultTone' IN ('neutral', 'happy', 'calm', 'serious', 'excited', 'whisper', 'warm', 'playful')
            THEN data->>'defaultTone'
          ELSE NULL
        END AS default_tone
      FROM legacy
    )
    SELECT COALESCE(n.child_id, v.child_id)::int AS child_id
    FROM normalized n
    FULL OUTER JOIN voice.enrollments v USING (child_id)
    WHERE ROW(
      n.child_id, n.caregiver_consent_at, n.enrollment_status,
      n.reference_audio_url, n.tts_mode, n.enrollment_id,
      n.enrollment_clip_count, n.default_tone
    ) IS DISTINCT FROM ROW(
      v.child_id, v.caregiver_consent_at, v.enrollment_status,
      v.reference_audio_url, v.tts_mode, v.enrollment_id,
      v.enrollment_clip_count, v.default_tone
    )
    ORDER BY COALESCE(n.child_id, v.child_id)
    LIMIT 10
  `);

  if (result.rows.length > 0) {
    console.error(
      `DIVERGE enrollments: child_ids=${result.rows.map((row) => row.child_id).join(", ")}`,
    );
    return false;
  }
  console.log("OK enrollments: legacy profile metadata matches voice schema");
  return true;
}

async function main(): Promise<void> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL is required");

  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    const results: boolean[] = [];
    for (const table of MIRRORED_TABLES) {
      results.push(await compareMirroredTable(client, table));
    }
    results.push(await compareEnrollments(client));
    if (results.includes(false)) process.exitCode = 1;
    else console.log("voice database dual-write consistency OK");
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
