import { describe, expect, it } from "vitest";
import { isSyntheticEmail, syntheticEmail, SYNTHETIC_EMAIL_DOMAIN } from "./email";

describe("synthetic email isolation", () => {
  it("builds pool addresses on the reserved domain", () => {
    expect(syntheticEmail("SU-001")).toBe(`su-001@${SYNTHETIC_EMAIL_DOMAIN}`);
  });

  it("accepts only the reserved domain", () => {
    expect(isSyntheticEmail("su-001@synthetic.auxel.test")).toBe(true);
    expect(isSyntheticEmail("caregiver@example.com")).toBe(false);
    expect(isSyntheticEmail("su-001@gmail.com")).toBe(false);
  });
});
