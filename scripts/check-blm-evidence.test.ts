/** @vitest-environment node */
/**
 * C-2 F3: the release check for BLM approval (gate BLM-1). The evidence map is the authoritative approval
 * record: every live row BCBA-signed and at least Moderate, and the gate registry never ahead of it.
 * Source evidence (Autism Speaks first) reaches caregivers through RAG, not through this check.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blmEvidenceProblems } from "./check-blm-evidence";

const doc = readFileSync(join(__dirname, "../docs/behavior-evidence-map.md"), "utf8");

describe("behaviour evidence map release check (C-2 F3)", () => {
  it("today fails the release check: no row is BCBA-signed, and the gate registry claims approvals the map does not have", () => {
    const problems = blmEvidenceProblems(doc);
    // 11 rows, of which 9 drive interventions (ENGAGEMENT_GAP and INTERACTION_DATA_GAP drive none).
    expect(problems.filter((p) => p.kind === "unsigned").length).toBe(9);
    expect(problems.some((p) => p.kind === "below_moderate")).toBe(true);
    expect(problems.some((p) => p.kind === "registry_ahead_of_map")).toBe(true);
  });

  it("passes once every live row is signed with a date and is at least Moderate", () => {
    const signed = doc
      .replace(/\| draft \| _Pending_ \|/g, "| Signed: Example BCBA | 2026-10-20 |")
      .replace(/\| Emerging \|/g, "| Moderate |");
    expect(blmEvidenceProblems(signed)).toEqual([]);
  });
});
