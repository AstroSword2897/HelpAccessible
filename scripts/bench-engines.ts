/**
 * READY-1 §4.2 (docs/backlog/READY-1-blm-adaptive-readiness.md): load evidence for the BLM and the adaptive engine on
 * real Postgres and Redis. Run through `npm run bench:engines`, which creates a fresh, migrated database and drops it.
 * Run directly only against a disposable database: it refuses any database whose name lacks "bench".
 *
 * Writes the results as JSON (stdout) and as a Markdown table (the path in BENCH_REPORT, if set).
 */
import { writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { eq, sql } from "drizzle-orm";
import { behaviorEvents, tabletEvents } from "@shared/schema";
import { runBehaviorPipeline } from "@shared/behavior/engine/pipeline";
import { db } from "../server/db";
import { storage } from "../server/storage";
import { loadBehaviorRecommendations } from "../server/behaviorPhase3";
import { invalidatePipelineCache } from "../server/behaviorPipelineCache";
import { applyAdaptiveEvent } from "../server/adaptiveEngine";

const DAY = 864e5;
const HOUSEHOLDS = 50;
const TAPS_PER_CHILD = 40;
const BURST = 100;
const TAG_SETS = [["transition"], ["noise", "transition"], ["demand"], [], ["crowd"]];

function guard(): void {
  const name = new URL(process.env.DATABASE_URL ?? "postgres://x/none").pathname.slice(1);
  if (!name.includes("bench")) throw new Error(`refusing to run against database "${name}": its name must contain "bench"`);
  if (!db) throw new Error("DATABASE_URL is required");
}

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
};
const round = (n: number) => Math.round(n * 10) / 10;
async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const start = performance.now();
  const out = await fn();
  return [out, performance.now() - start];
}

let seq = 0;
async function newChild(label: string): Promise<number> {
  seq += 1;
  const user = await storage.createUser({ email: `bench-${label}-${seq}-${Date.now()}@bench.invalid`, passwordHash: "x", name: "Bench", role: "caregiver" });
  const child = await storage.createChildProfile({ userId: user.id, name: `bench-${seq}`, avatar: "a.png", complexityLevel: 2, interfaceType: "hybrid" } as never);
  return child.id;
}

/** `total` events in the last 28 days, half ABC (mixed severity and tags) and half Talk taps, inserted in bulk. */
async function seedEvents(childId: number, total: number): Promise<void> {
  const now = Date.now();
  const at = (i: number, n: number) => new Date(now - Math.floor(((i + 0.5) / n) * 27 * DAY));
  const abc = Math.floor(total / 2);
  const taps = total - abc;
  for (let start = 0; start < abc; start += 1000) {
    const rows = Array.from({ length: Math.min(1000, abc - start) }, (_, k) => {
      const i = start + k;
      return {
        childId,
        antecedent: i % 3 === 0 ? "change of plan" : "asked to stop playing",
        behavior: i % 4 === 0 ? "hitting" : "crying",
        consequence: "comforted",
        severity: (["low", "medium", "high"] as const)[i % 3],
        contextTags: TAG_SETS[i % TAG_SETS.length],
        occurredAt: at(i, abc),
      };
    });
    await db!.insert(behaviorEvents).values(rows as never);
  }
  for (let start = 0; start < taps; start += 1000) {
    const rows = Array.from({ length: Math.min(1000, taps - start) }, (_, k) => {
      const i = start + k;
      return {
        childId,
        clientEventId: `bench-${childId}-${i}`,
        eventType: i % 25 === 0 ? "help_requested" : "communication_tap",
        payload: { boardId: "core", tileId: "help", text: "Help", kind: "phrase" },
        occurredAt: at(i, taps),
      };
    });
    await db!.insert(tabletEvents).values(rows as never);
  }
}

