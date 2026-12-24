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

// Owner decision 2026-12-14: the sign-in pages keep the existing logo and the original colours, so uiRefresh
// changes nothing here.
describe("AuthShell", () => {
  it("with uiRefresh on: the existing logo and original page, no mascot and no new band", () => {
    state.uiRefresh = true;
    const on = shell();
    const onClass = (on.container.firstElementChild as HTMLElement).className;
    expect(on.container.querySelector("img[src='/auxel-logo.png']")).not.toBeNull();
    expect(on.container.querySelector("svg[data-pose]")).toBeNull();
    expect(on.container.querySelector("[data-area]")).toBeNull();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText(/does not replace licensed medical or crisis care/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Home/ })).toHaveAttribute("href", "/");
    on.unmount();

    state.uiRefresh = false;
    const off = shell();
    expect((off.container.firstElementChild as HTMLElement).className).toBe(onClass);
  });
});
