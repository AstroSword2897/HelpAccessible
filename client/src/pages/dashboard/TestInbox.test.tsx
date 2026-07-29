import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";

vi.mock("@/components/layout/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import TestInbox from "./TestInbox";

function renderInbox() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <TestInbox />
    </QueryClientProvider>,
  );
}

describe("TestInbox", () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it("shows setup banner when mailbox is not configured", async () => {
    server.use(
      http.get("/api/email/test-inbox", () =>
        HttpResponse.json({
          connection: null,
          mailbox: null,
          messages: [],
          provider: "mailgun",
          providerConfigured: false,
          mailboxAddress: null,
          syncStatus: "mailbox_not_configured",
          syncMessage: null,
        }),
      ),
    );

    renderInbox();
    await waitFor(() => {
      expect(screen.getByText(/Test inbox needs provider setup/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/MAILGUN_TEST_INBOX_RECIPIENT/)).toBeInTheDocument();
    expect(screen.queryByText(/` MAILGUN_TEST_INBOX_RECIPIENT`/)).not.toBeInTheDocument();
  });

  it("shows ready empty guidance and disables refresh during cooldown", async () => {
    let fetches = 0;
    server.use(
      http.get("/api/email/test-inbox", () => {
        fetches += 1;
        return HttpResponse.json({
          connection: { id: 1 },
          mailbox: { id: 1, address: "test-inbox@mg.example.com" },
          messages: [],
          provider: "mailgun",
          providerConfigured: true,
          mailboxAddress: "test-inbox@mg.example.com",
          syncStatus: "ready",
          syncMessage: null,
        });
      }),
    );

    renderInbox();
    await waitFor(() => {
      expect(screen.getByText(/Provider sync is ready/i)).toBeInTheDocument();
    });

    const refresh = screen.getByRole("button", { name: /Refresh inbox/i });
    fireEvent.click(refresh);
    expect(refresh).toBeDisabled();
    const afterFirst = fetches;
    fireEvent.click(refresh);
    expect(fetches).toBe(afterFirst);
  });

  it("selects a message and loads detail without injecting HTML", async () => {
    server.use(
      http.get("/api/email/test-inbox", () =>
        HttpResponse.json({
          connection: { id: 1 },
          mailbox: { id: 1 },
          messages: [
            {
              id: 7,
              subject: "Password reset",
              recipient: "test-inbox@mg.example.com",
              receivedAt: "2026-07-28T12:00:00.000Z",
            },
            {
              id: 8,
              subject: "Crisis alert",
              recipient: "test-inbox@mg.example.com",
              receivedAt: "2026-07-28T11:00:00.000Z",
            },
          ],
          provider: "mailgun",
          providerConfigured: true,
          mailboxAddress: "test-inbox@mg.example.com",
          syncStatus: "ready",
          syncMessage: null,
        }),
      ),
      http.get("/api/email/test-inbox/:id", ({ params }) =>
        HttpResponse.json({
          message: {
            id: Number(params.id),
            subject: Number(params.id) === 8 ? "Crisis alert" : "Password reset",
            recipient: "test-inbox@mg.example.com",
            receivedAt: "2026-07-28T12:00:00.000Z",
            fromHeader: "AuXel <noreply@example.com>",
            sender: "noreply@example.com",
            providerMessageId: "msg-1",
            bodyPlain: "Hello plain",
            strippedText: null,
          },
          attachments: [],
          parsedContent: { "body-html": "<script>alert(1)</script><p>hi</p>" },
          rawMime: null,
        }),
      ),
    );

    renderInbox();
    await waitFor(() => {
      expect(screen.getByText("Password reset")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Crisis alert"));
    await waitFor(() => {
      expect(screen.getByText("Hello plain")).toBeInTheDocument();
    });
    expect(document.querySelector("script")).toBeNull();
    expect(screen.getByText(/body-html/)).toBeInTheDocument();
  });
});
