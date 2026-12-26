/** @vitest-environment node */
/** Plan 2.1a: the sign-off packet covers every live pair, and never signs anything itself. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PATTERN_INTERVENTION_MAP } from "../shared/behavior/interventionRules";
import { TOOLKIT_PRIORITY, type ToolkitPriorityEntry } from "../shared/behavior/engine/toolkitPriority";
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

  it("toolkit priority: states the ordering is PROVISIONAL and not clinically validated while any entry is unconfirmed", () => {
    const packet = renderPacket(doc, empty, "2026-12-12");
    expect(packet).toContain("## Ordering status: PROVISIONAL");
    expect(packet).toContain("10 of 10 toolkit priorities are unconfirmed");
    expect(packet).toContain("Signing a pair below does not approve its priority.");
    // Unconfirmed is a governance status, not an execution switch: the packet must not imply the ordering waits for approval.
    expect(packet).toContain("These values are in use now. Approving a priority records clinical endorsement; it does not switch the value on or change the order.");
    expect(packet).toContain("Measured changes from blm-ruleset-9: docs/behavior/TOOLKIT_PRIORITY.md §7");
    expect(packet).toContain("HIGH_PROMPT_DEPENDENCY without SEVERITY_RISING now selects REDUCE_TABLET_COMPLEXITY and suppresses START_SHORT_LEARN_LESSON");
    // Every pair section carries the provisional label; none calls the ordering approved or validated.
    expect(packet.match(/Priority status: PROVISIONAL implementation default, not clinically validated and not clinician-endorsed/g)?.length).toBe(liveCount);
    expect(packet).not.toMatch(/Ordering status: APPROVED/);
    expect(packet).not.toMatch(/(?<!not )clinically validated/i);
    expect(packet).not.toMatch(/(?<!not )clinician-endorsed/i);
    // The legacy rule priority is gone from the packet; the intervention-level one is shown with its seed.
    expect(packet).not.toMatch(/^- Priority \d+ \(lower runs first\)/m);
    expect(packet).toContain("- Toolkit priority 40 (one value per intervention");
    expect(packet).toContain("seeded from the lowest blm-ruleset-9 rule priority: SEVERITY_RISING 40, HIGH_PROMPT_DEPENDENCY 95");
  });

  it("toolkit priority: shows APPROVED only when every entry is approved, naming who approved each", () => {
    const approve = (e: ToolkitPriorityEntry): ToolkitPriorityEntry => ({ ...e, status: "approved", approvedBy: "Example BCBA", approvedOn: "2027-01-05" });
    const allApproved = Object.fromEntries(Object.entries(TOOLKIT_PRIORITY).map(([id, e]) => [id, approve(e)]));
    const packet = renderPacket(doc, empty, "2027-01-06", allApproved);
    expect(packet).toContain("## Ordering status: APPROVED");
    expect(packet).toContain("Priority status: approved by Example BCBA on 2027-01-05");
    expect(packet).not.toContain("PROVISIONAL");

    const oneLeft = { ...allApproved, START_SHORT_LEARN_LESSON: TOOLKIT_PRIORITY.START_SHORT_LEARN_LESSON };
    const partial = renderPacket(doc, empty, "2027-01-06", oneLeft);
    expect(partial).toContain("## Ordering status: PROVISIONAL");
    expect(partial).toContain("1 of 10 toolkit priorities are unconfirmed");
  });
});
