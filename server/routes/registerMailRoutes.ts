import type { Express } from "express";
import { claimMailgunWebhookToken, mailgunWebhookToken, releaseMailgunWebhookToken } from "../mailgun";
import { createMailgunReceivingAdapter } from "../mail/providers/mailgunAdapter";
import {
  getThirdPartyMessageDetail,
  ingestThirdPartyWebhook,
  syncThirdPartyTestInbox,
} from "../mail/service";
import {
  requireAuth,
} from "./httpContext";
import { logger } from "../log";

/** Only `NODE_ENV=development` (the dev server); production, test and any other value: off. */
export function isTestInboxEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === "development";
}

export function registerMailRoutes(app: Express): void {
  const mailAdapter = createMailgunReceivingAdapter();
  app.post("/api/webhooks/mailgun/events", async (req, res) => {
    try {
      if (!mailAdapter.verifyWebhookSignature(req.body)) {
        return res.status(401).json({ message: "Invalid Mailgun signature" });
      }
      // A replayed (already seen) token is acknowledged without processing it again.
      const token = mailgunWebhookToken(req.body);
      if (!token || !(await claimMailgunWebhookToken(token))) {
        return res.json({ ok: true, duplicate: true });
      }
      let result: Awaited<ReturnType<typeof ingestThirdPartyWebhook>>;
      try {
        result = await ingestThirdPartyWebhook(req.body);
      } catch (error) {
        // Processing failed: give the claim back so Mailgun's retry of this same signed payload is handled.
        await releaseMailgunWebhookToken(token);
        throw error;
      }
      res.json({ ok: true, eventType: result.eventType, messageId: result.message?.id ?? null });
    } catch (error) {
      logger.error({ err: error }, "[mailgun webhook]");
      res.status(500).json({ message: "Mailgun webhook failed" });
    }
  });

  // The Test Inbox is a development tool (docs/INTEGRATION.md): it reads a shared Mailgun mailbox that
  // receives password-reset mail. Outside development the routes do not exist — hiding the page in the
  // client is not a boundary (AUDIT-2 AUX-AUD-02).
  if (!isTestInboxEnabled()) return;

  app.get("/api/email/test-inbox", async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const limit = Math.max(1, Math.min(100, Number(req.query.limit ?? 25)));
      const inbox = await syncThirdPartyTestInbox(limit);
      res.json({
        connection: inbox.connection,
        mailbox: inbox.mailbox,
        messages: inbox.messages,
        provider: inbox.status.provider,
        providerConfigured: inbox.status.providerConfigured,
        mailboxAddress: inbox.status.mailboxAddress,
        syncStatus: inbox.status.syncStatus,
        syncMessage: inbox.status.syncMessage,
      });
    } catch (error) {
      logger.error({ err: error }, "[test inbox list]");
      res.status(500).json({ message: "Could not load test inbox" });
    }
  });

  app.get("/api/email/test-inbox/:id", async (req, res) => {
    try {
      if (!requireAuth(req, res)) return;
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "Invalid message id" });
      }
      const detail = await getThirdPartyMessageDetail(id);
      const raw = req.query.raw === "1";
      if (raw) {
        if (!detail.rawMime) {
          return res.status(404).json({ message: "Raw MIME is not available for this message" });
        }
        res.type("message/rfc822").send(detail.rawMime);
        return;
      }
      res.json(detail);
    } catch (error) {
      if ((error as { status?: number }).status === 404) {
        return res.status(404).json({ message: error instanceof Error ? error.message : "Message not found" });
      }
      logger.error({ err: error }, "[test inbox read]");
      res.status(500).json({ message: "Could not retrieve stored message" });
    }
  });
}