async function pipelineAlone(): Promise<Array<{ events: number; medianMs: number; p95Ms: number }>> {
  const out = [];
  for (const events of [500, 2_000, 8_000, 15_000]) {
    const childId = await newChild(`pipe${events}`);
    await seedEvents(childId, events);
    const abc = await db!.select().from(behaviorEvents).where(eq(behaviorEvents.childId, childId));
    const taps = await db!.select().from(tabletEvents).where(eq(tabletEvents.childId, childId));
    const runs: number[] = [];
    for (let r = 0; r < 7; r++) {
      const [, ms] = await timed(async () => runBehaviorPipeline({ childId, behaviorEvents: abc, tabletEvents: taps, windowDays: 28 }));
      runs.push(ms);
    }
    out.push({ events, medianMs: round(percentile(runs, 50)), p95Ms: round(percentile(runs, 95)) });
  }
  return out;
}

type LoaderMode = "legacy" | "active";
const LOADERS: LoaderMode[] = ["legacy", "active"];

/** Recommendations for one child at the default cap, cold (cache cleared) and cached, under one event loader. */
async function recommendationsEndToEnd(childId: number, mode: LoaderMode) {
  process.env.BEHAVIOR_WINDOW_LOADER = mode;
  const cold: number[] = [];
  const warm: number[] = [];
  let loaded = 0;
  for (let r = 0; r < 5; r++) {
    await invalidatePipelineCache(childId);
    const [recs, ms] = await timed(() => loadBehaviorRecommendations(storage, childId, 28));
    cold.push(ms);
    loaded = (recs.metricsDigest.eventsLoadedAbc ?? 0) + (recs.metricsDigest.eventsLoadedTablet ?? 0);
    warm.push((await timed(() => loadBehaviorRecommendations(storage, childId, 28)))[1]);
  }
  return { mode, events: 8_000, eventsRead: loaded, coldMedianMs: round(percentile(cold, 50)), coldP95Ms: round(percentile(cold, 95)), cachedMedianMs: round(percentile(warm, 50)) };
}

async function householdsAtOnce(children: number[], mode: LoaderMode) {
  process.env.BEHAVIOR_WINDOW_LOADER = mode;
  await Promise.all(children.map((c) => invalidatePipelineCache(c)));
  const each: number[] = [];
  const [, wallMs] = await timed(() =>
    Promise.all(children.map(async (c) => each.push((await timed(() => loadBehaviorRecommendations(storage, c, 28)))[1]))),
  );
  return { mode, households: children.length, eventsEach: 1_000, p50Ms: round(percentile(each, 50)), p95Ms: round(percentile(each, 95)), maxMs: round(Math.max(...each)), wallMs: round(wallMs) };
}

const successEvent = (childId: number, count?: number) => ({
  eventId: crypto.randomUUID(),
  childId,
  schemaVersion: 1,
  origin: "ui" as const,
  eventType: "COMMUNICATION_SUCCEEDED" as const,
  payload: { modality: "aac" as const, ...(count ? { count } : {}) },
});

async function adaptiveTaps() {
  const children = await Promise.all(Array.from({ length: HOUSEHOLDS }, () => newChild("tap")));
  const latencies: number[] = [];
  const [, wallMs] = await timed(() =>
    Promise.all(
      children.map(async (childId) => {
        for (let t = 0; t < TAPS_PER_CHILD; t++) latencies.push((await timed(() => applyAdaptiveEvent(storage, successEvent(childId))))[1]);
      }),
    ),
  );
  const total = HOUSEHOLDS * TAPS_PER_CHILD;
  return { children: HOUSEHOLDS, events: total, p50Ms: round(percentile(latencies, 50)), p95Ms: round(percentile(latencies, 95)), eventsPerSecond: round(total / (wallMs / 1000)) };
}

async function oneChildBurst() {
  const childId = await newChild("burst");
  const latencies: number[] = [];
  const [, wallMs] = await timed(() =>
    Promise.all(Array.from({ length: BURST }, async () => latencies.push((await timed(() => applyAdaptiveEvent(storage, successEvent(childId))))[1]))),
  );
  const [{ n }] = (await db!.execute(sql`SELECT count(*)::int AS n FROM adaptive_audit_events WHERE child_id = ${childId}`)).rows as Array<{ n: number }>;
  return { events: BURST, stored: n, p95Ms: round(percentile(latencies, 95)), wallMs: round(wallMs) };
}

