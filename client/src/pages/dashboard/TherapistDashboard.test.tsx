import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../../test/setup";
import TherapistDashboard from "./TherapistDashboard";

/**
 * Found by the therapist synthetic (plan 1.3): the selected child was read from the auth children once, at the first
 * render. On a fresh page load the children arrive after it, so the dashboard stayed empty until the therapist changed
 * the dropdown. The selection now follows the children as they load.
 */
const auth = vi.hoisted(() => ({ value: { children: [] as { id: number; name: string }[], user: { name: "T", role: "therapist" } } }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth.value }));
vi.mock("@/components/layout/DashboardLayout", () => ({ DashboardLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

function summary(displayName: string) {
  return { childProfile: { displayName }, adherence28d: { rate: 0.5 }, activePatterns: [], carePlanItems: [] };
}

function page(client: QueryClient) {
  return (
    <QueryClientProvider client={client}>
      <TherapistDashboard />
    </QueryClientProvider>
  );
}

afterEach(() => {
  auth.value = { ...auth.value, children: [] };
});

describe("TherapistDashboard selects a linked child once the children load", () => {
  it("shows the first linked child's summary when the children arrive after the first render", async () => {
    server.use(http.get("/api/therapist/children/7/summary", () => HttpResponse.json(summary("Child Seven"))));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(page(client));
    expect(screen.getByText(/No linked children/)).toBeTruthy();

    auth.value = { ...auth.value, children: [{ id: 7, name: "Child Seven" }] };
    view.rerender(page(client));

    expect(await screen.findByRole("heading", { name: "Child Seven" })).toBeTruthy();
  });

  it("falls back to the first linked child when the chosen one is no longer linked", async () => {
    server.use(
      http.get("/api/therapist/children/7/summary", () => HttpResponse.json(summary("Child Seven"))),
      http.get("/api/therapist/children/8/summary", () => HttpResponse.json(summary("Child Eight"))),
    );
    auth.value = { ...auth.value, children: [{ id: 7, name: "Child Seven" }, { id: 8, name: "Child Eight" }] };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = render(page(client));
    const select = (await screen.findByRole("combobox")) as HTMLSelectElement;
    select.value = "8";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    expect(await screen.findByRole("heading", { name: "Child Eight" })).toBeTruthy();

    auth.value = { ...auth.value, children: [{ id: 7, name: "Child Seven" }] };
    view.rerender(page(client));

    expect(await screen.findByRole("heading", { name: "Child Seven" })).toBeTruthy();
  });
});
