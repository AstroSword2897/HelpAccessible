// V1-11 (docs/backlog/V1-11-welcome-destinations-pin.md): the welcome page's caregiver destinations ask for the PIN
// with the same rule as the home page's "Open dashboard": PIN lock on, or PIN settings unknown (fail closed).
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { server } from "../../../test/setup";

const updateChildProfile = vi.fn(async () => ({}));

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: { name: "Caregiver" }, refetch: vi.fn(async () => ({})) }),
}));
vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => ({ children: [], activeChildId: 7, activeChild: { name: "Kid" }, setActiveChildId: vi.fn() }),
}));
vi.mock("@/hooks/use-child-profile", () => ({
  useChildProfile: () => ({ data: { name: "Kid" } }),
  useUpdateChildProfile: () => ({ mutateAsync: updateChildProfile, isPending: false }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import Onboarding from "./Onboarding";

const realLocation = window.location;
let navigatedTo: string[] = [];

function arrange(controls: { status: number; body?: unknown }, verifyOk = true) {
  const verifyCalls: string[] = [];
  server.use(
    http.get("/api/parental-controls", () =>
      HttpResponse.json(controls.body ?? { message: "error" }, { status: controls.status }),
    ),
    http.post("/api/parental-controls/pin/verify", async ({ request }) => {
      const body = (await request.json()) as { pin: string };
      verifyCalls.push(body.pin);
      return verifyOk
        ? HttpResponse.json({ ok: true })
        : HttpResponse.json({ ok: false, remainingAttempts: 4 }, { status: 401 });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Onboarding />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Other destinations" }));
  return { verifyCalls };
}

function typePin(pin: string) {
  for (const d of pin) fireEvent.click(screen.getByRole("button", { name: d }));
  fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
}

const LOCK_ON = { status: 200, body: { pinIsSet: true, pinLockEnabled: true } };
const LOCK_OFF = { status: 200, body: { pinIsSet: true, pinLockEnabled: false } };

describe("Onboarding: caregiver destinations ask for the PIN", () => {
  beforeEach(() => {
    navigatedTo = [];
    updateChildProfile.mockClear();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: {
        ...realLocation,
        pathname: "/welcome",
        search: "",
        get href() {
          return "http://localhost/welcome";
        },
        set href(value: string) {
          navigatedTo.push(value);
        },
      },
    });
  });
  afterEach(() => {
    Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  });

  for (const [button, destination] of [
    ["Run skill assessment", "/assessment"],
    ["Configure tablet", "/dashboard/config"],
    ["Go to dashboard", "/dashboard"],
    ["Skip for now", "/dashboard"],
  ] as const) {
    it(`${button}: with the PIN lock on, nothing is saved or opened until the right PIN`, async () => {
      const { verifyCalls } = arrange(LOCK_ON);
      await waitFor(() => expect(screen.getByRole("button", { name: button })).toBeTruthy());
      // Let the PIN settings load so the decision is the real "lock on", not the loading fallback.
      await new Promise((r) => setTimeout(r, 30));

      fireEvent.click(screen.getByRole("button", { name: button }));
      expect(await screen.findByRole("dialog")).toBeTruthy();
      expect(updateChildProfile).not.toHaveBeenCalled();
      expect(navigatedTo).toEqual([]);

      typePin("2468");
      await waitFor(() => expect(navigatedTo).toEqual([destination]));
      expect(verifyCalls).toEqual(["2468"]);
      expect(updateChildProfile).toHaveBeenCalledTimes(1);
    });
  }

  it("a wrong PIN stays on the welcome page with nothing saved", async () => {
    arrange(LOCK_ON, false);
    fireEvent.click(await screen.findByRole("button", { name: "Go to dashboard" }));
    await screen.findByRole("dialog");
    typePin("1111");
    expect(await screen.findByText(/4 attempts? left/i)).toBeTruthy();
    expect(navigatedTo).toEqual([]);
    expect(updateChildProfile).not.toHaveBeenCalled();
  });

  it("Cancel closes the prompt with nothing saved or opened", async () => {
    arrange(LOCK_ON);
    fireEvent.click(await screen.findByRole("button", { name: "Configure tablet" }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(navigatedTo).toEqual([]);
    expect(updateChildProfile).not.toHaveBeenCalled();
  });

  it("with the PIN lock off, Go to dashboard goes straight on (no prompt)", async () => {
    const { verifyCalls } = arrange(LOCK_OFF);
    await new Promise((r) => setTimeout(r, 30));
    fireEvent.click(screen.getByRole("button", { name: "Go to dashboard" }));
    await waitFor(() => expect(navigatedTo).toEqual(["/dashboard"]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(verifyCalls).toEqual([]);
  });

  it("when the PIN settings can't be read, the prompt opens (fail closed)", async () => {
    arrange({ status: 500 });
    await new Promise((r) => setTimeout(r, 30));
    fireEvent.click(screen.getByRole("button", { name: "Go to dashboard" }));
    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(navigatedTo).toEqual([]);
  });

  it("Open child tablet never asks for the PIN", async () => {
    arrange(LOCK_ON);
    await new Promise((r) => setTimeout(r, 30));
    fireEvent.click(screen.getByRole("button", { name: "Open child tablet" }));
    await waitFor(() => expect(navigatedTo).toEqual(["/child"]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
