/**
 * Backfill adaptive_state_current + adaptive_events from legacy snapshots/audits.
 *
 * Usage:
 *   npx tsx scripts/backfill-adaptive-current.ts [--dry-run] [--child-id=N]
 *
 * Requires DATABASE_URL. Safe to re-run (upserts / ON CONFLICT DO NOTHING).
 */
import pg from "pg";

const dryRun = process.argv.includes("--dry-run");
const childArg = process.argv.find((a) => a.startsWith("--child-id="));
const onlyChildId = childArg ? Number(childArg.split("=")[1]) : null;

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is required");
    process.exit(1);
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();

  try {
    const children = await client.query<{ child_id: number }>(
      onlyChildId != null
        ? `SELECT DISTINCT child_id FROM adaptive_state_snapshots WHERE child_id = $1`
        : `SELECT DISTINCT child_id FROM adaptive_state_snapshots ORDER BY child_id`,
      onlyChildId != null ? [onlyChildId] : [],
    );

    let currentUpserts = 0;
    let eventsInserted = 0;
    let eventGaps = 0;

    for (const { child_id: childId } of children.rows) {
      const latest = await client.query<{
        schema_version: number;
        sequence_number: number;
        snapshot: Record<string, unknown>;
      }>(
        `SELECT schema_version, sequence_number, snapshot
         FROM adaptive_state_snapshots
         WHERE child_id = $1
         ORDER BY sequence_number DESC, id DESC
         LIMIT 1`,
        [childId],
      );

      if (!latest.rows[0]) continue;
      const snap = latest.rows[0];
      const state = (snap.snapshot as { state?: unknown }).state ?? snap.snapshot;
      const lastEventId =
        (snap.snapshot as { lastEventId?: string }).lastEventId ?? `backfill-${childId}-${snap.sequence_number}`;
      const lastEventType =
        (snap.snapshot as { lastEventType?: string }).lastEventType ?? "BASELINE_INITIALIZED";

      const auditMeta = await client.query<{
        landscape_id: string | null;
        ui_contract: unknown;
      }>(
        `SELECT
           (audit->>'landscapeId') AS landscape_id,
           (audit->'uiContract') AS ui_contract
         FROM adaptive_audit_events
         WHERE child_id = $1 AND sequence_number = $2
         LIMIT 1`,
        [childId, snap.sequence_number],
      );

      if (dryRun) {
        console.log(
          `[dry-run] child=${childId} current seq=${snap.sequence_number} lastEventId=${lastEventId}`,
        );
      } else {
        await client.query(
          `INSERT INTO adaptive_state_current (
             child_id, sequence_number, schema_version, last_event_id, last_event_type,
             state, landscape_id, ui_contract, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8::jsonb,NOW())
           ON CONFLICT (child_id) DO UPDATE SET
             sequence_number = EXCLUDED.sequence_number,
             schema_version = EXCLUDED.schema_version,
             last_event_id = EXCLUDED.last_event_id,
             last_event_type = EXCLUDED.last_event_type,
             state = EXCLUDED.state,
             landscape_id = EXCLUDED.landscape_id,
             ui_contract = EXCLUDED.ui_contract,
             updated_at = NOW()`,
          [
            childId,
            snap.sequence_number,
            snap.schema_version,
            lastEventId,
            lastEventType,
            JSON.stringify(state),
            auditMeta.rows[0]?.landscape_id ?? null,
            auditMeta.rows[0]?.ui_contract != null
              ? JSON.stringify(auditMeta.rows[0].ui_contract)
              : null,
          ],
        );
        currentUpserts += 1;
      }

      const audits = await client.query<{
        sequence_number: number;
        event_id: string;
        event_type: string;
        schema_version: number;
        audit: {
          event?: {
            origin?: string;
            payload?: unknown;
            serverTimestampMs?: number;
          };
        };
      }>(
        `SELECT sequence_number, event_id, event_type, schema_version, audit
         FROM adaptive_audit_events
         WHERE child_id = $1
         ORDER BY sequence_number ASC`,
        [childId],
      );

      for (const row of audits.rows) {
        const origin = row.audit?.event?.origin ?? "system";
        const payload = row.audit?.event?.payload ?? {};
        const serverTs = row.audit?.event?.serverTimestampMs ?? Date.now();
        if (dryRun) {
          eventsInserted += 1;
          continue;
        }
        const ins = await client.query(
          `INSERT INTO adaptive_events (
             child_id, sequence_number, event_id, event_type, schema_version,
             origin, payload, server_timestamp_ms
           ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
           ON CONFLICT (event_id) DO NOTHING
           RETURNING id`,
          [
            childId,
            row.sequence_number,
            row.event_id,
            row.event_type,
            row.schema_version,
            origin,
            JSON.stringify(payload),
            serverTs,
          ],
        );
        if (ins.rowCount && ins.rowCount > 0) eventsInserted += 1;
      }

      const counts = await client.query<{ audits: number; events: number }>(
        `SELECT
           (SELECT COUNT(*)::int FROM adaptive_audit_events WHERE child_id = $1) AS audits,
           (SELECT COUNT(*)::int FROM adaptive_events WHERE child_id = $1) AS events`,
        [childId],
      );
      const a = counts.rows[0]?.audits ?? 0;
      const e = counts.rows[0]?.events ?? 0;
      if (e < a) {
        eventGaps += a - e;
        console.warn(`GAP child=${childId}: audits=${a} events=${e} (gap=${a - e})`);
      }
    }

    console.log(
      JSON.stringify(
        {
          dryRun,
          children: children.rows.length,
          currentUpserts,
          eventsInserted,
          eventGaps,
        },
        null,
        2,
      ),
    );
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
