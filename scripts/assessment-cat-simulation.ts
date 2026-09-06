/**
 * Synthetic-bank CAT simulation.
 * Refuses ship verdict when any bank item is provisional.
 *
 * Usage: npx tsx scripts/assessment-cat-simulation.ts
 */
import {
  ENGINEERING_DEFAULT_ACCEPTANCE,
  evaluateAcceptance,
  type AcceptanceMetrics,
} from "../shared/assessment/psychometrics/cat/acceptance";
import {
  applyResponse,
  createCatSession,
  nextItem,
} from "../shared/assessment/psychometrics/cat/catSession";
import type { CatBankItem } from "../shared/assessment/psychometrics/cat/selectItem";
import { categoryProbabilities } from "../shared/assessment/psychometrics/pcm";
import { isTerminalStatus } from "../shared/assessment/psychometrics/cat/stoppingRule";
import { estimateRaschTheta } from "../shared/assessment/psychometrics/estimateRaschTheta";

function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function buildSyntheticBank(n = 48, provisional = false): CatBankItem[] {
  const domains = ["d1", "d2", "d3", "d4", "d5", "d6"];
  const items: CatBankItem[] = [];
  for (let i = 0; i < n; i++) {
    const difficultyB = -2 + (4 * i) / Math.max(1, n - 1);
    items.push({
      itemCode: `syn.${String(i + 1).padStart(2, "0")}`,
      domain: domains[i % domains.length]!,
      difficultyB,
      stepThresholds: [-0.5, 0.5],
      provisional,
    });
  }
  return items;
}

function sampleResponse(
  theta: number,
  item: CatBankItem,
  rng: () => number,
): 1 | 2 | 3 {
  const [p1, p2] = categoryProbabilities(theta, item.difficultyB, item.stepThresholds);
  const u = rng();
  if (u < p1) return 1;
  if (u < p1 + p2) return 2;
  return 3;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const a = xs[i]! - mx;
    const b = ys[i]! - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  return num / Math.sqrt(dx * dy);
}

function runSim(opts: { provisional: boolean; nSims: number; seed: number }) {
  const bank = buildSyntheticBank(48, opts.provisional);
  const rng = mulberry32(opts.seed);
  const trueThetas: number[] = [];
  const estThetas: number[] = [];
  const itemCounts: number[] = [];
  let seStops = 0;

  for (let s = 0; s < opts.nSims; s++) {
    const trueTheta = -2.5 + 5 * rng();
    let session = createCatSession(bank, {
      topK: 1,
      rng: () => 0,
      minPerDomain: 1,
    });
    while (!isTerminalStatus(session.status)) {
      const item = nextItem(session);
      if (!item) break;
      const resp = sampleResponse(trueTheta, item, rng);
      session = applyResponse(session, item, resp);
    }
    const est = estimateRaschTheta(
      session.responses.map((r, i) => ({
        ...r,
        provisional: session.administered[i]?.provisional,
      })),
    );
    trueThetas.push(trueTheta);
    estThetas.push(est.theta);
    itemCounts.push(session.administered.length);
    if (session.status === "stopped_se") seStops += 1;
  }

  const n = opts.nSims;
  const errors = estThetas.map((e, i) => e - trueThetas[i]!);
  const rmse = Math.sqrt(errors.reduce((a, e) => a + e * e, 0) / n);
  const absBias = Math.abs(errors.reduce((a, e) => a + e, 0) / n);
  const meanItems = itemCounts.reduce((a, b) => a + b, 0) / n;
  const thetaCorrelation = pearson(trueThetas, estThetas);
  const seStopRate = seStops / n;
  const anyProvisional = bank.some((b) => b.provisional);

  const metrics: AcceptanceMetrics = {
    rmse,
    absBias,
    meanItems,
    thetaCorrelation,
    seStopRate,
    anyProvisional,
  };
  const verdict = evaluateAcceptance(metrics, ENGINEERING_DEFAULT_ACCEPTANCE);
  return { metrics, verdict };
}

function main(): void {
  console.log("=== CAT simulation (calibrated synthetic bank, provisional=false) ===");
  const good = runSim({ provisional: false, nSims: 40, seed: 42 });
  console.log(JSON.stringify({ metrics: good.metrics, verdict: good.verdict }, null, 2));

  console.log("\n=== CAT simulation (provisional bank — must refuse ship) ===");
  const bad = runSim({ provisional: true, nSims: 10, seed: 7 });
  console.log(JSON.stringify({ metrics: bad.metrics, verdict: bad.verdict }, null, 2));
  if (bad.verdict.shipAllowed) {
    console.error("FAIL: shipAllowed true with provisional items");
    process.exit(1);
  }
  console.log("OK: provisional bank refused ship verdict");
}

main();
