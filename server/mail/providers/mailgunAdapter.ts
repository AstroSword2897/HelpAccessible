import { createHash } from "node:crypto";
import {
  extractMailgunEventData,
  extractMailgunProviderMessageId,
  getMailgunTestInboxRecipient,
  isMailgunConfigured,
  listMailgunStoredMessages,
  retrieveMailgunStoredAsset,
  retrieveMailgunStoredMessage,
  verifyMailgunWebhookSignature,
  type MailgunEventData,
} from "../../mailgun";
import type {
  MailConnectionStatus,
  MailFetchedAttachment,
  MailFetchedMessage,
  MailReceivingAdapter,
  MailStoredMessageReference,
  MailWebhookDeliveryEvent,
  MailWebhookEnvelope,
} from "../providerTypes";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function firstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

function firstNumber(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function extractBodyFields(content: unknown): {
  bodyPlain: string | null;
  bodyHtml: string | null;
  strippedText: string | null;
} {
  const record = asRecord(content) ?? {};
  const nestedMessage = asRecord(record.message) ?? {};
  return {
    bodyPlain: firstString(record, ["body-plain", "bodyPlain", "text"]) ?? firstString(nestedMessage, ["body-plain", "text"]),
    bodyHtml: firstString(record, ["body-html", "bodyHtml", "html"]) ?? firstString(nestedMessage, ["body-html", "html"]),
    strippedText:
      firstString(record, ["stripped-text", "strippedText"]) ??
      firstString(nestedMessage, ["stripped-text", "strippedText"]),
  };
}

function attachmentDownloadUrl(attachment: Record<string, unknown>): string | null {
  return firstString(attachment, ["url", "download-url", "href", "downloadUrl"]);
}

function attachmentMetadata(attachment: Record<string, unknown>): Omit<MailFetchedAttachment, "body"> {
  return {
    fileName: firstString(attachment, ["filename", "name"]),
    contentType: firstString(attachment, ["content-type", "contentType", "mimeType"]),
    sizeBytes: firstNumber(attachment, ["size", "size-bytes", "sizeBytes"]),
    contentId: firstString(attachment, ["content-id", "contentId"]),
    downloadUrl: attachmentDownloadUrl(attachment),
    metadata: attachment,
  };
}

async function normalizeAttachments(content: unknown): Promise<MailFetchedAttachment[]> {
  const record = asRecord(content) ?? {};
  const rawAttachments = [record.attachments, record["attachment-info"]].find(Array.isArray) as unknown[] | undefined;
  if (!rawAttachments) return [];

  const attachments: MailFetchedAttachment[] = [];
  for (const rawAttachment of rawAttachments) {
    const attachment = asRecord(rawAttachment);
    if (!attachment) continue;
    const base = attachmentMetadata(attachment);
    let body: Buffer | null = null;
    if (base.downloadUrl) {
      try {
        const downloaded = await retrieveMailgunStoredAsset(base.downloadUrl);
        body = downloaded.body;
        if (!base.contentType && downloaded.contentType) {
          base.contentType = downloaded.contentType;
        }
      } catch {
        body = null;
      }
    }
    attachments.push({ ...base, body });
  }
  return attachments;
}

function toStoredReference(item: Awaited<ReturnType<typeof listMailgunStoredMessages>>[number]): MailStoredMessageReference {
  return {
    provider: "mailgun",
    providerEventId: item.providerEventId,
    providerMessageId: item.providerMessageId,
    recipient: item.recipient,
    sender: item.sender,
    fromHeader: item.fromHeader,
    subject: item.subject,
    sourceMessageUrl: item.messageUrl,
    headers: item.headers,
    receivedAt: item.receivedAt,
  };
}

/** Same payload -> same id, so a re-signed or re-delivered copy of an id-less event is still a duplicate. */
function derivedProviderEventId(eventData: MailgunEventData): string {
  const canonical = JSON.stringify(eventData, (_key, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1)))
      : value,
  );
  return `mailgun:derived:${createHash("sha256").update(canonical).digest("hex").slice(0, 32)}`;
}

