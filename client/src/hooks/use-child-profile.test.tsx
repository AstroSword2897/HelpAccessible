import React from "react";
import { describe, expect, it } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { useChildProfile, useUpdateChildProfile } from "./use-child-profile";
import { server } from "../../../test/setup";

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

  it("fetches and updates an explicitly selected child", async () => {
    let childTwoProfile = {
      id: 2,
      userId: 1,
      name: "Second child",
      avatar: "default-avatar.png",
      theme: "calm",
      complexityLevel: 3,
      interfaceType: "hybrid",
      sensoryPreferences: { sound: true, vibration: false, visualFeedback: true },
      communicationBoard: { icons: {} as Record<string, string> },
    };

    server.use(
      http.get("/api/child-profile", ({ request }) => {
        const url = new URL(request.url);
        if (url.searchParams.get("childId") === "2") {
          return HttpResponse.json(childTwoProfile, { status: 200 });
        }
        return HttpResponse.json({ id: 1, name: "My child" }, { status: 200 });
      }),
      http.put("/api/child-profile", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        if (body.childId === 2) {
          childTwoProfile = {
            ...childTwoProfile,
            ...(typeof body.name === "string" ? { name: body.name } : {}),
            ...(typeof body.complexityLevel === "number" ? { complexityLevel: body.complexityLevel } : {}),
          };
          return HttpResponse.json(childTwoProfile, { status: 200 });
        }
        return HttpResponse.json({ id: 1, name: "My child" }, { status: 200 });
      }),
    );

    const { result } = renderHook(
      () => ({ q: useChildProfile(2), m: useUpdateChildProfile() }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.q.isSuccess).toBe(true));
    expect(result.current.q.data?.id).toBe(2);
    expect(result.current.q.data?.name).toBe("Second child");

    await act(async () => {
      await result.current.m.mutateAsync({ childId: 2, name: "Second child updated", complexityLevel: 4 });
    });

    await waitFor(() => expect(result.current.m.isSuccess).toBe(true));
    await waitFor(() => expect(result.current.q.data?.name).toBe("Second child updated"));
    expect(result.current.q.data?.complexityLevel).toBe(4);
  });
});

