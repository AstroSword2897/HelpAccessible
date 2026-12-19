/** @vitest-environment node */
// V1-REQ-1 (A-19, owner decision 2026-12-19): the Test Inbox is removed from every environment. Its routes do
// not exist anywhere, even for a signed-in account with mail already stored; the Mailgun webhook stays.
// Before: development-only (AUDIT-2 AUX-AUD-02). docs/backlog/V1-REQ-1-ai-analysis-rag-mail-required.md §4
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage } from "../storage";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerMailRoutes } from "./registerMailRoutes";

async function seedMessage(role: "test_inbox") {
  const connection = await storage.upsertMailProviderConnection({
    provider: "mailgun",
    displayName: `Mailgun ${role}`,
    mailboxAddress: `${role}@example.test`,
    inboundWebhookPath: "/api/webhooks/mailgun/events",
    status: "active",
    visibilityScope: "global",
    config: {},
    lastError: null,
    lastSyncedAt: null,
  });
  const mailbox = await storage.upsertMailbox({
    connectionId: connection.id,
    role,
    address: `${role}@example.test`,
    displayName: role,
    visibilityScope: "global",
    isActive: true,
  });
  return storage.upsertMailMessage({
    connectionId: connection.id,
    mailboxId: mailbox.id,
    recipient: `${role}@example.test`,
    subject: `reset code for ${role}`,
    bodyPlain: "body",
  });
}

async function withEnv(nodeEnv: string, run: () => Promise<void>) {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = nodeEnv;
  try {
    await run();
  } finally {
    process.env.NODE_ENV = prev;
  }
}

describe("Test Inbox is removed (A-19)", () => {
  beforeAll(() => {
    mswServer.close();
    for (const k of ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAILGUN_TEST_INBOX_RECIPIENT", "MAILGUN_WEBHOOK_SIGNING_KEY"]) delete process.env[k];
  });
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

  for (const env of ["development", "production", "test", "staging"]) {
    it(`${env}: the routes do not exist, even for a signed-in account with stored mail`, async () => {
      const message = await seedMessage("test_inbox");
      const user = await storage.createUser({ email: `inbox-${env}-${Date.now()}@example.test`, passwordHash: "x", name: "U" });
      await withEnv(env, () =>
        withRealSessionApp(registerMailRoutes, async ({ request, loginAs }) => {
          const cookie = await loginAs(user);
          for (const path of ["/api/email/test-inbox", `/api/email/test-inbox/${message.id}`, `/api/email/test-inbox/${message.id}?raw=1`]) {
            expect((await request("GET", path, undefined, cookie)).status, `${env} ${path}`).toBe(404);
          }
        }),
      );
    });
  }

  for (const env of ["development", "production"]) {
    it(`${env}: the Mailgun webhook stays registered (signature still enforced)`, async () => {
      await withEnv(env, () =>
        withRealSessionApp(registerMailRoutes, async ({ request }) => {
          expect((await request("POST", "/api/webhooks/mailgun/events", { signature: {} })).status).toBe(401);
        }),
      );
    });
  }
});
