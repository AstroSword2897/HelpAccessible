// V1-REQ-1 (A-19, owner decision 2026-12-19): the Test Inbox is removed. A Mailgun webhook is recorded as a
// delivery event and nothing else: no mailbox, connection or message is created, and the inbox readers are gone.
// docs/backlog/V1-REQ-1-ai-analysis-rag-mail-required.md §4
import { afterEach, describe, expect, it, vi } from "vitest";

const storedEvent = {
  kind: "delivery_event" as const,
  event: {
    provider: "mailgun" as const,
    providerEventId: "evt-stored-1",
    providerMessageId: "<provider-stored-1>",
    eventType: "stored",
    recipient: "test-inbox@mg.example.com",
    severity: null,
    payload: { event: "stored" },
    occurredAt: new Date("2026-05-26T20:30:00.000Z"),
    detail: null,
  },
};

vi.mock("./providers/mailgunAdapter", () => ({
  createMailgunReceivingAdapter: () => ({
    provider: "mailgun",
    verifyWebhookSignature: () => true,
    normalizeWebhook: async () => storedEvent,
  }),
}));

afterEach(() => {
  vi.resetModules();
});

describe("mail service after the Test Inbox removal (A-19)", () => {
  it("records a stored event as a delivery event and keeps no mail", async () => {
    const { storage, resetStorageForTests } = await import("../storage");
    resetStorageForTests();
    const mem = storage as unknown as {
      emailDeliveryEvents: Array<{ providerEventId: string; eventType: string }>;
      mailProviderConnections: Map<number, unknown>;
      mailboxes: Map<number, unknown>;
      mailMessages: Map<number, unknown>;
    };
    const { ingestThirdPartyWebhook } = await import("./service");

    const result = await ingestThirdPartyWebhook({ "event-data": {} });

    expect(result).toEqual({ eventType: "stored" });
    expect(mem.emailDeliveryEvents.map((e) => [e.providerEventId, e.eventType])).toEqual([["evt-stored-1", "stored"]]);
    expect(mem.mailProviderConnections.size).toBe(0);
    expect(mem.mailboxes.size).toBe(0);
    expect(mem.mailMessages.size).toBe(0);
  });

  it("no longer exports the inbox readers", async () => {
    const service = await import("./service");
    expect(Object.keys(service).sort()).toEqual(["ingestThirdPartyWebhook"]);
  });
});
