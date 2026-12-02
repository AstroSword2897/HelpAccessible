import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  claimMailgunWebhookToken,
  extractMailgunEventData,
  resetMailgunWebhookTokensForTests,
  extractMailgunProviderMessageId,
  listMailgunStoredMessages,
  sendMailgunMessage,
  verifyMailgunWebhookSignature,
} from "./mailgun";
import { createHmac } from "crypto";
import { server as mswServer } from "../test/setup";
import { storage, type MemoryStorage } from "./storage";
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

    it("a failed ingestion releases the token claim, so the same signed retry is processed (not swallowed)", async () => {
      const id = `evt-retry-${Date.now()}`;
      const body = delivered(id);
      const spy = vi.spyOn(storage, "createEmailDeliveryEvent").mockRejectedValueOnce(new Error("transient db error"));
      await withRealSessionApp(registerMailRoutes, async ({ request }) => {
        expect((await request("POST", "/api/webhooks/mailgun/events", body)).status).toBe(500);
        const retry = await request("POST", "/api/webhooks/mailgun/events", body);
        expect(retry.status).toBe(200);
        expect(retry.json.duplicate).toBeUndefined();
      });
      spy.mockRestore();
      expect(await storage.createEmailDeliveryEvent({ provider: "mailgun", providerEventId: id, eventType: "delivered", payload: {} })).toBeUndefined();
    });

    it("a status update that failed after the event was stored is applied on the next attempt, and only once", async () => {
      const id = `evt-partial-${Date.now()}`;
      const providerMessageId = `msg-${id}@mg.example.test`;
      await storage.createEmailDelivery({ purpose: "test", recipient: "parent@example.test", subject: "s", providerMessageId, status: "queued" });
      const update = vi.spyOn(storage, "updateEmailDelivery");
      update.mockRejectedValueOnce(new Error("transient db error"));
      await withRealSessionApp(registerMailRoutes, async ({ request }) => {
        expect((await request("POST", "/api/webhooks/mailgun/events", delivered(id, { token: "tok-a" }))).status).toBe(500);
        expect((await storage.getEmailDeliveryByProviderMessageId(providerMessageId))?.status).toBe("queued");
        // Same provider event, new signed token (e.g. Mailgun retry): the stored event must not block the status update.
        expect((await request("POST", "/api/webhooks/mailgun/events", delivered(id, { token: "tok-b" }))).status).toBe(200);
        expect((await storage.getEmailDeliveryByProviderMessageId(providerMessageId))?.status).toBe("delivered");
        const calls = update.mock.calls.length;
        // A further re-signed duplicate is not newer than the delivery's latest event: no second update.
        expect((await request("POST", "/api/webhooks/mailgun/events", delivered(id, { token: "tok-c" }))).status).toBe(200);
        expect(update.mock.calls.length).toBe(calls);
      });
      update.mockRestore();
    });

    it("an event without an id gets a stable derived id, so a re-signed copy is stored once", async () => {
      const providerMessageId = `msg-noid-${Date.now()}@mg.example.test`;
      const timestamp = Math.floor(Date.now() / 1000);
      const noId = (token: string) => ({
        signature: { timestamp: String(timestamp), token, signature: sign(String(timestamp), token) },
        "event-data": { event: "delivered", recipient: "parent@example.test", timestamp, message: { headers: { "message-id": providerMessageId } } },
      });
      await withRealSessionApp(registerMailRoutes, async ({ request }) => {
        expect((await request("POST", "/api/webhooks/mailgun/events", noId("tok-1"))).status).toBe(200);
        await new Promise((r) => setTimeout(r, 15)); // a Date.now()-based id would differ here
        expect((await request("POST", "/api/webhooks/mailgun/events", noId("tok-2"))).status).toBe(200);
      });
      const stored = (storage as MemoryStorage).emailDeliveryEvents.filter((e) => e.providerMessageId === providerMessageId);
      expect(stored).toHaveLength(1);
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

describe("sendMailgunMessage keeps why Mailgun refused (MAIL-1)", () => {
  const send = () => sendMailgunMessage({ from: "AuXel <noreply@mg.example.com>", to: "parent@example.com", subject: "s", html: "<p>h</p>", text: "t" });

  beforeEach(() => {
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "mg.example.com";
  });
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("a plain-text refusal keeps the status and the text (sandbox and wrong-key refusals look like this)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Forbidden", { status: 403 }));
    const result = await send();
    expect(result).toMatchObject({ ok: false, failureReason: "provider_rejected", detail: "Mailgun HTTP 403: Forbidden" });
  });

  it("a JSON refusal keeps the status and Mailgun's message (a wrong region gives 'Domain not found')", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ message: "Domain not found" }), { status: 404 }));
    const result = await send();
    expect(result).toMatchObject({ ok: false, failureReason: "provider_rejected", detail: "Mailgun HTTP 404: Domain not found" });
  });

  it("the request carries a deadline, and a timeout is reported as request_failed", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" }));
    const result = await send();
    expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(result).toMatchObject({ ok: false, failureReason: "request_failed" });
  });

  it("an accepted message is unchanged", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "<m1@mg>", message: "Queued. Thank you." }), { status: 200 }));
    expect(await send()).toMatchObject({ ok: true, providerMessageId: "<m1@mg>", detail: "Queued. Thank you." });
  });
});

describe("sendMailgunMessage asks Mailgun not to track (docs/MAIL_DELIVERABILITY.md §2)", () => {
  beforeEach(() => {
    process.env.MAILGUN_API_KEY = "key-test";
    process.env.MAILGUN_DOMAIN = "mg.example.com";
  });
  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it("every send carries o:tracking, o:tracking-clicks and o:tracking-opens set to no", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "<m1@mg>" }), { status: 200 }));
    await sendMailgunMessage({ from: "AuXel <noreply@mg.example.com>", to: "parent@example.com", subject: "s", html: "<p>h</p>", text: "t" });
    const form = fetchSpy.mock.calls[0]?.[1]?.body as FormData;
    expect([form.get("o:tracking"), form.get("o:tracking-clicks"), form.get("o:tracking-opens")]).toEqual(["no", "no", "no"]);
  });
});
