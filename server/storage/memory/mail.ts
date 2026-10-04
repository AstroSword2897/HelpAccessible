import type {
  InsertChildProfile,
  InsertSessionLog,
  InsertAdaptiveAuditEventRow,
  InsertAdaptiveStateSnapshotRow,
  InsertVoiceSystemEvent,
  InsertVoiceUsageEvent,
  InsertEmailDelivery,
  InsertEmailDeliveryEvent,
  InsertEmailInboxMessage,
  InsertMailAttachment,
  InsertMailMessage,
  InsertMailProviderConnection,
  InsertMailSyncCursor,
  InsertMailbox,
  InsertPrompt,
  InsertSkillAssessment,
  InsertUser,
  InsertSession,
  ChildProfile,
  SessionLog,
  VoiceSystemEvent,
  VoiceUsageEvent,
  EmailDelivery,
  EmailDeliveryEvent,
  EmailInboxMessage,
  MailAttachment,
  MailMessage,
  MailProviderConnection,
  MailSyncCursor,
  Mailbox,
  Prompt,
  SkillAssessment,
  CarePlanItem,
  InsertCarePlanItem,
  InterventionCompletion,
  InsertOutcomeSnapshot,
  OutcomeSnapshot,
  TabletEvent,
  InsertTabletEvent,
  BehaviorEvent,
  InsertBehaviorEvent,
  InsertCrisisEvent,
  InsertCrisisSignalSnapshot,
  CrisisEvent,
  CrisisSignalSnapshot,
  CrisisTriggerType,
  CrisisSuppressionRule,
  TherapistInvite,
  TherapistChildLink,
  User,
  Session,
  UpdateChildProfileRequest,
  OutboxEvent,
  InsertOutboxEvent,
  LearnerProfileRow,
  InsertLearnerProfile,
  SkillTargetRow,
  SkillSessionLogRow,
} from "@shared/schema";
import { normalizeTagsForStorage } from "@shared/behavior/normalize";
import type { CarePlanPatchItem } from "@shared/behavior/carePlanPatch";
import { hashToken } from "../../security/token";
import type { AdaptiveAuditEntry, AdaptiveStateSnapshot } from "@shared/adaptive/snapshots";
import {
  buildBehaviorCreatedOutbox,
  buildCommunicationTapOutbox,
  buildCrisisFiredOutbox,
} from "../../events/outboxEnvelopes";
import type { IStorage } from "../types";
import { outboxClaimLeaseMs, summarizeVoiceUsageEvents, summarizeVoiceSystemEvents } from "../helpers";
import type { MemoryStorage } from "../MemoryStorage";

// Domain: mail (MemoryStorage)
export async function createEmailDelivery(store: MemoryStorage, delivery: InsertEmailDelivery): Promise<EmailDelivery> {
  const row: EmailDelivery = {
    id: store.nextEmailDeliveryId++,
    userId: delivery.userId ?? null,
    purpose: delivery.purpose,
    provider: delivery.provider ?? "mailgun",
    recipient: delivery.recipient,
    subject: delivery.subject,
    providerMessageId: delivery.providerMessageId ?? null,
    status: delivery.status ?? "queued",
    failureReason: delivery.failureReason ?? null,
    accepted: delivery.accepted ?? [],
    rejected: delivery.rejected ?? [],
    detail: delivery.detail ?? null,
    latestEventAt: delivery.latestEventAt ?? null,
    createdAt: new Date(),
    updatedAt: delivery.updatedAt ?? new Date(),
  };
  store.emailDeliveries.set(row.id, row);
  return row;
}

export async function updateEmailDelivery(store: MemoryStorage, 
  id: number,
  updates: Partial<
    Pick<
      EmailDelivery,
      | "status"
      | "failureReason"
      | "accepted"
      | "rejected"
      | "detail"
      | "providerMessageId"
      | "latestEventAt"
      | "updatedAt"
    >
  >,
): Promise<EmailDelivery | undefined> {
  const existing = store.emailDeliveries.get(id);
  if (!existing) return undefined;
  const updated: EmailDelivery = {
    ...existing,
    ...updates,
    updatedAt: updates.updatedAt ?? new Date(),
  };
  store.emailDeliveries.set(id, updated);
  return updated;
}

export async function getEmailDeliveryByProviderMessageId(store: MemoryStorage, providerMessageId: string): Promise<EmailDelivery | undefined> {
  return Array.from(store.emailDeliveries.values()).find((row) => row.providerMessageId === providerMessageId);
}

export async function createEmailDeliveryEvent(store: MemoryStorage, event: InsertEmailDeliveryEvent): Promise<EmailDeliveryEvent | undefined> {
  // Same contract as the unique index on provider_event_id in Postgres.
  if (store.emailDeliveryEvents.some((e) => e.providerEventId === event.providerEventId)) return undefined;
  const row: EmailDeliveryEvent = {
    id: store.nextEmailDeliveryEventId++,
    deliveryId: event.deliveryId ?? null,
    provider: event.provider ?? "mailgun",
    providerEventId: event.providerEventId,
    providerMessageId: event.providerMessageId ?? null,
    eventType: event.eventType,
    recipient: event.recipient ?? null,
    severity: event.severity ?? null,
    payload: event.payload,
    occurredAt: event.occurredAt ?? null,
    createdAt: new Date(),
  };
  store.emailDeliveryEvents.push(row);
  return row;
}

