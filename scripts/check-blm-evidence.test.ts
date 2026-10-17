/** @vitest-environment node */
/**
 * C-2 F3: the release check for the BLM evidence standard (gate BLM-1). The evidence map is the
 * authoritative approval record; Autism Speaks' list is the evidence standard.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { INTERVENTION_AUTISM_SPEAKS_PRACTICES } from "@shared/behavior/autismSpeaksPractices";
import { blmEvidenceProblems, parseEvidenceMap } from "./check-blm-evidence";

const doc = readFileSync(join(__dirname, "../docs/behavior-evidence-map.md"), "utf8");

describe("behaviour evidence map (C-2 F3)", () => {
  it("shows, for every intervention, the same Autism Speaks practices as the code", () => {
    const { interventions } = parseEvidenceMap(doc);
    for (const [id, practices] of Object.entries(INTERVENTION_AUTISM_SPEAKS_PRACTICES)) {
      expect(interventions.get(id)?.autismSpeaks, id).toBe(practices.length > 0 ? practices.join("; ") : "none");
    }
  });

  it("today fails the release check: no row is BCBA-signed, and the gate registry claims approvals the map does not have", () => {
    const problems = blmEvidenceProblems(doc);
    expect(problems.filter((p) => p.kind === "unsigned").length).toBe(11);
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
