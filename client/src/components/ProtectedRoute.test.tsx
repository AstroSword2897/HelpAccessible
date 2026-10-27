import React from "react";
import { describe, expect, it } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Router } from "wouter";
import { delay, http, HttpResponse } from "msw";
import { server } from "../../../test/setup";
import {
  ProtectedRoute,
  isChildModeLockedRoute,
  isChildSafeRoute,
  pathnameOf,
} from "./ProtectedRoute";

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

describe("pathnameOf / child-safe routes", () => {
  it("strips query and hash from tablet mode URLs", () => {
    expect(pathnameOf("/child?mode=talk")).toBe("/child");
    expect(pathnameOf("/child?mode=world#x")).toBe("/child");
  });

  it("only /child and /play are child-safe; caregiver surfaces are locked", () => {
    expect(isChildSafeRoute("/child")).toBe(true);
    expect(isChildSafeRoute("/child?mode=talk")).toBe(true);
    expect(isChildSafeRoute("/play/domain/communication")).toBe(true);
    expect(isChildSafeRoute("/dashboard")).toBe(false);
    expect(isChildSafeRoute("/assessment")).toBe(false);
    expect(isChildSafeRoute("/welcome")).toBe(false);
    expect(isChildModeLockedRoute("/assessment")).toBe(true);
    expect(isChildModeLockedRoute("/child?mode=world")).toBe(false);
  });
});

describe("ProtectedRoute child-mode gate", () => {
  it("renders the protected content normally when child mode is not active", async () => {
    renderProtected("/dashboard/analytics");
    await waitFor(() => {
      expect(screen.getByTestId("protected-content")).toBeInTheDocument();
    });
  });

  it("renders a lock screen on dashboard while child mode is active", async () => {
    server.use(
      http.get("/api/child-mode/status", () =>
        HttpResponse.json({ active: true, childId: 1 }, { status: 200 }),
      ),
      http.get("/api/parental-controls", () =>
        HttpResponse.json({ pinIsSet: true, pinLockEnabled: true }, { status: 200 }),
      ),
    );
    renderProtected("/dashboard/analytics");

    await waitFor(() => {
      expect(screen.getByText("A child is using this tablet")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("protected-content")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enter caregiver PIN" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go back" })).toBeInTheDocument();
  });

  it("locks /assessment while child mode is active", async () => {
    server.use(
      http.get("/api/child-mode/status", () =>
        HttpResponse.json({ active: true, childId: 1 }, { status: 200 }),
      ),
    );
    renderProtected("/assessment");

    await waitFor(() => {
      expect(screen.getByText("A child is using this tablet")).toBeInTheDocument();
    });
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

  it("does not lock /child?mode=* tablet features while child mode is active", async () => {
    server.use(
      http.get("/api/child-mode/status", () =>
        HttpResponse.json({ active: true, childId: 1 }, { status: 200 }),
      ),
    );
    renderProtected("/child?mode=talk");

    await waitFor(() => {
      expect(screen.getByTestId("protected-content")).toBeInTheDocument();
    });
    expect(screen.queryByText("A child is using this tablet")).not.toBeInTheDocument();
  });

  it("never renders caregiver content while child-mode status is still loading", async () => {
    server.use(http.get("/api/child-mode/status", async () => {
      await delay("infinite");
      return HttpResponse.json({ active: false, childId: null });
    }));
    renderProtected("/dashboard/analytics");

    await waitFor(() => {
      expect(screen.getByRole("status", { name: "Checking tablet mode" })).toBeInTheDocument();
    });
    expect(screen.queryByTestId("protected-content")).not.toBeInTheDocument();
  });

  it("fails closed for caregiver content when child-mode status cannot be loaded", async () => {
    server.use(
      http.get("/api/child-mode/status", () => HttpResponse.json({ message: "boom" }, { status: 500 })),
    );
    renderProtected("/dashboard/analytics");

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    });
    expect(screen.queryByTestId("protected-content")).not.toBeInTheDocument();
  });

  it("does not delay Talk (/child) while child-mode status is still loading", async () => {
    server.use(http.get("/api/child-mode/status", async () => {
      await delay("infinite");
      return HttpResponse.json({ active: true, childId: 1 });
    }));
    renderProtected("/child?mode=talk");

    await waitFor(() => {
      expect(screen.getByTestId("protected-content")).toBeInTheDocument();
    });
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

// D-1: setup is decided from the server's record, the same on every device; never from browser storage or
// "has a child" (sign-up already creates one).
describe("ProtectedRoute setup gate (D-1)", () => {
  const me = (children: unknown[]) =>
    server.use(
      http.get("/api/auth/me", () =>
        HttpResponse.json({ user: { id: 1, email: "t@example.com", name: "T" }, children, defaultChildId: 1 }, { status: 200 }),
      ),
    );

  it("a caregiver whose child has no setup record goes to /welcome, even with the old browser flag set", async () => {
    window.localStorage.setItem("auxel_onboarding_complete_v1", "1");
    me([{ id: 1, name: "My child", setupAcknowledgedAt: null }]);
    renderProtected("/dashboard");
    // Redirected to setup (this harness renders the same placeholder at every path, so the path is the evidence).
    await waitFor(() => expect(window.location.pathname).toBe("/welcome"));
    window.localStorage.removeItem("auxel_onboarding_complete_v1");
  });

  it("a caregiver whose child has the setup record gets in, with no browser flag", async () => {
    window.localStorage.removeItem("auxel_onboarding_complete_v1");
    me([{ id: 1, name: "My child", setupAcknowledgedAt: "2026-10-23T10:00:00.000Z" }]);
    renderProtected("/dashboard");
    expect(await screen.findByTestId("protected-content")).toBeInTheDocument();
  });
});
