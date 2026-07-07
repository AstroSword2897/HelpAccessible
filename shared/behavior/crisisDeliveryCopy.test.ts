import { describe, expect, it } from "vitest";
import { crisisDeliveryStatusLine, crisisSosToastCopy } from "./crisisDeliveryCopy";

describe("crisisDeliveryStatusLine", () => {
  it("formats pending and not_configured", () => {
    expect(
      crisisDeliveryStatusLine({ inApp: "pending", email: "not_configured" }),
    ).toBe("In-app: pending · Email: not set up");
  });

  it("formats delivered email", () => {
    expect(
      crisisDeliveryStatusLine({ inApp: "delivered", email: "delivered" }),
    ).toBe("In-app: seen · Email: sent");
  });

  it("returns null when summary missing", () => {
    expect(crisisDeliveryStatusLine(undefined)).toBeNull();
  });
});

describe("crisisSosToastCopy", () => {
  it("handles duplicate SOS", () => {
    expect(crisisSosToastCopy({ isDuplicate: true })).toMatchObject({
      title: "SOS already active",
    });
  });

  it("handles email failure", () => {
    expect(
      crisisSosToastCopy({ deliverySummary: { inApp: "pending", email: "failed" } }),
    ).toMatchObject({ title: "SOS recorded" });
  });

  it("handles email pending", () => {
    expect(
      crisisSosToastCopy({ deliverySummary: { inApp: "pending", email: "pending" } }),
    ).toMatchObject({ description: expect.stringContaining("Notifying") });
  });
});
