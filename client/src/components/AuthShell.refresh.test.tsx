import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ uiRefresh: true }));
vi.mock("@/lib/uiRefreshFlag", () => ({ isUiRefreshEnabled: () => state.uiRefresh }));

import { AuthShell } from "./AuthShell";

const shell = () =>
  render(
    <AuthShell title="Sign in" description="Welcome back.">
      <button type="submit">Sign in</button>
    </AuthShell>,
  );

describe("AuthShell", () => {
  it("with uiRefresh on: caregiver band and mascot, same form, notice and Home link", () => {
    state.uiRefresh = true;
    const { container } = shell();
    expect(container.querySelector("[data-area='care']")).not.toBeNull();
    expect(container.querySelector("svg[data-pose]")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText(/does not replace licensed medical or crisis care/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Home/ })).toHaveAttribute("href", "/");
  });

  it("with uiRefresh off: no band and no mascot", () => {
    state.uiRefresh = false;
    const { container } = shell();
    expect(container.querySelector("[data-area='care']")).toBeNull();
    expect(container.querySelector("svg[data-pose]")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });
});
