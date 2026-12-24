/** @vitest-environment node */
/**
 * RC-1: the evidence ledger and the execution board are validated, and in release-candidate mode every criterion
 * needs passing, unexpired evidence at its required level, at the candidate's commit.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  releaseCandidateGaps,
  renderLedger,
  validateBoard,
  validateLedger,
  type Board,
  type Ledger,
  type LedgerRow,
} from "./release-control";

const SHA = "a".repeat(40);

function row(overrides: Partial<LedgerRow> = {}): LedgerRow {
  return {
    id: "V1.example",
    section: "V.1",
    criterion: "Example",
    proof: "Asserts the example",
    requiredLevel: "L2",
    nonWaivable: false,
    evidence: [
      { ref: "x.test.ts › works", level: "L2", environment: "hosted", commit: SHA, result: "pass", date: "2026-10-17", expires: null },
    ],
    reviewer: null,
    residualRisk: "",
    planItems: ["0.0"],
    ...overrides,
  };
}

const ledger = (rows: LedgerRow[]): Ledger => ({ version: 1, rows });

describe("ledger validation (RC-1 §2.3)", () => {
  it("accepts a well-formed ledger", () => {
    expect(validateLedger(ledger([row()]))).toEqual([]);
  });

  it("rejects duplicate ids and unknown levels", () => {
    const problems = validateLedger(ledger([row(), row({ requiredLevel: "L9" as never })]));
    expect(problems.join("\n")).toMatch(/duplicate id V1.example/);
    expect(problems.join("\n")).toMatch(/requiredLevel/);
  });

  it("refuses an exception on a non-waivable criterion (R.8)", () => {
    const problems = validateLedger(
      ledger([row({ nonWaivable: true, exception: { reason: "later", approvedBy: "owner", date: "2026-10-17" } })]),
    );
    expect(problems.join("\n")).toMatch(/non-waivable/);
  });
});

describe("release-candidate mode (RC-1 §2.3)", () => {
  const today = "2026-10-20";

  it("passes when every row has passing evidence at its level, at the candidate's commit", () => {
    expect(releaseCandidateGaps(ledger([row()]), SHA, today)).toEqual([]);
  });

  it("reports a row whose best evidence is below the required level", () => {
    const local = row({ requiredLevel: "L3" });
    expect(releaseCandidateGaps(ledger([local]), SHA, today)).toEqual([expect.stringMatching(/V1.example.*L3/)]);
  });

  it("reports evidence from another commit, a failed result, or expired evidence", () => {
    const other = row({ evidence: [{ ...row().evidence[0], commit: "b".repeat(40) }] });
    const failed = row({ id: "V1.failed", evidence: [{ ...row().evidence[0], result: "fail" }] });
    const expired = row({ id: "V1.expired", evidence: [{ ...row().evidence[0], expires: "2026-10-19" }] });
    expect(releaseCandidateGaps(ledger([other, failed, expired]), SHA, today)).toHaveLength(3);
  });

  it("lets an owner exception stand in for evidence on a waivable row only", () => {
    const waived = row({ requiredLevel: "L4", exception: { reason: "deferred to V1.1", approvedBy: "owner", date: "2026-10-17" } });
    expect(releaseCandidateGaps(ledger([waived]), SHA, today)).toEqual([]);
  });
});

describe("board validation (RC-1 §2.3)", () => {
  const task = (id: string, dependsOn: string[] = []) => ({
    id,
    title: id,
    track: "T1" as const,
    owner: null,
    backup: null,
    dependsOn,
    estimateDays: { optimistic: 1, likely: 2, pessimistic: 4 },
    externalLeadTime: null,
    acceptance: "test",
    requiredLevel: "L2" as const,
    evidenceArtifact: "run",
    blocking: true,
    contingency: null,
    status: "not_started" as const,
    criteria: ["V1.example"],
  });
  const board = (tasks: ReturnType<typeof task>[]): Board => ({ version: 1, tasks });

  it("accepts tasks whose dependencies and criteria exist", () => {
    expect(validateBoard(board([task("a"), task("b", ["a"])]), ledger([row()]))).toEqual([]);
  });

  it("rejects an unknown dependency, an unknown criterion, a cycle and unordered estimates", () => {
    const bad = board([
      task("a", ["missing"]),
      { ...task("b", ["c"]), criteria: ["V1.nope"] },
      task("c", ["b"]),
      { ...task("d"), estimateDays: { optimistic: 5, likely: 2, pessimistic: 1 } },
    ]);
    const text = validateBoard(bad, ledger([row()])).join("\n");
    expect(text).toMatch(/unknown dependency missing/);
    expect(text).toMatch(/unknown criterion V1.nope/);
    expect(text).toMatch(/cycle/);
    expect(text).toMatch(/estimate/);
  });
});

describe("the committed files are valid", () => {
  it("release/v1-evidence-ledger.json and release/v1-execution-board.json pass validation", () => {
    const committedLedger = JSON.parse(readFileSync("release/v1-evidence-ledger.json", "utf8")) as Ledger;
    const committedBoard = JSON.parse(readFileSync("release/v1-execution-board.json", "utf8")) as Board;
    expect(validateLedger(committedLedger)).toEqual([]);
    expect(validateBoard(committedBoard, committedLedger)).toEqual([]);
    expect(committedLedger.rows.length).toBeGreaterThanOrEqual(40);
  });
});

describe("no residual-risk section (RC-2)", () => {
  it("the rendered ledger has no residual-risk column, and the other columns stay", () => {
    const text = renderLedger(ledger([row()]));
    expect(text).not.toMatch(/residual/i);
    expect(text).toContain("| Id | Criterion | Required | Best passing / status | Evidence | Plan items |");
    expect(text).toContain("| V1.example | Example | L2 | L2 of L2 |");
  });

  it("no committed ledger row carries a residualRisk field", () => {
    const committed = JSON.parse(readFileSync("release/v1-evidence-ledger.json", "utf8")) as { rows: object[] };
    const withField = committed.rows.filter((r) => Object.prototype.hasOwnProperty.call(r, "residualRisk"));
    expect(withField).toEqual([]);
    expect(readFileSync("docs/release/v1-evidence-ledger.md", "utf8")).not.toMatch(/residual risk/i);
  });
});
