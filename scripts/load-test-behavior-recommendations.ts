/**
 * Load-test skeleton for GET /api/behavior/recommendations.
 *
 * Owner: backend engineer named on the rollout ticket.
 * Environment: staging Postgres with a synthetic child at B1 p99 volume.
 * Concurrency target: 20 concurrent caregivers × 3 req/s (70% cache-hit via repeated childIds).
 * Duration: 15 min steady + 5 min spike.
 *
 * Usage:
 *   BASE_URL=https://staging.example COOKIE='auxel_session=...' CHILD_ID=1 \
 *     npx tsx scripts/load-test-behavior-recommendations.ts
 *
 * Budget (block B3 100% active if staging misses):
 *   cache-miss p95 < 2500ms, cache-hit p95 < 300ms
 */
const baseUrl = process.env.BASE_URL?.replace(/\/$/, "");
const cookie = process.env.COOKIE ?? "";
const childId = process.env.CHILD_ID ?? "1";
const n = Number(process.env.REQUESTS ?? 30);

async function one(i: number): Promise<number> {
  const started = performance.now();
  const res = await fetch(`${baseUrl}/api/behavior/recommendations?childId=${childId}&windowDays=28`, {
    headers: cookie ? { Cookie: cookie } : undefined,
  });
  if (!res.ok) {
    throw new Error(`request ${i} failed: ${res.status}`);
  }
  await res.json();
  return performance.now() - started;
}

async function main() {
  if (!baseUrl) {
    console.log("Set BASE_URL (and COOKIE, CHILD_ID) to run against staging. Dry-run OK.");
    process.exit(0);
  }
  const samples: number[] = [];
  for (let i = 0; i < n; i++) {
    samples.push(await one(i));
  }
  samples.sort((a, b) => a - b);
  const pct = (p: number) => samples[Math.min(samples.length - 1, Math.floor((p / 100) * samples.length))];
  console.log(
    JSON.stringify(
      { count: samples.length, p50: pct(50), p95: pct(95), p99: pct(99), max: samples[samples.length - 1] },
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
