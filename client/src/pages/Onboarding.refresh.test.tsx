import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  uiRefresh: true,
  learnAndPlay: false,
  theme: "playful",
  mutateAsync: vi.fn(),
}));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));
vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => state.learnAndPlay }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { name: "Caregiver" }, refetch: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => ({ children: [{ id: 5, name: "Kid" }], activeChildId: 5, activeChild: { id: 5, name: "Kid" }, setActiveChildId: vi.fn() }),
}));
vi.mock("@/hooks/use-child-profile", () => ({
  useChildProfile: () => ({ data: { name: "Kid", theme: state.theme } }),
  useUpdateChildProfile: () => ({ mutateAsync: state.mutateAsync, isPending: false }),
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));

import Onboarding from "./Onboarding";

beforeEach(() => {
  Object.assign(state, { uiRefresh: true, learnAndPlay: false, theme: "playful" });
  state.mutateAsync = vi.fn().mockResolvedValue({});
});

async function submitWithConsent() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: /Open child tablet/ }));
  await waitFor(() => expect(state.mutateAsync).toHaveBeenCalledTimes(1));
  return state.mutateAsync.mock.calls[0][0] as Record<string, unknown>;
}

describe("/welcome with uiRefresh on", () => {
  it("shows three numbered sections with progress, and keeps every existing field and button", () => {
    render(<Onboarding />);
    expect(screen.getByRole("progressbar", { name: "Setup progress" })).toBeInTheDocument();
    for (const h of ["1. Names", "2. Choose a look", "3. Confirm and open"]) {
      expect(screen.getByRole("heading", { name: h })).toBeInTheDocument();
    }
    expect(document.getElementById("caregiver-name")).not.toBeNull();
    expect(document.getElementById("child-name")).not.toBeNull();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /Other destinations/ })).toBeInTheDocument();
  });

  it("offers Calm and Standard (no Lively while Playtime is off), preselected from the profile", () => {
    state.theme = "calm";
    render(<Onboarding />);
    expect(screen.getByRole("radio", { name: /Calm/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Standard/ })).not.toBeChecked();
    expect(screen.queryByRole("radio", { name: /Lively/ })).toBeNull();
  });

  it("saves the caregiver's look as the profile theme with setup", async () => {
    render(<Onboarding />);
    fireEvent.click(screen.getByRole("radio", { name: /Calm/ }));
    const update = await submitWithConsent();
    expect(update).toMatchObject({ childId: 5, acknowledgeSetup: true, theme: "calm" });
  });

  it("an unchanged look sends no theme", async () => {
    render(<Onboarding />);
    const update = await submitWithConsent();
    expect(update).not.toHaveProperty("theme");
  });
});

describe("/welcome with uiRefresh off", () => {
  it("has no look picker or progress, and never sends a theme", async () => {
    state.uiRefresh = false;
    render(<Onboarding />);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    const update = await submitWithConsent();
    expect(update).not.toHaveProperty("theme");
  });
});
