import { describe, expect, it } from "vitest";
import { safeReturnTo, therapistAcceptLoginHref } from "./safeReturnTo";

describe("safeReturnTo", () => {
  it("allows the therapist accept path with its query", () => {
    expect(safeReturnTo("/dashboard/therapist/accept?token=abc")).toBe("/dashboard/therapist/accept?token=abc");
  });

  it.each([
    ["protocol-relative", "//evil.example/dashboard/therapist/accept"],
    ["absolute URL", "https://evil.example/dashboard/therapist/accept"],
    ["backslash trick", "/\\evil.example"],
    ["javascript scheme", "javascript:alert(1)"],
    ["path not on the allowlist", "/dashboard/account"],
    ["dot-segment escape", "/dashboard/therapist/accept/../../account"],
    ["empty", ""],
  ])("rejects %s", (_label, raw) => {
    expect(safeReturnTo(raw)).toBeNull();
  });

  it("rejects missing values", () => {
    expect(safeReturnTo(null)).toBeNull();
    expect(safeReturnTo(undefined)).toBeNull();
  });

  it("builds a login link that round-trips through safeReturnTo", () => {
    const href = therapistAcceptLoginHref("a".repeat(48));
    const returnTo = new URL(href, "https://x.invalid").searchParams.get("returnTo");
    expect(safeReturnTo(returnTo)).toBe(`/dashboard/therapist/accept?token=${"a".repeat(48)}`);
  });
});
