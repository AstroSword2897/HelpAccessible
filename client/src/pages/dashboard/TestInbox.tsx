import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { AlertTriangle, Download, Inbox, Loader2, MailOpen, RefreshCcw, ShieldCheck } from "lucide-react";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { useEmailTestInbox, useEmailTestInboxMessage } from "@/hooks/use-email-inbox";
import { useActionCooldown } from "@/hooks/use-action-cooldown";

function formatTimestamp(value: Date | string | null | undefined) {
  if (!value) return "Unknown";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : format(date, "MMM d, yyyy 'at' h:mm a");
}

function extractTextPreview(content: unknown): string | null {
  if (!content || typeof content !== "object") return null;

  const record = content as Record<string, unknown>;
  const candidates = [
    record["body-plain"],
    record["stripped-text"],
    record["stripped-html"],
    record["body-html"],
    record["message"],
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate;
    }
  }

  if (record.message && typeof record.message === "object") {
    const nested = record.message as Record<string, unknown>;
    const nestedCandidates = [
      nested["body-plain"],
      nested["stripped-text"],
      nested["body-html"],
      nested.text,
      nested.html,
    ];
    for (const candidate of nestedCandidates) {
      if (typeof candidate === "string" && candidate.trim()) {
        return candidate;
      }
    }
  }

  return null;
}

function buildConfigurationMessage(inbox: {
  syncStatus?: "ready" | "provider_not_configured" | "mailbox_not_configured" | "sync_error";
  syncMessage?: string | null;
  mailboxAddress?: string | null;
} | null | undefined): string | null {
  if (!inbox || inbox.syncStatus === "ready") return null;
  if (inbox.syncMessage) return inbox.syncMessage;
  if (inbox.syncStatus === "provider_not_configured") {
    return "The inbound mail provider is not configured on this server yet.";
  }
  if (inbox.syncStatus === "mailbox_not_configured") {
    return "MAILGUN_TEST_INBOX_RECIPIENT is not configured on the server.";
  }
  if (inbox.syncStatus === "sync_error") {
    return "The app could not sync fresh stored messages from the provider.";
  }
  return null;
}

