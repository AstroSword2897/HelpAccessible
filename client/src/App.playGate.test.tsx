/**
 * 3.10 / AUDIT-029: /play is behind the Learn & Play gate like the other Play routes. With the flag off a caregiver or
 * child who reaches /play gets the "not on right now" page with a way back to Talk, never the Play home.
 * Renders the real App router; only data hooks, the auth wrapper and the Play home itself are stubbed.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const isLearnAndPlayUiEnabled = vi.hoisted(() => vi.fn(() => false));

vi.mock("@/lib/learn-and-play/featureFlag", () => ({ isLearnAndPlayUiEnabled: () => isLearnAndPlayUiEnabled() }));
vi.mock("@/components/ProtectedRoute", () => ({ ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => ({ activeChildId: null, activeChild: null, children: [], setActiveChildId: () => {} }),
}));
vi.mock("@/hooks/use-child-profile", () => ({ useChildProfile: () => ({ data: undefined, isLoading: false }) }));
vi.mock("@/hooks/use-voice-telemetry-owner", () => ({ VoiceTelemetryOwnerSync: () => null }));
vi.mock("@/lib/learn-and-play/useTrialOutboxReplay", () => ({ LearnAndPlayOutboxReplay: () => null }));
vi.mock("./pages/learn-and-play/PlayHome", () => ({ default: () => <div>PLAY HOME</div> }));

import App from "./App";

function renderAt(path: string) {
  window.history.pushState({}, "", path);
  return render(<App />);
}

afterEach(() => window.history.pushState({}, "", "/"));

describe("/play is gated by Learn & Play (3.10)", () => {
  it("with the flag off, /play shows the unavailable page and a way back to Talk, not the Play home", async () => {
    isLearnAndPlayUiEnabled.mockReturnValue(false);
    renderAt("/play");
    expect(await screen.findByRole("heading", { name: "Games are not on right now" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go to Talk/ })).toHaveAttribute("href", "/child");
    expect(screen.queryByText("PLAY HOME")).not.toBeInTheDocument();
  });

  it("control: with the flag on, /play shows the Play home", async () => {
    isLearnAndPlayUiEnabled.mockReturnValue(true);
    renderAt("/play");
    expect(await screen.findByText("PLAY HOME")).toBeInTheDocument();
  });
});
