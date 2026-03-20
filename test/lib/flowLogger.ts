/**
 * Structured logs for functional / UX simulation tests.
 * Writes JSONL (one JSON object per line) and a final summary JSON.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(process.cwd(), "test-results");

export type FlowEvent = {
  phase: string;
  action: string;
  outcome: "pass" | "fail" | "skip";
  detail?: unknown;
  durationMs?: number;
};

function ensureDir() {
  mkdirSync(ROOT, { recursive: true });
}

export function logFlowEvent(event: Omit<FlowEvent, "outcome"> & { outcome?: FlowEvent["outcome"] }): void {
  ensureDir();
  const line =
    JSON.stringify({
      ts: new Date().toISOString(),
      outcome: event.outcome ?? "pass",
      ...event,
    }) + "\n";
  appendFileSync(join(ROOT, "frontend-functional-flow.jsonl"), line, "utf8");
}

export function writeFlowSummary(summary: Record<string, unknown>): void {
  ensureDir();
  writeFileSync(
    join(ROOT, "frontend-functional-summary.json"),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        ...summary,
      },
      null,
      2,
    ),
    "utf8",
  );
}

export function clearFlowLogs(): void {
  ensureDir();
  writeFileSync(join(ROOT, "frontend-functional-flow.jsonl"), "", "utf8");
}
