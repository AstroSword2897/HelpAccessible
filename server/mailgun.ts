import { createHmac, timingSafeEqual } from "crypto";
import { isSyntheticEmail } from "@shared/synthetics/email";
import { getRateLimitRedis } from "./security/rateLimitRedis";

export type MailgunFailureReason = "not_configured" | "provider_rejected" | "request_failed";

export type MailgunSendResult =
  | {
      ok: true;
      accepted: string[];
      rejected: string[];
      providerMessageId: string | null;
      providerLastEvent: string | null;
      detail: string | null;
    }
  | {
      ok: false;
      failureReason: MailgunFailureReason;
      accepted: string[];
      rejected: string[];
      providerMessageId: string | null;
      providerLastEvent: string | null;
      detail: string | null;
    };

type MailgunWebhookSignature = {
  timestamp?: unknown;
  token?: unknown;
  signature?: unknown;
};

export type MailgunEventData = {
  id?: string;
  event?: string;
  timestamp?: number | string;
  recipient?: string;
  severity?: string;
  storage?: { key?: string; url?: string };
  message?: {
    headers?: Record<string, string>;
  };
  sender?: string;
  from?: string;
  subject?: string;
  ["delivery-status"]?: Record<string, unknown>;
  [key: string]: unknown;
};

export type MailgunStoredMessageSummary = {
  providerEventId: string | null;
  providerMessageId: string | null;
  recipient: string;
  sender: string | null;
  fromHeader: string | null;
  subject: string | null;
  bodyPlain: string | null;
  bodyHtml: string | null;
  strippedText: string | null;
  messageUrl: string;
  headers: Record<string, unknown> | null;
  attachments: Record<string, unknown>[] | null;
  receivedAt: Date | null;
};

export function getMailgunTestInboxRecipient(): string | null {
  return getString(process.env.MAILGUN_TEST_INBOX_RECIPIENT)?.toLowerCase() ?? null;
}

function getMailgunApiBaseUrl(): string {
  const explicit = process.env.MAILGUN_API_BASE_URL?.trim().replace(/\/$/, "");
  if (explicit) return explicit;
  const region = process.env.MAILGUN_REGION?.trim().toLowerCase();
  return region === "eu" ? "https://api.eu.mailgun.net" : "https://api.mailgun.net";
}

function getMailgunConfig() {
  const apiKey = process.env.MAILGUN_API_KEY?.trim();
  const domain = process.env.MAILGUN_DOMAIN?.trim();
  const webhookSigningKey = process.env.MAILGUN_WEBHOOK_SIGNING_KEY?.trim();
  return {
    apiKey,
    domain,
    webhookSigningKey,
    configured: Boolean(apiKey && domain),
  };
}

export function isMailgunConfigured(): boolean {
  return getMailgunConfig().configured;
}

function mailgunAuthHeader(apiKey: string): string {
  return `Basic ${Buffer.from(`api:${apiKey}`).toString("base64")}`;
}

function getString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function getHeaders(eventData: MailgunEventData): Record<string, string> {
  return eventData.message?.headers ?? {};
}

export function extractMailgunProviderMessageId(eventData: MailgunEventData): string | null {
  const headers = getHeaders(eventData);
  return getString(headers["message-id"]) ?? null;
}

export function extractMailgunEventData(payload: unknown): MailgunEventData | null {
  if (!payload || typeof payload !== "object") return null;
  if ("event-data" in (payload as Record<string, unknown>)) {
    const eventData = (payload as Record<string, unknown>)["event-data"];
    return eventData && typeof eventData === "object" ? (eventData as MailgunEventData) : null;
  }
  return payload as MailgunEventData;
}

/** Mailgun's guidance: reject webhooks whose timestamp is too far from now (replay window). */
export const MAILGUN_WEBHOOK_MAX_SKEW_SEC = 300;
/** Used tokens are remembered a little longer than the accepted window. */
const MAILGUN_WEBHOOK_TOKEN_TTL_SEC = 900;

function webhookSignatureFields(payload: unknown): { timestamp: string; token: string; signature: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const sig =
    "signature" in (payload as Record<string, unknown>)
      ? ((payload as Record<string, unknown>).signature as MailgunWebhookSignature | undefined)
      : undefined;
  const timestamp = getString(sig?.timestamp);
  const token = getString(sig?.token);
  const signature = getString(sig?.signature);
  return timestamp && token && signature ? { timestamp, token, signature } : null;
}

