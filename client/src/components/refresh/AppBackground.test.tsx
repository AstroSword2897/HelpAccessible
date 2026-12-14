import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ uiRefresh: true }));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));

import { AppBackground } from "./AppBackground";

describe("AppBackground", () => {
  it("uiRefresh on: a flat background, no polka layers", () => {
    state.uiRefresh = true;
    const { container } = render(<AppBackground><p>page</p></AppBackground>);
    expect(screen.getByText("page")).toBeInTheDocument();
    expect(container.querySelector(".polka-root")).toBeNull();
    expect(container.querySelector("[data-background='flat']")).not.toBeNull();
  });

  it("uiRefresh off: the existing polka background", () => {
    state.uiRefresh = false;
    const { container } = render(<AppBackground><p>page</p></AppBackground>);
    expect(container.querySelector(".polka-root")).not.toBeNull();
  });
});
