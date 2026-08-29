import { describe, expect, it } from "vitest";
import { DOMAIN_TABLE } from "./retention-dry-run";

/**
 * Domain strings seeded in:
 * - migrations/048_play_comm.sql (communication_messages … repair_events)
 * - migrations/043_instructional_decisions.sql (instructional_decisions, instructional_review_queue)
 */
const MIGRATION_SEEDED_DOMAINS = [
  "communication_messages",
  "functional_support_plans",
  "functional_support_events",
  "partner_response_events",
  "repair_events",
  "instructional_decisions",
  "instructional_review_queue",
] as const;

describe("retention DOMAIN_TABLE", () => {
  it("maps every play-comm and instructional domain seeded by 048/043", () => {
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
    expect(family.sort()).toEqual([...MIGRATION_SEEDED_DOMAINS].sort());
  });
});
