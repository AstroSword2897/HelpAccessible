import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  uiRefresh: true,
  user: null as null | { name: string },
  children: [] as Array<{ id: number; setupCompletedAt?: string | null }>,
  setupComplete: false,
  pinLockEnabled: true,
  learnAndPlay: false,
}));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));
vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => state.learnAndPlay }));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ user: state.user, isLoading: false, logout: { mutate: vi.fn() }, children: state.children }),
  isSetupComplete: () => state.setupComplete,
}));
vi.mock("@/hooks/use-parental-controls", () => ({ useParentalControls: () => ({ data: { pinLockEnabled: state.pinLockEnabled }, isLoading: false }) }));
vi.mock("@/hooks/use-child-mode", () => ({ useChildModeStatus: () => ({ data: { active: false } }), useExitChildMode: () => ({ mutateAsync: vi.fn() }) }));
vi.mock("@/pages/child/tablet/PinExitModal", () => ({
  PinExitModal: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Caregiver PIN required" /> : null),
}));

import { MEDICAL_NOTICE_SHORT } from "@shared/legal/medicalNotice";
import Home from "./Home";

beforeEach(() => {
  Object.assign(state, { uiRefresh: true, user: null, children: [], setupComplete: false, pinLockEnabled: true, learnAndPlay: false });
});

describe("Home with uiRefresh on", () => {
  it("shows the hero, the product picture, the three areas, the trust strip and the medical notice", () => {
    render(<Home />);
    expect(screen.getByRole("heading", { level: 1, name: "Every child has something to say" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Get started/ })).toHaveAttribute("href", "/signup");
    expect(screen.getAllByRole("link", { name: /Sign in/ }).length).toBeGreaterThan(0);
    for (const area of ["Talk", "Playtime", "Care guidance"]) {
      expect(screen.getByRole("heading", { name: area })).toBeInTheDocument();
    }
    expect(screen.getByText(/Coming later/)).toBeInTheDocument();
    expect(screen.getByText("Consent first")).toBeInTheDocument();
    expect(screen.getByText(MEDICAL_NOTICE_SHORT)).toBeInTheDocument();
  });

  it("says nothing is coming later when Playtime is on", () => {
    state.learnAndPlay = true;
    render(<Home />);
    expect(screen.queryByText(/Coming later/)).toBeNull();
  });

  it("signed in: Continue setup, and the dashboard still asks for the PIN", () => {
    state.user = { name: "Caregiver" };
    state.children = [{ id: 1 }];
    state.setupComplete = true;
    render(<Home />);
    expect(screen.getByRole("link", { name: /Continue setup/ })).toHaveAttribute("href", "/welcome");
    fireEvent.click(screen.getByRole("button", { name: /Open dashboard/ }));
    expect(screen.getByRole("dialog", { name: "Caregiver PIN required" })).toBeInTheDocument();
  });
});

describe("Home with uiRefresh off", () => {
  it("renders the existing page and none of the refresh", () => {
    state.uiRefresh = false;
    render(<Home />);
    expect(screen.queryByRole("heading", { name: "Every child has something to say" })).toBeNull();
    expect(screen.getByRole("link", { name: /Get started/ })).toHaveAttribute("href", "/signup");
    expect(screen.getByText("Guided setup")).toBeInTheDocument();
  });
});
