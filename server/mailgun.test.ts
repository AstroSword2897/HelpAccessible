import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimMailgunWebhookToken,
  extractMailgunEventData,
  resetMailgunWebhookTokensForTests,
  extractMailgunProviderMessageId,
  listMailgunStoredMessages,
  verifyMailgunWebhookSignature,
} from "./mailgun";
import { createHmac } from "crypto";
import { server as mswServer } from "../test/setup";
import { storage } from "./storage";
import { withRealSessionApp } from "./routes/childModeTestHarness";
import { registerMailRoutes } from "./routes/registerMailRoutes";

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
    const timestamp = String(Math.floor(Date.now() / 1000));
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

describe("Mailgun webhook freshness and replay (AUDIT-2 AUX-AUD-06)", () => {
  const sign = (timestamp: string, token: string) =>
    createHmac("sha256", "signing-key").update(`${timestamp}${token}`).digest("hex");
  const payload = (timestamp: string, token: string) => ({
    signature: { timestamp, token, signature: sign(timestamp, token) },
    "event-data": { event: "delivered" },
  });
  beforeEach(() => {
    process.env.MAILGUN_WEBHOOK_SIGNING_KEY = "signing-key";
  });
  afterEach(() => {
    process.env = { ...originalEnv };
    resetMailgunWebhookTokensForTests();
  });

  it("rejects a correctly signed payload whose timestamp is outside the 5-minute window", () => {
    const now = Date.UTC(2026, 9, 4, 12, 0, 0);
    const at = (offsetSec: number) => String(Math.floor(now / 1000) + offsetSec);
    expect(verifyMailgunWebhookSignature(payload(at(0), "t1"), now)).toBe(true);
    expect(verifyMailgunWebhookSignature(payload(at(-299), "t2"), now)).toBe(true);
    expect(verifyMailgunWebhookSignature(payload(at(-301), "t3"), now)).toBe(false);
    expect(verifyMailgunWebhookSignature(payload(at(301), "t4"), now)).toBe(false);
    expect(verifyMailgunWebhookSignature(payload("not-a-number", "t5"), now)).toBe(false);
  });

  it("lets each webhook token be claimed once", async () => {
    expect(await claimMailgunWebhookToken("token-a")).toBe(true);
    expect(await claimMailgunWebhookToken("token-a")).toBe(false);
    expect(await claimMailgunWebhookToken("token-b")).toBe(true);
  });

  describe("POST /api/webhooks/mailgun/events", () => {
    const delivered = (eventId: string, opts: { token?: string; timestamp?: number } = {}) => {
      const timestamp = String(opts.timestamp ?? Math.floor(Date.now() / 1000));
      const token = opts.token ?? `tok-${eventId}`;
      return {
        signature: { timestamp, token, signature: sign(timestamp, token) },
        "event-data": {
          id: eventId,
          event: "delivered",
          recipient: "parent@example.test",
          timestamp: Number(timestamp),
          message: { headers: { "message-id": `msg-${eventId}@mg.example.test` } },
        },
      };
    };
    beforeEach(() => mswServer.close());
    afterEach(() => mswServer.listen({ onUnhandledRequest: "error" }));

    it("processes a fresh webhook once and answers an exact replay with 200 duplicate", async () => {
      await withRealSessionApp(registerMailRoutes, async ({ request }) => {
        const body = delivered(`evt-replay-${Date.now()}`);
        const first = await request("POST", "/api/webhooks/mailgun/events", body);
        expect(first.status).toBe(200);
        expect(first.json.duplicate).toBeUndefined();
        const replay = await request("POST", "/api/webhooks/mailgun/events", body);
        expect(replay.status).toBe(200);
        expect(replay.json.duplicate).toBe(true);
      });
    });

    it("rejects a correctly signed but stale webhook with 401", async () => {
      await withRealSessionApp(registerMailRoutes, async ({ request }) => {
        const stale = delivered(`evt-stale-${Date.now()}`, { timestamp: Math.floor(Date.now() / 1000) - 3600 });
        expect((await request("POST", "/api/webhooks/mailgun/events", stale)).status).toBe(401);
      });
    });

    it("stores a provider event once: a new token cannot re-apply an old event", async () => {
      const id = `evt-dupe-${Date.now()}`;
      await withRealSessionApp(registerMailRoutes, async ({ request }) => {
        expect((await request("POST", "/api/webhooks/mailgun/events", delivered(id, { token: "tok-1" }))).status).toBe(200);
        expect((await request("POST", "/api/webhooks/mailgun/events", delivered(id, { token: "tok-2" }))).status).toBe(200);
      });
      expect(await storage.createEmailDeliveryEvent({ provider: "mailgun", providerEventId: id, eventType: "delivered", payload: {} })).toBeUndefined();
    });
  });
});
