import React from "react";
import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useChildProfile, useUpdateChildProfile } from "./use-child-profile";

function createWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

describe("useChildProfile", () => {
  it("fetches profile", async () => {
    const { result } = renderHook(() => useChildProfile(), { wrapper: createWrapper() });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.name).toBe("My child");
  });

  it("optimistically updates and settles", async () => {
    const { result } = renderHook(
      () => ({ q: useChildProfile(), m: useUpdateChildProfile() }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.q.isSuccess).toBe(true));

    await act(async () => {
      await result.current.m.mutateAsync({ name: "Updated name" });
    });

    await waitFor(() => expect(result.current.m.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.q.data?.name).toBe("Updated name"));
  });
});

