import { describe, expect, it } from "vitest";
import {
  BEHAVIOR_RETENTION_DOMAINS,
  DOMAIN_TABLE,
  resolveRetentionStatus,
} from "./retention-dry-run";

/**
 * Domain strings seeded in:
 * - migrations/048_play_comm.sql (communication_messages … repair_events)
 * - migrations/043_instructional_decisions.sql (instructional_decisions, instructional_review_queue)
 * - migrations/058_behavior_retention_policy_object.sql (behavior domains)
 */
const MIGRATION_SEEDED_DOMAINS = [
  "communication_messages",
  "functional_support_plans",
  "functional_support_events",
  "partner_response_events",
  "repair_events",
  "instructional_decisions",
  "instructional_review_queue",
  ...BEHAVIOR_RETENTION_DOMAINS,
] as const;

describe("retention DOMAIN_TABLE", () => {
  it("maps every play-comm, instructional, and behavior domain seeded by 048/043/058", () => {
    for (const domain of MIGRATION_SEEDED_DOMAINS) {
      expect(DOMAIN_TABLE[domain], domain).toBeDefined();
    }
  });

  it("has no stale play-comm/instructional map entries beyond 048/043", () => {
    const family = Object.keys(DOMAIN_TABLE).filter((domain) =>
      /^(communication_messages|functional_|partner_response_events|repair_events|instructional_)/.test(
        domain,
      ),
    );
    expect(family.sort()).toEqual(
      [
        "communication_messages",
        "functional_support_plans",
        "functional_support_events",
        "partner_response_events",
        "repair_events",
        "instructional_decisions",
        "instructional_review_queue",
      ].sort(),
    );
  });

  it("reports behavior domains as pending_review when unsigned", () => {
    const row = resolveRetentionStatus("pending_review", false, DOMAIN_TABLE.behavior_events);
    expect(row.blocked).toBe(true);
    expect(row.blockReason).toBe("pending_clinical_review");
    expect(row.wouldDelete).toBe(false);
  });
});