export async function upsertMailProviderConnection(store: MemoryStorage, 
  connection: InsertMailProviderConnection,
): Promise<MailProviderConnection> {
  const existing = Array.from(store.mailProviderConnections.values()).find(
    (row) =>
      row.provider === (connection.provider ?? "mailgun") &&
      row.mailboxAddress === (connection.mailboxAddress ?? null),
  );
  const row: MailProviderConnection = {
    id: existing?.id ?? store.nextMailProviderConnectionId++,
    userId: connection.userId ?? null,
    provider: connection.provider ?? "mailgun",
    displayName: connection.displayName,
    externalId: connection.externalId ?? null,
    mailboxAddress: connection.mailboxAddress ?? null,
    inboundWebhookPath: connection.inboundWebhookPath ?? null,
    status: connection.status ?? "active",
    visibilityScope: connection.visibilityScope ?? "global",
    config: connection.config ?? null,
    lastSyncedAt: connection.lastSyncedAt ?? null,
    lastError: connection.lastError ?? null,
    createdAt: existing?.createdAt ?? new Date(),
    updatedAt: connection.updatedAt ?? new Date(),
  };
  store.mailProviderConnections.set(row.id, row);
  return row;
}

export async function getMailProviderConnectionByProviderAndMailbox(store: MemoryStorage, 
  provider: MailProviderConnection["provider"],
  mailboxAddress: string | null,
): Promise<MailProviderConnection | undefined> {
  return Array.from(store.mailProviderConnections.values()).find(
    (row) => row.provider === provider && row.mailboxAddress === mailboxAddress,
  );
}

export async function getMailProviderConnection(store: MemoryStorage, id: number): Promise<MailProviderConnection | undefined> {
  return store.mailProviderConnections.get(id);
}

export async function upsertMailbox(store: MemoryStorage, mailbox: InsertMailbox): Promise<Mailbox> {
  const existing = Array.from(store.mailboxes.values()).find(
    (row) => row.connectionId === mailbox.connectionId && row.address === mailbox.address,
  );
  const row: Mailbox = {
    id: existing?.id ?? store.nextMailboxId++,
    connectionId: mailbox.connectionId,
    userId: mailbox.userId ?? null,
    role: mailbox.role ?? "test_inbox",
    providerMailboxId: mailbox.providerMailboxId ?? null,
    address: mailbox.address,
    displayName: mailbox.displayName ?? null,
    visibilityScope: mailbox.visibilityScope ?? "global",
    isActive: mailbox.isActive ?? true,
    createdAt: existing?.createdAt ?? new Date(),
    updatedAt: mailbox.updatedAt ?? new Date(),
  };
  store.mailboxes.set(row.id, row);
  return row;
}

export async function getMailboxByAddress(store: MemoryStorage, connectionId: number, address: string): Promise<Mailbox | undefined> {
  return Array.from(store.mailboxes.values()).find(
    (row) => row.connectionId === connectionId && row.address === address,
  );
}

export async function getMailbox(store: MemoryStorage, id: number): Promise<Mailbox | undefined> {
  return store.mailboxes.get(id);
}

export async function upsertMailSyncCursor(store: MemoryStorage, cursor: InsertMailSyncCursor): Promise<MailSyncCursor> {
  const existing = Array.from(store.mailSyncCursors.values()).find(
    (row) => row.connectionId === cursor.connectionId && row.cursorType === cursor.cursorType,
  );
  const row: MailSyncCursor = {
    id: existing?.id ?? store.nextMailSyncCursorId++,
    connectionId: cursor.connectionId,
    mailboxId: cursor.mailboxId ?? null,
    cursorType: cursor.cursorType,
    cursorValue: cursor.cursorValue ?? null,
    syncStatus: cursor.syncStatus ?? "idle",
    lastSyncedAt: cursor.lastSyncedAt ?? null,
    lastError: cursor.lastError ?? null,
    createdAt: existing?.createdAt ?? new Date(),
    updatedAt: cursor.updatedAt ?? new Date(),
  };
  store.mailSyncCursors.set(row.id, row);
  return row;
}

export async function getMailSyncCursor(store: MemoryStorage, connectionId: number, cursorType: string): Promise<MailSyncCursor | undefined> {
  return Array.from(store.mailSyncCursors.values()).find(
    (row) => row.connectionId === connectionId && row.cursorType === cursorType,
  );
}

