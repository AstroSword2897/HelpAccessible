import { describe, expect, it } from "vitest";
import { isNavActive } from "./DashboardLayout";

describe("isNavActive", () => {
  it("highlights exact Learn & Play path", () => {
    expect(isNavActive("/dashboard/learn-and-play", "/dashboard/learn-and-play")).toBe(true);
  });

  it("highlights nested Learn & Play therapist and routines routes", () => {
    expect(isNavActive("/dashboard/learn-and-play/therapist", "/dashboard/learn-and-play")).toBe(
      true,
    );
    expect(isNavActive("/dashboard/learn-and-play/routines", "/dashboard/learn-and-play")).toBe(
      true,
    );
  });

  it("does not highlight sibling dashboard routes", () => {
    expect(isNavActive("/dashboard/analytics", "/dashboard/learn-and-play")).toBe(false);
    expect(isNavActive("/dashboard", "/dashboard/learn-and-play")).toBe(false);
  });

  it("treats Overview as exact-only", () => {
    expect(isNavActive("/dashboard", "/dashboard")).toBe(true);
    expect(isNavActive("/dashboard/learn-and-play", "/dashboard")).toBe(false);
  });
});
