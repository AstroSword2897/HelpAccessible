import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  extractMailgunEventData,
  extractMailgunProviderMessageId,
  listMailgunStoredMessages,
  verifyMailgunWebhookSignature,
} from "./mailgun";
import { createHmac } from "crypto";

const originalEnv = { ...process.env };

describe("mailgun integration helpers", () => {
  beforeEach(() => {
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "mg.example.com";
    process.env.MAILGUN_WEBHOOK_SIGNING_KEY = "signing-key";
    process.env.MAILGUN_TEST_INBOX_RECIPIENT = "test-inbox@mg.example.com";
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("verifies Mailgun webhook signatures from timestamp and token", () => {
    const timestamp = "1770146798";
    const token = "token-123";
    const signature = createHmac("sha256", "signing-key").update(`${timestamp}${token}`).digest("hex");

    expect(
      verifyMailgunWebhookSignature({
        signature: { timestamp, token, signature },
        "event-data": { event: "delivered" },
      }),
    ).toBe(true);

    expect(
      verifyMailgunWebhookSignature({
        signature: { timestamp, token, signature: "bad-signature" },
        "event-data": { event: "delivered" },
      }),
    ).toBe(false);
  });

  it("maps stored events and filters them to the configured test inbox recipient", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          items: [
            {
              "event-data": {
                id: "evt-test-1",
                event: "stored",
                recipient: "test-inbox@mg.example.com",
                sender: "sender@example.com",
                timestamp: 1770146798,
                storage: {
                  url: "https://storage-us-east4.api.mailgun.net/v3/domains/mg.example.com/messages/abc",
                },
                message: {
                  headers: {
                    "message-id": "<mailgun-message-id-1>",
                    from: "Sender <sender@example.com>",
                    subject: "Stored test message",
                  },
                },
              },
            },
            {
              "event-data": {
                id: "evt-test-2",
                event: "stored",
                recipient: "other@mg.example.com",
                storage: {
                  url: "https://storage-us-east4.api.mailgun.net/v3/domains/mg.example.com/messages/ignored",
                },
                message: { headers: {} },
              },
            },
          ],
        }),
      }),
    );

    const messages = await listMailgunStoredMessages(10);

    expect(messages).toHaveLength(1);
    expect(messages[0]?.recipient).toBe("test-inbox@mg.example.com");
    expect(messages[0]?.providerEventId).toBe("evt-test-1");
    expect(messages[0]?.providerMessageId).toBe("<mailgun-message-id-1>");
    expect(messages[0]?.subject).toBe("Stored test message");
  });

  it("extracts event data and provider message id from webhook payloads", () => {
    const payload = {
      "event-data": {
        event: "accepted",
        message: {
          headers: {
            "message-id": "<mailgun-message-id-2>",
          },
        },
      },
    };

    const eventData = extractMailgunEventData(payload);
    expect(eventData?.event).toBe("accepted");
    expect(extractMailgunProviderMessageId(eventData ?? {})).toBe("<mailgun-message-id-2>");
  });
});
