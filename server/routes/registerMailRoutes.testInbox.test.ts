/** @vitest-environment node */
// AUDIT-2 AUX-AUD-02: the Mailgun Test Inbox is a development tool. Outside NODE_ENV=development its
// routes must not exist — the client hiding the page (DashboardLayout `import.meta.env.DEV`) is not
// a security boundary. In development, detail reads are scoped to the test_inbox mailbox.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { server as mswServer } from "../../test/setup";
import { storage } from "../storage";
import { withRealSessionApp } from "./childModeTestHarness";
import { registerMailRoutes } from "./registerMailRoutes";

async function seedMessage(role: "test_inbox" | "support") {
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

describe("Test Inbox is development-only (AUX-AUD-02)", () => {
  beforeAll(() => {
    mswServer.close();
    for (const k of ["MAILGUN_API_KEY", "MAILGUN_DOMAIN", "MAILGUN_TEST_INBOX_RECIPIENT", "MAILGUN_WEBHOOK_SIGNING_KEY"]) delete process.env[k];
  });
  afterAll(() => mswServer.listen({ onUnhandledRequest: "error" }));

  for (const env of ["production", "test", "staging"]) {
    it(`${env}: the routes do not exist, even for a signed-in account`, async () => {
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

  it("production: the Mailgun webhook stays registered (signature still enforced)", async () => {
    await withEnv("production", () =>
      withRealSessionApp(registerMailRoutes, async ({ request }) => {
        expect((await request("POST", "/api/webhooks/mailgun/events", { signature: {} })).status).toBe(401);
      }),
    );
  });

  it("development: anonymous 401, signed-in reads test-inbox mail, other mailboxes are 404", async () => {
    const inboxMessage = await seedMessage("test_inbox");
    const supportMessage = await seedMessage("support");
    const user = await storage.createUser({ email: `inbox-dev-${Date.now()}@example.test`, passwordHash: "x", name: "Dev" });
    await withEnv("development", () =>
      withRealSessionApp(registerMailRoutes, async ({ request, loginAs }) => {
        expect((await request("GET", `/api/email/test-inbox/${inboxMessage.id}`)).status).toBe(401);
        const cookie = await loginAs(user);
        const ok = await request("GET", `/api/email/test-inbox/${inboxMessage.id}`, undefined, cookie);
        expect(ok.status).toBe(200);
        expect((ok.json.message as { subject?: string }).subject).toBe("reset code for test_inbox");
        expect((await request("GET", `/api/email/test-inbox/${supportMessage.id}`, undefined, cookie)).status).toBe(404);
      }),
    );
  });
});
