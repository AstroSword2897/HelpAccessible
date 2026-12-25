import { describe, expect, it } from "vitest";
import { crisisDeliveryStatusLine } from "./crisisDeliveryCopy";
import * as deliveryCopy from "./crisisDeliveryCopy";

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

  it('says "not sent" for an email that was never queued, never "sending"', () => {
    expect(crisisDeliveryStatusLine({ inApp: "delivered", email: "not_sent" })).toBe("In-app: seen · Email: not sent");
  });

  it("returns null when summary missing", () => {
    expect(crisisDeliveryStatusLine(undefined)).toBeNull();
  });
});

describe("SOS is removed (V1-13, 2026-12-24)", () => {
  it("has no SOS toast wording any more", () => {
    expect("crisisSosToastCopy" in deliveryCopy).toBe(false);
  });
});