/** HMAC(timestamp + token) matches AND the timestamp is within MAILGUN_WEBHOOK_MAX_SKEW_SEC of now. */
export function verifyMailgunWebhookSignature(payload: unknown, nowMs: number = Date.now()): boolean {
  const signingKey = getMailgunConfig().webhookSigningKey;
  if (!signingKey) return false;
  const fields = webhookSignatureFields(payload);
  if (!fields) return false;

  const expected = createHmac("sha256", signingKey).update(`${fields.timestamp}${fields.token}`).digest("hex");
  let signatureOk: boolean;
  try {
    signatureOk = timingSafeEqual(Buffer.from(expected), Buffer.from(fields.signature));
  } catch {
    signatureOk = false;
  }
  if (!signatureOk) return false;

  const ts = Number(fields.timestamp);
  if (!Number.isFinite(ts)) return false;
  return Math.abs(nowMs / 1000 - ts) <= MAILGUN_WEBHOOK_MAX_SKEW_SEC;
}

export function mailgunWebhookToken(payload: unknown): string | null {
  return webhookSignatureFields(payload)?.token ?? null;
}

const seenWebhookTokens = new Map<string, number>();

/**
 * True the first time a webhook token is seen, false on a replay. Shared across replicas through
 * Redis (SET NX EX) when configured; otherwise per process.
 */
export async function claimMailgunWebhookToken(token: string): Promise<boolean> {
  const redis = getRateLimitRedis();
  if (redis) {
    try {
      const prefix = process.env.REDIS_PREFIX?.trim() || "auxel";
      const res = await redis.set(`${prefix}:mailgun:webhook-token:${token}`, "1", "EX", MAILGUN_WEBHOOK_TOKEN_TTL_SEC, "NX");
      return res === "OK";
    } catch {
      // Redis unavailable: fall back to the per-process cache rather than accept every replay.
    }
  }
  const now = Date.now();
  for (const [t, exp] of seenWebhookTokens) if (exp <= now) seenWebhookTokens.delete(t);
  if (seenWebhookTokens.has(token)) return false;
  seenWebhookTokens.set(token, now + MAILGUN_WEBHOOK_TOKEN_TTL_SEC * 1000);
  return true;
}

/**
 * Give a token claim back after processing failed, so the same signed retry is processed instead of
 * being acknowledged as a duplicate. Best effort: if Redis is down the claim simply expires.
 */
export async function releaseMailgunWebhookToken(token: string): Promise<void> {
  seenWebhookTokens.delete(token);
  const redis = getRateLimitRedis();
  if (!redis) return;
  try {
    const prefix = process.env.REDIS_PREFIX?.trim() || "auxel";
    await redis.del(`${prefix}:mailgun:webhook-token:${token}`);
  } catch {
    // Claim expires on its own (MAILGUN_WEBHOOK_TOKEN_TTL_SEC); a signed retry inside the window may be acked as a duplicate.
  }
}

export function resetMailgunWebhookTokensForTests(): void {
  seenWebhookTokens.clear();
}

/** MAIL-1: longest wait for Mailgun to accept one message. */
export const MAILGUN_SEND_TIMEOUT_MS = 15_000;

