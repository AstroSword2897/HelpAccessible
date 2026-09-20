import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { http, HttpResponse } from "msw";
import { server } from "../../../test/setup";
import { ProtectedRoute } from "./ProtectedRoute";

function createWrapper() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={qc}>
        <Router>{children}</Router>
      </QueryClientProvider>
    );
  };
}

function renderProtected(path: string) {
  window.history.replaceState(null, "", path);
  render(
    <ProtectedRoute>
      <div data-testid="protected-content">Secret caregiver content</div>
    </ProtectedRoute>,
    { wrapper: createWrapper() },
  );
}

describe("ProtectedRoute child-mode gate", () => {
  it("renders the protected content normally when child mode is not active", async () => {
    renderProtected("/dashboard/analytics");
    await waitFor(() => {
      expect(screen.getByTestId("protected-content")).toBeInTheDocument();
    });
  });

  it("renders a lock screen instead of caregiver-only content while child mode is active", async () => {
    server.use(
      http.get("/api/child-mode/status", () =>
        HttpResponse.json({ active: true, childId: 1 }, { status: 200 }),
      ),
    );
    renderProtected("/dashboard/analytics");

    await waitFor(() => {
      expect(screen.getByText("A child is using this tablet")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("protected-content")).not.toBeInTheDocument();
  });

  it("does not lock /child even while child mode is active", async () => {
    server.use(
      http.get("/api/child-mode/status", () =>
        HttpResponse.json({ active: true, childId: 1 }, { status: 200 }),
      ),
    );
    renderProtected("/child");

    await waitFor(() => {
      expect(screen.getByTestId("protected-content")).toBeInTheDocument();
    });
    expect(screen.queryByText("A child is using this tablet")).not.toBeInTheDocument();
  });

  it("does not lock /play (Playtime gameplay) while child mode is active", async () => {
    server.use(
      http.get("/api/child-mode/status", () =>
        HttpResponse.json({ active: true, childId: 1 }, { status: 200 }),
      ),
    );
    renderProtected("/play/domain/communication");

    await waitFor(() => {
      expect(screen.getByTestId("protected-content")).toBeInTheDocument();
    });
  });
});
