/** @vitest-environment node */
// Owner review of #278 (Gate 4): evidence is retrieved only for ideas the safety gate allows.
import { describe, expect, it } from "vitest";
import { evidenceForRecommendations } from "./retrieve";
import { MemoryEvidenceIndex, type EvidenceIndex } from "./evidenceIndex";

const SOURCE = { sourceId: "syn", title: "Synthetic", url: null, permissionStatus: "granted", reviewDue: "2099-12-31" };
const chunk = (id: string, interventionId: string) => ({
  evidenceId: id,
  sourceId: "syn",
  section: null,
  passage: "A synthetic passage.",
  sourceUrl: null,
  publicationDate: null,
  limitations: null,
  tags: [{ kind: "intervention" as const, value: interventionId, status: "approved" as const }],
});

describe("evidenceForRecommendations and the gate", () => {
  it("skips ideas the gate refused: no search and no evidence entry", async () => {
    const searched: string[] = [];
    const inner = new MemoryEvidenceIndex([SOURCE], [chunk("syn:a:1", "PRE_TRANSITION_VISUAL_SCHEDULE"), chunk("syn:b:1", "PREPARE_QUIET_SPACE")]);
    const index: EvidenceIndex = { search: (q) => { searched.push(q.interventionId); return inner.search(q); } };

    const evidence = await evidenceForRecommendations(index, [
      { interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", triggeredByPatterns: [], eligible: true },
      { interventionId: "PREPARE_QUIET_SPACE", triggeredByPatterns: [], eligible: false },
    ]);

    expect(searched).toEqual(["PRE_TRANSITION_VISUAL_SCHEDULE"]);
    expect(Object.keys(evidence!.byIntervention)).toEqual(["PRE_TRANSITION_VISUAL_SCHEDULE"]);
    expect(evidence!.byIntervention.PRE_TRANSITION_VISUAL_SCHEDULE.rule).toBe("E1");
  });

  it("treats an idea with no gate decision as allowed (BLM output before gating)", async () => {
    const inner = new MemoryEvidenceIndex([SOURCE], [chunk("syn:a:1", "PRE_TRANSITION_VISUAL_SCHEDULE")]);
    const evidence = await evidenceForRecommendations(inner, [{ interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", triggeredByPatterns: [] }]);
    expect(evidence!.byIntervention.PRE_TRANSITION_VISUAL_SCHEDULE.rule).toBe("E1");
  });
});
