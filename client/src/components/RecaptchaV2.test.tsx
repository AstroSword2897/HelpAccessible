/** Audit 2026-12-02: a reCAPTCHA checkbox that fails to load must say so, not stay silent or "Loading…" forever. */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  delete (window as { grecaptcha?: unknown }).grecaptcha;
  document.head.querySelectorAll("script[src*='recaptcha']").forEach((s) => s.remove());
});

async function load() {
  vi.stubEnv("VITE_RECAPTCHA_V2_SITE_KEY", "site-key");
  return (await import("./RecaptchaV2")).RecaptchaV2;
}

describe("RecaptchaV2 load failures", () => {
  it("shows an alert when Google's widget refuses to render (it used to fail silently)", async () => {
    (window as { grecaptcha?: unknown }).grecaptcha = {
      ready: (cb: () => void) => cb(),
      render: () => {
        throw new Error("Invalid site key");
      },
    };
    const RecaptchaV2 = await load();
    render(<RecaptchaV2 />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn.t load/i);
    expect(screen.queryByText(/Loading reCAPTCHA/)).toBeNull();
  });

  it("shows an alert when the reCAPTCHA script cannot be downloaded", async () => {
    const RecaptchaV2 = await load();
    render(<RecaptchaV2 />);
    const script = document.head.querySelector<HTMLScriptElement>("script[src*='recaptcha']");
    expect(script).not.toBeNull();
    await act(async () => {
      script!.dispatchEvent(new Event("error"));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/couldn.t load/i);
  });
});
