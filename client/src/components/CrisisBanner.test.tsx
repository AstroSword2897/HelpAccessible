import React from "react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { CrisisBanner } from "./CrisisBanner";
import { server } from "../../../test/setup";
import type { CrisisEventsResponse } from "@/hooks/use-crisis-events";

const toastMock = vi.fn();

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: toastMock }),
}));

function createWrapper(qc?: QueryClient) {
  const client =
    qc ??
    new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

const openEvent = {
  id: 10,
  childId: 1,
  triggerType: "caregiver_sos",
  severity: "urgent" as const,
  status: "open",
  title: "Caregiver SOS",
  description: "Help requested now.",
  firedAt: new Date().toISOString(),
  deliverySummary: { inApp: "pending" as const, email: "pending" as const },
};

let crisisState: CrisisEventsResponse = {
  schemaVersion: "1.0.0",
  childId: 1,
  open: [],
  recent: [],
};

beforeEach(() => {
  toastMock.mockClear();
  crisisState = {
    schemaVersion: "1.0.0",
    childId: 1,
    open: [],
    recent: [],
  };
  server.use(
    http.get("/api/crisis/events", () => HttpResponse.json(crisisState, { status: 200 })),
    http.post("/api/crisis/events/:id/viewed", () =>
      HttpResponse.json({ schemaVersion: "1.0.0", eventId: 10, viewed: true }, { status: 200 }),
    ),
  );
});

describe("CrisisBanner", () => {
  it("renders null when open is empty", async () => {
    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("renders alert when open event present", async () => {
    crisisState = { ...crisisState, open: [openEvent] };
    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("Caregiver SOS")).toBeInTheDocument();
    expect(screen.getByText("Help requested now.")).toBeInTheDocument();
  });

  it("says AuXel is not an emergency or monitoring service, and never says call 911, in the full and the compact banner", async () => {
    crisisState = { ...crisisState, open: [openEvent] };
    const { unmount } = render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    await waitFor(() => expect(screen.getByText("AuXel is not an emergency or monitoring service.")).toBeInTheDocument());
    expect(document.body.textContent).not.toMatch(/911/);
    unmount();
    crisisState = { ...crisisState, open: [{ ...openEvent, status: "acknowledged" }] };
    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    await waitFor(() => expect(screen.getByText("AuXel is not an emergency or monitoring service.")).toBeInTheDocument());
    expect(document.body.textContent).not.toMatch(/911/);
  });

  it("calls acknowledge on button click", async () => {
    let acknowledged = false;
    crisisState = { ...crisisState, open: [openEvent] };
    server.use(
      http.post("/api/crisis/events/:id/acknowledge", () => {
        acknowledged = true;
        return HttpResponse.json(
          {
            schemaVersion: "1.0.0",
            eventId: 10,
            previousStatus: "open",
            newStatus: "acknowledged",
            transitionedAt: new Date().toISOString(),
            transitionedBy: 1,
            suppressedUntil: null,
          },
          { status: 200 },
        );
      }),
    );

    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    await waitFor(() => screen.getByRole("button", { name: /acknowledge/i }));
    fireEvent.click(screen.getByRole("button", { name: /acknowledge/i }));
    await waitFor(() => expect(acknowledged).toBe(true));
  });

  it("submits escalate form with handoffTo", async () => {
    let body: Record<string, unknown> | null = null;
    crisisState = {
      ...crisisState,
      open: [{ ...openEvent, status: "acknowledged" }],
    };
    server.use(
      http.post("/api/crisis/events/:id/escalate", async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            schemaVersion: "1.0.0",
            eventId: 10,
            previousStatus: "acknowledged",
            newStatus: "escalated",
            transitionedAt: new Date().toISOString(),
            transitionedBy: 1,
            suppressedUntil: null,
          },
          { status: 200 },
        );
      }),
    );

    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    await waitFor(() => screen.getByRole("button", { name: /get help/i }));
    fireEvent.click(screen.getByRole("button", { name: /get help/i }));
    fireEvent.change(screen.getByPlaceholderText(/who are you contacting/i), {
      target: { value: "Partner" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^escalate$/i }));
    await waitFor(() => expect(body).toEqual({ handoffTo: "Partner" }));
  });

  it("hooks order: empty then populated open list", async () => {
    const qc = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(<CrisisBanner childId={1} />, { wrapper: createWrapper(qc) });
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());

    crisisState = { ...crisisState, open: [openEvent] };
    await qc.invalidateQueries({ queryKey: ["crisisEvents", 1] });
    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    expect(screen.getByText("Caregiver SOS")).toBeInTheDocument();
  });

  it("shows compact banner for acknowledged status", async () => {
    crisisState = {
      ...crisisState,
      open: [{ ...openEvent, status: "acknowledged" }],
    };
    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    await waitFor(() => screen.getByRole("alert"));
    expect(screen.queryByText("Help requested now.")).toBeNull();
    expect(screen.getByRole("button", { name: /mark resolved/i })).toBeInTheDocument();
  });
});

// D-4 (crisis audit F2): every open alert stays visible; none hides behind another.
describe("CrisisBanner with several open alerts", () => {
  const safety = { ...openEvent, id: 21, triggerType: "child_safety_signal", severity: "critical" as const, title: "Your child pressed Not safe", description: "Check on your child now." };
  const warning = { ...openEvent, id: 22, triggerType: "pattern_threshold", severity: "warning" as const, title: "More hard moments this week", description: "A pattern to review." };

  it("leads with the first (most important) alert and lists the others, each marked seen", async () => {
    const viewed: string[] = [];
    server.use(
      http.post("/api/crisis/events/:id/viewed", ({ params }) => {
        viewed.push(String(params.id));
        return HttpResponse.json({ schemaVersion: "1.0.0", eventId: Number(params.id), viewed: true }, { status: 200 });
      }),
    );
    crisisState = { ...crisisState, open: [safety, warning] };
    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });

    expect(await screen.findByText("Your child pressed Not safe")).toBeInTheDocument();
    expect(screen.getByText("1 more alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "More hard moments this week" })).toBeInTheDocument();
    await waitFor(() => expect(viewed.sort()).toEqual(["21", "22"]));
  });

  it("tapping another alert brings it forward with its own actions", async () => {
    crisisState = { ...crisisState, open: [safety, warning] };
    render(<CrisisBanner childId={1} />, { wrapper: createWrapper() });
    fireEvent.click(await screen.findByRole("button", { name: "More hard moments this week" }));
    expect(await screen.findByText("A pattern to review.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Your child pressed Not safe" })).toBeInTheDocument();
  });
});
