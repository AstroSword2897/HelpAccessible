/**
 * RC-1: the V1 evidence ledger and execution board (docs/backlog/RC-1-evidence-ledger-and-board.md).
 *   npm run check:evidence-ledger         validate both files; with RELEASE_CANDIDATE_SHA set, also require
 *                                         passing, unexpired evidence at each row's level at that commit
 *   npm run render:release-control        write docs/release/v1-evidence-ledger.md and v1-execution-board.md
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const LEVELS = ["L0", "L1", "L2", "L3", "L4"] as const;
export type Level = (typeof LEVELS)[number];
const ENVIRONMENTS = ["local", "hosted", "staging", "device", "pilot", "review"] as const;
const RESULTS = ["pass", "fail", "blocked", "not_run"] as const;
const TRACKS = ["T1", "T2", "T3", "T4"] as const;
const STATUSES = ["not_started", "in_progress", "blocked", "done"] as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export type Evidence = {
  ref: string;
  level: Level;
  environment: (typeof ENVIRONMENTS)[number];
  commit: string | null;
  result: (typeof RESULTS)[number];
  date: string;
  expires: string | null;
  note?: string;
};
export type LedgerException = { reason: string; approvedBy: string; date: string };
export type LedgerRow = {
  id: string;
  section: string;
  criterion: string;
  proof: string;
  requiredLevel: Level;
  nonWaivable: boolean;
  evidence: Evidence[];
  reviewer: string | null;
  residualRisk: string;
  planItems: string[];
  exception?: LedgerException;
};
export type Ledger = { version: 1; rows: LedgerRow[] };

export type BoardTask = {
  id: string;
  title: string;
  track: (typeof TRACKS)[number];
  owner: string | null;
  backup: string | null;
  dependsOn: string[];
  estimateDays: { optimistic: number; likely: number; pessimistic: number } | null;
  externalLeadTime: string | null;
  acceptance: string;
  requiredLevel: Level;
  evidenceArtifact: string;
  blocking: boolean;
  contingency: string | null;
  status: (typeof STATUSES)[number];
  criteria: string[];
};
export type Board = { version: 1; tasks: BoardTask[] };

const oneOf = <T extends string>(values: readonly T[], value: unknown): value is T => values.includes(value as T);
const levelRank = (level: Level): number => LEVELS.indexOf(level);

function duplicates(ids: readonly string[]): string[] {
  return ids.filter((id, i) => ids.indexOf(id) !== i);
}

function evidenceProblems(rowId: string, evidence: Evidence, index: number): string[] {
  const at = `${rowId} evidence[${index}]`;
  return [
    ...(oneOf(LEVELS, evidence.level) ? [] : [`${at}: level ${evidence.level} is not one of ${LEVELS.join(", ")}`]),
    ...(oneOf(ENVIRONMENTS, evidence.environment) ? [] : [`${at}: environment ${evidence.environment} is unknown`]),
    ...(oneOf(RESULTS, evidence.result) ? [] : [`${at}: result ${evidence.result} is unknown`]),
    ...(ISO_DATE.test(evidence.date) ? [] : [`${at}: date ${evidence.date} is not YYYY-MM-DD`]),
    ...(evidence.expires === null || ISO_DATE.test(evidence.expires) ? [] : [`${at}: expires is not YYYY-MM-DD`]),
    ...(evidence.ref.trim() ? [] : [`${at}: ref is empty (name the executed test or report)`]),
  ];
}

export function validateLedger(ledger: Ledger): string[] {
  const ids = ledger.rows.map((r) => r.id);
  return [
    ...duplicates(ids).map((id) => `ledger: duplicate id ${id}`),
    ...ledger.rows.flatMap((r) => [
      ...(oneOf(LEVELS, r.requiredLevel) ? [] : [`${r.id}: requiredLevel ${r.requiredLevel} is not one of ${LEVELS.join(", ")}`]),
      ...(r.criterion.trim() && r.proof.trim() ? [] : [`${r.id}: criterion and proof are required`]),
      ...(r.nonWaivable && r.exception ? [`${r.id}: an exception cannot waive a non-waivable criterion (R.8)`] : []),
      ...r.evidence.flatMap((e, i) => evidenceProblems(r.id, e, i)),
    ]),
  ];
}

function cycleFrom(start: string, edges: ReadonlyMap<string, readonly string[]>): boolean {
  const seen = new Set<string>();
  const stack = [...(edges.get(start) ?? [])];
  while (stack.length > 0) {
    const next = stack.pop()!;
    if (next === start) return true;
    if (seen.has(next)) continue;
    seen.add(next);
    stack.push(...(edges.get(next) ?? []));
  }
  return false;
}

export function validateBoard(board: Board, ledger: Ledger): string[] {
  const taskIds = new Set(board.tasks.map((t) => t.id));
  const criteria = new Set(ledger.rows.map((r) => r.id));
  const edges = new Map(board.tasks.map((t) => [t.id, t.dependsOn] as const));
  return [
    ...duplicates(board.tasks.map((t) => t.id)).map((id) => `board: duplicate id ${id}`),
    ...board.tasks.flatMap((t) => {
      const e = t.estimateDays;
      return [
        ...t.dependsOn.filter((d) => !taskIds.has(d)).map((d) => `${t.id}: unknown dependency ${d}`),
        ...t.criteria.filter((c) => !criteria.has(c)).map((c) => `${t.id}: unknown criterion ${c}`),
        ...(oneOf(TRACKS, t.track) ? [] : [`${t.id}: track ${t.track} is unknown`]),
        ...(oneOf(STATUSES, t.status) ? [] : [`${t.id}: status ${t.status} is unknown`]),
        ...(oneOf(LEVELS, t.requiredLevel) ? [] : [`${t.id}: requiredLevel ${t.requiredLevel} is unknown`]),
        ...(e && !(e.optimistic <= e.likely && e.likely <= e.pessimistic) ? [`${t.id}: estimate must be optimistic ≤ likely ≤ pessimistic`] : []),
        ...(cycleFrom(t.id, edges) ? [`${t.id}: dependency cycle`] : []),
      ];
    }),
  ];
}

/** Rows the release candidate cannot ship with: no passing, unexpired evidence at the required level, at `sha`. */
export function releaseCandidateGaps(ledger: Ledger, sha: string, today: string): string[] {
  return ledger.rows
    .filter((r) => !(r.exception && !r.nonWaivable))
    .filter(
      (r) =>
        !r.evidence.some(
          (e) =>
            e.result === "pass" &&
            e.commit === sha &&
            levelRank(e.level) >= levelRank(r.requiredLevel) &&
            (e.expires === null || e.expires >= today),
        ),
    )
    .map((r) => `${r.id}: no passing, unexpired ${r.requiredLevel} evidence at ${sha.slice(0, 12)}`);
}

