import { afterEach, describe, expect, it, vi } from "vitest";
import { createMailgunReceivingAdapter } from "./mailgunAdapter";

vi.mock("../../mailgun", () => ({
  getMailgunTestInboxRecipient: vi.fn(() => "test-inbox@mg.example.com"),
  isMailgunConfigured: vi.fn(() => true),
  listMailgunStoredMessages: vi.fn(async () => [
    {
      providerEventId: "evt-1",
      providerMessageId: "<provider-1>",
      recipient: "test-inbox@mg.example.com",
      sender: "sender@example.com",
      fromHeader: "Sender <sender@example.com>",
      subject: "Stored subject",
      bodyPlain: null,
      bodyHtml: null,
      strippedText: null,
      messageUrl: "https://storage.example/messages/1",
      headers: { subject: "Stored subject" },
      attachments: null,
      receivedAt: new Date("2026-05-26T20:00:00.000Z"),
    },
  ]),
  retrieveMailgunStoredMessage: vi.fn(async (_url: string, raw = false) =>
    raw
      ? "RAW MIME"
      : {
          "body-plain": "Plain body",
          "body-html": "<p>HTML body</p>",
          "stripped-text": "Stripped body",
          attachments: [
            {
              filename: "invoice.pdf",
              "content-type": "application/pdf",
              size: 42,
              url: "https://storage.example/messages/1/attachments/invoice.pdf",
            },
          ],
        },
  ),
  retrieveMailgunStoredAsset: vi.fn(async () => ({
    body: Buffer.from("pdf-bytes"),
    contentType: "application/pdf",
  })),
  verifyMailgunWebhookSignature: vi.fn(() => true),
  extractMailgunEventData: vi.fn((payload: unknown) => {
    const record = payload as Record<string, unknown>;
    return (record["event-data"] as Record<string, unknown>) ?? null;
  }),
  extractMailgunProviderMessageId: vi.fn((eventData: Record<string, unknown>) => {
    const headers = (eventData.message as { headers?: Record<string, string> } | undefined)?.headers ?? {};
    return headers["message-id"] ?? null;
  }),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("Mailgun receiving adapter", () => {
  it("lists stored messages as provider-agnostic references", async () => {
    const adapter = createMailgunReceivingAdapter();
    const messages = await adapter.listStoredMessages(10);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({
      provider: "mailgun",
      providerEventId: "evt-1",
      providerMessageId: "<provider-1>",
      recipient: "test-inbox@mg.example.com",
      sourceMessageUrl: "https://storage.example/messages/1",
    });
  });

  it("fetches stored message content and normalizes attachments", async () => {
    const adapter = createMailgunReceivingAdapter();
    const fetched = await adapter.fetchStoredMessage({
      provider: "mailgun",
      providerEventId: "evt-1",
      providerMessageId: "<provider-1>",
      recipient: "test-inbox@mg.example.com",
      sender: "sender@example.com",
      fromHeader: "Sender <sender@example.com>",
      subject: "Stored subject",
      sourceMessageUrl: "https://storage.example/messages/1",
      headers: { subject: "Stored subject" },
      receivedAt: new Date("2026-05-26T20:00:00.000Z"),
    });

    expect(fetched.rawMime).toBe("RAW MIME");
    expect(fetched.bodyPlain).toBe("Plain body");
    expect(fetched.bodyHtml).toBe("<p>HTML body</p>");
    expect(fetched.strippedText).toBe("Stripped body");
    expect(fetched.attachments).toHaveLength(1);
    expect(fetched.attachments[0]).toMatchObject({
      fileName: "invoice.pdf",
      contentType: "application/pdf",
      sizeBytes: 42,
    });
    expect(fetched.attachments[0]?.body?.toString("utf8")).toBe("pdf-bytes");
  });

  it("normalizes stored-message webhooks into a persisted envelope", async () => {
    const adapter = createMailgunReceivingAdapter();
    const normalized = await adapter.normalizeWebhook({
      "event-data": {
        id: "evt-1",
        event: "stored",
        recipient: "test-inbox@mg.example.com",
        sender: "sender@example.com",
        timestamp: 1_779_826_000,
        storage: { url: "https://storage.example/messages/1" },
        message: {
          headers: {
            from: "Sender <sender@example.com>",
            subject: "Stored subject",
            "message-id": "<provider-1>",
          },
        },
      },
    });

    expect(normalized?.kind).toBe("stored_message");
    expect(normalized?.storedMessage?.reference.providerMessageId).toBe("<provider-1>");
    expect(normalized?.storedMessage?.bodyPlain).toBe("Plain body");
  });

  // S3-4 audit: the operator test inbox is classified as holding no account data, so account deletion
  // never deletes it. Mail to anyone else (a caregiver's reply, a support address) must never land there.
  const storedFor = (recipient: string) => ({
    "event-data": {
      id: "evt-2",
      event: "stored",
      recipient,
      timestamp: 1_779_826_000,
      storage: { url: "https://storage.example/messages/2" },
      message: { headers: { "message-id": "<provider-2>" } },
    },
  });

  it("does not fetch or keep stored mail when no test inbox recipient is configured (fails closed)", async () => {
    const mailgun = await import("../../mailgun");
    vi.mocked(mailgun.getMailgunTestInboxRecipient).mockReturnValue(null as never);
    const adapter = createMailgunReceivingAdapter();

    const normalized = await adapter.normalizeWebhook(storedFor("caregiver@example.com"));

    expect(normalized?.kind).toBe("delivery_event");
    expect(normalized?.storedMessage).toBeNull();
    expect(mailgun.retrieveMailgunStoredMessage).not.toHaveBeenCalled();
  });

  it("does not fetch or keep stored mail addressed to anyone but the test inbox", async () => {
    const mailgun = await import("../../mailgun");
    vi.mocked(mailgun.getMailgunTestInboxRecipient).mockReturnValue("test-inbox@mg.example.com");
    const adapter = createMailgunReceivingAdapter();

    const normalized = await adapter.normalizeWebhook(storedFor("caregiver@example.com"));

    expect(normalized?.storedMessage).toBeNull();
    expect(mailgun.retrieveMailgunStoredMessage).not.toHaveBeenCalled();
  });
});

