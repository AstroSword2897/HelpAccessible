import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import TherapistAccept from "./TherapistAccept";

const TOKEN = "a".repeat(48);

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TherapistAccept />
    </QueryClientProvider>,
  );
}

describe("TherapistAccept (F-01: existing accounts accept while signed in)", () => {
  beforeEach(() => {
    window.history.pushState({}, "", `/dashboard/therapist/accept?token=${TOKEN}`);
  });
  afterEach(() => {
    window.history.pushState({}, "", "/");
  });

  it("sends a signed-out user with an existing account to login, returning to this invite", async () => {
    server.use(
      http.get("/api/auth/me", () => HttpResponse.json({ message: "Not signed in" }, { status: 401 })),
      http.post("/api/therapist/invites/accept", () =>
        HttpResponse.json({ error: { code: "LOGIN_REQUIRED", message: "Sign in" } }, { status: 401 }),
      ),
    );
    const { container } = renderPage();
    // The page's <label>s are not associated with their inputs, so query the controls directly.
    fireEvent.change(container.querySelector('input:not([type="password"])')!, { target: { value: "T" } });
    fireEvent.change(container.querySelector('input[type="password"]')!, { target: { value: "ValidPass#2026x" } });
    fireEvent.click(screen.getByRole("button", { name: /accept and sign in/i }));

    const link = await screen.findByRole("link", { name: /sign in to accept/i });
    const returnTo = new URL(link.getAttribute("href")!, "https://x.invalid").searchParams.get("returnTo");
    expect(returnTo).toBe(`/dashboard/therapist/accept?token=${TOKEN}`);
  });

  it("lets a signed-in therapist accept in one click without sending a password", async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.get("/api/auth/me", () =>
        HttpResponse.json({ user: { id: 7, email: "th@ex.com", name: "T", role: "therapist" }, children: [], defaultChildId: null }),
      ),
      http.post("/api/therapist/invites/accept", async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({ schemaVersion: "1.0.0", therapistId: 7, childId: 1, linkId: 1, grantedAt: new Date().toISOString(), expiresAt: null });
      }),
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: /accept invitation/i }));
    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toEqual({ token: TOKEN });
  });
});