function cell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function bestLevel(row: LedgerRow): string {
  const passing = row.evidence.filter((e) => e.result === "pass").map((e) => levelRank(e.level));
  return passing.length > 0 ? LEVELS[Math.max(...passing)] : "none";
}

export function renderLedger(ledger: Ledger): string {
  const lines = ledger.rows.map((r) => {
    const evidence = r.evidence.map((e) => `${e.level} ${e.result} (${e.environment}, ${e.date}): ${e.ref}`).join("; ") || "none";
    const status = r.exception ? `exception: ${r.exception.reason}` : `${bestLevel(r)} of ${r.requiredLevel}`;
    return `| ${r.id} | ${cell(r.criterion)} | ${r.requiredLevel}${r.nonWaivable ? " (non-waivable)" : ""} | ${cell(status)} | ${cell(evidence)} | ${cell(r.residualRisk)} | ${r.planItems.join(", ")} |`;
  });
  return [
    "# V1 evidence ledger",
    "",
    "Generated from `release/v1-evidence-ledger.json` by `npm run render:release-control`; do not edit by hand.",
    "Levels: L0 specified, L1 locally tested, L2 hosted CI, L3 staging or device, L4 release evidence accepted.",
    "",
    "| Id | Criterion | Required | Best passing / status | Evidence | Residual risk | Plan items |",
    "|---|---|---|---|---|---|---|",
    ...lines,
    "",
  ].join("\n");
}

export function renderBoard(board: Board): string {
  const lines = board.tasks.map((t) => {
    const e = t.estimateDays ? `${t.estimateDays.optimistic}/${t.estimateDays.likely}/${t.estimateDays.pessimistic}` : "—";
    return `| ${t.id} | ${cell(t.title)} | ${t.track} | ${t.owner ?? "unassigned"} | ${t.dependsOn.join(", ") || "—"} | ${e} | ${cell(t.externalLeadTime ?? "—")} | ${t.requiredLevel} | ${t.blocking ? "yes" : "no"} | ${t.status} |`;
  });
  return [
    "# V1 execution board",
    "",
    "Generated from `release/v1-execution-board.json` by `npm run render:release-control`; do not edit by hand.",
    "Estimates are engineering days: optimistic / likely / pessimistic. Schedule against likely plus contingency.",
    "",
    "| Id | Task | Track | Owner | Depends on | Estimate | External lead time | Proof level | Blocks release | Status |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...lines,
    "",
  ].join("\n");
}

function readJson<T>(root: string, path: string): T {
  return JSON.parse(readFileSync(join(root, path), "utf8")) as T;
}

function writeFile(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");
  const ledger = readJson<Ledger>(root, "release/v1-evidence-ledger.json");
  const board = readJson<Board>(root, "release/v1-execution-board.json");
  if (process.argv.includes("--render")) {
    writeFile(root, "docs/release/v1-evidence-ledger.md", renderLedger(ledger));
    writeFile(root, "docs/release/v1-execution-board.md", renderBoard(board));
    console.log("render:release-control: wrote docs/release/v1-evidence-ledger.md and v1-execution-board.md");
  } else {
    const sha = process.env.RELEASE_CANDIDATE_SHA?.trim();
    const today = new Date().toISOString().slice(0, 10);
    const problems = [
      ...validateLedger(ledger),
      ...validateBoard(board, ledger),
      ...(sha ? releaseCandidateGaps(ledger, sha, today) : []),
    ];
    for (const p of problems) console.error(`check:evidence-ledger: ${p}`);
    console.log(problems.length === 0 ? "check:evidence-ledger: OK" : `check:evidence-ledger: ${problems.length} problem(s)`);
    process.exitCode = problems.length === 0 ? 0 : 1;
  }
}
