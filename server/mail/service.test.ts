import { afterEach, describe, expect, it, vi } from "vitest";
import { rmSync } from "fs";
import { join } from "path";

const OBJECT_STORE_ROOT = join(process.cwd(), "uploads", "object-store");

vi.mock("./providers/mailgunAdapter", () => ({
  createMailgunReceivingAdapter: () => ({
    provider: "mailgun",
    getConnectionStatus: () => ({
      provider: "mailgun",
      providerConfigured: true,
      mailboxAddress: "test-inbox@mg.example.com",
      syncStatus: "ready",
      syncMessage: null,
    }),
    verifyWebhookSignature: () => true,
    normalizeWebhook: async () => null,
    listStoredMessages: async () => [
      {
        provider: "mailgun",
        providerEventId: "evt-sync-1",
        providerMessageId: "<provider-sync-1>",
        recipient: "test-inbox@mg.example.com",
        sender: "sender@example.com",
        fromHeader: "Sender <sender@example.com>",
        subject: "Synced subject",
        sourceMessageUrl: "https://storage.example/messages/sync-1",
        headers: { subject: "Synced subject" },
        receivedAt: new Date("2026-05-26T20:30:00.000Z"),
      },
    ],
    fetchStoredMessage: async (reference: { sourceMessageUrl: string }) => ({
      reference: {
        provider: "mailgun",
        providerEventId: "evt-sync-1",
        providerMessageId: "<provider-sync-1>",
        recipient: "test-inbox@mg.example.com",
        sender: "sender@example.com",
        fromHeader: "Sender <sender@example.com>",
        subject: "Synced subject",
        sourceMessageUrl: reference.sourceMessageUrl,
        headers: { subject: "Synced subject" },
        receivedAt: new Date("2026-05-26T20:30:00.000Z"),
      },
      parsedContent: { "body-plain": "Stored plain body", attachments: [] },
      rawMime: "RAW MIME BODY",
      bodyPlain: "Stored plain body",
      bodyHtml: null,
      strippedText: null,
      attachments: [],
      metadata: { source: "test" },
    }),
  }),
}));

afterEach(() => {
  rmSync(OBJECT_STORE_ROOT, { recursive: true, force: true });
  vi.resetModules();
});

describe("mail service", () => {
  it("syncs provider messages into app-owned records and blob storage", async () => {
    const { syncThirdPartyTestInbox, getThirdPartyMessageDetail } = await import("./service");

    const inbox = await syncThirdPartyTestInbox(10);
    expect(inbox.messages).toHaveLength(1);
    expect(inbox.mailbox?.address).toBe("test-inbox@mg.example.com");

    const detail = await getThirdPartyMessageDetail(inbox.messages[0]!.id);
    expect(detail.rawMime).toBe("RAW MIME BODY");
    expect(detail.parsedContent).toEqual({ "body-plain": "Stored plain body", attachments: [] });
    expect(detail.message.rawBlobKey).toBeTruthy();
    expect(detail.message.normalizedBlobKey).toBeTruthy();
  });
});

