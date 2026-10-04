import { storage } from "../storage";
import { getObjectStore } from "../objectStore";
import { createMailgunReceivingAdapter } from "./providers/mailgunAdapter";
import type { MailConnectionStatus, MailFetchedAttachment, MailFetchedMessage } from "./providerTypes";
import type { InsertMailAttachment, MailAttachment, MailMessage, MailProviderConnection, Mailbox } from "@shared/schema";

const CURSOR_TYPE = "stored_messages";

function safeFilePart(value: string | null | undefined, fallback: string): string {
  return (value ?? fallback).replace(/[^A-Za-z0-9._-]+/g, "-");
}

async function ensureTestInboxResources(): Promise<{
  status: MailConnectionStatus;
  connection: MailProviderConnection | null;
  mailbox: Mailbox | null;
}> {
  const adapter = createMailgunReceivingAdapter();
  const status = adapter.getConnectionStatus();
  const connection = await storage.upsertMailProviderConnection({
    provider: "mailgun",
    displayName: "Mailgun test inbox",
    mailboxAddress: status.mailboxAddress,
    inboundWebhookPath: "/api/webhooks/mailgun/events",
    status: status.providerConfigured ? "active" : "misconfigured",
    visibilityScope: "global",
    config: {
      mailboxAddress: status.mailboxAddress,
      providerConfigured: status.providerConfigured,
    },
    lastError: status.syncMessage,
    lastSyncedAt: null,
  });

  if (!status.mailboxAddress) {
    return { status, connection, mailbox: null };
  }

  const mailbox = await storage.upsertMailbox({
    connectionId: connection.id,
    role: "test_inbox",
    address: status.mailboxAddress,
    displayName: "Mailgun test inbox",
    visibilityScope: "global",
    isActive: true,
  });

  return { status, connection, mailbox };
}

async function persistAttachments(messageId: number, attachments: MailFetchedAttachment[]): Promise<MailAttachment[]> {
  const objectStore = getObjectStore();
  const records: InsertMailAttachment[] = [];

  for (let index = 0; index < attachments.length; index += 1) {
    const attachment = attachments[index];
    let blobKey: string | null = null;
    if (attachment.body) {
      blobKey = `mail/messages/${messageId}/attachments/${index + 1}-${safeFilePart(attachment.fileName, "attachment.bin")}`;
      await objectStore.putObject({
        key: blobKey,
        body: attachment.body,
        contentType: attachment.contentType ?? "application/octet-stream",
      });
    }
    records.push({
      messageId,
      fileName: attachment.fileName,
      contentType: attachment.contentType,
      sizeBytes: attachment.sizeBytes ?? (attachment.body ? attachment.body.length : null),
      contentId: attachment.contentId,
      blobKey,
      metadata: attachment.metadata,
    });
  }

  return storage.replaceMailAttachments(messageId, records);
}