async function adaptiveBytes(): Promise<{ singleBytesPerTap: number; groupedBytesPerTap: number; reduction: number }> {
  const size = async () => {
    const res = await db!.execute(
      sql`SELECT pg_total_relation_size('adaptive_state_snapshots') + pg_total_relation_size('adaptive_audit_events') + pg_total_relation_size('adaptive_events') + pg_total_relation_size('adaptive_state_current') AS b`,
    );
    return Number((res.rows[0] as { b: string | number }).b);
  };
  const taps = 400;
  const singleChild = await newChild("bytes1");
  const before1 = await size();
  for (let t = 0; t < taps; t++) await applyAdaptiveEvent(storage, successEvent(singleChild));
  const single = (await size()) - before1;
  const groupedChild = await newChild("bytes5");
  const before5 = await size();
  for (let t = 0; t < taps / 5; t++) await applyAdaptiveEvent(storage, successEvent(groupedChild, 5));
  const grouped = (await size()) - before5;
  return { singleBytesPerTap: Math.round(single / taps), groupedBytesPerTap: Math.round(grouped / taps), reduction: round(single / Math.max(1, grouped)) };
}

async function main() {
  guard();
  const e2eChild = await newChild("e2e");
  await seedEvents(e2eChild, 8_000);
  const households: number[] = [];
  for (let h = 0; h < HOUSEHOLDS; h++) {
    const childId = await newChild("hh");
    await seedEvents(childId, 1_000);
    households.push(childId);
  }
  const pipeline = await pipelineAlone();
  const e2e = [];
  const hh = [];
  for (const mode of LOADERS) {
    e2e.push(await recommendationsEndToEnd(e2eChild, mode));
    hh.push(await householdsAtOnce(households, mode));
  }
  delete process.env.BEHAVIOR_WINDOW_LOADER;
  const results = {
    measuredAt: new Date().toISOString(),
    blm: { pipelineAlone: pipeline, recommendationsEndToEnd: e2e, householdsAtOnce: hh },
    adaptive: { tapsAtOnce: await adaptiveTaps(), oneChildBurst: await oneChildBurst(), bytes: await adaptiveBytes() },
  };
  console.log(JSON.stringify(results, null, 2));
  if (process.env.BENCH_REPORT) {
    const b = results.blm;
    const a = results.adaptive;
    const md = [
      `Measured ${results.measuredAt}.`,
      "",
      "| Measure | Result |",
      "|---|---|",
      ...b.pipelineAlone.map((p) => `| BLM pipeline alone, ${p.events.toLocaleString("en")} events | median ${p.medianMs} ms, p95 ${p.p95Ms} ms |`),
      ...b.recommendationsEndToEnd.map(
        (r) => `| Recommendations end to end, ${r.events.toLocaleString("en")} events, \`${r.mode}\` loader (reads ${r.eventsRead.toLocaleString("en")}) | cold median ${r.coldMedianMs} ms (p95 ${r.coldP95Ms}); cached median ${r.cachedMedianMs} ms |`,
      ),
      ...b.householdsAtOnce.map(
        (h) => `| ${h.households} households at once, ${h.eventsEach.toLocaleString("en")} events each, \`${h.mode}\` loader | p50 ${h.p50Ms} ms, p95 ${h.p95Ms} ms, max ${h.maxMs} ms; all done in ${h.wallMs} ms |`,
      ),
      `| Adaptive: ${a.tapsAtOnce.children} children tapping at once (${a.tapsAtOnce.events} events) | p50 ${a.tapsAtOnce.p50Ms} ms, p95 ${a.tapsAtOnce.p95Ms} ms; ${a.tapsAtOnce.eventsPerSecond} events/s |`,
      `| Adaptive: one child, ${a.oneChildBurst.events} events at once | ${a.oneChildBurst.stored} stored, each once; p95 ${a.oneChildBurst.p95Ms} ms; ${a.oneChildBurst.wallMs} ms in all |`,
      `| Adaptive bytes per tap (tables + indexes) | single ${a.bytes.singleBytesPerTap} B; grouped by 5: ${a.bytes.groupedBytesPerTap} B (${a.bytes.reduction}× less) |`,
    ].join("\n");
    writeFileSync(process.env.BENCH_REPORT, `${md}\n`);
  }
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error(`bench-engines: ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exit(1);
});
