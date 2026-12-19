// V1-REQ-1 (A-19, owner decision 2026-12-19): the Test Inbox is removed, so AuXel never fetches or keeps mail it
// receives. The webhook still turns every Mailgun event, "stored" included, into a delivery event (MAIL-1).
// docs/backlog/V1-REQ-1-ai-analysis-rag-mail-required.md §4
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMailgunReceivingAdapter } from "./mailgunAdapter";

vi.mock("../../mailgun", () => ({
  isMailgunConfigured: vi.fn(() => true),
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

const fetchSpy = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", fetchSpy);
  // The removed setting, set as an old deployment might still have it: it must change nothing.
  vi.stubEnv("MAILGUN_TEST_INBOX_RECIPIENT", "test-inbox@mg.example.com");
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const storedFor = (recipient: string) => ({
  "event-data": {
    id: "evt-2",
    event: "stored",
    recipient,
    timestamp: 1_779_826_000,
    storage: { url: "https://storage.example/messages/2" },
    message: { headers: { "message-id": "<provider-2>", subject: "Your reset code" } },
  },
});

describe("Mailgun receiving adapter after the Test Inbox removal (A-19)", () => {
  it("offers no way to list or fetch received mail", () => {
    const adapter = createMailgunReceivingAdapter() as unknown as Record<string, unknown>;
    expect(adapter).not.toHaveProperty("listStoredMessages");
    expect(adapter).not.toHaveProperty("fetchStoredMessage");
    expect(adapter).not.toHaveProperty("getConnectionStatus");
  });

  it.each(["test-inbox@mg.example.com", "caregiver@example.com"])(
    "a stored event for %s is a delivery event, and the message is never fetched",
    async (recipient) => {
      const normalized = await createMailgunReceivingAdapter().normalizeWebhook(storedFor(recipient));

      expect(normalized).toEqual({
        kind: "delivery_event",
        event: expect.objectContaining({ eventType: "stored", providerEventId: "evt-2", providerMessageId: "<provider-2>" }),
      });
      expect(normalized).not.toHaveProperty("storedMessage");
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it("a delivery failure is still normalized with its reason", async () => {
    const normalized = await createMailgunReceivingAdapter().normalizeWebhook({
      "event-data": {
        id: "evt-3",
        event: "failed",
        recipient: "caregiver@example.com",
        timestamp: 1_779_826_000,
        "delivery-status": { description: "Mailbox full" },
        message: { headers: { "message-id": "<provider-3>" } },
      },
    });

    expect(normalized?.kind).toBe("delivery_event");
    expect(normalized?.event).toMatchObject({ eventType: "failed", detail: "Mailbox full" });
  });

  it("an event without event data is ignored", async () => {
    expect(await createMailgunReceivingAdapter().normalizeWebhook({})).toBeNull();
  });
});
