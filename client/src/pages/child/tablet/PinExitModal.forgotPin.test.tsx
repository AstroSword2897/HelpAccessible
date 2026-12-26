// PIN-1 (docs/backlog/PIN-1-forgot-pin-email-reset.md): "Forgot your PIN?" appears only after the third wrong PIN,
// emails a code, and finishes with the new PIN so the caregiver leaves in the same step.
import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../../../test/setup";
import { PinExitModal } from "./PinExitModal";

const calls = { forgot: 0, reset: [] as unknown[] };

function serveWrongPins() {
  let remaining = 5;
  server.use(
    http.post("/api/parental-controls/pin/verify", () => {
      remaining -= 1;
      return HttpResponse.json({ ok: false, remainingAttempts: remaining }, { status: 401 });
    }),
    http.post("/api/parental-controls/pin/forgot", () => {
      calls.forgot += 1;
      return HttpResponse.json({ ok: true, sentTo: "ca…@example.com", expiresInMinutes: 2 });
    }),
    http.post("/api/parental-controls/pin/reset", async ({ request }) => {
      calls.reset.push(await request.json());
      return HttpResponse.json({ pinIsSet: true, pinLockEnabled: true });
    }),
  );
}

function renderModal(onVerified = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PinExitModal open onClose={() => {}} onVerified={onVerified} />
    </QueryClientProvider>,
  );
  return onVerified;
}

async function enterWrongPin(expectedRemaining: number) {
  for (const d of ["1", "1", "1", "1"]) fireEvent.click(screen.getByRole("button", { name: d }));
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
  await screen.findByText(new RegExp(`${expectedRemaining} attempts? left`));
}

describe("PinExitModal: forgot PIN", () => {
  beforeEach(() => {
    calls.forgot = 0;
    calls.reset = [];
    serveWrongPins();
  });

  it("no button before three wrong tries; the button appears after the third", async () => {
    renderModal();
    expect(screen.queryByRole("button", { name: /forgot your pin/i })).toBeNull();
    await enterWrongPin(4);
    await enterWrongPin(3);
    expect(screen.queryByRole("button", { name: /forgot your pin/i })).toBeNull();
    await enterWrongPin(2);
    expect(screen.getByRole("button", { name: /forgot your pin/i })).toBeTruthy();
  });

  it("emails a code, then sets the new PIN and finishes with it", async () => {
    const onVerified = renderModal();
    await enterWrongPin(4);
    await enterWrongPin(3);
    await enterWrongPin(2);
    fireEvent.click(screen.getByRole("button", { name: /forgot your pin/i }));

    await screen.findByText(/we emailed a 6-digit code to ca…@example\.com/i);
    expect(screen.getByText(/expires in 2 minutes/i)).toBeTruthy();
    expect(calls.forgot).toBe(1);

    fireEvent.change(screen.getByLabelText("Code from your email"), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "135790" } });
    fireEvent.change(screen.getByLabelText("New PIN again"), { target: { value: "135790" } });
    fireEvent.click(screen.getByRole("button", { name: "Set new PIN" }));

    await waitFor(() => expect(onVerified).toHaveBeenCalledWith("135790"));
    expect(calls.reset).toEqual([{ code: "123456", pin: "135790" }]);
  });

  it("new PINs that don't match are refused without calling the server", async () => {
    const onVerified = renderModal();
    await enterWrongPin(4);
    await enterWrongPin(3);
    await enterWrongPin(2);
    fireEvent.click(screen.getByRole("button", { name: /forgot your pin/i }));
    await screen.findByLabelText("Code from your email");

    fireEvent.change(screen.getByLabelText("Code from your email"), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "135790" } });
    fireEvent.change(screen.getByLabelText("New PIN again"), { target: { value: "135791" } });
    fireEvent.click(screen.getByRole("button", { name: "Set new PIN" }));

    expect(await screen.findByText(/the two new pins don't match/i)).toBeTruthy();
    expect(calls.reset).toEqual([]);
    expect(onVerified).not.toHaveBeenCalled();
  });

  it("shows the server's reason when the code is wrong, and the caregiver can try again", async () => {
    server.use(
      http.post("/api/parental-controls/pin/reset", () =>
        HttpResponse.json({ ok: false, remainingAttempts: 4 }, { status: 401 }),
      ),
    );
    const onVerified = renderModal();
    await enterWrongPin(4);
    await enterWrongPin(3);
    await enterWrongPin(2);
    fireEvent.click(screen.getByRole("button", { name: /forgot your pin/i }));
    await screen.findByLabelText("Code from your email");

    fireEvent.change(screen.getByLabelText("Code from your email"), { target: { value: "000000" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "135790" } });
    fireEvent.change(screen.getByLabelText("New PIN again"), { target: { value: "135790" } });
    fireEvent.click(screen.getByRole("button", { name: "Set new PIN" }));

    expect(await screen.findByText(/that code is not right\. 4 tries left/i)).toBeTruthy();
    expect(onVerified).not.toHaveBeenCalled();
  });
});
