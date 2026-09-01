/**
 * Concurrent tablet ingest + adaptive apply load probe.
 * Usage: npx tsx scripts/load-test-adaptive-locks.ts --childId=1 --workers=8 --events=40
 */
import { randomUUID } from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, "").split("=");
    return [k, v ?? "true"];
  }),
);

const baseUrl = process.env.LOAD_TEST_BASE_URL ?? "http://127.0.0.1:3000";
const childId = Number(args.childId ?? "1");
const workers = Number(args.workers ?? "4");
const eventsPerWorker = Number(args.events ?? "20");

async function postEvent(worker: number, index: number): Promise<number> {
  const clientEventId = randomUUID();
  const res = await fetch(`${baseUrl}/api/tablet/events`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: process.env.LOAD_TEST_COOKIE ?? "" },
    body: JSON.stringify({
      childId,
      events: [
        {
          clientEventId,
          eventType: "communication_tap",
          payload: { boardId: "feelings", tileId: `w${worker}-${index}`, text: "test", kind: "phrase" },
          occurredAt: new Date().toISOString(),
        },
      ],
    }),
  });
  return res.status;
}

async function main() {
  const started = Date.now();
  const statuses: number[] = [];
  await Promise.all(
    Array.from({ length: workers }, (_, w) =>
      (async () => {
        for (let i = 0; i < eventsPerWorker; i++) {
          statuses.push(await postEvent(w, i));
        }
      })(),
    ),
  );
  const errors = statuses.filter((s) => s >= 500);
  const elapsed = Date.now() - started;
  console.log(
    JSON.stringify({
      childId,
      workers,
      eventsPerWorker,
      total: statuses.length,
      errors5xx: errors.length,
      elapsedMs: elapsed,
      sampleStatuses: [...new Set(statuses)].sort(),
    }),
  );
  if (errors.length > 0) process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
