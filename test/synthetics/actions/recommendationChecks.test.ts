/** @vitest-environment node */
/**
 * 2026-12-07: against a production build with nothing signed, five caregiver journeys FAILED for want of a button
 * production correctly hides, and the warning check rejected a code the engine had added. A journey is BLOCKED only
 * when nothing is visible because nothing is signed (the dashboard's own rule); every other state still fails.
 */
import { describe, expect, it } from "vitest";
import { PIPELINE_WARNING_CODES } from "../../../shared/behavior/engine/warningCodes";
import { unexpectedWarningCodes, unsignedBlockReason } from "./recommendationChecks";

const refused = (reason: string) => ({ interventionId: "PREPARE_QUIET_SPACE", eligible: false, reason });
const eligible = (reason = "approved") => ({ interventionId: "PRE_TRANSITION_VISUAL_SCHEDULE", eligible: true, reason });

describe("unsignedBlockReason: blocked only when nothing is signed", () => {
  it("blocks when production refuses every suggestion as unsigned", () => {
    expect(unsignedBlockReason([refused("unsigned_rule"), refused("unsigned_rule")])).toMatch(/signed/);
  });

  it("blocks when the only other refusals are also hidden from parents (feature off), as the dashboard does", () => {
    expect(unsignedBlockReason([refused("unsigned_rule"), refused("feature_off")])).toMatch(/signed/);
  });

  it("does not block when any suggestion is eligible, so a missing button still fails", () => {
    expect(unsignedBlockReason([refused("unsigned_rule"), eligible()])).toBeNull();
  });

  it("does not block outside production, where an unsigned idea stays eligible as a draft", () => {
    expect(unsignedBlockReason([eligible("unsigned_rule")])).toBeNull();
  });

  it("does not block a visible refusal for another reason: the card explains it and the journey must fail", () => {
    expect(unsignedBlockReason([refused("unsigned_rule"), refused("halt_active")])).toBeNull();
  });

  it("does not block when nothing is unsigned (only features off) or there are no suggestions at all", () => {
    expect(unsignedBlockReason([refused("feature_off")])).toBeNull();
    expect(unsignedBlockReason([])).toBeNull();
  });
});

describe("unexpectedWarningCodes: the engine's own list is the allowlist", () => {
  it("accepts every pipeline warning code, including those added on 2026-11-16", () => {
    expect(unexpectedWarningCodes([...PIPELINE_WARNING_CODES])).toEqual([]);
    expect(unexpectedWarningCodes(["NO_INTERVENTION_OBSERVATIONS", "INSUFFICIENT_SAMPLE", "TABLET_EVENTS_TRUNCATED"])).toEqual([]);
  });

  it("reports a code the engine does not define", () => {
    expect(unexpectedWarningCodes(["EVENTS_SKIPPED", "MADE_UP_CODE"])).toEqual(["MADE_UP_CODE"]);
  });
});