export default function TestInbox() {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const refreshCooldown = useActionCooldown(1000);
  const {
    data: inbox,
    isLoading: inboxLoading,
    isFetching: inboxFetching,
    error: inboxError,
    refetch,
  } = useEmailTestInbox(25);
  const messages = inbox?.messages ?? [];
  const configurationMessage = buildConfigurationMessage(inbox);
  const syncReady = inbox?.syncStatus === "ready";
  const {
    data: selectedMessage,
    isLoading: detailLoading,
    error: detailError,
  } = useEmailTestInboxMessage(selectedId);

  useEffect(() => {
    if (messages.length === 0) {
      setSelectedId(null);
      return;
    }

    const hasSelected = selectedId != null && messages.some((message) => message.id === selectedId);
    if (!hasSelected) {
      setSelectedId(messages[0].id);
    }
  }, [messages, selectedId]);

  const bodyText = useMemo(() => {
    if (!selectedMessage) return null;
    return (
      selectedMessage.message.bodyPlain ||
      selectedMessage.message.strippedText ||
      extractTextPreview(selectedMessage.parsedContent)
    );
  }, [selectedMessage]);

  const rawMessageHref = selectedId != null ? `/api/email/test-inbox/${selectedId}?raw=1` : null;
  const attachmentCount = selectedMessage?.attachments.length ?? 0;
  const refreshDisabled = inboxFetching || refreshCooldown.coolingDown;

  return (
    <DashboardLayout>
      <div className="space-y-8">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <h1 className="text-3xl font-display font-bold text-foreground">Test Inbox</h1>
            <p className="max-w-3xl text-muted-foreground">
              Review Mailgun-backed test messages without leaving the dashboard. Refreshing this page syncs
              stored messages from the provider, then lets you inspect the saved payload safely.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              refreshCooldown.trigger(() => {
                void refetch();
              });
            }}
            disabled={refreshDisabled}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border bg-card px-4 text-sm font-medium text-foreground shadow-sm hover:bg-muted disabled:opacity-60"
          >
            {inboxFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCcw className="h-4 w-4" />}
            Refresh inbox
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <div className="rounded-2xl border bg-card p-5 shadow-sm ring-1 ring-border/50">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm text-muted-foreground">Stored messages</div>
                <div className="mt-2 text-2xl font-semibold text-foreground">{messages.length}</div>
              </div>
              <div className="rounded-lg bg-primary/10 p-2">
                <Inbox className="h-5 w-5 text-primary" />
              </div>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              Up to 25 recent provider-stored messages are synced into the app for investigation and QA.
            </p>
          </div>

          <div className="rounded-2xl border bg-card p-5 shadow-sm ring-1 ring-border/50">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm text-muted-foreground">Test inbox recipient</div>
                <div className="mt-2 text-base font-semibold text-foreground">
                  {inbox?.mailboxAddress ?? "Not configured"}
                </div>
              </div>
              <div className="rounded-lg bg-primary/10 p-2">
                <MailOpen className="h-5 w-5 text-primary" />
              </div>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              {messages[0]?.receivedAt
                ? `Latest stored receipt: ${formatTimestamp(messages[0].receivedAt)}`
                : "This address is where stored Mailgun test messages should arrive."}
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 shadow-sm ring-1 ring-border/50 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex items-center gap-2 font-medium text-foreground">
              <ShieldCheck className="h-5 w-5 text-primary" />
              Safe viewer
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
              HTML email content is shown as captured text or raw payload only. The app does not render stored
              email HTML directly into the dashboard.
            </p>
          </div>
        </div>

        {inboxError ? (
          <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            {inboxError instanceof Error ? inboxError.message : "Could not load the test inbox."}
          </div>
        ) : null}

        {!inboxError && configurationMessage ? (
          <div className="rounded-2xl border border-amber-300/60 bg-amber-50/80 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="space-y-1">
                <div className="font-medium">Test inbox needs provider setup</div>
                <div>
                  {configurationMessage} Set `EMAIL_FROM`, `MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, and
                  `MAILGUN_TEST_INBOX_RECIPIENT` in `.env`, plus `REDIS_URL` / object storage envs when ready,
                  then restart the server to sync real stored messages.
                </div>
              </div>
            </div>
          </div>
        ) : null}

        {!inboxError && syncReady && messages.length === 0 ? (
          <div className="rounded-2xl border border-border/70 bg-muted/20 p-4 text-sm text-muted-foreground">
            Provider sync is ready, but no stored messages are in the app yet. Trigger a password reset (or
            another Mailgun-backed email) to this recipient, then use Refresh inbox.
          </div>
        ) : null}

        <div className="grid gap-6 xl:grid-cols-[1.15fr,1.85fr]">
          <section className="overflow-hidden rounded-2xl border bg-card shadow-sm ring-1 ring-border/50">
            <div className="border-b bg-muted/30 px-6 py-4">
              <h2 className="text-lg font-semibold text-foreground">Recent messages</h2>
              <p className="text-sm text-muted-foreground">
                Select a stored provider message to inspect its body, metadata, and raw source.
              </p>
            </div>

            {inboxLoading ? (
              <div className="flex justify-center p-8">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary" />
              </div>
            ) : messages.length === 0 ? (
              <div className="space-y-3 p-8 text-center">
                <p className="text-base font-medium text-foreground">
                  {configurationMessage ? "Test inbox is not ready yet." : "No test inbox messages yet."}
                </p>
                <p className="text-sm text-muted-foreground">
                  {configurationMessage
                    ? "Once Mailgun and the test inbox recipient are configured, password reset and other provider-backed emails can appear here."
                    : "Trigger a password reset or another Mailgun-backed email, then refresh this page to sync the stored message from the provider."}
                </p>
              </div>
            ) : (
              <div className="divide-y">
                {messages.map((message) => {
                  const isActive = message.id === selectedId;
                  return (
                    <button
                      key={message.id}
                      type="button"
                      onClick={() => setSelectedId(message.id)}
                      className={`block w-full px-6 py-4 text-left transition-colors ${
                        isActive ? "bg-primary/10" : "hover:bg-muted/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="truncate font-medium text-foreground">
                            {message.subject || "(No subject provided)"}
                          </div>
                          <div className="truncate text-sm text-muted-foreground">{message.recipient}</div>
                        </div>
                        <div className="shrink-0 text-xs text-muted-foreground">
                          {formatTimestamp(message.receivedAt)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-2xl border bg-card shadow-sm ring-1 ring-border/50">
            <div className="border-b bg-muted/30 px-6 py-4">
              <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Message detail</h2>
                  <p className="text-sm text-muted-foreground">
                    App-owned stored message detail from `/api/email/test-inbox/:id`.
                  </p>
                </div>
                {rawMessageHref ? (
                  <a
                    href={rawMessageHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border bg-card px-3 text-sm font-medium text-foreground hover:bg-muted"
                  >
                    <Download className="h-4 w-4" />
                    Open raw MIME
                  </a>
                ) : null}
              </div>
            </div>

            {detailLoading ? (
              <div className="flex justify-center p-8">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary" />
              </div>
            ) : detailError ? (
              <div className="p-6 text-sm text-destructive">
                {detailError instanceof Error ? detailError.message : "Could not load the selected message."}
              </div>
            ) : !selectedMessage ? (
              <div className="p-8 text-sm text-muted-foreground">Choose a message to inspect its stored content.</div>
            ) : (
              <div className="space-y-6 p-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <div>
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">Subject</div>
                    <div className="mt-1 font-medium text-foreground">
                      {selectedMessage.message.subject || "(No subject provided)"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">Received</div>
                    <div className="mt-1 font-medium text-foreground">
                      {formatTimestamp(selectedMessage.message.receivedAt)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">From</div>
                    <div className="mt-1 break-all text-sm text-foreground">
                      {selectedMessage.message.fromHeader || selectedMessage.message.sender || "Unknown"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">To</div>
                    <div className="mt-1 break-all text-sm text-foreground">{selectedMessage.message.recipient}</div>
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">Provider message ID</div>
                    <div className="mt-1 break-all text-sm text-foreground">
                      {selectedMessage.message.providerMessageId || "Unavailable"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs uppercase tracking-wide text-muted-foreground">Attachments</div>
                    <div className="mt-1 font-medium text-foreground">{attachmentCount}</div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="font-medium text-foreground">Message body</h3>
                  {bodyText ? (
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-2xl border bg-muted/30 p-4 text-sm text-foreground">
                      {bodyText}
                    </pre>
                  ) : (
                    <div className="rounded-2xl border bg-muted/20 p-4 text-sm text-muted-foreground">
                      No plain-text body was stored. Use the raw MIME or provider payload below for deeper
                      inspection.
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <h3 className="font-medium text-foreground">Provider payload</h3>
                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-2xl border bg-slate-950 p-4 text-xs text-slate-50">
                    {JSON.stringify(selectedMessage.parsedContent, null, 2)}
                  </pre>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </DashboardLayout>
  );
}
