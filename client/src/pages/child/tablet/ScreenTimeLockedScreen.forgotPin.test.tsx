// PIN-1: the screen-time unlock offers "Forgot your PIN?" after three wrong tries, and the new PIN unlocks the same
// choice (exit or +15 minutes) as a correctly typed PIN.
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../../../test/setup";
import { ScreenTimeLockedScreen } from "./ScreenTimeLockedScreen";

describe("ScreenTimeLockedScreen: forgot PIN", () => {
  it("after three wrong tries, the emailed code sets a new PIN and exit uses it", async () => {
    let remaining = 5;
    server.use(
      http.post("/api/parental-controls/pin/verify", () => {
        remaining -= 1;
        return HttpResponse.json({ ok: false, remainingAttempts: remaining }, { status: 401 });
      }),
      http.post("/api/parental-controls/pin/forgot", () =>
        HttpResponse.json({ ok: true, sentTo: "ca…@example.com", expiresInMinutes: 2 }),
      ),
      http.post("/api/parental-controls/pin/reset", () => HttpResponse.json({ pinIsSet: true, pinLockEnabled: true })),
    );
    const onExit = vi.fn();
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false }, queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <ScreenTimeLockedScreen childId={7} reason="daily_limit" onExit={onExit} />
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Caregiver unlock" }));
    for (const left of [4, 3, 2]) {
      expect(screen.queryByRole("button", { name: /forgot your pin/i })).toBeNull();
      for (const d of ["1", "1", "1", "1"]) fireEvent.click(screen.getByRole("button", { name: d }));
      fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
      await screen.findByText(new RegExp(`${left} attempts? left`));
    }
    fireEvent.click(screen.getByRole("button", { name: /forgot your pin/i }));

    fireEvent.change(await screen.findByLabelText("Code from your email"), { target: { value: "123456" } });
    fireEvent.change(screen.getByLabelText("New PIN"), { target: { value: "8642" } });
    fireEvent.change(screen.getByLabelText("New PIN again"), { target: { value: "8642" } });
    fireEvent.click(screen.getByRole("button", { name: "Set new PIN" }));

    fireEvent.click(await screen.findByRole("button", { name: "Exit to Home" }));
    expect(onExit).toHaveBeenCalledWith("8642");
  });
});
