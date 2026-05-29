export type MailInboxSyncStatus = "ready" | "provider_not_configured" | "mailbox_not_configured" | "sync_error";

export type MailConnectionStatus = {
  provider: string;
  providerConfigured: boolean;
  mailboxAddress: string | null;
  syncStatus: MailInboxSyncStatus;
  syncMessage: string | null;
};

export type MailStoredMessageReference = {
  provider: string;
  providerEventId: string | null;
  providerMessageId: string | null;
  recipient: string;
  sender: string | null;
  fromHeader: string | null;
  subject: string | null;
  sourceMessageUrl: string;
  headers: Record<string, unknown> | null;
  receivedAt: Date | null;
};

export type MailFetchedAttachment = {
  fileName: string | null;
  contentType: string | null;
  sizeBytes: number | null;
  contentId: string | null;
  downloadUrl: string | null;
  body: Buffer | null;
  metadata: Record<string, unknown> | null;
};

export type MailFetchedMessage = {
  reference: MailStoredMessageReference;
  parsedContent: unknown;
  rawMime: string | null;
  bodyPlain: string | null;
  bodyHtml: string | null;
  strippedText: string | null;
  attachments: MailFetchedAttachment[];
  metadata: Record<string, unknown> | null;
};

export type MailWebhookDeliveryEvent = {
  provider: string;
  providerEventId: string;
  providerMessageId: string | null;
  eventType: string;
  recipient: string | null;
  severity: string | null;
  payload: Record<string, unknown>;
  occurredAt: Date | null;
  detail: string | null;
};

export type MailWebhookEnvelope =
  | {
      kind: "delivery_event";
      event: MailWebhookDeliveryEvent;
      storedMessage: null;
    }
  | {
      kind: "stored_message";
      event: MailWebhookDeliveryEvent;
      storedMessage: MailFetchedMessage;
    };

export interface MailReceivingAdapter {
  provider: string;
  getConnectionStatus(): MailConnectionStatus;
  verifyWebhookSignature(payload: unknown): boolean;
  normalizeWebhook(payload: unknown): Promise<MailWebhookEnvelope | null>;
  listStoredMessages(limit: number): Promise<MailStoredMessageReference[]>;
  fetchStoredMessage(reference: MailStoredMessageReference): Promise<MailFetchedMessage>;
}