async function persistFetchedMessage(
  connection: MailProviderConnection,
  mailbox: Mailbox,
  fetchedMessage: MailFetchedMessage,
): Promise<MailMessage> {
  const objectStore = getObjectStore();
  const baseMessage = await storage.upsertMailMessage({
    connectionId: connection.id,
    mailboxId: mailbox.id,
    provider: "mailgun",
    direction: "inbound",
    providerEventId: fetchedMessage.reference.providerEventId,
    providerMessageId: fetchedMessage.reference.providerMessageId,
    sourceMessageUrl: fetchedMessage.reference.sourceMessageUrl,
    subject: fetchedMessage.reference.subject,
    sender: fetchedMessage.reference.sender,
    fromHeader: fetchedMessage.reference.fromHeader,
    recipient: fetchedMessage.reference.recipient,
    headers: fetchedMessage.reference.headers,
    bodyPlain: fetchedMessage.bodyPlain,
    bodyHtml: fetchedMessage.bodyHtml,
    strippedText: fetchedMessage.strippedText,
    rawBlobKey: null,
    normalizedBlobKey: null,
    metadata: fetchedMessage.metadata,
    receivedAt: fetchedMessage.reference.receivedAt,
  });

  let rawBlobKey: string | null = baseMessage.rawBlobKey ?? null;
  if (fetchedMessage.rawMime) {
    rawBlobKey = `mail/messages/${baseMessage.id}/raw.eml`;
    await objectStore.putObject({
      key: rawBlobKey,
      body: fetchedMessage.rawMime,
      contentType: "message/rfc822",
    });
  }

  let normalizedBlobKey: string | null = baseMessage.normalizedBlobKey ?? null;
  normalizedBlobKey = `mail/messages/${baseMessage.id}/normalized.json`;
  await objectStore.putObject({
    key: normalizedBlobKey,
    body: JSON.stringify(fetchedMessage.parsedContent ?? {}, null, 2),
    contentType: "application/json",
  });

  const updatedMessage = await storage.upsertMailMessage({
    connectionId: baseMessage.connectionId,
    mailboxId: baseMessage.mailboxId,
    provider: baseMessage.provider,
    direction: baseMessage.direction,
    providerEventId: baseMessage.providerEventId,
    providerMessageId: baseMessage.providerMessageId,
    sourceMessageUrl: baseMessage.sourceMessageUrl,
    subject: baseMessage.subject,
    sender: baseMessage.sender,
    fromHeader: baseMessage.fromHeader,
    recipient: baseMessage.recipient,
    headers: baseMessage.headers,
    bodyPlain: fetchedMessage.bodyPlain,
    bodyHtml: fetchedMessage.bodyHtml,
    strippedText: fetchedMessage.strippedText,
    rawBlobKey,
    normalizedBlobKey,
    metadata: fetchedMessage.metadata,
    receivedAt: baseMessage.receivedAt,
  });

  await persistAttachments(updatedMessage.id, fetchedMessage.attachments);
  return updatedMessage;
}

async function recordDeliveryEvent(event: Awaited<ReturnType<ReturnType<typeof createMailgunReceivingAdapter>["normalizeWebhook"]>>) {
  if (!event) return;
  const existingDelivery = event.event.providerMessageId
    ? await storage.getEmailDeliveryByProviderMessageId(event.event.providerMessageId)
    : undefined;
  const created = await storage.createEmailDeliveryEvent({
    deliveryId: existingDelivery?.id ?? null,
    provider: "mailgun",
    providerEventId: event.event.providerEventId,
    providerMessageId: event.event.providerMessageId,
    eventType: event.event.eventType,
    recipient: event.event.recipient,
    severity: event.event.severity,
    payload: event.event.payload,
    occurredAt: event.event.occurredAt,
  });
  // An already-stored provider event is not applied again unless it is strictly newer than what the
  // delivery already reflects. That keeps a re-signed old event from rolling a status back, while a
  // retry after a failed status update (event stored, delivery not yet updated) still completes it.
  const occurredAt = event.event.occurredAt ?? null;
  const isNewerThanDelivery =
    !existingDelivery?.latestEventAt || (occurredAt !== null && occurredAt.getTime() > existingDelivery.latestEventAt.getTime());
  if (!created && !isNewerThanDelivery) return;

  if (existingDelivery) {
    await storage.updateEmailDelivery(existingDelivery.id, {
      status: event.event.eventType,
      failureReason:
        event.event.eventType === "failed" ||
        event.event.eventType === "rejected" ||
        event.event.eventType === "bounced" ||
        event.event.eventType === "complained"
          ? event.event.eventType
          : null,
      detail: event.event.detail ?? existingDelivery.detail,
      latestEventAt: event.event.occurredAt ?? new Date(),
    });
  }
}

