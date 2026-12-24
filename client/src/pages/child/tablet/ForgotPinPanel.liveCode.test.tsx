// PIN-1 §9 (docs/backlog/PIN-1-forgot-pin-email-reset.md): one live code at a time. Reopening the panel while a code is
// still live must not send another (a new send voids the code the caregiver already holds), and the keypad must
// point back to the code form instead of inviting the code to be typed as a PIN.
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../../../test/setup";
import { ScreenTimeLockedScreen } from "./ScreenTimeLockedScreen";

const CODE_LIFETIME_MS = 2 * 60_000;

function arrange(resetResponse?: () => Response) {
  let remaining = 5;
  const forgotRequests: number[] = [];
  server.use(
    http.post("/api/parental-controls/pin/verify", () => {
      remaining -= 1;
      return HttpResponse.json({ ok: false, remainingAttempts: remaining }, { status: 401 });
    }),
    http.post("/api/parental-controls/pin/forgot", () => {
      forgotRequests.push(Date.now());
      return HttpResponse.json({ ok: true, sentTo: "ca…@example.com", expiresInMinutes: 2 });
    }),
    http.post(
      "/api/parental-controls/pin/reset",
      resetResponse ?? (() => HttpResponse.json({ pinIsSet: true, pinLockEnabled: true })),
    ),
  );
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ScreenTimeLockedScreen childId={7} reason="outside_window" onExit={vi.fn()} />
    </QueryClientProvider>,
  );
  return { forgotRequests };
}

async function failThreeTimes() {
  fireEvent.click(screen.getByRole("button", { name: "Caregiver unlock" }));
  for (const left of [4, 3, 2]) {
    for (const d of ["1", "1", "1", "1"]) fireEvent.click(screen.getByRole("button", { name: d }));
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await screen.findByText(new RegExp(`${left} attempts? left`));
  }
}

async function openForgotAndWaitForSend() {
  fireEvent.click(screen.getByRole("button", { name: /forgot your pin/i }));
  await screen.findByLabelText("Code from your email");
}

describe("ForgotPinPanel: one live code at a time", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("going Back and reopening while the code is live sends nothing and shows the form at once", async () => {
    const { forgotRequests } = arrange();
    await failThreeTimes();
    await openForgotAndWaitForSend();
    expect(forgotRequests).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    // The keypad points back to the form rather than inviting the code to be typed as a PIN.
    expect(screen.queryByRole("button", { name: /forgot your pin/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enter the code from your email" }));

    expect(await screen.findByLabelText("Code from your email")).toBeTruthy();
    expect(screen.getByText(/we already emailed a 6-digit code to ca…@example\.com/i)).toBeTruthy();
    // Give any stray send time to land before counting.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(forgotRequests).toHaveLength(1);
  });

  it("once the code has run out, the keypad says Forgot again and reopening sends a new code", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { forgotRequests } = arrange();
    await failThreeTimes();
    await openForgotAndWaitForSend();

    await act(async () => {
      vi.advanceTimersByTime(CODE_LIFETIME_MS + 1_000);
    });
    // Run-out is explained while the form is open.
    expect(await screen.findByText(/this code has run out\. tap send a new code\./i)).toBeTruthy();
    expect(screen.queryByLabelText("Code from your email")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("button", { name: "Enter the code from your email" })).toBeNull();
    await openForgotAndWaitForSend();
    expect(forgotRequests).toHaveLength(2);
  });

  it("Send a new code sends again and says earlier codes no longer work", async () => {
    const { forgotRequests } = arrange();
    await failThreeTimes();
    await openForgotAndWaitForSend();

    fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    expect(
      await screen.findByText(/a new code is on its way\. use the newest email — earlier codes no longer work\./i),
    ).toBeTruthy();
    expect(forgotRequests).toHaveLength(2);
  });

  it("a wrong code says to use the newest email and how many tries are left", async () => {
    arrange(() => HttpResponse.json({ ok: false, remainingAttempts: 3 }, { status: 401 }));
    await failThreeTimes();
    await openForgotAndWaitForSend();

    fireEvent.change(screen.getByLabelText("Code from your email"), { target: { value: "111111" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "8642" } });
    fireEvent.change(screen.getByLabelText("New PIN again"), { target: { value: "8642" } });
    fireEvent.click(screen.getByRole("button", { name: "Set new PIN" }));

    expect(await screen.findByText(/that code is not right\. 3 tries left\. use the code from the newest email\./i))
      .toBeTruthy();
  });
});