function normalizeWebhookEvent(eventData: MailgunEventData): MailWebhookDeliveryEvent | null {
  if (!eventData.event) return null;
  const deliveryStatus = asRecord(eventData["delivery-status"]);
  return {
    provider: "mailgun",
    providerEventId: eventData.id ?? derivedProviderEventId(eventData),
    providerMessageId: extractMailgunProviderMessageId(eventData),
    eventType: eventData.event,
    recipient: typeof eventData.recipient === "string" ? eventData.recipient : null,
    severity: typeof eventData.severity === "string" ? eventData.severity : null,
    payload: eventData as Record<string, unknown>,
    occurredAt:
      eventData.timestamp != null && !Number.isNaN(Number(eventData.timestamp))
        ? new Date(Number(eventData.timestamp) * 1000)
        : null,
    detail: typeof deliveryStatus?.description === "string" ? deliveryStatus.description : null,
  };
}

export function createMailgunReceivingAdapter(): MailReceivingAdapter {
  return {
    provider: "mailgun",

    getConnectionStatus(): MailConnectionStatus {
      const mailboxAddress = getMailgunTestInboxRecipient();
      if (!isMailgunConfigured()) {
        return {
          provider: "mailgun",
          providerConfigured: false,
          mailboxAddress,
          syncStatus: "provider_not_configured",
          syncMessage: "Mailgun API credentials are not configured on the server.",
        };
      }
      if (!mailboxAddress) {
        return {
          provider: "mailgun",
          providerConfigured: true,
          mailboxAddress,
          syncStatus: "mailbox_not_configured",
          syncMessage: "MAILGUN_TEST_INBOX_RECIPIENT is not configured on the server.",
        };
      }
      return {
        provider: "mailgun",
        providerConfigured: true,
        mailboxAddress,
        syncStatus: "ready",
        syncMessage: null,
      };
    },

    verifyWebhookSignature(payload: unknown): boolean {
      return verifyMailgunWebhookSignature(payload);
    },

    async normalizeWebhook(payload: unknown): Promise<MailWebhookEnvelope | null> {
      const eventData = extractMailgunEventData(payload);
      if (!eventData?.event) return null;
      const event = normalizeWebhookEvent(eventData);
      if (!event) return null;
      // Only mail for the configured operator test inbox is fetched and kept. Fails closed: with no
      // recipient configured nothing is kept, because the inbox is outside account deletion (S3-4).
      const mailboxAddress = getMailgunTestInboxRecipient();
      if (
        event.eventType === "stored" &&
        eventData.storage?.url &&
        event.recipient &&
        mailboxAddress &&
        event.recipient.toLowerCase() === mailboxAddress
      ) {
        const storedMessage = await this.fetchStoredMessage({
          provider: "mailgun",
          providerEventId: event.providerEventId,
          providerMessageId: event.providerMessageId,
          recipient: event.recipient,
          sender: typeof eventData.sender === "string" ? eventData.sender : null,
          fromHeader:
            typeof eventData.from === "string"
              ? eventData.from
              : typeof eventData.message?.headers?.from === "string"
                ? eventData.message.headers.from
                : null,
          subject:
            typeof eventData.subject === "string"
              ? eventData.subject
              : typeof eventData.message?.headers?.subject === "string"
                ? eventData.message.headers.subject
                : null,
          sourceMessageUrl: eventData.storage.url,
          headers: eventData.message?.headers ?? null,
          receivedAt: event.occurredAt,
        });
        return {
          kind: "stored_message",
          event,
          storedMessage,
        };
      }

      return {
        kind: "delivery_event",
        event,
        storedMessage: null,
      };
    },

    async listStoredMessages(limit: number): Promise<MailStoredMessageReference[]> {
      const items = await listMailgunStoredMessages(limit);
      return items.map(toStoredReference);
    },

    async fetchStoredMessage(reference: MailStoredMessageReference): Promise<MailFetchedMessage> {
      const parsedContent = await retrieveMailgunStoredMessage(reference.sourceMessageUrl, false);
      const rawMimeContent = await retrieveMailgunStoredMessage(reference.sourceMessageUrl, true);
      const { bodyPlain, bodyHtml, strippedText } = extractBodyFields(parsedContent);
      const attachments = await normalizeAttachments(parsedContent);
      return {
        reference,
        parsedContent,
        rawMime:
          typeof rawMimeContent === "string" ? rawMimeContent : JSON.stringify(rawMimeContent, null, 2),
        bodyPlain,
        bodyHtml,
        strippedText,
        attachments,
        metadata: asRecord(parsedContent),
      };
    },
  };
}

