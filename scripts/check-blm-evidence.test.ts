/** @vitest-environment node */
/**
 * C-2 F3: the release check for BLM approval (gate BLM-1). The evidence map is the authoritative approval
 * record: every live row BCBA-signed and at least Moderate, and the gate registry never ahead of it.
 * Source evidence (Autism Speaks first) reaches caregivers through RAG, not through this check.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blmEvidenceProblems, signoffRecordProblems } from "./check-blm-evidence";

const doc = readFileSync(join(__dirname, "../docs/behavior-evidence-map.md"), "utf8");

describe("behaviour evidence map release check (C-2 F3)", () => {
  it("today fails the release check: no row is BCBA-signed, and the gate registry claims approvals the map does not have", () => {
    const problems = blmEvidenceProblems(doc);
    // 12 rows, of which 10 drive interventions (ENGAGEMENT_GAP and INTERACTION_DATA_GAP drive none; V1-18 added one).
    expect(problems.filter((p) => p.kind === "unsigned").length).toBe(10);
    expect(problems.some((p) => p.kind === "below_moderate")).toBe(true);
    expect(problems.some((p) => p.kind === "registry_ahead_of_map")).toBe(true);
  });

  it("passes once every live row is signed with a date and is at least Moderate", () => {
    const signed = doc
      .replace(/\| draft \| _Pending_ \|/g, "| Signed: Example BCBA | 2026-10-20 |")
      .replace(/\| Emerging \|/g, "| Moderate |");
    expect(blmEvidenceProblems(signed)).toEqual([]);
  });

  describe("plan 2.1: the sign-off record against the evidence map", () => {
    const V = "blm-ruleset-2";
    const P = "A_B_HIGH_CORRELATION";
    const entry = (interventionId: string, strength: "Strong" | "Moderate" = "Strong", rulesetVersion = V) => ({
      patternId: P,
      interventionId,
      strength,
      signedBy: "Example BCBA",
      signedOn: "2026-10-20",
      rulesetVersion,
    });
    const record = (...signoffs: ReturnType<typeof entry>[]) => ({ version: 1 as const, signoffs });
    const signedRow = doc.replace(new RegExp(`^(\\|\\s*${P}\\s*\\|.*)\\| draft \\| _Pending_ \\|$`, "m"), "$1| Signed: Example BCBA | 2026-10-20 |");
    const kinds = (problems: { kind: string }[]) => problems.map((p) => p.kind).sort();

    it("an empty record and an unsigned map agree", () => {
      expect(signoffRecordProblems(doc, record(), V)).toEqual([]);
    });

    it("refuses a sign-off for a pair the BLM does not have", () => {
      expect(kinds(signoffRecordProblems(signedRow, record(entry("PREPARE_QUIET_SPACE")), V))).toContain("signoff_not_live");
    });

    it("refuses a sign-off whose map row is still unsigned", () => {
      expect(kinds(signoffRecordProblems(doc, record(entry("PRE_TRANSITION_VISUAL_SCHEDULE")), V))).toEqual(["signoff_not_in_map"]);
    });

    it("refuses a strength that differs from the map", () => {
      const r = record(entry("PRE_TRANSITION_VISUAL_SCHEDULE", "Moderate"), entry("PAIR_ESCAPE_LOOP_WITH_REQUESTING", "Moderate"));
      expect(kinds(signoffRecordProblems(signedRow, r, V))).toEqual(["signoff_strength_mismatch", "signoff_strength_mismatch"]);
    });

    it("refuses a signed map row whose live pairs are not all in the record, naming the missing pair", () => {
      const problems = signoffRecordProblems(signedRow, record(entry("PRE_TRANSITION_VISUAL_SCHEDULE")), V);
      expect(problems).toEqual([expect.objectContaining({ kind: "map_ahead_of_signoffs", subject: `${P}→PAIR_ESCAPE_LOOP_WITH_REQUESTING` })]);
    });

    it("agrees when the record and the map match, and ignores sign-offs for another rule-set version", () => {
      const r = record(entry("PRE_TRANSITION_VISUAL_SCHEDULE"), entry("PAIR_ESCAPE_LOOP_WITH_REQUESTING"), entry("PREPARE_QUIET_SPACE", "Strong", "blm-ruleset-1"));
      expect(signoffRecordProblems(signedRow, r, V)).toEqual([]);
    });
  });
});