export async function upsertMailMessage(store: MemoryStorage, message: InsertMailMessage): Promise<MailMessage> {
  const existing =
    (message.sourceMessageUrl
      ? Array.from(store.mailMessages.values()).find((row) => row.sourceMessageUrl === message.sourceMessageUrl)
      : undefined) ??
    (message.providerEventId
      ? Array.from(store.mailMessages.values()).find((row) => row.providerEventId === message.providerEventId)
      : undefined);
  const row: MailMessage = {
    id: existing?.id ?? store.nextMailMessageId++,
    connectionId: message.connectionId,
    mailboxId: message.mailboxId,
    provider: message.provider ?? "mailgun",
    direction: message.direction ?? "inbound",
    providerEventId: message.providerEventId ?? null,
    providerMessageId: message.providerMessageId ?? null,
    sourceMessageUrl: message.sourceMessageUrl ?? null,
    subject: message.subject ?? null,
    sender: message.sender ?? null,
    fromHeader: message.fromHeader ?? null,
    recipient: message.recipient,
    headers: message.headers ?? null,
    bodyPlain: message.bodyPlain ?? null,
    bodyHtml: message.bodyHtml ?? null,
    strippedText: message.strippedText ?? null,
    rawBlobKey: message.rawBlobKey ?? null,
    normalizedBlobKey: message.normalizedBlobKey ?? null,
    metadata: message.metadata ?? null,
    receivedAt: message.receivedAt ?? null,
    createdAt: existing?.createdAt ?? new Date(),
    updatedAt: message.updatedAt ?? new Date(),
  };
  store.mailMessages.set(row.id, row);
  return row;
}

export async function getMailMessageBySourceUrl(store: MemoryStorage, sourceMessageUrl: string): Promise<MailMessage | undefined> {
  return Array.from(store.mailMessages.values()).find((row) => row.sourceMessageUrl === sourceMessageUrl);
}

export async function listMailMessages(store: MemoryStorage, mailboxId: number, limit = 50): Promise<MailMessage[]> {
  return Array.from(store.mailMessages.values())
    .filter((row) => row.mailboxId === mailboxId)
    .sort((a, b) => {
      const aTime = a.receivedAt ? new Date(a.receivedAt).getTime() : 0;
      const bTime = b.receivedAt ? new Date(b.receivedAt).getTime() : 0;
      return bTime - aTime || b.id - a.id;
    })
    .slice(0, limit);
}

export async function getMailMessage(store: MemoryStorage, id: number): Promise<MailMessage | undefined> {
  return store.mailMessages.get(id);
}

export async function replaceMailAttachments(store: MemoryStorage, messageId: number, attachments: InsertMailAttachment[]): Promise<MailAttachment[]> {
  for (const [id, attachment] of Array.from(store.mailAttachments.entries())) {
    if (attachment.messageId === messageId) store.mailAttachments.delete(id);
  }
  const rows = attachments.map((attachment) => {
    const row: MailAttachment = {
      id: store.nextMailAttachmentId++,
      messageId,
      fileName: attachment.fileName ?? null,
      contentType: attachment.contentType ?? null,
      sizeBytes: attachment.sizeBytes ?? null,
      contentId: attachment.contentId ?? null,
      blobKey: attachment.blobKey ?? null,
      metadata: attachment.metadata ?? null,
      createdAt: new Date(),
    };
    store.mailAttachments.set(row.id, row);
    return row;
  });
  return rows;
}

export async function listMailAttachments(store: MemoryStorage, messageId: number): Promise<MailAttachment[]> {
  return Array.from(store.mailAttachments.values())
    .filter((attachment) => attachment.messageId === messageId)
    .sort((a, b) => a.id - b.id);
}

export async function upsertEmailInboxMessage(store: MemoryStorage, message: InsertEmailInboxMessage): Promise<EmailInboxMessage> {
  const existing = Array.from(store.emailInboxMessages.values()).find((row) => row.messageUrl === message.messageUrl);
  const row: EmailInboxMessage = {
    id: existing?.id ?? store.nextEmailInboxMessageId++,
    provider: message.provider ?? "mailgun",
    recipient: message.recipient,
    sender: message.sender ?? null,
    fromHeader: message.fromHeader ?? null,
    subject: message.subject ?? null,
    bodyPlain: message.bodyPlain ?? null,
    bodyHtml: message.bodyHtml ?? null,
    strippedText: message.strippedText ?? null,
    providerMessageId: message.providerMessageId ?? null,
    storedEventId: message.storedEventId ?? null,
    messageUrl: message.messageUrl,
    headers: message.headers ?? null,
    attachments: message.attachments ?? null,
    receivedAt: message.receivedAt ?? null,
    createdAt: existing?.createdAt ?? new Date(),
  };
  store.emailInboxMessages.set(row.id, row);
  return row;
}

export async function listEmailInboxMessages(store: MemoryStorage, limit = 50): Promise<EmailInboxMessage[]> {
  return Array.from(store.emailInboxMessages.values())
    .sort((a, b) => {
      const aTime = a.receivedAt ? new Date(a.receivedAt).getTime() : 0;
      const bTime = b.receivedAt ? new Date(b.receivedAt).getTime() : 0;
      return bTime - aTime || b.id - a.id;
    })
    .slice(0, limit);
}

export async function getEmailInboxMessage(store: MemoryStorage, id: number): Promise<EmailInboxMessage | undefined> {
  return store.emailInboxMessages.get(id);
}