export async function sendMailgunMessage(args: {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  tags?: string[];
  variables?: Record<string, string>;
}): Promise<MailgunSendResult> {
  if (isSyntheticEmail(args.to)) {
    return {
      ok: true,
      accepted: [args.to],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: "suppressed_synthetic",
      detail: "Suppressed mail to synthetic.auxel.test",
    };
  }
  const { apiKey, domain, configured } = getMailgunConfig();
  if (!configured || !apiKey || !domain) {
    return {
      ok: false,
      failureReason: "not_configured",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail: "Mailgun is not configured.",
    };
  }

  try {
    const body = new FormData();
    body.append("from", args.from);
    body.append("to", args.to);
    body.append("subject", args.subject);
    body.append("text", args.text);
    body.append("html", args.html);
    for (const tag of args.tags ?? []) body.append("o:tag", tag);
    // docs/MAIL_DELIVERABILITY.md: every message is transactional; no rewritten links, no tracking pixel.
    body.append("o:tracking", "no");
    body.append("o:tracking-clicks", "no");
    body.append("o:tracking-opens", "no");
    for (const [key, value] of Object.entries(args.variables ?? {})) {
      body.append(`v:${key}`, value);
    }

    const res = await fetch(`${getMailgunApiBaseUrl()}/v3/${domain}/messages`, {
      method: "POST",
      headers: {
        Authorization: mailgunAuthHeader(apiKey),
      },
      body,
      // MAIL-1: a hung request must not hold up a crisis alert; it fails as request_failed and the retry applies.
      signal: AbortSignal.timeout(MAILGUN_SEND_TIMEOUT_MS),
    });

    // Mailgun answers JSON ({ id, message }) or, for some refusals (401/403 "Forbidden"), plain text.
    const raw = await res.text().catch(() => "");
    let data: { id?: unknown; message?: unknown } | null = null;
    try {
      data = raw ? (JSON.parse(raw) as { id?: unknown; message?: unknown }) : null;
    } catch {
      data = null;
    }
    const providerMessageId = getString(data?.id);
    const detail = getString(data?.message);

    if (!res.ok) {
      // MAIL-1: keep the status and Mailgun's own words, so a sandbox refusal (403) or a wrong region (401/404) shows.
      const said = detail ?? (raw.trim().slice(0, 200) || null);
      return {
        ok: false,
        failureReason: "provider_rejected",
        accepted: [],
        rejected: [args.to],
        providerMessageId,
        providerLastEvent: null,
        detail: said ? `Mailgun HTTP ${res.status}: ${said}` : `Mailgun HTTP ${res.status}`,
      };
    }

    return {
      ok: true,
      accepted: [args.to],
      rejected: [],
      providerMessageId,
      providerLastEvent: "accepted",
      detail,
    };
  } catch (error) {
    return {
      ok: false,
      failureReason: "request_failed",
      accepted: [],
      rejected: [],
      providerMessageId: null,
      providerLastEvent: null,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function listMailgunStoredMessages(limit = 25): Promise<MailgunStoredMessageSummary[]> {
  const { apiKey, domain, configured } = getMailgunConfig();
  if (!configured || !apiKey || !domain) return [];

  const url = new URL(`${getMailgunApiBaseUrl()}/v3/${domain}/events`);
  url.searchParams.set("event", "stored");
  url.searchParams.set("limit", String(Math.max(1, Math.min(100, limit))));

  const res = await fetch(url, {
    headers: {
      Authorization: mailgunAuthHeader(apiKey),
    },
  });
  if (!res.ok) {
    throw new Error(`Mailgun stored-message sync failed with status ${res.status}.`);
  }

  const body = (await res.json().catch(() => null)) as { items?: unknown[] } | null;
  const items = Array.isArray(body?.items) ? body.items : [];
  const inboxRecipient = getMailgunTestInboxRecipient();

  const summaries: Array<MailgunStoredMessageSummary | null> = items.map((item) => {
      const eventData = extractMailgunEventData(item);
      if (!eventData) return null;
      const messageUrl = getString(eventData.storage?.url);
      const recipient = getString(eventData.recipient);
      if (!messageUrl || !recipient) return null;
      if (inboxRecipient && recipient.toLowerCase() !== inboxRecipient) return null;
      const headers = getHeaders(eventData);
      return {
        providerEventId: getString(eventData.id),
        providerMessageId: extractMailgunProviderMessageId(eventData),
        recipient,
        sender: getString(eventData.sender),
        fromHeader: getString(eventData.from) ?? getString(headers.from),
        subject: getString(eventData.subject) ?? getString(headers.subject),
        bodyPlain: null,
        bodyHtml: null,
        strippedText: null,
        messageUrl,
        headers,
        attachments: null,
        receivedAt:
          eventData.timestamp != null && !Number.isNaN(Number(eventData.timestamp))
            ? new Date(Number(eventData.timestamp) * 1000)
            : null,
      };
    });

  return summaries.filter((item): item is MailgunStoredMessageSummary => item !== null);
}

export async function retrieveMailgunStoredMessage(messageUrl: string, raw = false): Promise<unknown> {
  const { apiKey, configured } = getMailgunConfig();
  if (!configured || !apiKey) {
    throw new Error("Mailgun is not configured.");
  }

  const res = await fetch(messageUrl, {
    headers: {
      Authorization: mailgunAuthHeader(apiKey),
      ...(raw ? { Accept: "message/rfc2822" } : {}),
    },
  });
  if (!res.ok) {
    throw new Error(`Mailgun stored message retrieval failed with status ${res.status}.`);
  }

  const contentType = res.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return res.json();
  }
  return res.text();
}

export async function retrieveMailgunStoredAsset(assetUrl: string): Promise<{ body: Buffer; contentType: string | null }> {
  const { apiKey, configured } = getMailgunConfig();
  if (!configured || !apiKey) {
    throw new Error("Mailgun is not configured.");
  }

  const res = await fetch(assetUrl, {
    headers: {
      Authorization: mailgunAuthHeader(apiKey),
    },
  });
  if (!res.ok) {
    throw new Error(`Mailgun stored asset retrieval failed with status ${res.status}.`);
  }
  return {
    body: Buffer.from(await res.arrayBuffer()),
    contentType: res.headers.get("content-type"),
  };
}
