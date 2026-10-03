import React from "react";
import { describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../test/setup";
import { useVerifyParentalPin } from "./use-parental-controls";

function wrapper({ children }: { children: React.ReactNode }) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe("useVerifyParentalPin", () => {
  it("reports a wrong PIN with the remaining attempts", async () => {
    server.use(http.post("/api/parental-controls/pin/verify", () => HttpResponse.json({ ok: false, remainingAttempts: 3 }, { status: 401 })));
    const { result } = renderHook(() => useVerifyParentalPin(), { wrapper });
    const outcome = await result.current.mutateAsync("1111");
    expect(outcome).toEqual({ ok: false, kind: "invalid", remainingAttempts: 3 });
  });

  it("does not show an expired session as 'Incorrect PIN. 0 attempts left'", async () => {
    server.use(http.post("/api/parental-controls/pin/verify", () => HttpResponse.json({ message: "Not signed in" }, { status: 401 })));
    const { result } = renderHook(() => useVerifyParentalPin(), { wrapper });
    const outcome = await result.current.mutateAsync("1234");
    await waitFor(() => expect(outcome).toMatchObject({ ok: false, kind: "error" }));
    expect((outcome as { message: string }).message).toMatch(/session has ended/i);
  });
});