export async function syncThirdPartyTestInbox(limit = 25): Promise<{
  status: MailConnectionStatus;
  connection: MailProviderConnection | null;
  mailbox: Mailbox | null;
  messages: MailMessage[];
}> {
  const adapter = createMailgunReceivingAdapter();
  const resources = await ensureTestInboxResources();
  if (!resources.connection || !resources.mailbox || resources.status.syncStatus !== "ready") {
    return { ...resources, messages: [] };
  }

  try {
    const references = await adapter.listStoredMessages(limit);
    for (const reference of references) {
      const existing = await storage.getMailMessageBySourceUrl(reference.sourceMessageUrl);
      if (existing?.rawBlobKey && existing.normalizedBlobKey) {
        continue;
      }
      const fetchedMessage = await adapter.fetchStoredMessage(reference);
      await persistFetchedMessage(resources.connection, resources.mailbox, fetchedMessage);
    }

    await storage.upsertMailSyncCursor({
      connectionId: resources.connection.id,
      mailboxId: resources.mailbox.id,
      cursorType: CURSOR_TYPE,
      cursorValue: new Date().toISOString(),
      syncStatus: "success",
      lastSyncedAt: new Date(),
      lastError: null,
    });

    await storage.upsertMailProviderConnection({
      userId: resources.connection.userId,
      provider: resources.connection.provider,
      displayName: resources.connection.displayName,
      externalId: resources.connection.externalId,
      mailboxAddress: resources.connection.mailboxAddress,
      inboundWebhookPath: resources.connection.inboundWebhookPath,
      status: "active",
      visibilityScope: resources.connection.visibilityScope,
      config: resources.connection.config ?? undefined,
      lastSyncedAt: new Date(),
      lastError: null,
    });

    const messages = await storage.listMailMessages(resources.mailbox.id, limit);
    return { ...resources, messages };
  } catch (error) {
    await storage.upsertMailSyncCursor({
      connectionId: resources.connection.id,
      mailboxId: resources.mailbox.id,
      cursorType: CURSOR_TYPE,
      cursorValue: new Date().toISOString(),
      syncStatus: "error",
      lastSyncedAt: new Date(),
      lastError: error instanceof Error ? error.message : "Could not sync provider inbox.",
    });
    return {
      ...resources,
      status: {
        ...resources.status,
        syncStatus: "sync_error",
        syncMessage: error instanceof Error ? error.message : "Could not sync provider inbox.",
      },
      messages: await storage.listMailMessages(resources.mailbox.id, limit),
    };
  }
}

export async function ingestThirdPartyWebhook(payload: unknown): Promise<{
  eventType: string;
  message: MailMessage | null;
}> {
  const adapter = createMailgunReceivingAdapter();
  const normalized = await adapter.normalizeWebhook(payload);
  if (!normalized) {
    throw new Error("Missing Mailgun event payload");
  }
  await recordDeliveryEvent(normalized);
  if (normalized.kind !== "stored_message") {
    return { eventType: normalized.event.eventType, message: null };
  }

  const resources = await ensureTestInboxResources();
  if (!resources.connection || !resources.mailbox) {
    return { eventType: normalized.event.eventType, message: null };
  }
  const message = await persistFetchedMessage(resources.connection, resources.mailbox, normalized.storedMessage);
  await storage.upsertMailSyncCursor({
    connectionId: resources.connection.id,
    mailboxId: resources.mailbox.id,
    cursorType: CURSOR_TYPE,
    cursorValue: normalized.event.providerEventId,
    syncStatus: "success",
    lastSyncedAt: new Date(),
    lastError: null,
  });
  return { eventType: normalized.event.eventType, message };
}

export async function getThirdPartyMessageDetail(id: number): Promise<{
  message: MailMessage;
  attachments: MailAttachment[];
  parsedContent: unknown | null;
  rawMime: string | null;
}> {
  const message = await storage.getMailMessage(id);
  if (!message) {
    throw Object.assign(new Error("Message not found"), { status: 404 });
  }
  // Only the test inbox is readable here; ids from any other mailbox look like missing messages.
  const mailbox = await storage.getMailbox(message.mailboxId);
  if (!mailbox || mailbox.role !== "test_inbox") {
    throw Object.assign(new Error("Message not found"), { status: 404 });
  }
  const objectStore = getObjectStore();
  const [parsedObject, rawObject, attachments] = await Promise.all([
    message.normalizedBlobKey ? objectStore.getObject(message.normalizedBlobKey) : Promise.resolve(null),
    message.rawBlobKey ? objectStore.getObject(message.rawBlobKey) : Promise.resolve(null),
    storage.listMailAttachments(message.id),
  ]);

  let parsedContent: unknown | null = null;
  if (parsedObject) {
    try {
      parsedContent = JSON.parse(parsedObject.body.toString("utf8"));
    } catch {
      parsedContent = null;
    }
  }

  return {
    message,
    attachments,
    parsedContent,
    rawMime: rawObject ? rawObject.body.toString("utf8") : null,
  };
}

