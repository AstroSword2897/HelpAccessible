#!/usr/bin/env npx tsx
/**
 * Monthly validation dashboard — outcome metrics from outcome_snapshots.
 * Usage: npx tsx scripts/behavior-outcome-dashboard.ts [childId]
 *
 * Reports:
 * - High-severity ABC delta 7–14d post-intervention (proxy via snapshots)
 * - Recommendation adherence (completions / recommendations shown)
 */
import { MemoryStorage } from "../server/storage";

async function main() {
  const childId = Number(process.argv[2] ?? 1);
  const storage = new MemoryStorage();
  const snapshots = await storage.listOutcomeSnapshots(childId, 20);

  if (snapshots.length === 0) {
    console.log(`No outcome snapshots for child ${childId}`);
    return;
  }

  console.log(`\n=== Behavior Outcome Dashboard — child ${childId} ===\n`);
  console.log(`Snapshots: ${snapshots.length}\n`);

  for (let i = 0; i < Math.min(snapshots.length, 10); i++) {
    const snap = snapshots[i];
    const prev = snapshots[i + 1];
    const high = snap.severityCounts?.high ?? 0;
    const prevHigh = prev?.severityCounts?.high;
    const delta = prevHigh != null ? high - prevHigh : null;

    console.log(`- ${String(snap.snapshotAt)}`);
    console.log(`  patterns: ${(snap.patternIds ?? []).join(", ") || "(none)"}`);
    console.log(`  recommendations: ${(snap.recommendationIds ?? []).join(", ") || "(none)"}`);
    console.log(`  high-severity ABC: ${high}${delta != null ? ` (Δ ${delta >= 0 ? "+" : ""}${delta})` : ""}`);
    console.log(`  adherence7d: ${snap.adherence7d ?? "n/a"}`);
    console.log("");
  }

  console.log("Review cadence: monthly 30–45 min clinical meeting.");
  console.log("See docs/behavior-evidence-map.md for rule evidence.\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
