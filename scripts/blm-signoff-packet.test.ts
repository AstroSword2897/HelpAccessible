/** @vitest-environment node */
/** Plan 2.1a: the sign-off packet covers every live pair, and never signs anything itself. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PATTERN_INTERVENTION_MAP } from "../shared/behavior/interventionRules";
import { livePairs, renderPacket } from "./blm-signoff-packet";

const doc = readFileSync(join(__dirname, "../docs/behavior-evidence-map.md"), "utf8");
const empty = { version: 1 as const, signoffs: [] };
const liveCount = Object.values(PATTERN_INTERVENTION_MAP).reduce((n, rules) => n + rules.length, 0);

describe("BLM sign-off packet (plan 2.1a)", () => {
  it("has one section per live pattern→intervention pair", () => {
    const packet = renderPacket(doc, empty, "2026-10-19");
    expect(packet.match(/^## \d+\. /gm)?.length).toBe(liveCount);
    expect(livePairs(doc).missing).toEqual([]);
  });

  it("never fills in a signature: every record entry has an empty signedBy", () => {
    const packet = renderPacket(doc, empty, "2026-10-19");
    expect(packet.match(/"signedBy": ""/g)?.length).toBe(liveCount);
    expect(packet).not.toMatch(/"signedBy": "[^"]+"/);
  });

  it("fails when a live pattern has no evidence-map row, so no pair escapes review", () => {
    const withoutRow = doc.replace(/^\| A_B_HIGH_CORRELATION \|.*$/m, "");
    expect(() => renderPacket(withoutRow, empty, "2026-10-19")).toThrow(/A_B_HIGH_CORRELATION/);
  });

  it("shows earlier sign-offs as history", () => {
    const record = {
      version: 1 as const,
      signoffs: [
        { patternId: "A_B_HIGH_CORRELATION", interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", strength: "Strong" as const, signedBy: "Example BCBA", signedOn: "2026-01-02", rulesetVersion: "blm-ruleset-1" },
      ],
    };
    expect(renderPacket(doc, record, "2026-10-19")).toContain("Signed for blm-ruleset-1 by Example BCBA on 2026-01-02 (Strong).");
  });
});
