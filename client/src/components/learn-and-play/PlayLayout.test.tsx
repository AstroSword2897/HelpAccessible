import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { Router } from "wouter";
import { PlayLayout } from "./PlayLayout";

const flags = { lapEnabled: true, childId: 1 as number | null };

vi.mock("@/lib/learn-and-play/featureFlag", () => ({
  isLearnAndPlayUiEnabled: () => flags.lapEnabled,
}));

vi.mock("@/hooks/use-active-child", () => ({
  useActiveChild: () => ({
    activeChildId: flags.childId,
    setActiveChildId: vi.fn(),
  }),
}));

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    children: [{ id: 1, name: "Ada" }],
  }),
}));

vi.mock("@/hooks/use-adaptive-state", () => ({
  useAdaptiveUiContract: () => ({ data: undefined }),
}));

describe("PlayLayout compose slots", () => {
  beforeEach(() => {
    flags.lapEnabled = true;
    flags.childId = 1;
    sessionStorage.clear();
  });

  it("with LAP UI enabled and an active child, composer and Core 40 appear in the Play shell", async () => {
    render(
      <Router>
        <PlayLayout>
          <div>galaxy</div>
        </PlayLayout>
      </Router>,
    );

    expect(screen.getByText("galaxy")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId("communication-composer")).toBeInTheDocument();
    });
    expect(screen.getByTestId("core40-drawer")).toBeInTheDocument();
  });

  it("with LAP disabled, children render without compose slots", () => {
    flags.lapEnabled = false;
    render(
      <Router>
        <PlayLayout>
          <div>galaxy-only</div>
        </PlayLayout>
      </Router>,
    );

    expect(screen.getByText("galaxy-only")).toBeInTheDocument();
    expect(screen.queryByTestId("communication-composer")).toBeNull();
    expect(screen.queryByTestId("core40-drawer")).toBeNull();
  });
});
